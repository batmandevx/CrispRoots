/**
 * Field Lookup Helper
 *
 * Utilities for:
 * - Multiple source field lookup (try multiple field paths)
 * - Nested path extraction from objects
 * - Field value extraction with fallbacks
 */

/**
 * Get nested value from object using dot notation path
 *
 * @example
 * getNestedValue(data, 'invoice.vendor.name')
 * getNestedValue(data, 'lineItems[0].description')
 */
export function getNestedValue(data: any, path: string): any {
  if (!data || !path) return null;

  try {
    const keys = path.split(".");
    let current = data;

    for (const key of keys) {
      // Handle array notation like items[0]
      const arrayMatch = key.match(/^(\w+)\[(\d+)\]$/);

      if (arrayMatch) {
        const arrayKey = arrayMatch[1];
        const index = parseInt(arrayMatch[2], 10);

        if (current[arrayKey] && Array.isArray(current[arrayKey])) {
          current = current[arrayKey][index];
        } else {
          return null;
        }
      } else {
        if (current && typeof current === "object" && key in current) {
          current = current[key];
        } else {
          return null;
        }
      }
    }

    return current;
  } catch {
    return null;
  }
}

/**
 * Lookup field value from multiple possible paths (first match wins)
 *
 * @example
 * lookupField(data, ['vendor.vendorName', 'vendor.name', 'seller.name'])
 * // Returns first found value
 */
export function lookupField(data: any, fieldPaths: string[]): any {
  for (const path of fieldPaths) {
    const value = getNestedValue(data, path);
    if (value !== null && value !== undefined && value !== "") {
      return value;
    }
  }
  return null;
}

/**
 * Lookup field from FieldMatchResult with multiple path variations
 */
export function lookupFromMatchResult(
  matchedFields: Map<string, any>,
  fieldPaths: string[]
): any {
  for (const path of fieldPaths) {
    const pathLower = path.toLowerCase();

    // Try exact match
    if (matchedFields.has(pathLower)) {
      const field = matchedFields.get(pathLower);
      if (field && field.matched && field.value !== null && field.value !== undefined) {
        return field.value;
      }
    }

    // Try case-insensitive search
    for (const [key, field] of matchedFields.entries()) {
      if (key.toLowerCase() === pathLower && field.matched && field.value !== null && field.value !== undefined) {
        return field.value;
      }
    }
  }

  return null;
}

/**
 * Extract value from various field data structures
 */
export function extractValue(fieldData: any): any {
  if (fieldData === null || fieldData === undefined) {
    return null;
  }

  if (typeof fieldData !== "object") {
    return fieldData;
  }

  // Try different value properties
  return (
    fieldData.valueString ||
    fieldData.valueNumber ||
    fieldData.valueDate ||
    fieldData.value ||
    null
  );
}

/**
 * Parse number string handling both European (1.000,50) and US (1,000.50) formats
 * Detection logic:
 * - If comma comes AFTER last dot → European format (1.000,50 = 1000.50)
 * - If dot comes AFTER last comma → US format (1,000.50 = 1000.50)
 * - If only commas → European decimal separator (1000,50 = 1000.50)
 * - If only dots → US decimal separator (1000.50 = 1000.50)
 */
function parseLocalizedNumber(value: string): number {
  // Remove currency symbols, spaces, and other non-numeric chars except . , -
  let cleaned = value.replace(/[^\d.,-]/g, "").trim();

  if (!cleaned || cleaned === "-") return 0;

  const lastDot = cleaned.lastIndexOf(".");
  const lastComma = cleaned.lastIndexOf(",");

  if (lastDot === -1 && lastComma === -1) {
    // No separators, just digits (possibly with minus)
    return parseFloat(cleaned) || 0;
  }

  if (lastDot === -1 && lastComma !== -1) {
    // Only commas - European format, comma is decimal separator
    // "1000,50" → 1000.50 or "1,000,000" → 1000000 (check position)
    const parts = cleaned.split(",");
    if (parts.length === 2 && parts[1].length <= 2) {
      // Single comma with 1-2 digits after = decimal separator
      cleaned = cleaned.replace(",", ".");
    } else {
      // Multiple commas or >2 digits after = thousand separator
      cleaned = cleaned.replace(/,/g, "");
    }
  } else if (lastComma === -1 && lastDot !== -1) {
    // Only dots - could be US decimal or European thousand separator
    const parts = cleaned.split(".");
    if (parts.length === 2 && parts[1].length <= 2) {
      // Single dot with 1-2 digits after = decimal separator (US)
      // Keep as-is
    } else if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
      // Multiple dots or exactly 3 digits after = thousand separator (European)
      cleaned = cleaned.replace(/\./g, "");
    }
  } else {
    // Both dots and commas present
    if (lastComma > lastDot) {
      // European: 1.000,50 → comma is decimal, dots are thousands
      cleaned = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      // US: 1,000.50 → dot is decimal, commas are thousands
      cleaned = cleaned.replace(/,/g, "");
    }
  }

  const result = parseFloat(cleaned);
  return isNaN(result) ? 0 : result;
}

/**
 * Extract numeric value with parsing (handles European and US number formats)
 */
export function extractNumericValue(fieldData: any): number {
  const value = extractValue(fieldData);

  if (typeof value === "number") {
    return value;
  }

  if (typeof value === "string") {
    return parseLocalizedNumber(value);
  }

  return 0;
}

/**
 * Check if value exists and is not empty
 */
export function hasValue(value: any): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string" && value.trim() === "") return false;
  if (typeof value === "number" && isNaN(value)) return false;
  return true;
}

/**
 * Multiple source field lookup with metadata
 */
export interface FieldLookupResult {
  value: any;
  source: string; // Which field path matched
  confidence?: number;
}

/**
 * Lookup field with result metadata
 */
export function lookupFieldWithSource(
  data: any,
  fieldPaths: string[]
): FieldLookupResult | null {
  for (const path of fieldPaths) {
    const value = getNestedValue(data, path);
    if (hasValue(value)) {
      return {
        value,
        source: path,
      };
    }
  }
  return null;
}

/**
 * Common field path variations for common invoice fields
 */
export const FIELD_PATH_MAPPINGS: Record<string, string[]> = {
  // Seller/Vendor
  sellerName: [
    "vendor.vendorName",
    "vendor.name",
    "seller.name",
    "invoice.vendorName",
  ],
  sellerAddress: [
    "vendor.vendorAddress",
    "vendor.address",
    "seller.address",
    "invoice.vendorAddress",
  ],
  sellerVatId: [
    "vendor.vendorTaxId",
    "vendor.vatId",
    "vendor.taxId",
    "seller.vatId",
    "invoice.vendorTaxId",
  ],

  // Buyer/Customer
  buyerName: [
    "customer.name",
    "customer.customerName",
    "buyer.name",
    "invoice.customerName",
  ],
  buyerAddress: [
    "customer.address",
    "customer.customerAddress",
    "buyer.address",
    "invoice.customerAddress",
  ],
  buyerVatId: [
    "customer.vatId",
    "customer.taxId",
    "buyer.vatId",
    "invoice.customerVatId",
  ],
  buyerCity: ["customer.city", "buyer.city", "invoice.customerCity"],
  buyerPostalCode: [
    "customer.postalCode",
    "buyer.postalCode",
    "invoice.customerPostalCode",
  ],

  // Invoice
  invoiceId: [
    "invoice.invoiceId",
    "invoice.number",
    "invoice.id",
    "invoiceId",
    "invoiceNumber",
  ],
  invoiceDate: ["invoice.invoiceDate", "invoice.date", "invoiceDate"],
  dueDate: ["payment.dueDate", "invoice.dueDate", "dueDate"],

  // Skonto (early payment discount) fields
  skontoPercentage: [
    "payment.skontoPercentage",
    "payment.earlyPaymentDiscount",
    "invoice.skontoPercentage",
    "skontoPercentage",
    "discountPercent",
  ],
  skontoDays: [
    "payment.skontoDays",
    "payment.earlyPaymentDays",
    "invoice.skontoDays",
    "skontoDays",
    "discountDays",
  ],
  skontoDeadline: [
    "payment.skontoDeadline",
    "payment.earlyPaymentDeadline",
    "invoice.skontoDeadline",
    "skontoDeadline",
  ],
  skontoAmount: [
    "payment.skontoAmount",
    "payment.earlyPaymentAmount",
    "invoice.skontoAmount",
    "skontoAmount",
    "discountAmount",
  ],

  deliveryDate: [
    "invoice.deliveryDate",
    "delivery.date",
    "deliveryDate",
  ],

  // Amounts
  subTotal: [
    "summary.subTotal",
    "amounts.subTotal",
    "totals.subTotal",
    "invoice.subTotal",
  ],
  totalTax: [
    "summary.totalTax",
    "amounts.totalTax",
    "totals.totalTax",
    "invoice.totalTax",
  ],
  invoiceTotal: [
    "summary.invoiceTotal",
    "summary.grandTotal",
    "amounts.grandTotal",
    "totals.grandTotal",
    "invoice.total",
  ],
  currency: [
    "summary.currencySymbol",
    "summary.currency",
    "invoice.currency",
    "currency",
  ],
};

/**
 * Lookup common field using predefined mappings
 */
export function lookupCommonField(data: any, fieldKey: string): any {
  const paths = FIELD_PATH_MAPPINGS[fieldKey];
  if (!paths) return null;
  return lookupField(data, paths);
}
