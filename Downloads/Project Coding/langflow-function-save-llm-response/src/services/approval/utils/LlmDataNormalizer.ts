/**
 * LLM Data Normalizer - Flattens nested value structures for rule evaluation
 * @module services/approval/utils/LlmDataNormalizer
 */

/**
 * Recursively extracts values from nested structures with .value properties
 * 
 * Input structure:
 * {
 *   summary: {
 *     id: "...",
 *     path: "summary",
 *     value: {
 *       invoiceTotal: {
 *         value: 8.98,
 *         id: "...",
 *         path: "summary.invoiceTotal",
 *         confidence: "0.97"
 *       }
 *     }
 *   }
 * }
 * 
 * Output structure:
 * {
 *   summary: {
 *     invoiceTotal: 8.98,
 *     ...
 *   }
 * }
 */
export function flattenLlmData(data: unknown): unknown {
  if (data === null || data === undefined) {
    return data;
  }

  // Handle arrays
  if (Array.isArray(data)) {
    return data.map(item => flattenLlmData(item));
  }

  // Handle objects
  if (typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    
    // Check if this is a field object with value, id, path, confidence structure
    if ('value' in obj && ('id' in obj || 'path' in obj || 'confidence' in obj)) {
      // This is a field wrapper - extract just the value
      return flattenLlmData(obj.value);
    }

    // Check if this is a section object with value containing nested fields
    if ('value' in obj && typeof obj.value === 'object' && obj.value !== null && !Array.isArray(obj.value)) {
      const valueObj = obj.value as Record<string, unknown>;
      // Check if the value contains field objects
      const hasFieldObjects = Object.values(valueObj).some(v => 
        v !== null && typeof v === 'object' && 'value' in (v as object)
      );
      
      if (hasFieldObjects) {
        // This is a section - flatten the value object
        const result: Record<string, unknown> = {};
        for (const [key, val] of Object.entries(valueObj)) {
          result[key] = flattenLlmData(val);
        }
        return result;
      }
    }

    // Regular object - recursively flatten properties
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(obj)) {
      result[key] = flattenLlmData(val);
    }
    return result;
  }

  // Primitive values - return as is
  return data;
}

/**
 * Prepares llmData for approval rule evaluation
 * Handles both flat (from LLM response) and nested (from schemaData) structures
 */
export function normalizeForApproval(llmData: Record<string, unknown>): Record<string, unknown> {
  // Check if data is already flat (no nested value structures)
  const isAlreadyFlat = !hasNestedValueStructure(llmData);
  
  if (isAlreadyFlat) {
    return llmData;
  }

  return flattenLlmData(llmData) as Record<string, unknown>;
}

/**
 * Check if the data has nested value structures that need flattening
 */
function hasNestedValueStructure(data: unknown, depth = 0): boolean {
  if (depth > 5 || data === null || data === undefined) {
    return false;
  }

  if (typeof data !== 'object' || Array.isArray(data)) {
    return false;
  }

  const obj = data as Record<string, unknown>;

  // Check if this looks like a field wrapper
  if ('value' in obj && ('id' in obj || 'path' in obj || 'confidence' in obj)) {
    return true;
  }

  // Check children
  for (const value of Object.values(obj)) {
    if (hasNestedValueStructure(value, depth + 1)) {
      return true;
    }
  }

  return false;
}

/**
 * Extract flat summary data for quick rule evaluation
 */
export function extractSummaryForRules(llmData: Record<string, unknown>): Record<string, unknown> {
  const normalized = normalizeForApproval(llmData);
  
  return {
    // Summary fields
    invoiceTotal: getNestedValue(normalized, 'summary.invoiceTotal'),
    subTotal: getNestedValue(normalized, 'summary.subTotal'),
    totalTax: getNestedValue(normalized, 'summary.totalTax'),
    documentType: getNestedValue(normalized, 'summary.documentType'),
    currencySymbol: getNestedValue(normalized, 'summary.currencySymbol'),
    
    // Vendor fields
    vendorName: getNestedValue(normalized, 'vendor.vendorName'),
    vendorTaxId: getNestedValue(normalized, 'vendor.vendorTaxId'),
    
    // Invoice fields
    invoiceId: getNestedValue(normalized, 'invoice.invoiceId'),
    invoiceDate: getNestedValue(normalized, 'invoice.invoiceDate'),
    
    // Payment fields
    paymentStatus: getNestedValue(normalized, 'payment.paymentStatus'),
    dueDate: getNestedValue(normalized, 'payment.dueDate'),
  };
}

/**
 * Get a nested value from an object using dot notation
 */
function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split('.');
  let current: unknown = obj;

  for (const part of parts) {
    if (current === null || current === undefined) {
      return undefined;
    }
    if (typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }

  return current;
}
