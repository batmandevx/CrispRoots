import { InvocationContext } from "@azure/functions";
import { generateText, createGateway, stepCountIs } from "ai";
import { LLM_TOOLS } from "./LlmTools";
import { LlmFunctions } from "./LlmFunctions";
import { ParseResult } from "../types/ApiResponses";

/**
 * LLM configuration for API calls
 */
export interface LlmConfig {
  endpoint: string;
  apiKey: string;
  model: string;
  /** @deprecated Use gateway pattern instead - this option is ignored */
  useGroqSdk?: boolean;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  /** @deprecated Streaming is handled by Vercel AI SDK - this option is ignored */
  stream?: boolean;
}

/**
 * Tool call from LLM response
 */
export interface ToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

/**
 * LLM API response
 */
export interface LlmResponse {
  corrections: Record<string, { value: any; error: string }>;
  rawResponse: string;
  rawResponseObject?: any;
  toolCalls?: ToolCall[];
  toolResults?: Array<{ name: string; result: any }>;
  success: boolean;
  error?: string;
  llmStatus: "success" | "failed"; // Processing status for downstream reporting
  parseStatus: "success" | "failed" | "empty"; // JSON parse status
  parseError?: string; // Error details if parsing failed
}

/**
 * LLM Service using Vercel AI SDK
 * Handles API communication and response parsing via gateway provider
 */
export class LlmService {
  private gateway: ReturnType<typeof createGateway>;

  constructor(
    private context: InvocationContext,
    private config: LlmConfig
  ) {
    // Create gateway provider (same pattern as flowbit-idp-staging)
    this.gateway = createGateway({
      apiKey: this.config.apiKey,
    });

    // Log deprecation warnings for ignored options
    if (this.config.useGroqSdk !== undefined) {
      this.context.log(
        "⚠️ [DEPRECATED] useGroqSdk option is ignored - using Vercel AI SDK gateway"
      );
    }
    if (this.config.stream !== undefined) {
      this.context.log(
        "⚠️ [DEPRECATED] stream option is ignored - Vercel AI SDK handles streaming internally"
      );
    }
  }

  /**
   * Call LLM API with system and user prompts
   * Optionally enables function calling for calculations
   * Retries 3 times with 2 second delay before giving up
   */
  async callLlm(
    systemPrompt: string,
    userPrompt: string,
    enableFunctionCalling: boolean = false
  ): Promise<LlmResponse> {
    const maxAttempts = 3;
    const delayMs = 2000;

    // Initialize LlmFunctions with context for logging
    if (enableFunctionCalling) {
      LlmFunctions.initialize(this.context);
    }

    this.context.log(`🤖 Calling LLM API via Vercel AI SDK Gateway`);
    this.context.log(`   Model: ${this.config.model}`);
    this.context.log(`   Temperature: ${this.config.temperature || 0.0}`);
    this.context.log(
      `   Function calling: ${enableFunctionCalling ? "ENABLED" : "disabled"}`
    );
    this.context.log(`   System prompt: ${systemPrompt.length} chars`);
    this.context.log(`   User prompt: ${userPrompt.length} chars`);
    this.context.log(`   User prompt (full): ${userPrompt}`);

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        this.context.log(`   Attempt ${attempt}/${maxAttempts}...`);

        const llmResult = await this.callLlmWithTools(
          systemPrompt,
          userPrompt,
          enableFunctionCalling
        );

        const rawResponse = llmResult.content;
        const rawResponseObject = llmResult.responseObject;

        this.context.log(`✅ LLM response received: ${rawResponse.length} chars`);

        // Log tool calls if present
        if (llmResult.toolCalls && llmResult.toolCalls.length > 0) {
          this.context.log(`🔧 Tool calls executed: ${llmResult.toolCalls.length}`);
          for (const tc of llmResult.toolCalls) {
            this.context.log(`   - ${tc.function.name}(${tc.function.arguments})`);
          }
        }

        // Parse corrections from response
        const parseResult = this.parseCorrections(rawResponse);
        const correctionCount = Object.keys(parseResult.corrections).length;

        // Determine parse status for downstream reporting
        let parseStatus: "success" | "failed" | "empty";
        if (!parseResult.success) {
          parseStatus = "failed";
          this.context.warn(
            `⚠️ LLM response parsing failed: ${parseResult.parseError}`
          );
        } else if (correctionCount === 0) {
          parseStatus = "empty";
        } else {
          parseStatus = "success";
        }

        this.context.log(
          `📝 Parsed ${correctionCount} field corrections (parseStatus: ${parseStatus})`
        );

        // Validate that appropriate functions were called
        const validation = this.validateFunctionUsage(
          parseResult.corrections,
          llmResult.toolCalls || []
        );
        if (!validation.valid) {
          validation.warnings.forEach((w) => this.context.warn(w));
        }

        return {
          corrections: parseResult.corrections,
          rawResponse,
          rawResponseObject,
          toolCalls: llmResult.toolCalls,
          toolResults: llmResult.toolResults,
          success: true,
          llmStatus: "success",
          parseStatus,
          parseError: parseResult.parseError,
        };
      } catch (error: any) {
        const isLastAttempt = attempt === maxAttempts;

        if (!isLastAttempt) {
          this.context.warn(
            `⚠️ LLM call failed (attempt ${attempt}/${maxAttempts}): ${error.message}. ` +
            `Retrying in ${delayMs}ms...`
          );
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        } else {
          this.context.error(
            `❌ LLM API call failed after ${maxAttempts} attempts: ${error.message}`
          );
          return {
            corrections: {},
            rawResponse: "",
            rawResponseObject: null,
            success: false,
            error: error.message,
            llmStatus: "failed",
            parseStatus: "failed",
            parseError: "LLM call failed - no response to parse",
          };
        }
      }
    }

    // Should never reach here, but TypeScript needs it
    return {
      corrections: {},
      rawResponse: "",
      rawResponseObject: null,
      success: false,
      error: "Max retries exceeded",
      llmStatus: "failed",
      parseStatus: "failed",
      parseError: "Max retries exceeded - no response to parse",
    };
  }

  /**
   * Call LLM API using Vercel AI SDK generateText
   * Handles both simple text generation and multi-turn tool calling
   */
  private async callLlmWithTools(
    systemPrompt: string,
    userPrompt: string,
    enableFunctionCalling: boolean
  ): Promise<{
    content: string;
    responseObject: any;
    toolCalls?: ToolCall[];
    toolResults?: Array<{ name: string; result: any }>;
  }> {
    // Get model via gateway
    const model = this.gateway(this.config.model);

    // Build generateText options - use type assertion to handle dynamic options
    const generateOptions: any = {
      model,
      system: systemPrompt,
      prompt: userPrompt,
    };

    // Add tools if function calling is enabled
    if (enableFunctionCalling) {
      generateOptions.tools = LLM_TOOLS;
      generateOptions.stopWhen = stepCountIs(20);
    }

    // Call generateText - Vercel AI SDK handles multi-turn automatically
    const result = await generateText(generateOptions);

    // Map Vercel AI SDK response to our format
    const allToolCalls: ToolCall[] = [];
    const allToolResults: Array<{ name: string; result: any }> = [];

    // Process all steps to collect tool calls and results
    if (result.steps) {
      for (const step of result.steps) {
        // Collect tool calls from this step
        if (step.toolCalls && step.toolCalls.length > 0) {
          for (const tc of step.toolCalls) {
            // Access input property (Vercel AI SDK uses 'input' not 'args')
            const toolInput = (tc as any).input ?? (tc as any).args ?? {};
            this.context.log(
              `🔧 Tool call: ${tc.toolName}(${JSON.stringify(toolInput)})`
            );
            allToolCalls.push({
              id: tc.toolCallId,
              type: "function",
              function: {
                name: tc.toolName,
                arguments: JSON.stringify(toolInput),
              },
            });
          }
        }

        // Collect tool results from this step
        if (step.toolResults && step.toolResults.length > 0) {
          for (const tr of step.toolResults) {
            // Access result property with fallback
            const toolResult = (tr as any).result ?? tr;
            this.context.log(`   Result: ${JSON.stringify(toolResult)}`);
            allToolResults.push({
              name: tr.toolName,
              result: toolResult,
            });
          }
        }
      }
    }

    // Also check top-level toolCalls/toolResults (for single-step responses)
    if (result.toolCalls && result.toolCalls.length > 0 && allToolCalls.length === 0) {
      for (const tc of result.toolCalls) {
        const toolInput = (tc as any).input ?? (tc as any).args ?? {};
        allToolCalls.push({
          id: tc.toolCallId,
          type: "function",
          function: {
            name: tc.toolName,
            arguments: JSON.stringify(toolInput),
          },
        });
      }
    }

    if (result.toolResults && result.toolResults.length > 0 && allToolResults.length === 0) {
      for (const tr of result.toolResults) {
        const toolResult = (tr as any).result ?? tr;
        allToolResults.push({
          name: tr.toolName,
          result: toolResult,
        });
      }
    }

    this.context.log("Final LLM result after all tool calls", JSON.stringify(result));

    return {
      content: result.text || "",
      responseObject: {
        text: result.text,
        usage: result.usage,
        finishReason: result.finishReason,
        steps: result.steps?.length || 0,
      },
      toolCalls: allToolCalls.length > 0 ? allToolCalls : undefined,
      toolResults: allToolResults.length > 0 ? allToolResults : undefined,
    };
  }

  /**
   * Parse corrections from LLM response
   * New format: LLM returns complete corrected data structure
   * Old format: LLM returns patch object with {"field": {"value": x, "error": "..."}}
   *
   * Returns ParseResult with explicit success/failure status to avoid silent failures
   */
  private parseCorrections(rawResponse: string): ParseResult {
    try {
      this.context.log("raw correction response", rawResponse);
      // Clean the response: remove markdown code blocks, explanatory text
      let cleanedResponse = rawResponse.trim();

      // Remove markdown code blocks (```json ... ``` or ``` ... ```)
      cleanedResponse = cleanedResponse
        .replace(/```json\s*/g, "")
        .replace(/```\s*/g, "");

      // Extract JSON - find the outermost {...} object
      const jsonMatch = cleanedResponse.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        this.context.warn("❌ No JSON found in LLM response");
        this.context.log(`Raw response: ${rawResponse.substring(0, 300)}...`);
        return {
          success: false,
          corrections: {},
          parseError: "No JSON object found in LLM response",
        };
      }

      const jsonStr = jsonMatch[0];

      // Try to parse JSON
      let parsed;
      try {
        parsed = JSON.parse(jsonStr);
      } catch (parseError: any) {
        this.context.error(`❌ JSON parse error: ${parseError.message}`);
        this.context.log(`Failed JSON: ${jsonStr.substring(0, 500)}...`);
        return {
          success: false,
          corrections: {},
          parseError: `JSON parse error: ${parseError.message}`,
        };
      }

      // Validate structure
      if (typeof parsed !== "object" || parsed === null) {
        this.context.warn("LLM response is not a valid object");
        return {
          success: false,
          corrections: {},
          parseError: "LLM response is not a valid object",
        };
      }

      // Check if this is the new format (complete data structure) or old format (patch)
      // New format: has top-level keys like "invoice", "vendor", "payment", etc.
      // Old format: has keys like "invoice.invoiceId" with {value, error} structure
      const keys = Object.keys(parsed);
      const firstKey = keys[0];

      if (
        firstKey &&
        typeof parsed[firstKey] === "object" &&
        parsed[firstKey] !== null &&
        !("value" in parsed[firstKey] && "error" in parsed[firstKey])
      ) {
        // New format: complete data structure returned
        this.context.log("✅ LLM returned complete corrected data structure");

        // Validate expected top-level keys
        const expectedKeys = [
          "invoice",
          "vendor",
          "customer",
          "payment",
          "summary",
          "lineItems",
        ];
        const hasExpectedStructure = expectedKeys.some((key) =>
          keys.includes(key)
        );

        if (!hasExpectedStructure) {
          this.context.warn(
            "⚠️ LLM response missing expected keys (invoice, vendor, customer, etc.)"
          );
          this.context.log(`Received keys: ${keys.join(", ")}`);
        }

        // Validate lineItems structure
        if (parsed.lineItems && typeof parsed.lineItems === "object") {
          if (!parsed.lineItems.items || !Array.isArray(parsed.lineItems.items)) {
            this.context.warn(
              "⚠️ LLM response has incorrect lineItems structure (expected: {items: [...]})"
            );
          } else {
            this.context.log(
              `✅ lineItems structure correct: ${parsed.lineItems.items.length} items`
            );
          }
        }

        // Store the complete structure
        return {
          success: true,
          corrections: {
            __fullDataStructure: {
              value: parsed,
              error: "Complete corrected data structure from LLM",
            },
          },
        };
      }

      // Old format: patch with {value, error} structure
      if (Object.keys(parsed).length === 0) {
        this.context.log("✓ LLM found no corrections needed");
        return {
          success: true,
          corrections: {},
        };
      }

      return {
        success: true,
        corrections: parsed as Record<string, { value: any; error: string }>,
      };
    } catch (error: any) {
      this.context.error(`Failed to parse LLM response: ${error.message}`);
      this.context.log(`Raw response: ${rawResponse.substring(0, 500)}...`);
      return {
        success: false,
        corrections: {},
        parseError: `Unexpected error: ${error.message}`,
      };
    }
  }

  /**
   * Validate that appropriate functions were called for financial calculations
   * Best practice: Warn if financial values were returned without function calls
   */
  private validateFunctionUsage(
    corrections: Record<string, any>,
    toolCalls: ToolCall[]
  ): { valid: boolean; warnings: string[] } {
    const warnings: string[] = [];
    const calledFunctions = new Set(
      toolCalls?.map((tc) => tc.function.name) || []
    );

    // List of calculation functions that should be used
    const calculationFunctions = [
      "calculateVatAmount",
      "calculateLineItemTotal",
      "calculateDiscountedAmount",
      "calculateEarlyPaymentDiscount",
      "calculateSkontoAmount",
    ];

    // Check if we have financial fields but no calculation functions were called
    const hasFinancialFields = this.hasFinancialFields(corrections);
    const usedCalcFunctions = calculationFunctions.some((f) =>
      calledFunctions.has(f)
    );

    if (hasFinancialFields && !usedCalcFunctions && calledFunctions.size === 0) {
      warnings.push(
        "⚠️ Financial values returned but NO calculation functions were called - values may not use proper Banker's rounding"
      );
    }

    // Check if DATEV fields are present but functions weren't called
    const hasDATEVFields = this.hasDATEVFields(corrections);
    const usedDATEVFunctions = ["determineBUSchluessel", "determineSachkonto"].some(
      (f) => calledFunctions.has(f)
    );

    if (hasDATEVFields && !usedDATEVFunctions) {
      warnings.push(
        "⚠️ DATEV fields (BU-Schlüssel/Sachkonto) present but determination functions were not called"
      );
    }

    return { valid: warnings.length === 0, warnings };
  }

  /**
   * Check if corrections contain financial fields that should use calculation functions
   */
  private hasFinancialFields(corrections: Record<string, any>): boolean {
    const financialPatterns = [
      "Total",
      "Amount",
      "vatAmount",
      "gross",
      "net",
      "discount",
      "skonto",
    ];
    const correctionStr = JSON.stringify(corrections).toLowerCase();
    return financialPatterns.some((p) => correctionStr.includes(p.toLowerCase()));
  }

  /**
   * Check if corrections contain DATEV-specific fields
   */
  private hasDATEVFields(corrections: Record<string, any>): boolean {
    const datevPatterns = [
      "buSchluessel",
      "sachkonto",
      "BU-Schlüssel",
      "Sachkonto",
    ];
    const correctionStr = JSON.stringify(corrections);
    return datevPatterns.some((p) => correctionStr.includes(p));
  }
}
