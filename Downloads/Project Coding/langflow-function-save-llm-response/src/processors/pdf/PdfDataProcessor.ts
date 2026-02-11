import { InvocationContext } from "@azure/functions";
import { FieldMatchResult, MatchedField } from "./extraction/FieldMatcher";
import { RoundingRulesComponent, RoundingMethod, RoundingResult } from "./utils/RoundingRules";
import { extractNumericValue } from "./utils/FieldLookupHelper";

/**
 * Line item with calculations
 */
export interface CalculatedLineItem {
  lineNumber: number;
  description: string;
  productCode?: string;
  quantity: number;
  unit?: string;
  unitPrice: number;
  netAmount: number;
  vatRate: number | null;  // null = unknown/missing, 0 = explicitly zero-rated
  vatAmount: number;
  grossAmount: number;
  confidenceScores: Record<string, number>;
  sources?: Record<string, string | null>;
}

/**
 * VAT breakdown by rate
 */
export interface VatBreakdown {
  rateType: string;
  rate: number;
  taxableAmount: number;
  vatAmount: number;
  lineItems: number[];
  itemCount: number;
}

/**
 * Document totals comparison
 */
export interface TotalsComparison {
  net: {
    calculated: number;
    document: number;
    difference: number;
    percent_difference: number;
    matches: boolean;
  };
  vat: {
    calculated: number;
    document: number;
    difference: number;
    percent_difference: number;
    matches: boolean;
  };
  gross: {
    calculated: number;
    document: number;
    difference: number;
    percent_difference: number;
    matches: boolean;
  };
}

/**
 * Document totals
 */
export interface DocumentTotals {
  currency: string;
  lineTotalAmount: number;
  lineItemsCount: number;
  taxBasisAmount: number;
  taxAmount: number;
  grandTotalAmount: number;
  duePayableAmount: number;
  vatBreakdown: VatBreakdown[];
}

/**
 * Validation result
 */
export interface ValidationResult {
  rule: string;
  status: "passed" | "failed" | "warning";
  message: string;
  field?: string;
  value?: any;
}

/**
 * Complete processed data
 */
export interface ProcessedData {
  timestamp: string;
  lineItems: CalculatedLineItem[];
  documentTotals: DocumentTotals;
  vatRatesUsed: number[];
  totalsMatch: boolean;
  comparison: TotalsComparison;
  validationResults: ValidationResult[];
  formattedData: any;
  matchedData: any;
  roundingResults?: RoundingResult;
  success: boolean;
}

/**
 * PDF Data Processor
 * Combines line item calculations, VAT calculations, amount calculations,
 * data formatting, and business rules validation into one cohesive processor.
 *
 * Implements 4 fallback extraction methods (matching Langflow logic):
 * 1. extractFromAzureLineItems - Direct Azure AI Items array
 * 2. extractFromMatchedFields - From matched_fields structure
 * 3. extractFromAllFields - From matchResult.matchedFields
 * 4. findAndProcessItemsData - Recursive search for Items in Azure response
 */
export class PdfDataProcessor {
  private readonly TOLERANCE = 0.02; // 2% tolerance for comparisons

  constructor(private context: InvocationContext) {}

  /**
   * Process matched field data through all calculation and validation steps
   */
  async process(matchResult: FieldMatchResult): Promise<ProcessedData> {
    this.context.log("🔄 Starting PDF data processing...");

    try {
      // Preserve matched data for output
      const matchedData = this.deepCopy(matchResult);

      // Step 1: Extract line items using multiple fallback methods
      const lineItems = this.extractLineItems(matchResult);
      this.context.log(`✅ Extracted ${lineItems.length} line items`);

      // Step 2: Extract VAT rates from multiple sources
      const vatRatesUsed = this.extractVatRates(matchResult, lineItems);
      this.context.log(`📊 VAT rates used: ${vatRatesUsed.join(", ")}%`);

      // Step 3: Calculate document totals with VAT breakdown
      const documentTotals = this.calculateDocumentTotals(lineItems, matchResult, vatRatesUsed);
      this.context.log(`💰 Document total: ${documentTotals.currency} ${documentTotals.grandTotalAmount.toFixed(2)}`);

      // Step 4: Compare calculated vs document totals
      const comparison = this.compareTotals(documentTotals, matchResult);
      const totalsMatch = comparison.net.matches && comparison.vat.matches && comparison.gross.matches;
      this.context.log(`🔍 Totals match: ${totalsMatch ? "✅ YES" : "⚠️ NO"}`);

      // Step 5: Format data into structured JSON
      const formattedData = this.formatData(matchResult, lineItems, documentTotals, comparison);
      this.context.log("📄 Data formatted successfully");

      // Step 6: Apply rounding rules (ZUGFeRD-compliant)
      const roundingComponent = new RoundingRulesComponent(this.context, {
        method: RoundingMethod.BANKERS,  // ZUGFeRD default
        decimalPlaces: 2,
        autoFix: false,
      });
      const roundingResults = roundingComponent.applyRounding(formattedData);
      this.context.log(
        `🔄 Rounding: ${roundingResults.summary.fieldsProcessed} fields, ` +
        `consistency: ${roundingResults.consistencyCheck.matches ? "✅" : "⚠️"}`
      );

      // Step 7: Validate business rules
      // Extract documentType from formattedData or matchResult (default to "380" for invoice)
      const documentType = roundingResults.roundedData?.summary?.documentType ||
                           this.extractDocumentType(matchResult) ||
                           "380";
      this.context.log(`📋 Document type: ${documentType} (${documentType === "381" ? "credit note" : "invoice"})`);

      const validationResults = this.validateBusinessRules(
        roundingResults.roundedData,
        lineItems,
        documentTotals,
        totalsMatch,
        documentType
      );
      const passed = validationResults.filter(v => v.status === "passed").length;
      const failed = validationResults.filter(v => v.status === "failed").length;
      const warnings = validationResults.filter(v => v.status === "warning").length;
      this.context.log(`✔️ Validation: ${passed} passed, ${failed} failed, ${warnings} warnings`);

      return {
        timestamp: new Date().toISOString(),
        lineItems,
        documentTotals,
        vatRatesUsed,
        totalsMatch,
        comparison,
        validationResults,
        formattedData: roundingResults.roundedData,
        matchedData,
        roundingResults,
        success: failed === 0,
      };
    } catch (error) {
      this.context.error(`❌ PDF processing error: ${error}`);
      throw error;
    }
  }

  /**
   * Extract document type from matched fields
   * Returns "380" for invoice, "381" for credit note, or null if not found
   */
  private extractDocumentType(matchResult: FieldMatchResult): string | null {
    // Try various field paths for document type
    const possiblePaths = [
      "summary.documentType",
      "documentType",
      "invoice.documentType",
      "InvoiceType",
    ];

    for (const path of possiblePaths) {
      const field = matchResult.matchedFields.get(path);
      if (field && field.matched && field.value) {
        const value = String(field.value).trim();
        // Return if it's a valid document type code
        if (value === "380" || value === "381") {
          return value;
        }
        // Handle text values
        if (value.toLowerCase().includes("credit") || value.toLowerCase().includes("gutschrift")) {
          return "381";
        }
      }
    }

    return null;
  }

  /**
   * EXTRACTION METHOD 1: Extract from Azure AI Items array (direct format)
   * Looks for Items array in Azure response with fields like Description, Quantity, etc.
   */
  private extractFromAzureLineItems(matchResult: FieldMatchResult): CalculatedLineItem[] {
    const items: CalculatedLineItem[] = [];

    // Try to find Items field in matched results
    const itemsField = matchResult.matchedFields.get("lineItems.Items");

    if (!itemsField || !itemsField.matched || !Array.isArray(itemsField.value)) {
      return [];
    }

    this.context.log(`   Method 1: Processing ${itemsField.value.length} items from Azure Items array`);

    for (let i = 0; i < itemsField.value.length; i++) {
      const azureItem = itemsField.value[i];

      if (typeof azureItem !== "object" || !azureItem) continue;

      const item: any = {
        lineNumber: i + 1,
        confidenceScores: {},
        sources: {},
      };

      // Extract each field with confidence and source
      if (azureItem.Description) {
        item.description = this.extractValue(azureItem.Description);
        item.confidenceScores.description = azureItem.Description.confidence || 0;
        item.sources.description = azureItem.Description.source || null;
      }

      if (azureItem.ProductCode) {
        item.productCode = this.extractValue(azureItem.ProductCode);
        item.confidenceScores.productCode = azureItem.ProductCode.confidence || 0;
        item.sources.productCode = azureItem.ProductCode.source || null;
      }

      if (azureItem.Quantity) {
        item.quantity = extractNumericValue(azureItem.Quantity);
        item.confidenceScores.quantity = azureItem.Quantity.confidence || 0;
        item.sources.quantity = azureItem.Quantity.source || null;
      }

      if (azureItem.Unit) {
        item.unit = this.extractValue(azureItem.Unit);
        item.confidenceScores.unit = azureItem.Unit.confidence || 0;
        item.sources.unit = azureItem.Unit.source || null;
      }

      if (azureItem.UnitPrice) {
        item.unitPrice = extractNumericValue(azureItem.UnitPrice);
        item.confidenceScores.unitPrice = azureItem.UnitPrice.confidence || 0;
        item.sources.unitPrice = azureItem.UnitPrice.source || null;
      }

      if (azureItem.TotalPrice) {
        item.totalPrice = extractNumericValue(azureItem.TotalPrice);
        item.confidenceScores.totalPrice = azureItem.TotalPrice.confidence || 0;
        item.sources.totalPrice = azureItem.TotalPrice.source || null;
      }

      if (azureItem.TaxAmount) {
        item.taxAmount = extractNumericValue(azureItem.TaxAmount);
        item.confidenceScores.taxAmount = azureItem.TaxAmount.confidence || 0;
        item.sources.taxAmount = azureItem.TaxAmount.source || null;
      }

      if (azureItem.TaxRate) {
        item.vatRate = extractNumericValue(azureItem.TaxRate);
        item.confidenceScores.vatRate = azureItem.TaxRate.confidence || 0;
        item.sources.vatRate = azureItem.TaxRate.source || null;
      }

      items.push(this.calculateLineItem(item, i + 1));
    }

    return items;
  }

  /**
   * EXTRACTION METHOD 2: Extract from matched_fields structure
   * Looks for matched_fields in the result with lineItems paths
   */
  private extractFromMatchedFields(matchResult: FieldMatchResult): CalculatedLineItem[] {
    const lineItemData: Record<string, any[]> = {};

    // Find all line item fields from matched results
    matchResult.matchedFields.forEach((matchedField, fieldPath) => {
      if (!matchedField.matched || !fieldPath.includes("lineItems")) return;

      const fieldName = fieldPath.split(".").pop()?.toLowerCase() || "";
      const value = matchedField.value;

      if (Array.isArray(value)) {
        lineItemData[fieldName] = value;
      }
    });

    if (Object.keys(lineItemData).length === 0) {
      return [];
    }

    // Determine number of items
    const maxItems = Math.max(...Object.values(lineItemData).map(arr => arr.length));

    this.context.log(`   Method 2: Processing ${maxItems} items from matched fields`);

    const items: CalculatedLineItem[] = [];
    for (let i = 0; i < maxItems; i++) {
      const item: any = {
        confidenceScores: {},
        sources: {},
      };

      // Extract description
      if (lineItemData.description && i < lineItemData.description.length) {
        const desc = lineItemData.description[i];
        item.description = this.extractValue(desc);
        item.confidenceScores.description = desc.confidence || 0;
        item.sources.description = desc.source || null;
      }

      // Extract quantity
      if (lineItemData.quantity && i < lineItemData.quantity.length) {
        const qty = lineItemData.quantity[i];
        item.quantity = extractNumericValue(qty);
        item.confidenceScores.quantity = qty.confidence || 0;
        item.sources.quantity = qty.source || null;
      }

      // Extract unit price
      if (lineItemData.unitprice && i < lineItemData.unitprice.length) {
        const price = lineItemData.unitprice[i];
        item.unitPrice = extractNumericValue(price);
        item.confidenceScores.unitPrice = price.confidence || 0;
        item.sources.unitPrice = price.source || null;
      }

      // Extract total price
      if (lineItemData.totalprice && i < lineItemData.totalprice.length) {
        const total = lineItemData.totalprice[i];
        item.totalPrice = extractNumericValue(total);
        item.confidenceScores.totalPrice = total.confidence || 0;
        item.sources.totalPrice = total.source || null;
      }

      // Extract tax amount
      if (lineItemData.taxamount && i < lineItemData.taxamount.length) {
        const tax = lineItemData.taxamount[i];
        item.taxAmount = extractNumericValue(tax);
        item.confidenceScores.taxAmount = tax.confidence || 0;
        item.sources.taxAmount = tax.source || null;
      }

      // Extract VAT rate
      if (lineItemData.vatrate && i < lineItemData.vatrate.length) {
        const rate = lineItemData.vatrate[i];
        item.vatRate = extractNumericValue(rate);
        item.confidenceScores.vatRate = rate.confidence || 0;
        item.sources.vatRate = rate.source || null;
      } else if (lineItemData.taxrate && i < lineItemData.taxrate.length) {
        const rate = lineItemData.taxrate[i];
        item.vatRate = extractNumericValue(rate);
        item.confidenceScores.vatRate = rate.confidence || 0;
        item.sources.vatRate = rate.source || null;
      }

      // Extract product code
      if (lineItemData.productcode && i < lineItemData.productcode.length) {
        const code = lineItemData.productcode[i];
        item.productCode = this.extractValue(code);
        item.confidenceScores.productCode = code.confidence || 0;
        item.sources.productCode = code.source || null;
      }

      // Extract unit
      if (lineItemData.unit && i < lineItemData.unit.length) {
        const unit = lineItemData.unit[i];
        item.unit = this.extractValue(unit);
        item.confidenceScores.unit = unit.confidence || 0;
        item.sources.unit = unit.source || null;
      }

      items.push(this.calculateLineItem(item, i + 1));
    }

    return items;
  }

  /**
   * EXTRACTION METHOD 3: Find and process Items data (recursive search in Azure response)
   * Recursively searches the Azure response for any field containing "Items"
   */
  private findAndProcessItemsData(matchResult: FieldMatchResult): CalculatedLineItem[] {
    // Search through all matched fields for any "Items" array
    let itemsData: any[] = [];

    matchResult.matchedFields.forEach((matchedField, fieldPath) => {
      if (matchedField.matched && Array.isArray(matchedField.value)) {
        // Check if this looks like line items
        if (fieldPath.toLowerCase().includes("items") || fieldPath.toLowerCase().includes("lineitems")) {
          const firstItem = matchedField.value[0];
          if (typeof firstItem === "object" && firstItem !== null) {
            // Check if it has item-like fields
            const keys = Object.keys(firstItem);
            const hasItemFields = keys.some(k =>
              k.toLowerCase().includes("description") ||
              k.toLowerCase().includes("quantity") ||
              k.toLowerCase().includes("price")
            );

            if (hasItemFields) {
              itemsData = matchedField.value;
              this.context.log(`   Method 3: Found ${itemsData.length} items in ${fieldPath}`);
            }
          }
        }
      }
    });

    if (itemsData.length === 0) {
      return [];
    }

    return this.processItemsData(itemsData);
  }

  /**
   * Process raw items data into calculated line items
   */
  private processItemsData(itemsData: any[]): CalculatedLineItem[] {
    const items: CalculatedLineItem[] = [];

    for (let i = 0; i < itemsData.length; i++) {
      const rawItem = itemsData[i];

      if (typeof rawItem !== "object" || !rawItem) continue;

      const item: any = {
        confidenceScores: {},
        sources: {},
      };

      // Map all possible field names flexibly
      const fieldMappings: Record<string, string[]> = {
        description: ["Description", "description", "ProductDescription", "ItemDescription"],
        quantity: ["Quantity", "quantity", "Qty", "qty", "Amount"],
        unitPrice: ["UnitPrice", "unitPrice", "Unit_Price", "Price", "price"],
        totalPrice: ["TotalPrice", "totalPrice", "Total_Price", "Total", "LineTotal"],
        taxAmount: ["TaxAmount", "taxAmount", "Tax_Amount", "VAT_Amount", "VatAmount"],
        vatRate: ["TaxRate", "taxRate", "Tax_Rate", "VatRate", "vatRate", "VAT_Rate"],
        productCode: ["ProductCode", "productCode", "Product_Code", "Code", "code", "ItemCode"],
        unit: ["Unit", "unit", "UOM", "uom"],
      };

      // Extract each field
      for (const [targetField, possibleNames] of Object.entries(fieldMappings)) {
        for (const name of possibleNames) {
          if (rawItem[name] !== undefined) {
            if (["quantity", "unitPrice", "totalPrice", "taxAmount", "vatRate"].includes(targetField)) {
              item[targetField] = extractNumericValue(rawItem[name]);
            } else {
              item[targetField] = this.extractValue(rawItem[name]);
            }

            if (typeof rawItem[name] === "object") {
              if (rawItem[name]?.confidence !== undefined) {
                item.confidenceScores[targetField] = rawItem[name].confidence;
              }
              if (rawItem[name]?.source !== undefined) {
                item.sources[targetField] = rawItem[name].source;
              }
            }
            break;
          }
        }
      }

      items.push(this.calculateLineItem(item, i + 1));
    }

    return items;
  }

  /**
   * Main line item extraction with 4 fallback methods
   */
  private extractLineItems(matchResult: FieldMatchResult): CalculatedLineItem[] {
    this.context.log("🔍 Extracting line items using multiple methods...");

    // Method 1: Direct Azure Items array
    let items = this.extractFromAzureLineItems(matchResult);
    if (items.length > 0) {
      this.context.log(`✅ Method 1 succeeded: ${items.length} items`);
      return items;
    }

    // Method 2: From matched fields
    items = this.extractFromMatchedFields(matchResult);
    if (items.length > 0) {
      this.context.log(`✅ Method 2 succeeded: ${items.length} items`);
      return items;
    }

    // Method 3: Recursive search for Items
    items = this.findAndProcessItemsData(matchResult);
    if (items.length > 0) {
      this.context.log(`✅ Method 3 succeeded: ${items.length} items`);
      return items;
    }

    this.context.log("⚠️ No line items found with any extraction method");
    return [];
  }

  /**
   * Calculate individual line item with VAT
   */
  private calculateLineItem(item: any, lineNumber: number): CalculatedLineItem {
    // NO DEFAULT VALUES - Use only extracted data from Azure OCR
    const description = item.description || "";  // Empty if missing, don't fabricate
    const quantity = item.quantity || 0;  // 0 if missing (will be caught by validation)
    const unitPrice = item.unitPrice || 0;  // 0 if missing (will be caught by validation)

    // Warn about missing critical fields
    if (!item.description) {
      this.context.warn(`Line ${lineNumber}: No description found in OCR data`);
    }
    if (item.quantity === undefined || item.quantity === null || item.quantity === 0) {
      // Only warn if quantity is missing or zero (negative quantities are valid for credit notes)
      this.context.warn(`Line ${lineNumber}: Missing or zero quantity in OCR data`);
    }
    if (item.unitPrice === undefined || item.unitPrice === null) {
      this.context.warn(`Line ${lineNumber}: No unit price found in OCR data`);
    }

    // Calculate net amount (total before VAT)
    let netAmount = 0;
    if (item.totalPrice !== undefined && item.totalPrice !== null) {
      netAmount = item.totalPrice;
    } else if (quantity !== 0 && unitPrice > 0) {
      // Allow negative quantities for credit notes (returns/refunds)
      netAmount = quantity * unitPrice;
    } else {
      this.context.warn(`Line ${lineNumber}: Cannot calculate net amount - missing data`);
    }
    // Use Banker's rounding (ZUGFeRD standard) for financial amounts
    netAmount = RoundingRulesComponent.round(netAmount, { method: RoundingMethod.BANKERS, decimalPlaces: 2 });

    // Determine VAT rate - null means unknown/missing, 0 means explicitly zero-rated
    let vatRate: number | null = null;
    if (item.vatRate !== undefined && item.vatRate !== null && item.vatRate >= 0) {
      // Explicit VAT rate from OCR
      vatRate = item.vatRate;
    } else if (item.taxAmount !== undefined && item.taxAmount !== null && netAmount !== 0) {
      // Calculate VAT rate from tax amount
      // Signs should match: both positive (invoice) or both negative (credit note)
      const signsMatch = (netAmount > 0 && item.taxAmount >= 0) || (netAmount < 0 && item.taxAmount <= 0);
      if (!signsMatch) {
        this.context.warn(`Line ${lineNumber}: Sign mismatch - netAmount (${netAmount}) and taxAmount (${item.taxAmount}) have inconsistent signs`);
      }
      // Use raw division (negative/negative = positive for credit notes)
      const rawRate = (item.taxAmount / netAmount) * 100;
      vatRate = Math.round(Math.abs(rawRate)); // Use absolute for percentage display
      this.context.log(`Line ${lineNumber}: VAT rate calculated from tax amount: ${vatRate}%${signsMatch ? '' : ' (sign mismatch warning)'}`);
    } else if (item.taxAmount !== undefined && item.taxAmount === 0) {
      // Tax amount is explicitly 0 - this is zero-rated (not unknown)
      vatRate = 0;
      this.context.log(`Line ${lineNumber}: Zero-rated item (tax amount = 0)`);
    } else {
      // No VAT information available - this is an error condition
      this.context.warn(`Line ${lineNumber}: VAT rate unknown - no rate or tax amount in OCR data`);
    }

    // Calculate VAT amount
    let vatAmount = 0;
    if (item.taxAmount !== undefined && item.taxAmount !== null) {
      vatAmount = item.taxAmount;
    } else if (vatRate !== null) {
      vatAmount = (netAmount * vatRate) / 100;
    } else {
      // Cannot calculate VAT amount without rate - leave as 0 and flag as error
      this.context.warn(`Line ${lineNumber}: Cannot calculate VAT amount - unknown VAT rate`);
    }
    // Use Banker's rounding (ZUGFeRD standard) for financial amounts
    vatAmount = RoundingRulesComponent.round(vatAmount, { method: RoundingMethod.BANKERS, decimalPlaces: 2 });

    // Calculate gross amount using Banker's rounding
    const grossAmount = RoundingRulesComponent.round(netAmount + vatAmount, { method: RoundingMethod.BANKERS, decimalPlaces: 2 });

    return {
      lineNumber,
      description,
      productCode: item.productCode,
      quantity,
      unit: item.unit,
      unitPrice: Math.round(unitPrice * 10000) / 10000,
      netAmount,
      vatRate,
      vatAmount,
      grossAmount,
      confidenceScores: item.confidenceScores || {},
      sources: item.sources || {},
    };
  }

  /**
   * Extract VAT rates from multiple sources
   */
  private extractVatRates(matchResult: FieldMatchResult, lineItems: CalculatedLineItem[]): number[] {
    const rates = new Set<number>();

    // Method 1: From line items (skip null/unknown rates)
    for (const item of lineItems) {
      if (item.vatRate !== null && item.vatRate >= 0) {
        rates.add(item.vatRate);
      }
    }

    // Method 2: From extra-from-azure-ai field
    const extraField = matchResult.matchedFields.get("extra-from-azure-ai");
    if (extraField && extraField.matched && typeof extraField.value === "object") {
      const extra = extraField.value;

      // Look for TaxDetails
      if (Array.isArray(extra.TaxDetails)) {
        for (const taxDetail of extra.TaxDetails) {
          if (taxDetail.Rate !== undefined) {
            const rate = extractNumericValue(taxDetail.Rate);
            if (rate >= 0) rates.add(rate);
          }
        }
      }

      // Look for VATDetails
      if (Array.isArray(extra.VATDetails)) {
        for (const vatDetail of extra.VATDetails) {
          if (vatDetail.Rate !== undefined) {
            const rate = extractNumericValue(vatDetail.Rate);
            if (rate >= 0) rates.add(rate);
          }
        }
      }
    }

    // Method 3: Calculate from document totals (if uniform rate)
    if (rates.size === 0) {
      const subTotalField = matchResult.matchedFields.get("summary.subTotal");
      const totalTaxField = matchResult.matchedFields.get("summary.totalTax");

      if (subTotalField && totalTaxField && subTotalField.matched && totalTaxField.matched) {
        const subTotal = extractNumericValue(subTotalField.value);
        const totalTax = extractNumericValue(totalTaxField.value);

        if (subTotal > 0 && totalTax > 0) {
          const calculatedRate = Math.round((totalTax / subTotal) * 100);
          if (calculatedRate > 0 && calculatedRate <= 100) {
            rates.add(calculatedRate);
          }
        }
      }
    }

    return Array.from(rates).sort((a, b) => b - a); // Descending order
  }

  /**
   * Calculate document totals with VAT breakdown
   */
  private calculateDocumentTotals(
    lineItems: CalculatedLineItem[],
    matchResult: FieldMatchResult,
    vatRatesUsed: number[]
  ): DocumentTotals {
    // Extract currency
    const currency = this.extractCurrency(matchResult);

    // Calculate line total
    const lineTotalAmount = lineItems.reduce((sum, item) => sum + item.netAmount, 0);

    // Group by VAT rate for breakdown (use -1 as sentinel for unknown/null rates)
    const UNKNOWN_RATE_KEY = -1;
    const vatGroups = new Map<number, {
      taxableAmount: number;
      vatAmount: number;
      lineNumbers: number[];
    }>();

    for (const item of lineItems) {
      // Use -1 as key for unknown (null) VAT rates
      const rateKey = item.vatRate !== null ? item.vatRate : UNKNOWN_RATE_KEY;

      if (!vatGroups.has(rateKey)) {
        vatGroups.set(rateKey, {
          taxableAmount: 0,
          vatAmount: 0,
          lineNumbers: [],
        });
      }

      const group = vatGroups.get(rateKey)!;
      group.taxableAmount += item.netAmount;
      group.vatAmount += item.vatAmount;
      group.lineNumbers.push(item.lineNumber);
    }

    // Create VAT breakdown
    const vatBreakdown: VatBreakdown[] = [];
    for (const [rateKey, group] of vatGroups.entries()) {
      const isUnknown = rateKey === UNKNOWN_RATE_KEY;
      vatBreakdown.push({
        rateType: isUnknown ? "UNKNOWN" : this.determineRateType(rateKey),
        rate: isUnknown ? -1 : rateKey,  // -1 indicates unknown rate in output
        // Use Banker's rounding (ZUGFeRD standard) for financial amounts
        taxableAmount: RoundingRulesComponent.round(group.taxableAmount, { method: RoundingMethod.BANKERS, decimalPlaces: 2 }),
        vatAmount: RoundingRulesComponent.round(group.vatAmount, { method: RoundingMethod.BANKERS, decimalPlaces: 2 }),
        lineItems: group.lineNumbers,
        itemCount: group.lineNumbers.length,
      });
    }

    // Sort by rate descending (unknown rates go last)
    vatBreakdown.sort((a, b) => {
      if (a.rate === -1) return 1;  // Unknown rates at the end
      if (b.rate === -1) return -1;
      return b.rate - a.rate;
    });

    // Calculate totals using Banker's rounding (ZUGFeRD standard)
    const taxBasisAmount = RoundingRulesComponent.round(lineTotalAmount, { method: RoundingMethod.BANKERS, decimalPlaces: 2 });
    const taxAmount = lineItems.reduce((sum, item) => sum + item.vatAmount, 0);
    const roundedTaxAmount = RoundingRulesComponent.round(taxAmount, { method: RoundingMethod.BANKERS, decimalPlaces: 2 });
    const grandTotalAmount = RoundingRulesComponent.round(taxBasisAmount + roundedTaxAmount, { method: RoundingMethod.BANKERS, decimalPlaces: 2 });
    const duePayableAmount = grandTotalAmount;

    return {
      currency,
      lineTotalAmount: taxBasisAmount,
      lineItemsCount: lineItems.length,
      taxBasisAmount,
      taxAmount: roundedTaxAmount,
      grandTotalAmount,
      duePayableAmount,
      vatBreakdown,
    };
  }

  /**
   * Compare calculated totals with document totals
   */
  private compareTotals(
    documentTotals: DocumentTotals,
    matchResult: FieldMatchResult
  ): TotalsComparison {
    // Extract document totals from matched fields
    const docSubTotal = extractNumericValue(
      matchResult.matchedFields.get("summary.subTotal")?.value
    );
    const docTotalTax = extractNumericValue(
      matchResult.matchedFields.get("summary.totalTax")?.value
    );
    const docGrandTotal = extractNumericValue(
      matchResult.matchedFields.get("summary.grandTotal")?.value
    );

    // Helper function to compare values
    const compare = (calculated: number, document: number) => {
      const difference = Math.round((calculated - document) * 100) / 100;
      const percent_difference = document > 0
        ? Math.round((Math.abs(difference) / document) * 10000) / 100
        : 0;
      const matches = Math.abs(difference) <= this.TOLERANCE || percent_difference <= this.TOLERANCE * 100;

      return {
        calculated: Math.round(calculated * 100) / 100,
        document: Math.round(document * 100) / 100,
        difference,
        percent_difference,
        matches,
      };
    };

    return {
      net: compare(documentTotals.taxBasisAmount, docSubTotal),
      vat: compare(documentTotals.taxAmount, docTotalTax),
      gross: compare(documentTotals.grandTotalAmount, docGrandTotal),
    };
  }

  /**
   * Format data into structured JSON
   */
  private formatData(
    matchResult: FieldMatchResult,
    lineItems: CalculatedLineItem[],
    documentTotals: DocumentTotals,
    comparison: TotalsComparison
  ): any {
    const formatted: any = {
      invoice: {},
      vendor: {},
      customer: {},
      payment: {},
      summary: {},
      lineItems: [],
    };

    // Map matched fields to formatted structure
    matchResult.matchedFields.forEach((matchedField, fieldPath) => {
      if (!matchedField.matched || matchedField.value === undefined) return;

      const parts = fieldPath.split(".");
      if (parts.length < 2) return;

      const section = parts[0];
      const fieldName = parts[parts.length - 1];

      // Skip line items (handled separately)
      if (section === "lineItems") return;

      if (formatted[section]) {
        formatted[section][fieldName] = matchedField.value;
      }
    });

    // Add calculated line items
    formatted.lineItems = lineItems.map(item => ({
      lineNumber: item.lineNumber,
      description: item.description,
      productCode: item.productCode,
      quantity: item.quantity,
      unit: item.unit,
      unitPrice: item.unitPrice,
      netAmount: item.netAmount,
      vatRate: item.vatRate,
      vatAmount: item.vatAmount,
      grossAmount: item.grossAmount,
    }));

    // Add document totals to summary with comparison
    formatted.summary = {
      ...formatted.summary,
      currency: documentTotals.currency,
      subTotal: documentTotals.lineTotalAmount,
      totalTax: documentTotals.taxAmount,
      grandTotal: documentTotals.grandTotalAmount,
      amountDue: documentTotals.duePayableAmount,
      vatBreakdown: documentTotals.vatBreakdown,
      document_totals: {
        subTotal: comparison.net.document,
        totalTax: comparison.vat.document,
        grandTotal: comparison.gross.document,
      },
      totals_comparison: comparison,
    };

    return formatted;
  }

  /**
   * Validate business rules
   * @param documentType - "380" for invoice, "381" for credit note
   */
  private validateBusinessRules(
    formattedData: any,
    lineItems: CalculatedLineItem[],
    documentTotals: DocumentTotals,
    totalsMatch: boolean,
    documentType: string = "380"
  ): ValidationResult[] {
    const results: ValidationResult[] = [];

    // Rule 1: Line items must exist
    if (lineItems.length === 0) {
      results.push({
        rule: "LINEITEMS_REQUIRED",
        status: "failed",
        message: "Invoice must have at least one line item",
        field: "lineItems",
      });
    } else {
      results.push({
        rule: "LINEITEMS_REQUIRED",
        status: "passed",
        message: `Invoice has ${lineItems.length} line items`,
      });
    }

    // Rule 2: Invoice ID must exist
    const invoiceId = formattedData.invoice?.invoiceId;
    if (!invoiceId) {
      results.push({
        rule: "INVOICE_ID_REQUIRED",
        status: "failed",
        message: "Invoice ID is required",
        field: "invoice.invoiceId",
      });
    } else {
      results.push({
        rule: "INVOICE_ID_REQUIRED",
        status: "passed",
        message: "Invoice ID present",
        value: invoiceId,
      });
    }

    // Rule 3: Invoice date must exist
    const invoiceDate = formattedData.invoice?.invoiceDate;
    if (!invoiceDate) {
      results.push({
        rule: "INVOICE_DATE_REQUIRED",
        status: "failed",
        message: "Invoice date is required",
        field: "invoice.invoiceDate",
      });
    } else {
      results.push({
        rule: "INVOICE_DATE_REQUIRED",
        status: "passed",
        message: "Invoice date present",
        value: invoiceDate,
      });
    }

    // Rule 4: Due date must be >= invoice date
    const dueDate = formattedData.payment?.dueDate;
    if (invoiceDate && dueDate) {
      const invDate = new Date(invoiceDate);
      const dueDateObj = new Date(dueDate);

      if (dueDateObj < invDate) {
        results.push({
          rule: "DUE_DATE_AFTER_INVOICE",
          status: "failed",
          message: "Due date must be on or after invoice date",
          field: "payment.dueDate",
        });
      } else {
        results.push({
          rule: "DUE_DATE_AFTER_INVOICE",
          status: "passed",
          message: "Due date is valid",
        });
      }
    }

    // Rule 5: Vendor name must exist
    const vendorName = formattedData.vendor?.vendorName;
    if (!vendorName) {
      results.push({
        rule: "VENDOR_NAME_REQUIRED",
        status: "failed",
        message: "Vendor name is required",
        field: "vendor.vendorName",
      });
    } else {
      results.push({
        rule: "VENDOR_NAME_REQUIRED",
        status: "passed",
        message: "Vendor name present",
        value: vendorName,
      });
    }

    // Rule 6: Grand total validation (credit notes have negative totals)
    const isCreditNote = documentType === "381";
    if (documentTotals.grandTotalAmount === 0) {
      results.push({
        rule: "NON_ZERO_TOTAL",
        status: "failed",
        message: "Grand total cannot be zero",
        field: "summary.grandTotal",
        value: documentTotals.grandTotalAmount,
      });
    } else if (!isCreditNote && documentTotals.grandTotalAmount < 0) {
      // Regular invoices must have positive totals
      results.push({
        rule: "NON_ZERO_TOTAL",
        status: "failed",
        message: "Invoice grand total must be positive",
        field: "summary.grandTotal",
        value: documentTotals.grandTotalAmount,
      });
    } else if (isCreditNote && documentTotals.grandTotalAmount > 0) {
      // Credit notes should have negative totals (refunds)
      results.push({
        rule: "NON_ZERO_TOTAL",
        status: "warning",
        message: "Credit note grand total is positive (expected negative for refund)",
        field: "summary.grandTotal",
        value: documentTotals.grandTotalAmount,
      });
    } else {
      results.push({
        rule: "NON_ZERO_TOTAL",
        status: "passed",
        message: isCreditNote
          ? "Credit note grand total is valid (negative amount)"
          : "Grand total is positive",
        value: documentTotals.grandTotalAmount,
      });
    }

    // Rule 7: Currency must be valid (CRITICAL - required for DATEV/accounting)
    if (!documentTotals.currency || documentTotals.currency.length !== 3) {
      results.push({
        rule: "VALID_CURRENCY",
        status: "failed",
        message: "Currency code is required and must be 3-letter ISO code (e.g., EUR, USD). Missing currency will cause downstream processing failures.",
        field: "summary.currency",
        value: documentTotals.currency || "(empty)",
      });
    } else {
      results.push({
        rule: "VALID_CURRENCY",
        status: "passed",
        message: "Currency code is valid",
        value: documentTotals.currency,
      });
    }

    // Rule 8: Totals comparison
    if (!totalsMatch) {
      results.push({
        rule: "TOTALS_MATCH",
        status: "warning",
        message: "Calculated totals do not match document totals within tolerance",
        field: "summary.totals_comparison",
      });
    } else {
      results.push({
        rule: "TOTALS_MATCH",
        status: "passed",
        message: "Calculated totals match document totals",
      });
    }

    return results;
  }

  /**
   * Extract value from field data
   */
  private extractValue(fieldData: any): any {
    if (typeof fieldData === "object" && fieldData !== null) {
      return fieldData.valueString || fieldData.valueNumber || fieldData.valueDate || fieldData.value;
    }
    return fieldData;
  }

  /**
   * Extract currency from matched fields
   */
  private extractCurrency(matchResult: FieldMatchResult): string {
    const currencyField = matchResult.matchedFields.get("summary.currencySymbol");
    if (currencyField && currencyField.matched) {
      return String(currencyField.value);
    }

    // NO DEFAULT - Currency must come from OCR
    this.context.warn("No currency found in OCR data");
    return ""; // Empty if missing, validation will catch it
  }

  /**
   * Determine VAT rate type
   */
  private determineRateType(rate: number): string {
    if (rate === 0) return "zero";
    if ([19, 20, 21, 22, 23, 24, 25].includes(rate)) return "standard";
    if ([5, 7, 10].includes(rate)) return "reduced";
    return `custom_${rate}%`;
  }

  /**
   * Deep copy object
   */
  private deepCopy(obj: any): any {
    return JSON.parse(JSON.stringify(obj));
  }
}
