import { InvocationContext } from "@azure/functions";
import { TemplateData } from "../processors/pdf/extraction/ConfigurationService";
import { TokenOptimizationService, TokenOptimizationResult, TokenOptimizationConfig } from "./tokenOptimization";

/**
 * Builds dynamic LLM prompts based on template field sources
 * - azure_ai fields: Verify extracted values
 * - ai_agent fields: Generate/calculate values
 * - Includes markdown content for LLM reference
 * - NOW WITH TOKEN OPTIMIZATION
 */
export class LlmPromptBuilder {
  private readonly tokenOptimizationService: TokenOptimizationService | null;

  constructor(
    private context: InvocationContext,
    enableTokenOptimization: boolean = true
  ) {
    // Initialize token optimization service
    if (enableTokenOptimization) {
      const config: Partial<TokenOptimizationConfig> = {
        targetReduction: 0.25,
        maxReduction: 0.40,
        minConfidence: 0.85,
        enabledStrategies: {
          whitespaceNormalization: true,
          boilerplateRemoval: true,
          sectionTruncation: true,
          deduplication: true,
          jsonOptimization: false, // Disabled by default - too aggressive
          truncation: true,
        },
      };
      this.tokenOptimizationService = new TokenOptimizationService(context, config);
    } else {
      this.tokenOptimizationService = null;
    }
  }

  /**
   * Build system and user prompts dynamically based on template
   * NOW RETURNS OPTIMIZATION METADATA
   */
  async buildPrompts(
    templateData: TemplateData,
    llmData: any,
    markdownContent: string,
    validationResults?: any,
    options?: {
      enableOptimization?: boolean;
      documentId?: string;
      documentType?: string;
    }
  ): Promise<{
    systemPrompt: string;
    userPrompt: string;
    optimization?: TokenOptimizationResult;
    metadata: {
      originalTokens: number;
      optimizedTokens: number;
      tokensSaved: number;
      costSavings: number;
      strategiesApplied: string[];
    };
  }> {
    // Extract system prompt from "rules" field with source "llm"
    const systemPrompt = this.extractSystemPromptFromTemplate(templateData);

    // Analyze template to get field sources
    const fieldMetadata = this.extractFieldSourceMetadata(templateData);

    // Build lean user prompt
    const userPrompt = this.buildUserPrompt(
      llmData,
      markdownContent,
      validationResults,
      fieldMetadata
    );

    // Apply token optimization if enabled
    if (this.tokenOptimizationService && options?.enableOptimization !== false) {
      const fieldCount = Object.keys(fieldMetadata || {}).length;
      const lineItemCount = llmData?.lineItems?.items?.length || llmData?.items?.length || 0;

      const optimizationResult = await this.tokenOptimizationService.optimizePrompts(
        systemPrompt,
        userPrompt,
        {
          documentId: options?.documentId || 'unknown',
          documentType: options?.documentType || 'invoice',
          fieldCount,
          lineItemCount,
          hasMarkdownContent: !!markdownContent && markdownContent.length > 0,
          hasOcrData: !!llmData?.ocrData,
        }
      );

      return {
        systemPrompt: optimizationResult.optimized.systemPrompt,
        userPrompt: optimizationResult.optimized.userPrompt,
        optimization: optimizationResult,
        metadata: {
          originalTokens: optimizationResult.original.totalTokens,
          optimizedTokens: optimizationResult.optimized.totalTokens,
          tokensSaved: optimizationResult.savings.tokens,
          costSavings: optimizationResult.savings.estimatedCostSavings,
          strategiesApplied: optimizationResult.appliedStrategies,
        },
      };
    }

    // Return without optimization
    return {
      systemPrompt,
      userPrompt,
      metadata: {
        originalTokens: 0,
        optimizedTokens: 0,
        tokensSaved: 0,
        costSavings: 0,
        strategiesApplied: [],
      },
    };
  }

  /**
   * Extract system prompt from template "rules" field with source "llm"
   */
  private extractSystemPromptFromTemplate(templateData: TemplateData): string {
    try {
      // Handle both templateData.fields and templateData.template.fields
      const fields = templateData.fields || templateData.template?.fields;
      let basePrompt = "";

      if (fields && Array.isArray(fields)) {
        const rulesField: any = fields.find(
          (field: any) => field.name === "rules"
        );

        // Check if the field has extraction source "llm"
        if (
          rulesField &&
          rulesField.extraction &&
          rulesField.extraction.sources
        ) {
          const hasLlmSource = rulesField.extraction.sources.some(
            (source: any) => source.type === "llm"
          );

          if (hasLlmSource && rulesField.default) {
            this.context.log(
              "✅ System prompt extracted from template 'rules' field"
            );
            basePrompt = rulesField.default;
          }
        }
      }

      // Fallback if no rules field found
      if (!basePrompt) {
        this.context.warn(
          "⚠️ No 'rules' field with 'llm' source found in template, using fallback"
        );
        basePrompt =
          'You are a document processing assistant. Analyze the llmData and markdownContent, then return ONLY fields that need correction in JSON format: {"fieldPath": {"value": <value>, "error": "explanation"}}';
      }

      // PREPEND function calling guidance (critical - must be at start for emphasis)
      // Best practice: Place critical instructions at the START of system prompt
      return (
        this.getFunctionCallingGuidance() +
        "\n\n" +
        basePrompt +
        "\n\n" +
        this.makeGeneralInstructions()
      );
    } catch (error) {
      this.context.error(`❌ Error extracting system prompt: ${error}`);
      return (
        this.getFunctionCallingGuidance() +
        '\n\nYou are a document processing assistant. Analyze the llmData and markdownContent, then return ONLY fields that need correction in JSON format: {"fieldPath": {"value": <value>, "error": "explanation"}}' +
        "\n\n" +
        this.makeGeneralInstructions()
      );
    }
  }

  /**
   * Get function calling guidance for DATEV-specific calculations
   * This guidance instructs the LLM on how to use available functions correctly
   * Best practice: Use MANDATORY language and place at START of system prompt
   */
  private getFunctionCallingGuidance(): string {
    return `# CRITICAL: MANDATORY FUNCTION CALLING

You have access to calculation functions. You MUST use them - DO NOT calculate values manually.

## REQUIRED: Use These Functions

| Task | MUST Call | Why |
|------|-----------|-----|
| Any VAT calculation | \`calculateVatAmount(amount, vatRate)\` | Uses Banker's rounding |
| Line item totals | \`calculateLineItemTotal(quantity, unitPrice)\` | Precise multiplication |
| Any discount | \`calculateDiscountedAmount(amount, discountPercentage)\` | Accurate rounding |
| DATEV posting key | \`determineBUSchluessel(transactionType, vatRate)\` | Correct BU codes |
| GL account | \`determineSachkonto(category, vatRate)\` | Correct Sachkonto |
| Early payment discount (if applicable) | \`calculateEarlyPaymentDiscount(...)\` | Date + amount calc |

## RULES - YOU MUST FOLLOW

1. **NEVER calculate financial values yourself** - ALWAYS call the appropriate function
2. **NEVER round numbers yourself** - functions use ZUGFeRD Banker's rounding
3. **Call functions for EVERY calculation** - even simple ones like quantity × price
4. **Credit notes (documentType='381')** → skip discount/skonto functions
5. **Multi-VAT invoices** → call functions once per unique VAT rate

## PROCESS

1. Identify all fields needing calculation (VAT, totals, discounts, BU-Schlüssel, Sachkonto)
2. Call ALL required functions FIRST
3. Use the returned values in your JSON response
4. If a function fails → set field value to null, report error in "error" field

## DATEV-SPECIFIC GUIDANCE

### BU-Schlüssel (Posting Key)
Analyze vendor's country from address or VAT ID:
- DOMESTIC: Vendor in Germany (DE)
- EU: Vendor in EU but not Germany (AT, BE, FR, IT, NL, ES, etc.)
- NON_EU: Vendor outside EU (US, CH, UK, CN, etc.)

### Sachkonto (GL Account)
Categorize items by description:
- OFFICE: Office supplies, stationery
- GOODS: Physical products, merchandise
- SERVICES: Consulting, professional services
- FREIGHT: Shipping, delivery, transport
- IT: Software, licenses, hosting
- OTHER: Default fallback

### Early Payment Discount (Skonto)
Extract from paymentTerms text (e.g., "2% Skonto bei Zahlung innerhalb 10 Tagen"):
- discountPercentage: the percentage (e.g., 2)
- discountDays: the number of days (e.g., 10)
Then call \`calculateEarlyPaymentDiscount()\` with these values.

## CRITICAL: NO ASSUMPTIONS

### Payment Fields
**NEVER assume payment terms that are not explicitly stated in the document.**

ALWAYS use the data provided in the document. If a value is not mentioned (explicitly or implicitly), set it to \`null\`.

**Examples of explicit mentions:**
- "Zahlbar bis 15.01.2025" → dueDate = "2025-01-15"
- "Net 30" or "30 Tage netto" → netDays = 30
- "Zahlbar sofort" / "Pay now" → netDays = 0

**DO NOT** infer values from industry standards, common practices, or your training data.

### Early Payment Discount (or Skonto)
**Early Payment Discount (or Skonto) is NOT always available**

DO NOT call the \`calculateEarlyPaymentDiscount(...)\` function if the document does not contain any explicit mention of
early discount (or Skonto)

**Example of explicit mentions:**
- "3% Skonto innerhalb 10 Tagen bis 15.03.2018" → Explicitly mentions a 3% discount (or Skonto) if paid within 10 days

This early payment discount is not always available. ONLY call this function if it is explicitly mentioned.
**DO NOT** infer values from industry standards, common practices, or your training data.

## OUTPUT REQUIREMENT

After completing ALL necessary tool calls, you MUST output your final JSON response as text.
Do NOT stop after tool calls - always provide the complete JSON output.

`;
  }

  private makeGeneralInstructions(): string {
    return `

# General Rules

Always follow these rules (unless stated otherwise) while processing any document

## CRITICAL: VENDOR vs CUSTOMER IDENTIFICATION

### How to Identify the VENDOR (Seller/Supplier)
The vendor is the company **issuing** the invoice. Look for:
- Company name in the **letterhead/header** (top of document)
- Company with **bank details** (IBAN, BIC, Konto)
- Company with **VAT ID** (USt-IdNr., VAT Reg. Nr., Steuernummer)
- Company in the **footer** with registration details (Handelsregister, HRB)
- The entity whose address appears **after** phrases like "Absender", "Von", "From"
- If the company name name in the letterhead and the one in the footer (if exists) conflicts, prefer the one in the footer

### How to Identify the CUSTOMER (Buyer/Recipient)
The customer is the company **receiving** the invoice. Look for:
- Name/address in the **recipient address block** (usually left side, below letterhead)
- Entity addressed with "An", "To", "Herrn/Frau", "z.Hd."
- Company name followed by a person's name (contact person)
- Address block that is clearly formatted for mailing/delivery
- When both company name and contact person's name is available, only use the company name as the "Customer Name"

### Common Patterns in German Invoices
- **Vendor info**: Usually in header + footer, includes bank & tax details
- **Customer info**: Usually in a boxed/indented address block on the left
- If "Kundennummer" (Customer ID) appears, the entity associated with that ID is the customer6

## CRITICAL: VAT Rate Format

### How to identify VAT Rate
- VAT Rate **ALWAYS** refers to the actual percentage mentioned in the document.
- For example, if VAT Rate is mentioned as "15%" in the document, the value of \`vatRate\` field **SHOULD BE** 15 (no percentage symbol) and **NOT** 0.15.
- If the VAT Rate mentioned in the document differs from the VAT Rate used to call \`calculateEarlyPaymentDiscount(...)\` function, **ALWAYS PREFER**
  the VAT Rate used to call \`calculateEarlyPaymentDiscount(...)\` function as the value of \`vatRate\` field. 

  **ALWAYS** use the actual percentage value for the \`vatRate\` field (i.e., 19 for 19%) WITHOUT the percentage symbol.
`;
  }

  /**
   * Ensure specified fields exist in data object (even if null)
   * Only pre-populate calc and both fields so LLM knows where to put calculated values
   */
  private ensureFieldsExist(data: any, fieldPaths: string[]): void {
    for (const fieldPath of fieldPaths) {
      // Parse the field path: "summary.documentType" or "lineItems.items.Sachkonto"
      const parts = fieldPath.split(".");

      let current = data;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const isLast = i === parts.length - 1;

        // Handle array notation: "items"
        if (part === "items") {
          // Ensure parent has items array
          if (!current.items || !Array.isArray(current.items)) {
            current.items = [];
          }
          // For array items, we'll handle the field in each item
          if (!isLast && current.items.length > 0) {
            // Add the field to all existing items
            const remainingPath = parts.slice(i + 1).join(".");
            for (const item of current.items) {
              this.setNestedField(item, remainingPath, null);
            }
          }
          break; // Stop processing this path
        }

        // Regular field
        if (isLast) {
          // Set to null if doesn't exist
          if (!(part in current)) {
            current[part] = null;
          }
        } else {
          // Ensure intermediate object exists
          if (!current[part] || typeof current[part] !== "object") {
            current[part] = {};
          }
          current = current[part];
        }
      }
    }
  }

  /**
   * Helper to set a nested field to null if it doesn't exist
   */
  private setNestedField(obj: any, path: string, value: any): void {
    const parts = path.split(".");
    let current = obj;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const isLast = i === parts.length - 1;

      if (isLast) {
        if (!(part in current)) {
          current[part] = value;
        }
      } else {
        if (!current[part] || typeof current[part] !== "object") {
          current[part] = {};
        }
        current = current[part];
      }
    }
  }

  /**
   * Extract field source metadata from template
   */
  private extractFieldSourceMetadata(
    templateData: TemplateData
  ): FieldSourceMap {
    const fieldSources: FieldSourceMap = {};

    const analyzeField = (
      field: any,
      parentPath: string = "",
      isArrayItem: boolean = false
    ) => {
      // Build field path, handling array items specially
      let fieldPath: string;
      if (isArrayItem) {
        // For array items, use items.fieldName format to match actual data structure
        fieldPath = parentPath
          ? `${parentPath}.items.${field.name}`
          : field.name;
      } else {
        fieldPath = parentPath ? `${parentPath}.${field.name}` : field.name;
      }

      // Check extraction sources
      if (field.extraction && field.extraction.sources) {
        const sources = field.extraction.sources.map((s: any) => s.type);
        fieldSources[fieldPath] = sources;
      }

      // Recursively analyze children
      if (field.children && Array.isArray(field.children)) {
        // Check if this is an array field (type === "array")
        const childIsArrayItem = field.type === "array";
        for (const child of field.children) {
          analyzeField(child, fieldPath, childIsArrayItem);
        }
      }
    };

    // Handle both templateData.fields and templateData.template.fields
    const fields = templateData.fields || templateData.template?.fields;

    // Analyze all fields
    if (fields && Array.isArray(fields)) {
      for (const field of fields) {
        analyzeField(field);
      }
    }

    return fieldSources;
  }

  /**
   * Build user prompt: full JSON structure in, corrected JSON out
   */
  private buildUserPrompt(
    llmData: any,
    markdownContent: string,
    validationResults?: any,
    fieldMetadata?: FieldSourceMap
  ): string {
    // Extract values only (strip metadata like confidence, boundingBox, etc.)
    const extractValues = (node: any): any => {
      if (node === null || node === undefined) return node;
      if (Array.isArray(node)) return node.map(extractValues);
      if (typeof node !== "object") return node;

      // If has "value" property, extract it
      if (Object.prototype.hasOwnProperty.call(node, "value")) {
        return extractValues(node.value);
      }

      // Otherwise recurse through object
      const out: any = {};
      for (const k of Object.keys(node)) {
        out[k] = extractValues(node[k]);
      }
      return out;
    };

    const cleanLlmData = extractValues(llmData);

    // Remove metadata from data sent to LLM (not needed)
    const dataForLlm = { ...cleanLlmData };
    if (dataForLlm.metadata) {
      delete dataForLlm.metadata;
    }

    // Pre-populate empty calc/both fields so LLM knows where to put calculated values
    // We'll pass the calc and both fields after we determine them
    const fieldsToPrePopulate: string[] = [];

    const userPrompt: any = {
      markdownContent: markdownContent,
      ...dataForLlm, // Spread data at top level instead of nesting under "data"
    };

    // Build field source metadata from template
    if (fieldMetadata && Object.keys(fieldMetadata).length > 0) {
      const verify: string[] = [];
      const calc: string[] = [];
      const both: string[] = [];

      for (const [fieldPath, sourcesArray] of Object.entries(fieldMetadata)) {
        // Skip special fields (rules, etc.)
        if (fieldPath === "rules" || fieldPath.startsWith("rules.")) continue;

        const hasAzureAi = sourcesArray.includes("azure_ai");
        const hasAiAgent = sourcesArray.includes("ai_agent");

        if (hasAzureAi && hasAiAgent) {
          // Field has both sources - verify if present, calculate if missing
          both.push(fieldPath);
          fieldsToPrePopulate.push(fieldPath);
        } else if (hasAzureAi) {
          // Only azure_ai - verify only
          verify.push(fieldPath);
        } else if (hasAiAgent) {
          // Only ai_agent - calculate only
          calc.push(fieldPath);
          fieldsToPrePopulate.push(fieldPath);
        }
      }

      // Now pre-populate only the calc and both fields
      if (fieldsToPrePopulate.length > 0) {
        this.ensureFieldsExist(dataForLlm, fieldsToPrePopulate);
      }

      // Only add if there are fields to process
      const fields: any = {};
      if (verify.length > 0) fields.verify = verify;
      if (calc.length > 0) fields.calc = calc;
      if (both.length > 0) fields.both = both;

      if (Object.keys(fields).length > 0) {
        userPrompt.fields = fields;
      }

      this.context.log(
        `📋 Field instructions: ${verify.length} verify, ${calc.length} calc, ${both.length} both`
      );
    }

    // Only add validation results if there are warnings or errors
    if (
      validationResults &&
      (validationResults.summary?.warnings > 0 ||
        validationResults.summary?.failed > 0)
    ) {
      this.context.log(
        `⚠️ Adding BR validation issues: ${validationResults.summary.warnings} warnings, ${validationResults.summary.failed} errors`
      );

      // Extract only the issues (not passed rules)
      const issues =
        validationResults.results?.filter(
          (r: any) => r.status === "warning" || r.status === "failed"
        ) || [];

      if (issues.length > 0) {
        userPrompt.validationIssues = issues;
      }
    }

    return JSON.stringify(userPrompt, null, 2);
  }
}

interface FieldSourceMap {
  [fieldPath: string]: string[]; // fieldPath -> array of sources (e.g., ["azure_ai"], ["ai_agent"], ["azure_ai", "ai_agent"])
}
