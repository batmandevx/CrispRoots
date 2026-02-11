import { InvocationContext } from "@azure/functions";
import { FieldMatchResult } from "../extraction/FieldMatcher";
import { ProcessedData } from "../PdfDataProcessor";

/**
 * Enhanced field structure with metadata
 */
export interface EnhancedField {
  value: any;
  id: string;
  path: string;
  confidence: string;
  source: string | null;
}

/**
 * Enhanced section structure
 */
export interface EnhancedSection {
  id: string;
  path: string;
  value: Record<string, EnhancedField>;
}

/**
 * Enhanced formatted output
 */
export interface EnhancedFormattedData {
  llmData: {
    invoice: EnhancedSection;
    vendor: EnhancedSection;
    customer: EnhancedSection;
    payment: EnhancedSection;
    summary: EnhancedSection;
    lineItems: {
      id: string;
      path: string;
      value: {
        items: {
          id: string;
          path: string;
          value: Array<Record<string, EnhancedField>>;
        };
      };
    };
    metadata: EnhancedSection;
  };
  combinedFields: Record<string, any>;
}

/**
 * Template field definition
 */
interface TemplateField {
  id: string;
  name: string;
  displayName: string;
  type: string;
  path: string;
  required: boolean;
  default?: any;
}

/**
 * Enhanced Data Formatter
 *
 * Formats matched field data with:
 * - Template UUID mapping
 * - Field metadata (path, confidence, source)
 * - llmData + combinedFields structure
 * - Core field defaults
 * - Metadata section
 */
export class EnhancedDataFormatter {
  private templateFieldMap: Map<string, TemplateField>;

  constructor(
    private context: InvocationContext,
    allFields: TemplateField[]
  ) {
    this.templateFieldMap = this.buildTemplateFieldMap(allFields);
  }

  /**
   * Build field path to template field mapping
   */
  private buildTemplateFieldMap(allFields: TemplateField[]): Map<string, TemplateField> {
    const map = new Map<string, TemplateField>();

    for (const field of allFields) {
      if (field.path && field.id) {
        map.set(field.path.toLowerCase(), {
          id: field.id,
          name: field.name,
          displayName: field.displayName,
          type: field.type,
          path: field.path,
          required: field.required,
          default: field.default,
        });
      }
    }

    this.context.log(`📋 Mapped ${map.size} template fields by path`);
    return map;
  }

  /**
   * Get template field by path (with fallback lookup)
   */
  private getTemplateField(fieldPath: string): TemplateField | null {
    const normalizedPath = fieldPath.toLowerCase();

    // Direct lookup
    if (this.templateFieldMap.has(normalizedPath)) {
      return this.templateFieldMap.get(normalizedPath)!;
    }

    // Try without array notation (e.g., lineItems[] -> lineItems)
    const withoutArray = normalizedPath.replace('[]', '');
    if (this.templateFieldMap.has(withoutArray)) {
      return this.templateFieldMap.get(withoutArray)!;
    }

    // Try removing array indices (e.g., lineItems.items.0.description -> lineItems.description)
    const withoutIndices = normalizedPath.replace(/\.items\.\d+\./g, '.');
    if (this.templateFieldMap.has(withoutIndices)) {
      return this.templateFieldMap.get(withoutIndices)!;
    }

    return null;
  }

  /**
   * Create enhanced field structure with template UUID
   */
  private createFieldStructure(
    value: any,
    fieldPath: string,
    confidence: number = 0,
    source: string | null = null,
    includeId: boolean = true
  ): EnhancedField {
    // Normalize undefined and string "null" to actual null
    if (value === undefined || value === "null") {
      value = null;
    }

    // Keep null as null (for LLM to fill calculated fields)
    // Only convert to empty string for actual empty strings from OCR
    if (value === null) {
      value = null; // Keep as null for consistency
    }

    // Get template field
    const templateField = this.getTemplateField(fieldPath);

    // Build field in correct property order
    const field: any = {
      value,
    };

    // Add id if requested (for regular fields, not line items)
    if (includeId) {
      field.id = templateField?.id || "";
    }

    // Add remaining fields in order
    field.path = fieldPath;
    field.confidence = confidence.toFixed(2);
    field.source = this.formatSource(source);

    return field as EnhancedField;
  }

  /**
   * Format source coordinates if available
   */
  private formatSource(source: any): string | null {
    if (!source) return null;

    const sourceStr = String(source).trim();
    if (!sourceStr || sourceStr === "null" || sourceStr === "None") {
      return null;
    }

    // Check if contains coordinate-like data
    if (
      sourceStr.includes("(") ||
      sourceStr.includes("[") ||
      sourceStr.includes(",") ||
      /\d/.test(sourceStr)
    ) {
      return sourceStr;
    }

    return null;
  }

  /**
   * Format a section with enhanced field structures
   */
  private formatSection(
    sectionName: string,
    matchResult: FieldMatchResult,
    processedData?: ProcessedData
  ): EnhancedSection {
    const valueObj: Record<string, EnhancedField> = {};
    const sectionPrefix = sectionName.toLowerCase();

    // Extract fields from matchResult
    matchResult.matchedFields.forEach((matchedField, fieldPath) => {
      if (!matchedField.matched || matchedField.value === undefined) return;

      const pathLower = fieldPath.toLowerCase();
      if (!pathLower.startsWith(sectionPrefix)) return;

      // Skip line items (handled separately)
      if (pathLower.includes("lineitems")) return;

      const fieldName = fieldPath.split(".").pop() || fieldPath;

      valueObj[fieldName] = this.createFieldStructure(
        matchedField.value,
        fieldPath,
        matchedField.confidence,
        matchedField.source
      );
    });

    // Add calculated fields from processedData if in summary
    if (sectionName === "summary" && processedData) {
      const totals = processedData.documentTotals;

      // Only add if not already present
      if (!valueObj["subTotal"]) {
        valueObj["subTotal"] = this.createFieldStructure(
          totals.lineTotalAmount,
          "summary.subTotal",
          1.0,
          "calculated"
        );
      }
      if (!valueObj["totalTax"]) {
        valueObj["totalTax"] = this.createFieldStructure(
          totals.taxAmount,
          "summary.totalTax",
          1.0,
          "calculated"
        );
      }
      if (!valueObj["invoiceTotal"]) {
        valueObj["invoiceTotal"] = this.createFieldStructure(
          totals.grandTotalAmount,
          "summary.invoiceTotal",
          1.0,
          "calculated"
        );
      }
      // Note: currencySymbol and currencyShortForm are handled by template field extraction
      // currency is not a template field, so don't add it
    }

    // DO NOT populate missing fields with defaults
    // Missing fields should remain missing - validation will catch them
    // Template defaults must NOT be used to fabricate data
    //
    // REMOVED: This code was populating missing OCR fields with template defaults
    // which violates the principle that Azure OCR is the single source of truth

    // Get section template field for ID
    const sectionTemplateField = this.getTemplateField(sectionName);

    return {
      id: sectionTemplateField?.id || "",
      path: sectionName,
      value: valueObj,
    };
  }

  /**
   * Get core fields that should always be present in a section
   */
  private getCoreFieldsForSection(sectionName: string): string[] {
    const coreFieldsMap: Record<string, string[]> = {
      invoice: ["invoiceId", "invoiceDate", "deliveryDate"],
      vendor: ["vendorName", "vendorAddress", "vendorTaxId"],
      customer: ["name", "city", "address", "postalCode"],
      payment: ["dueDate", "paymentTerms", "bankAccountNumber", "skontoPercentage", "skontoDays", "skontoDeadline", "skontoAmount"],
      summary: [
        "documentType",
        "subTotal",
        "totalTax",
        "invoiceTotal",
        "currencySymbol",
        "currencyShortForm",
        "locale",
      ],
    };

    return coreFieldsMap[sectionName] || [];
  }

  /**
   * Format line items with enhanced structure
   */
  private formatLineItems(processedData: ProcessedData): any {
    const itemsArray: Array<Record<string, EnhancedField>> = [];

    // Field mapping from lineItem data to template field names
    const fieldMapping: Record<string, { dataKey: string | null; sourceKey?: string; confidenceKey?: string; calculated?: boolean }> = {
      "srNo": { dataKey: "lineNumber", calculated: true },
      "description": { dataKey: "description", sourceKey: "description", confidenceKey: "description" },
      "productCode": { dataKey: "productCode", sourceKey: "productCode", confidenceKey: "productCode" },
      "quantity": { dataKey: "quantity", sourceKey: "quantity", confidenceKey: "quantity" },
      "unit": { dataKey: "unit", sourceKey: "unit", confidenceKey: "unit" },
      "unitPrice": { dataKey: "unitPrice", sourceKey: "unitPrice", confidenceKey: "unitPrice" },
      "totalPrice": { dataKey: "netAmount", sourceKey: "totalPrice", confidenceKey: "totalPrice" },
      "Sachkonto": { dataKey: null, calculated: true },
      "BUSchluessel": { dataKey: null, calculated: true },
      "vatRate": { dataKey: "vatRate", sourceKey: "vatRate", confidenceKey: "vatRate" },
      "vatAmount": { dataKey: "vatAmount", sourceKey: "taxAmount", confidenceKey: "taxAmount" },
    };

    for (const lineItem of processedData.lineItems) {
      const itemObj: Record<string, EnhancedField> = {};
      const itemPath = `lineItems.items.${lineItem.lineNumber - 1}`;

      // Get all template fields for lineItems from the template field map
      const lineItemFields: TemplateField[] = [];
      for (const [path, field] of this.templateFieldMap.entries()) {
        if (path.startsWith("lineitems.")) {
          lineItemFields.push(field);
        }
      }

      for (const templateField of lineItemFields) {
        const fieldName = templateField.path.replace("lineItems.", "");
        const mapping = fieldMapping[fieldName];

        if (!mapping) continue; // Skip fields not in mapping

        const dataValue = mapping.dataKey ? (lineItem as any)[mapping.dataKey] : null;
        const source = mapping.sourceKey ? lineItem.sources?.[mapping.sourceKey] || null : null;
        const confidence = mapping.confidenceKey ? lineItem.confidenceScores?.[mapping.confidenceKey] || 0 : (mapping.calculated ? 1.0 : 0);

        // Only add field if it has a value or is in template
        if (dataValue !== undefined || mapping.calculated !== undefined) {
          itemObj[fieldName] = this.createFieldStructure(
            dataValue,
            `${itemPath}.${fieldName}`,
            confidence,
            mapping.calculated ? (dataValue !== null ? "calculated" : null) : source,
            false
          );
        }
      }

      itemsArray.push(itemObj);
    }

    // Get template IDs for line items structure
    const lineItemsField = this.getTemplateField("lineItems");

    return {
      id: lineItemsField?.id || "",
      path: "lineItems",
      value: {
        items: {
          id: lineItemsField?.id || "",  // Use parent lineItems id since items is just a wrapper
          path: "lineItems.items",
          value: itemsArray,
        },
      },
    };
  }

  /**
   * Create metadata section
   */
  private createMetadataSection(
    matchResult: FieldMatchResult,
    processedData: ProcessedData
  ): EnhancedSection {
    const valueObj: Record<string, EnhancedField> = {};

    valueObj["sessionName"] = this.createFieldStructure(
      "Enhanced Data Formatting",
      "metadata.sessionName",
      1.0,
      null
    );

    valueObj["timestamp"] = this.createFieldStructure(
      processedData.timestamp,
      "metadata.timestamp",
      1.0,
      null
    );

    // Calculate match rate
    const totalFields = matchResult.matchedFields.size;
    const matchedCount = Array.from(matchResult.matchedFields.values()).filter(
      (f) => f.matched
    ).length;
    const matchRate = totalFields > 0 ? (matchedCount / totalFields) * 100 : 0;

    valueObj["matchRate"] = this.createFieldStructure(
      matchRate,
      "metadata.matchRate",
      1.0,
      null
    );

    valueObj["matchedCount"] = this.createFieldStructure(
      matchedCount,
      "metadata.matchedCount",
      1.0,
      null
    );

    valueObj["totalTemplateFields"] = this.createFieldStructure(
      this.templateFieldMap.size,
      "metadata.totalTemplateFields",
      1.0,
      null
    );

    valueObj["confidenceThreshold"] = this.createFieldStructure(
      0,
      "metadata.confidenceThreshold",
      1.0,
      null
    );

    return {
      id: "",
      path: "metadata",
      value: valueObj,
    };
  }

  /**
   * Format data with enhanced structure
   */
  format(
    matchResult: FieldMatchResult,
    processedData: ProcessedData
  ): EnhancedFormattedData {
    this.context.log("🎨 Formatting data with enhanced structure...");

    // Format sections
    const invoice = this.formatSection("invoice", matchResult, processedData);
    const vendor = this.formatSection("vendor", matchResult, processedData);
    const customer = this.formatSection("customer", matchResult, processedData);
    const payment = this.formatSection("payment", matchResult, processedData);
    const summary = this.formatSection("summary", matchResult, processedData);

    // Format line items
    const lineItems = this.formatLineItems(processedData);

    // Create metadata
    const metadata = this.createMetadataSection(matchResult, processedData);

    // Build llmData
    const llmData = {
      invoice,
      vendor,
      customer,
      payment,
      summary,
      lineItems,
      metadata,
    };

    // Build combinedFields (flattened for easier access)
    const combinedFields: Record<string, any> = {
      invoiceData: invoice.value,
      vendorData: vendor.value,
      customerData: customer.value,
      paymentData: payment.value,
      summaryData: summary.value,
      lineItemsData: lineItems.value,
      metadataData: metadata.value,
    };

    this.context.log(`✅ Enhanced formatting complete`);
    this.context.log(`   📦 Line Items: ${processedData.lineItems.length}`);
    this.context.log(`   📊 Match Rate: ${metadata.value.matchRate.value.toFixed(1)}%`);

    return {
      llmData,
      combinedFields,
    };
  }
}
