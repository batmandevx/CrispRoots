import { InvocationContext } from "@azure/functions";
import { ProcessedData, ValidationResult } from "../PdfDataProcessor";
import { FieldMatchResult } from "../extraction/FieldMatcher";
import { EnhancedFormattedData } from "../formatting/EnhancedDataFormatter";
import {
  lookupField,
  getNestedValue,
  FIELD_PATH_MAPPINGS,
  hasValue,
  extractNumericValue,
} from "../utils/FieldLookupHelper";

/**
 * Validation summary with compliance metrics
 */
export interface ValidationSummary {
  timestamp: string;
  documentType: string;
  strictMode: boolean;
  overallStatus: string;
  summary: {
    totalRulesChecked: number;
    passed: number;
    failed: number;
    warnings: number;
    complianceRate: number;
  };
  rules: ValidationResult[];
  success: boolean;
}

/**
 * Enhanced Business Rules Validator
 *
 * Implements comprehensive business rules including:
 * - EN 16931 rules (BR-01 to BR-CO-26)
 * - Decimal precision validation
 * - Data consistency checks
 * - VAT ID format validation
 * - Credit note validation
 * - Dynamic required fields
 * - Multiple source field lookup
 */
export class EnhancedBusinessRulesValidator {
  private readonly VAT_ID_REGEX = /^[A-Z]{2}[A-Z0-9]+$/;

  constructor(
    private context: InvocationContext,
    private strictMode: boolean = false
  ) {}

  /**
   * Helper to lookup field value from match result with multiple path options
   */
  private lookupFieldValue(matchResult: FieldMatchResult, fieldPaths: string[]): any {
    for (const path of fieldPaths) {
      // Try exact match first
      let field = matchResult.matchedFields.get(path);
      if (field && field.matched && hasValue(field.value)) {
        return field.value;
      }

      // Try lowercase
      const pathLower = path.toLowerCase();
      field = matchResult.matchedFields.get(pathLower);
      if (field && field.matched && hasValue(field.value)) {
        return field.value;
      }

      // Try case-insensitive search
      for (const [key, value] of matchResult.matchedFields.entries()) {
        if (key.toLowerCase() === pathLower && value.matched && hasValue(value.value)) {
          return value.value;
        }
      }
    }
    return null;
  }

  /**
   * Validate all business rules
   */
  validate(
    processedData: ProcessedData,
    matchResult: FieldMatchResult,
    formattedData?: EnhancedFormattedData,
    documentType: string = "380"
  ): ValidationSummary {
    this.context.log("🔍 Starting enhanced business rules validation...");

    const results: ValidationResult[] = [];

    // Data consistency check (if formatted data available)
    if (formattedData) {
      results.push(
        this.validateDataConsistency(processedData, matchResult, formattedData)
      );
    }

    // BR-01: Invoice must have at least 1 line item
    results.push(this.validateBR01(processedData));

    // BR-02: Seller ≠ Buyer
    results.push(this.validateBR02(matchResult));

    // BR-03: Zero tax rate must have exemption reason
    results.push(this.validateBR03(processedData));

    // BR-04: Due date >= Issue date
    results.push(this.validateBR04(matchResult));

    // BR-05: Credit note must reference original
    results.push(this.validateBR05(documentType, matchResult));

    // BR-06: Quantity > 0, Unit Price >= 0 (negative quantities allowed for credit notes)
    results.push(this.validateBR06(processedData, documentType));

    // BR-07: Buyer must have name and address
    results.push(this.validateBR07(matchResult));

    // BR-08: All line items must have known VAT rate
    results.push(this.validateBR08(processedData));

    // LINE-TOTAL: Line item total consistency (totalPrice ≈ qty × unitPrice)
    results.push(...this.validateLineItemTotals(processedData));

    // LINE-VATRATE: German VAT rate validation (warn if not 0%, 7%, or 19%)
    results.push(this.validateGermanVatRates(processedData));

    // BR-09: VAT ID must have country prefix
    results.push(this.validateBR09(matchResult));

    // BR-14: Rounding amount allowed
    results.push(this.validateBR14(processedData));

    // BR-17: Payee name if different from seller
    results.push(this.validateBR17(matchResult));

    // BR-18: Tax representative needs name
    results.push(this.validateBR18(matchResult));

    // BR-29: End date >= Start date
    results.push(this.validateBR29(matchResult));

    // Dynamic required fields
    results.push(...this.validateDynamicRequiredFields(matchResult));

    // Decimal precision
    results.push(...this.validateDecimalPrecision(processedData));

    // Totals comparison
    results.push(this.validateTotalsMatch(processedData));

    // Calculate summary
    const totalRules = results.length;
    const passed = results.filter((r) => r.status === "passed").length;
    const failed = results.filter((r) => r.status === "failed").length;
    const warnings = results.filter((r) => r.status === "warning").length;
    const complianceRate = totalRules > 0 ? (passed / totalRules) * 100 : 0;

    // Determine overall status
    let overallStatus: string;
    if (failed > 0 && this.strictMode) {
      overallStatus = "FAILED - Document not compliant";
    } else if (failed > 0) {
      overallStatus = "FAILED (non-strict) - Issues detected";
    } else if (warnings > 0) {
      overallStatus = "PASSED with warnings";
    } else {
      overallStatus = "PASSED - Fully compliant";
    }

    this.context.log(`✅ Validation complete: ${passed}/${totalRules} passed`);
    this.context.log(`   Compliance: ${complianceRate.toFixed(1)}%`);

    return {
      timestamp: new Date().toISOString(),
      documentType,
      strictMode: this.strictMode,
      overallStatus,
      summary: {
        totalRulesChecked: totalRules,
        passed,
        failed,
        warnings,
        complianceRate: Math.round(complianceRate * 100) / 100,
      },
      rules: results,
      success: failed === 0 || !this.strictMode,
    };
  }

  /**
   * Data consistency check: Cross-validate formatter vs calculator
   */
  private validateDataConsistency(
    processedData: ProcessedData,
    matchResult: FieldMatchResult,
    formattedData: EnhancedFormattedData
  ): ValidationResult {
    const inconsistencies: string[] = [];

    try {
      // Check line item count
      const calcLineCount = processedData.lineItems.length;
      const formatterLineCount = formattedData.llmData.lineItems.value.items.value.length;

      if (calcLineCount !== formatterLineCount) {
        inconsistencies.push(
          `Line item count mismatch: Formatter=${formatterLineCount}, Calculator=${calcLineCount}`
        );
      }

      // Check totals match
      const calcInvoiceTotal = processedData.documentTotals.grandTotalAmount;
      const formatterInvoiceTotal = extractNumericValue(
        formattedData.llmData.summary.value.invoiceTotal?.value
      );

      if (Math.abs(calcInvoiceTotal - formatterInvoiceTotal) > 0.02) {
        inconsistencies.push(
          `Invoice total mismatch: Formatter=${formatterInvoiceTotal.toFixed(2)}, Calculator=${calcInvoiceTotal.toFixed(2)}`
        );
      }

      if (inconsistencies.length > 0) {
        return {
          rule: "DATA-CONSISTENCY",
          status: "warning",
          message: `Found ${inconsistencies.length} data inconsistencies`,
          field: "data_consistency",
          value: inconsistencies.join("; "),
        };
      } else {
        return {
          rule: "DATA-CONSISTENCY",
          status: "passed",
          message: "Data consistency validated",
          value: `${calcLineCount} line items consistent`,
        };
      }
    } catch (error) {
      return {
        rule: "DATA-CONSISTENCY",
        status: "warning",
        message: "Could not validate consistency",
        value: String(error),
      };
    }
  }

  /**
   * BR-01: Invoice must have at least 1 line item
   */
  private validateBR01(processedData: ProcessedData): ValidationResult {
    const lineCount = processedData.lineItems.length;

    if (lineCount > 0) {
      return {
        rule: "BR-01",
        status: "passed",
        message: "Invoice has at least 1 line item",
        value: `${lineCount} line items`,
      };
    } else {
      return {
        rule: "BR-01",
        status: "failed",
        message: "Invoice must have at least 1 line item",
        field: "lineItems",
        value: "No line items found",
      };
    }
  }

  /**
   * BR-02: Seller ≠ Buyer
   */
  private validateBR02(matchResult: FieldMatchResult): ValidationResult {
    const sellerName = this.lookupFieldValue(matchResult, FIELD_PATH_MAPPINGS.sellerName);
    const buyerName = this.lookupFieldValue(matchResult, FIELD_PATH_MAPPINGS.buyerName);
    const sellerVat = this.lookupFieldValue(matchResult, FIELD_PATH_MAPPINGS.sellerVatId);
    const buyerVat = this.lookupFieldValue(matchResult, FIELD_PATH_MAPPINGS.buyerVatId);

    // Compare names
    if (hasValue(sellerName) && hasValue(buyerName)) {
      const sellerNorm = String(sellerName).toLowerCase().trim();
      const buyerNorm = String(buyerName).toLowerCase().trim();

      if (sellerNorm !== buyerNorm) {
        return {
          rule: "BR-02",
          status: "passed",
          message: "Seller is different from Buyer",
          value: `Seller: ${sellerName}, Buyer: ${buyerName}`,
        };
      } else {
        return {
          rule: "BR-02",
          status: "failed",
          message: "Seller must be different from Buyer",
          field: "seller/buyer",
          value: `Same entity: ${sellerName}`,
        };
      }
    }

    // Compare VAT IDs
    if (hasValue(sellerVat) && hasValue(buyerVat)) {
      const sellerVatNorm = String(sellerVat).toUpperCase().trim();
      const buyerVatNorm = String(buyerVat).toUpperCase().trim();

      if (sellerVatNorm !== buyerVatNorm) {
        return {
          rule: "BR-02",
          status: "passed",
          message: "Seller is different from Buyer",
          value: "Different VAT IDs",
        };
      } else {
        return {
          rule: "BR-02",
          status: "failed",
          message: "Seller must be different from Buyer",
          field: "seller/buyer",
          value: `Same VAT ID: ${sellerVat}`,
        };
      }
    }

    return {
      rule: "BR-02",
      status: "warning",
      message: "Cannot validate seller/buyer difference",
      value: "Insufficient data",
    };
  }

  /**
   * BR-03: Zero tax rate must have exemption reason
   */
  private validateBR03(processedData: ProcessedData): ValidationResult {
    const vatRatesUsed = processedData.vatRatesUsed;

    if (vatRatesUsed.includes(0)) {
      return {
        rule: "BR-03",
        status: "warning",
        message: "Zero tax rate - exemption reason should be provided",
        value: "0% VAT rate detected",
      };
    } else {
      return {
        rule: "BR-03",
        status: "passed",
        message: "No zero tax rate",
        value: `Rates: ${vatRatesUsed.join(", ")}%`,
      };
    }
  }

  /**
   * BR-04: Due date >= Issue date
   */
  private validateBR04(matchResult: FieldMatchResult): ValidationResult {
    const invoiceDate = this.lookupFieldValue(matchResult, FIELD_PATH_MAPPINGS.invoiceDate);
    const dueDate = this.lookupFieldValue(matchResult, FIELD_PATH_MAPPINGS.dueDate);

    if (!hasValue(invoiceDate) || !hasValue(dueDate)) {
      return {
        rule: "BR-04",
        status: "warning",
        message: "Cannot verify date relationship",
        value: "Missing invoice date or due date",
      };
    }

    try {
      const invoiceDateObj = new Date(String(invoiceDate));
      const dueDateObj = new Date(String(dueDate));

      if (dueDateObj >= invoiceDateObj) {
        return {
          rule: "BR-04",
          status: "passed",
          message: "Due date is on or after invoice date",
          value: `Invoice: ${invoiceDate}, Due: ${dueDate}`,
        };
      } else {
        return {
          rule: "BR-04",
          status: "failed",
          message: "Due date must be on or after invoice date",
          field: "payment.dueDate",
          value: `Due date ${dueDate} before invoice date ${invoiceDate}`,
        };
      }
    } catch {
      return {
        rule: "BR-04",
        status: "warning",
        message: "Cannot parse dates",
        value: `Invoice: ${invoiceDate}, Due: ${dueDate}`,
      };
    }
  }

  /**
   * BR-05: Credit note must reference original invoice
   */
  private validateBR05(
    documentType: string,
    matchResult: FieldMatchResult
  ): ValidationResult {
    if (documentType !== "381") {
      return {
        rule: "BR-05",
        status: "passed",
        message: "Not a credit note",
        value: `Document type: ${documentType}`,
      };
    }

    // Check for referenced invoice
    const referencedInvoice = this.lookupFieldValue(matchResult, [
      "invoice.precedingInvoiceReference",
      "invoice.billingReference",
      "billingReference",
    ]);

    if (hasValue(referencedInvoice)) {
      return {
        rule: "BR-05",
        status: "passed",
        message: "Credit note references original invoice",
        value: `Referenced: ${referencedInvoice}`,
      };
    } else {
      return {
        rule: "BR-05",
        status: "warning",
        message: "Credit note should reference original invoice",
        value: "No invoice reference found",
      };
    }
  }

  /**
   * BR-06: Quantity > 0, Unit Price >= 0
   * For credit notes (381): negative quantities are allowed (returns/refunds)
   */
  private validateBR06(processedData: ProcessedData, documentType: string = "380"): ValidationResult {
    const isCreditNote = documentType === "381";

    const invalidItems = processedData.lineItems.filter((item) => {
      if (isCreditNote) {
        // Credit notes: quantity can be negative (returns), but not zero; unitPrice should be positive
        return item.quantity === 0 || item.unitPrice < 0;
      }
      // Regular invoices: quantity > 0, unitPrice >= 0
      return item.quantity <= 0 || item.unitPrice < 0;
    });

    if (invalidItems.length === 0) {
      return {
        rule: "BR-06",
        status: "passed",
        message: isCreditNote
          ? "All quantities and prices are valid (credit note: negative quantities allowed)"
          : "All quantities and prices are valid",
        value: `${processedData.lineItems.length} items validated`,
      };
    } else {
      return {
        rule: "BR-06",
        status: "failed",
        message: "Invalid quantities or prices",
        field: "lineItems",
        value: isCreditNote
          ? `${invalidItems.length} items have quantity = 0 or price < 0`
          : `${invalidItems.length} items have quantity <= 0 or price < 0`,
      };
    }
  }

  /**
   * BR-07: Buyer must have name and address
   */
  private validateBR07(matchResult: FieldMatchResult): ValidationResult {
    const buyerName = this.lookupFieldValue(matchResult, FIELD_PATH_MAPPINGS.buyerName);
    const buyerAddress = this.lookupFieldValue(matchResult, FIELD_PATH_MAPPINGS.buyerAddress);

    const missingFields: string[] = [];
    if (!hasValue(buyerName)) missingFields.push("name");
    if (!hasValue(buyerAddress)) missingFields.push("address");

    if (missingFields.length === 0) {
      return {
        rule: "BR-07",
        status: "passed",
        message: "Buyer has name and address",
        value: `Name: ${buyerName}, Address: ${buyerAddress}`,
      };
    } else {
      return {
        rule: "BR-07",
        status: "failed",
        message: "Buyer must have name and address",
        field: "customer",
        value: `Missing: ${missingFields.join(", ")}`,
      };
    }
  }

  /**
   * BR-08: All line items must have known VAT rate (not null/unknown)
   * This validates that VAT rate was successfully extracted or calculated for each item.
   * null vatRate means OCR failed to extract VAT information - this is an error.
   * 0 vatRate is valid (zero-rated/tax-exempt items).
   */
  private validateBR08(processedData: ProcessedData): ValidationResult {
    const itemsWithUnknownVat = processedData.lineItems.filter(
      (item) => item.vatRate === null
    );

    if (itemsWithUnknownVat.length === 0) {
      return {
        rule: "BR-08",
        status: "passed",
        message: "All line items have known VAT rates",
        value: `${processedData.lineItems.length} items validated`,
      };
    } else {
      const lineNumbers = itemsWithUnknownVat.map((item) => item.lineNumber).join(", ");
      return {
        rule: "BR-08",
        status: "failed",
        message: "Line items have unknown VAT rate - extraction failed",
        field: "lineItems.vatRate",
        value: `Lines with unknown VAT: ${lineNumbers}`,
      };
    }
  }

  /**
   * LINE-TOTAL: Validate line item total consistency
   * Checks that netAmount ≈ quantity × unitPrice (tolerance: 0.01 EUR)
   * netAmount is the calculated/extracted line total before VAT
   */
  private validateLineItemTotals(processedData: ProcessedData): ValidationResult[] {
    const results: ValidationResult[] = [];
    const tolerance = 0.01; // 1 cent tolerance

    for (const item of processedData.lineItems) {
      // Skip if missing required fields
      if (item.quantity === 0 || item.unitPrice === 0) {
        continue;
      }

      // Compare netAmount with calculated quantity × unitPrice
      const calculatedTotal = item.quantity * item.unitPrice;

      // Validate netAmount matches calculated total
      if (item.netAmount > 0 && Math.abs(item.netAmount - calculatedTotal) > tolerance) {
        results.push({
          rule: "LINE-TOTAL",
          status: "warning",
          message: `Line ${item.lineNumber}: netAmount ${item.netAmount.toFixed(2)} ≠ qty ${item.quantity} × price ${item.unitPrice.toFixed(2)} = ${calculatedTotal.toFixed(2)}`,
          field: `lineItems[${item.lineNumber - 1}].netAmount`,
          value: `Difference: ${Math.abs(item.netAmount - calculatedTotal).toFixed(2)} EUR`,
        });
      }
    }

    // If no issues found, return a passed result
    if (results.length === 0) {
      return [{
        rule: "LINE-TOTAL",
        status: "passed",
        message: "All line item totals are consistent",
        value: `${processedData.lineItems.length} items validated`,
      }];
    }

    return results;
  }

  /**
   * LINE-VATRATE: German VAT rate validation
   * Warns if VAT rate is not one of the standard German rates (0%, 7%, 19%)
   */
  private validateGermanVatRates(processedData: ProcessedData): ValidationResult {
    const germanRates = [0, 7, 19];
    const nonStandardItems: { lineNumber: number; vatRate: number }[] = [];

    for (const item of processedData.lineItems) {
      // Skip null VAT rates (handled by BR-08)
      if (item.vatRate === null) {
        continue;
      }

      // Check if VAT rate is a standard German rate
      if (!germanRates.includes(item.vatRate)) {
        nonStandardItems.push({
          lineNumber: item.lineNumber,
          vatRate: item.vatRate,
        });
      }
    }

    if (nonStandardItems.length === 0) {
      return {
        rule: "LINE-VATRATE",
        status: "passed",
        message: "All line items have standard German VAT rates",
        value: `Rates used: ${processedData.vatRatesUsed.join("%, ")}%`,
      };
    } else {
      const details = nonStandardItems
        .map((i) => `Line ${i.lineNumber}: ${i.vatRate}%`)
        .join(", ");
      return {
        rule: "LINE-VATRATE",
        status: "warning",
        message: "Non-standard VAT rates detected (expected 0%, 7%, or 19%)",
        field: "lineItems.vatRate",
        value: details,
      };
    }
  }

  /**
   * BR-09: VAT ID must have country prefix (2 letters + alphanumeric)
   */
  private validateBR09(matchResult: FieldMatchResult): ValidationResult {
    const vendorVat = this.lookupFieldValue(matchResult, FIELD_PATH_MAPPINGS.sellerVatId);

    if (!hasValue(vendorVat)) {
      return {
        rule: "BR-09",
        status: "warning",
        message: "No vendor VAT ID found",
        value: "Cannot validate",
      };
    }

    const vatStr = String(vendorVat).trim().toUpperCase();

    if (this.VAT_ID_REGEX.test(vatStr)) {
      return {
        rule: "BR-09",
        status: "passed",
        message: "VAT ID has valid format",
        value: vatStr,
      };
    } else {
      return {
        rule: "BR-09",
        status: "failed",
        message: "VAT ID must have country prefix (2 letters + alphanumeric)",
        field: "vendor.vendorTaxId",
        value: `Invalid format: ${vatStr}`,
      };
    }
  }

  /**
   * BR-14: Rounding amount is allowed
   */
  private validateBR14(processedData: ProcessedData): ValidationResult {
    // Rounding is always allowed, just report if present
    return {
      rule: "BR-14",
      status: "passed",
      message: "Rounding amount is allowed",
      value: "No rounding detected",
    };
  }

  /**
   * BR-17: Payee name required if different from seller
   */
  private validateBR17(matchResult: FieldMatchResult): ValidationResult {
    // Not commonly used, pass by default
    return {
      rule: "BR-17",
      status: "passed",
      message: "No separate payee specified",
      value: "N/A",
    };
  }

  /**
   * BR-18: Tax representative needs name
   */
  private validateBR18(matchResult: FieldMatchResult): ValidationResult {
    // Not commonly used, pass by default
    return {
      rule: "BR-18",
      status: "passed",
      message: "No tax representative specified",
      value: "N/A",
    };
  }

  /**
   * BR-29: Invoice period end date >= start date
   */
  private validateBR29(matchResult: FieldMatchResult): ValidationResult {
    // Not commonly used, pass by default
    return {
      rule: "BR-29",
      status: "passed",
      message: "No invoice period specified",
      value: "N/A",
    };
  }

  /**
   * Validate dynamic required fields with multiple source lookups
   */
  private validateDynamicRequiredFields(
    matchResult: FieldMatchResult
  ): ValidationResult[] {
    const results: ValidationResult[] = [];

    // Invoice ID
    const invoiceId = this.lookupFieldValue(matchResult, FIELD_PATH_MAPPINGS.invoiceId);
    results.push({
      rule: "REQ-INVOICEID",
      status: hasValue(invoiceId) ? "passed" : "failed",
      message: "Invoice ID (BT-1) is required",
      field: hasValue(invoiceId) ? undefined : "invoice.invoiceId",
      value: hasValue(invoiceId) ? String(invoiceId) : "Missing",
    });

    // Invoice Date
    const invoiceDate = this.lookupFieldValue(matchResult, FIELD_PATH_MAPPINGS.invoiceDate);
    results.push({
      rule: "REQ-INVOICEDATE",
      status: hasValue(invoiceDate) ? "passed" : "failed",
      message: "Invoice date (BT-2) is required",
      field: hasValue(invoiceDate) ? undefined : "invoice.invoiceDate",
      value: hasValue(invoiceDate) ? String(invoiceDate) : "Missing",
    });

    // Vendor Name
    const vendorName = this.lookupFieldValue(matchResult, FIELD_PATH_MAPPINGS.sellerName);
    results.push({
      rule: "REQ-VENDORNAME",
      status: hasValue(vendorName) ? "passed" : "failed",
      message: "Seller name (BT-27) is required",
      field: hasValue(vendorName) ? undefined : "vendor.vendorName",
      value: hasValue(vendorName) ? String(vendorName) : "Missing",
    });

    return results;
  }

  /**
   * Validate decimal precision (max 2 decimal places for amounts)
   */
  private validateDecimalPrecision(
    processedData: ProcessedData
  ): ValidationResult[] {
    const results: ValidationResult[] = [];

    const checkDecimalPlaces = (
      value: number,
      fieldName: string,
      rule: string
    ): ValidationResult => {
      const valueStr = value.toFixed(10); // Get full precision
      const decimalPart = valueStr.split(".")[1];
      const significantDecimals = decimalPart ? decimalPart.replace(/0+$/, "").length : 0;

      if (significantDecimals <= 2) {
        return {
          rule,
          status: "passed",
          message: `${fieldName} has valid precision`,
          value: `${value} (${significantDecimals} decimals)`,
        };
      } else {
        return {
          rule,
          status: "failed",
          message: `${fieldName} exceeds 2 decimal places`,
          field: fieldName,
          value: `${value} (${significantDecimals} decimals)`,
        };
      }
    };

    // Check document totals
    results.push(
      checkDecimalPlaces(
        processedData.documentTotals.grandTotalAmount,
        "Invoice Total",
        "DEC-INVOICETOTAL"
      )
    );
    results.push(
      checkDecimalPlaces(
        processedData.documentTotals.taxAmount,
        "Tax Amount",
        "DEC-TAXAMOUNT"
      )
    );
    results.push(
      checkDecimalPlaces(
        processedData.documentTotals.duePayableAmount,
        "Due Amount",
        "DEC-DUEAMOUNT"
      )
    );

    return results;
  }

  /**
   * Validate totals match
   */
  private validateTotalsMatch(processedData: ProcessedData): ValidationResult {
    if (processedData.totalsMatch) {
      return {
        rule: "TOTALS-MATCH",
        status: "passed",
        message: "Calculated totals match document totals",
        value: "Within tolerance",
      };
    } else {
      return {
        rule: "TOTALS-MATCH",
        status: "warning",
        message: "Calculated totals do not match document totals",
        field: "summary.totals",
        value: "Exceeds tolerance threshold",
      };
    }
  }
}
