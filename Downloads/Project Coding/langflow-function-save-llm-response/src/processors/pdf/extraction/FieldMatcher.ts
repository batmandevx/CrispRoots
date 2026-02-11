import { InvocationContext } from "@azure/functions";
import { TemplateField } from "./TemplateParser";

/**
 * Matched field result
 */
export interface MatchedField {
  field: TemplateField;
  matched: boolean;
  value?: any;
  confidence?: number;
  source?: string;
  azureFieldName?: string;
}

/**
 * Field matching result
 */
export interface FieldMatchResult {
  matchedFields: Map<string, MatchedField>;
  unmatchedTemplateFields: TemplateField[];
  unmatchedAzureFields: string[];
  session: string;
  timestamp: string;
  success: boolean;
}

/**
 * Azure AI Field Matcher
 * Maps Azure AI output to template all_fields structure with matched values
 */
export class FieldMatcher {
  private minConfidence: number;
  private sessionName: string;
  private ignoreConfidence: boolean;

  // Enhanced semantic mapping rules
  private semanticRules: Map<string, string[]> = new Map([
    // Invoice fields
    ["invoiceid", ["InvoiceId"]],
    ["invoicedate", ["InvoiceDate"]],
    ["deliverydate", ["DeliveryDate"]],

    // Vendor fields
    ["vendorname", ["VendorName"]],
    ["vendoraddress", ["VendorAddress"]],
    ["vendortaxid", ["VendorTaxId"]],

    // Payment fields
    ["duedate", ["DueDate"]],
    ["paymentterms", ["PaymentTerm", "PaymentTerms"]],
    ["bankaccountnumber", ["BankAccountNumber"]],
    ["bic", ["BIC"]],
    ["accountname", ["AccountName"]],

    // Skonto (early payment discount) fields
    ["skontopercentage", ["SkontoPercentage", "EarlyPaymentDiscount", "CashDiscountPercent", "DiscountPercent"]],
    ["skontodays", ["SkontoDays", "EarlyPaymentDays", "CashDiscountDays", "DiscountDays"]],
    ["skontodeadline", ["SkontoDeadline", "EarlyPaymentDeadline", "CashDiscountDeadline"]],
    ["skontoamount", ["SkontoAmount", "EarlyPaymentAmount", "CashDiscountAmount", "DiscountAmount"]],

    // Summary fields
    ["subtotal", ["SubTotal"]],
    ["totaltax", ["TotalTax"]],
    ["invoicetotal", ["InvoiceTotal", "AmountDue"]],
    ["documenttype", ["DERIVED_DOCTYPE"]],
    ["currencysymbol", ["Currency"]],
    ["currencyshortform", ["Currency"]],

    // Line items
    ["description", ["Items.Description"]],
    ["quantity", ["Items.Quantity"]],
    ["unitprice", ["Items.UnitPrice"]],
    ["totalprice", ["Items.TotalPrice"]],
    ["srno", ["Items.GENERATED_SRNO"]],
    ["productcode", ["Items.ProductCode"]],
    ["unit", ["Items.Unit"]],

    // VAT/Tax fields for line items
    ["vatrate", ["Items.TaxRate"]],
    ["vatamount", ["Items.TaxAmount"]],
  ]);

  private parsedTemplate: {
    allFields: TemplateField[];
    extractableFields: TemplateField[];
    requiredFields: TemplateField[];
    sections: Map<string, TemplateField[]>;
  };

  constructor(
    private context: InvocationContext,
    parsedTemplate: {
      allFields: TemplateField[];
      extractableFields: TemplateField[];
      requiredFields: TemplateField[];
      sections: Map<string, TemplateField[]>;
    },
    minConfidence: number = 0.5,
    sessionName: string = "Field Matching",
    ignoreConfidence: boolean = true  // Default to training mode
  ) {
    this.parsedTemplate = parsedTemplate;
    this.minConfidence = minConfidence;
    this.sessionName = sessionName;
    this.ignoreConfidence = ignoreConfidence;

    if (this.ignoreConfidence) {
      this.context.log("⚠️ Training Mode: Confidence threshold DISABLED - collecting ALL fields for retraining");
    }
  }

  /**
   * Match fields using Azure output (wrapper for compatibility)
   */
  async matchFields(azureOutput: any): Promise<FieldMatchResult> {
    return this.match(this.parsedTemplate.extractableFields, azureOutput);
  }

  /**
   * Map Azure AI output to template fields
   * @param templateFields Fields from TemplateParser
   * @param azureOutput Azure AI OCR result
   * @returns Matching result
   */
  match(
    templateFields: TemplateField[],
    azureOutput: any
  ): FieldMatchResult {
    this.context.log(
      `Starting field matching with ${templateFields.length} template fields...`
    );

    // Validate Azure output structure
    if (!this.validateAzureOutput(azureOutput)) {
      throw new Error("Invalid Azure AI output structure");
    }

    const azureFields = azureOutput.result.contents[0].fields;
    const usedAzureFields = new Set<string>();
    const matchedFields = new Map<string, MatchedField>();

    // Match each template field
    for (const templateField of templateFields) {
      const matchResult = this.matchField(
        templateField,
        azureFields,
        usedAzureFields
      );

      matchedFields.set(templateField.path, matchResult);
    }

    // Find unmatched fields
    const unmatchedTemplateFields = Array.from(matchedFields.values())
      .filter((m) => !m.matched)
      .map((m) => m.field);

    const unmatchedAzureFields = Object.keys(azureFields).filter(
      (key) => !usedAzureFields.has(key)
    );

    const matchedCount = Array.from(matchedFields.values()).filter(
      (m) => m.matched
    ).length;

    this.context.log(
      `Field matching complete: ${matchedCount}/${templateFields.length} fields matched`
    );
    this.context.log(
      `Unmatched template fields: ${unmatchedTemplateFields.length}`
    );
    this.context.log(`Unmatched Azure fields: ${unmatchedAzureFields.length}`);

    return {
      matchedFields,
      unmatchedTemplateFields,
      unmatchedAzureFields,
      session: this.sessionName,
      timestamp: new Date().toISOString(),
      success: true,
    };
  }

  /**
   * Match a single template field against Azure output
   */
  private matchField(
    templateField: TemplateField,
    azureFields: any,
    usedAzureFields: Set<string>
  ): MatchedField {
    const fieldPath = templateField.path;
    const fieldName = this.normalizeFieldName(
      fieldPath.split(".").pop() || ""
    );

    // Handle line item fields
    if (
      fieldPath.toLowerCase().includes("lineitems[]") ||
      fieldPath.toLowerCase().includes("lineitems.")
    ) {
      if (azureFields.Items) {
        const lineItemValues = this.extractLineItemFieldValues(
          fieldPath,
          azureFields.Items
        );
        if (lineItemValues !== null) {
          return {
            field: templateField,
            matched: true,
            value: lineItemValues,
            azureFieldName: "Items",
          };
        }
      }
    }

    // Check semantic rules first
    const semanticCandidates = this.semanticRules.get(fieldName) || [];
    for (const candidate of semanticCandidates) {
      if (candidate.includes(".")) continue; // Skip Items.Field format for now

      if (
        azureFields[candidate] &&
        !usedAzureFields.has(candidate)
      ) {
        const fieldData = azureFields[candidate];
        if (this.isValidFieldData(fieldData)) {
          const value = this.extractFieldValue(fieldData);
          const confidence = fieldData.confidence || 0;

          // Training mode: accept all values, OR production mode: check confidence
          if (value !== null && (this.ignoreConfidence || confidence >= this.minConfidence)) {
            usedAzureFields.add(candidate);
            return {
              field: templateField,
              matched: true,
              value,
              confidence: Math.round(confidence * 100) / 100,
              source: fieldData.source,
              azureFieldName: candidate,
            };
          }
        }
      }
    }

    // Try direct matching
    for (const [azureFieldName, fieldData] of Object.entries(azureFields)) {
      if (usedAzureFields.has(azureFieldName)) continue;
      if (!this.isValidFieldData(fieldData)) continue;

      const similarity = this.calculateFieldSimilarity(
        fieldName,
        this.normalizeFieldName(azureFieldName)
      );

      if (similarity >= 0.85) {
        const value = this.extractFieldValue(fieldData);
        const confidence = (fieldData as any).confidence || 0;

        // Training mode: accept all values, OR production mode: check confidence
        if (value !== null && (this.ignoreConfidence || confidence >= this.minConfidence)) {
          usedAzureFields.add(azureFieldName);
          return {
            field: templateField,
            matched: true,
            value,
            confidence: Math.round(confidence * 100) / 100,
            source: (fieldData as any).source,
            azureFieldName,
          };
        }
      }
    }

    // No match found
    return {
      field: templateField,
      matched: false,
    };
  }

  /**
   * Extract line item field values from Items array
   */
  private extractLineItemFieldValues(
    fieldPath: string,
    itemsData: any
  ): any[] | null {
    try {
      if (!itemsData.valueArray || !Array.isArray(itemsData.valueArray)) {
        return null;
      }

      const fieldName = fieldPath.split(".").pop()?.toLowerCase() || "";
      const extractedValues: any[] = [];

      // Map template fields to Azure fields
      const fieldMapping: Record<string, string> = {
        description: "Description",
        quantity: "Quantity",
        unitprice: "UnitPrice",
        totalprice: "TotalPrice",
        srno: "GENERATED_SRNO",
        productcode: "ProductCode",
        unit: "Unit",
        vatrate: "TaxRate",
        vatamount: "TaxAmount",
      };

      let azureFieldName: string | null = null;
      for (const [key, value] of Object.entries(fieldMapping)) {
        if (fieldName.includes(key)) {
          azureFieldName = value;
          break;
        }
      }

      if (!azureFieldName) return null;

      for (let idx = 0; idx < itemsData.valueArray.length; idx++) {
        const item = itemsData.valueArray[idx];
        if (!item.valueObject) continue;

        const valueObj = item.valueObject;

        // Handle generated serial number
        if (azureFieldName === "GENERATED_SRNO") {
          extractedValues.push({
            itemIndex: idx + 1,
            type: "number",
            valueNumber: idx + 1,
            confidence: 0.95,
          });
        } else {
          const azureField = valueObj[azureFieldName];

          if (azureField && typeof azureField === "object") {
            // Check if field has a value
            const hasValue = azureField.valueString !== undefined ||
                           azureField.valueNumber !== undefined ||
                           azureField.valueDate !== undefined;

            if (!hasValue) continue; // Skip if no value

            // Check confidence threshold (unless in training mode)
            const fieldConfidence = azureField.confidence !== undefined ? azureField.confidence : 1.0;
            if (!this.ignoreConfidence && fieldConfidence < this.minConfidence) {
              this.context.log(`Skipping line item ${idx + 1} field ${azureFieldName}: confidence ${(fieldConfidence * 100).toFixed(1)}% below threshold`);
              continue; // Skip if below threshold
            }

            const itemValue: any = {
              itemIndex: idx + 1,
              type: azureField.type || "string",
            };

            // Extract value based on type
            if (azureField.valueString !== undefined) {
              itemValue.valueString = azureField.valueString;
            } else if (azureField.valueNumber !== undefined) {
              itemValue.valueNumber = azureField.valueNumber;
            } else if (azureField.valueDate !== undefined) {
              itemValue.valueDate = azureField.valueDate;
            }

            if (azureField.confidence !== undefined) {
              itemValue.confidence =
                Math.round(azureField.confidence * 100) / 100;
            }
            if (azureField.source) {
              itemValue.source = azureField.source;
            }

            extractedValues.push(itemValue);
          }
        }
      }

      return extractedValues.length > 0 ? extractedValues : null;
    } catch (error) {
      return null;
    }
  }

  /**
   * Extract value from Azure AI field data
   */
  private extractFieldValue(fieldData: any): any {
    if (fieldData.valueString !== undefined) {
      return fieldData.valueString;
    } else if (fieldData.valueNumber !== undefined) {
      return fieldData.valueNumber;
    } else if (fieldData.valueDate !== undefined) {
      return fieldData.valueDate;
    } else if (fieldData.valueArray !== undefined) {
      return fieldData.valueArray;
    } else if (fieldData.value !== undefined) {
      return fieldData.value;
    }
    return null;
  }

  /**
   * Calculate field similarity score
   */
  private calculateFieldSimilarity(
    templateField: string,
    azureField: string
  ): number {
    const template = this.normalizeFieldName(templateField);
    const azure = this.normalizeFieldName(azureField);

    // Exact match
    if (template === azure) return 1.0;

    // Common semantic pairs
    const semanticPairs: [string, string][] = [
      ["invoiceid", "invoiceid"],
      ["invoicedate", "invoicedate"],
      ["deliverydate", "deliverydate"],
      ["vendorname", "vendorname"],
      ["vendoraddress", "vendoraddress"],
      ["vendortaxid", "vendortaxid"],
      ["paymentterms", "paymentterm"],
      ["bankaccountnumber", "bankaccountnumber"],
      ["subtotal", "subtotal"],
      ["totaltax", "totaltax"],
      ["invoicetotal", "invoicetotal"],
      ["invoicetotal", "amountdue"],
      ["duedate", "duedate"],
      ["currency", "currency"],
      // Skonto semantic pairs
      ["skontopercentage", "skontopercentage"],
      ["skontopercentage", "earlypaymentdiscount"],
      ["skontopercentage", "cashdiscountpercent"],
      ["skontodays", "skontodays"],
      ["skontodays", "earlypaymentdays"],
      ["skontodeadline", "skontodeadline"],
      ["skontoamount", "skontoamount"],
      ["skontoamount", "discountamount"],
    ];

    for (const [t, a] of semanticPairs) {
      if (template === t && azure === a) return 0.95;
    }

    // Partial matching
    if (template.includes(azure) || azure.includes(template)) {
      return 0.8;
    }

    return 0.0;
  }

  /**
   * Normalize field name for comparison
   */
  private normalizeFieldName(fieldName: string): string {
    return fieldName.toLowerCase().replace(/[_-]/g, "");
  }

  /**
   * Check if field data is valid
   */
  private isValidFieldData(fieldData: any): boolean {
    return (
      typeof fieldData === "object" &&
      fieldData !== null &&
      "confidence" in fieldData
    );
  }

  /**
   * Validate Azure AI output structure
   */
  private validateAzureOutput(output: any): boolean {
    return (
      typeof output === "object" &&
      output !== null &&
      output.result &&
      Array.isArray(output.result.contents) &&
      output.result.contents.length > 0 &&
      output.result.contents[0].fields &&
      typeof output.result.contents[0].fields === "object"
    );
  }
}
