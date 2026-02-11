import { InvocationContext } from "@azure/functions";

/**
 * Processing status for document-level reporting
 */
export interface ProcessingStatus {
  llmStatus: "success" | "failed";
  validationPassed: boolean;
  warnings: string[];
}

/**
 * Data Combiner result with tracking
 */
export interface DataCombinerResult {
  schemaData: any;
  correctionsApplied: number;
  fieldsAdded: number;
  fieldsUpdated: number;
  unappliedCorrections: Record<string, any>;
}

/**
 * Template field definition
 */
interface TemplateField {
  id: string;
  name: string;
  path: string;
  type?: string;
  children?: TemplateField[];
}

/**
 * Data Combiner Component
 * Combines data with LLM corrections. Unapplied corrections go to groqFindings section
 * Equivalent to Langflow's DataCombinerComponent
 */
export class DataCombiner {
  private templateFieldMap: Map<string, { id: string; path: string }> = new Map();

  constructor(
    private context: InvocationContext,
    private docId: string,
    private includeDebugInfo: boolean = false,
    templateData?: any,
    private llmStatus: "success" | "failed" = "success"
  ) {
    if (templateData) {
      this.buildTemplateFieldMap(templateData);
    }
  }

  /**
   * Build a map of field paths to template field metadata
   */
  private buildTemplateFieldMap(templateData: any): void {
    const fields = templateData?.template?.fields || templateData?.data?.fields || templateData?.fields || [];

    const processField = (field: TemplateField) => {
      if (field.path && field.id) {
        this.templateFieldMap.set(field.path.toLowerCase(), {
          id: field.id,
          path: field.path,
        });
      }

      // Process children recursively
      if (field.children && Array.isArray(field.children)) {
        for (const child of field.children) {
          processField(child);
        }
      }
    };

    for (const field of fields) {
      processField(field);
    }

    this.context.log(`📋 Template field map built: ${this.templateFieldMap.size} fields`);
  }

  /**
   * Process and format data for schema compatibility
   */
  public combineData(
    llmCorrections: Record<string, { value: any; error: string }>,
    dataMergerOutput: any,
    validationPassed: boolean = true
  ): DataCombinerResult {
    try {
      // Extract OCR and LLM data
      const ocrData = this.extractOcrData(dataMergerOutput);
      let llmData = this.extractLlmData(dataMergerOutput);

      // Check if __fullDataStructure exists in corrections (complete LLM response)
      if (llmCorrections.__fullDataStructure && llmCorrections.__fullDataStructure.value) {
        this.context.log("✅ Using complete __fullDataStructure from LLM response");

        // Use the complete structure from LLM
        const fullStructure = llmCorrections.__fullDataStructure.value;

        // Merge with original llmData to preserve metadata fields (id, confidence, source, path, error)
        llmData = this.mergeWithMetadata(llmData, fullStructure);

        // All corrections applied via full structure
        const result = {
          corrections_applied: Object.keys(llmCorrections).length,
          fields_added: 1, // __fullDataStructure counts as 1
          fields_updated: 0,
          unapplied: {},
        };

        // Clean validation fields and container-level errors
        let cleanedLlmData = this.cleanValidationFields(llmData);
        cleanedLlmData = this.removeContainerErrors(cleanedLlmData);

        return this.createCombinerResult(ocrData, cleanedLlmData, result, validationPassed);
      }

      // Apply LLM corrections field-by-field (fallback)
      const result = this.applyCorrectionsWithTracking(llmData, llmCorrections);

      // Add groqFindings section if there are unapplied corrections
      if (Object.keys(result.unapplied).length > 0) {
        llmData.groqFindings = result.unapplied;
        this.context.log(
          `⚠️ ${Object.keys(result.unapplied).length} corrections moved to groqFindings`
        );
      }

      // Clean validation fields and container-level errors
      let cleanedLlmData = this.cleanValidationFields(llmData);
      cleanedLlmData = this.removeContainerErrors(cleanedLlmData);

      return this.createCombinerResult(ocrData, cleanedLlmData, result, validationPassed);
    } catch (error: any) {
      this.context.error(`Error combining data: ${error.message}`);
      throw error;
    }
  }

  /**
   * Create the combiner result output
   */
  private createCombinerResult(
    ocrData: any,
    cleanedLlmData: any,
    result: {
      corrections_applied: number;
      fields_added: number;
      fields_updated: number;
      unapplied: Record<string, any>;
    },
    validationPassed: boolean = true
  ): DataCombinerResult {
    // Round OCR coordinates to 2 decimal places to save space
    const roundedOcrData = this.roundOcrCoordinates(ocrData);

    // Build warnings array
    const warnings: string[] = [];
    if (this.llmStatus === "failed") {
      warnings.push("LLM verification failed after 3 retries - OCR values unverified");
    }

    // Create RequestSchema compatible output
    const schemaOutput: any = {
      docId: this.docId,
      extractedData: {
        ocrData: roundedOcrData,
        llmData: cleanedLlmData,
      },
      processingStatus: {
        llmStatus: this.llmStatus,
        validationPassed,
        warnings,
      },
    };

    // Add debug info if requested
    if (this.includeDebugInfo) {
      schemaOutput.debug = {
        correctionsAttempted: result.corrections_applied,
        fieldsAdded: result.fields_added,
        fieldsUpdated: result.fields_updated,
        unappliedCount: Object.keys(result.unapplied).length,
        processingTimestamp: new Date().toISOString(),
      };
    }

    this.context.log(
      `✅ Data combined: ${result.corrections_applied} corrections applied ` +
      `(${result.fields_added} added, ${result.fields_updated} updated)`
    );
    this.context.log(
      `📊 Processing status: llmStatus=${this.llmStatus}, validationPassed=${validationPassed}, warnings=${warnings.length}`
    );

    return {
      schemaData: schemaOutput,
      correctionsApplied: result.corrections_applied,
      fieldsAdded: result.fields_added,
      fieldsUpdated: result.fields_updated,
      unappliedCorrections: result.unapplied,
    };
  }

  /**
   * Merge LLM full structure with original llmData to preserve metadata
   * This replaces values while keeping id, confidence, source, path, error fields
   *
   * Strategy:
   * 1. Keep original structure with all metadata (id, path, confidence, source, error)
   * 2. Only replace the "value" field with values from LLM fullStructure
   * 3. For new calculated fields (not in original), add them with just value
   *
   * Structure mapping:
   * LLM: { "invoice": { "invoiceId": "471102" } }
   * Original: { "invoice": { "value": { "invoiceId": { "value": "471102", "id": "...", "confidence": "0.82" } } } }
   * Result: { "invoice": { "value": { "invoiceId": { "value": "471102", "id": "...", "confidence": "0.82" } } } }
   */
  private mergeWithMetadata(original: any, fullStructure: any): any {
    if (!original || typeof original !== "object") {
      return fullStructure;
    }

    if (!fullStructure || typeof fullStructure !== "object") {
      return original;
    }

    // Handle arrays
    if (Array.isArray(fullStructure)) {
      if (Array.isArray(original)) {
        return fullStructure.map((item: any, index: number) => {
          if (original[index]) {
            return this.mergeWithMetadata(original[index], item);
          }
          return item;
        });
      }
      return fullStructure;
    }

    const merged: any = {};

    // Check if original has nested "value" structure (container detection)
    const isContainer =
      ("value" in original) &&
      (typeof original.value === "object") &&
      !("confidence" in original);

    // Preserve top-level metadata from original
    // For containers: only preserve id and path (NOT error)
    // For leaf fields: preserve id, path, and error
    const metadataKeys = isContainer ? ["id", "path"] : ["id", "path", "error"];
    for (const key of metadataKeys) {
      if (key in original) {
        merged[key] = original[key];
      }
    }

    if (isContainer) {
      // This is a container with nested fields (like "invoice", "vendor")
      // Pass the parent path (from original.path)
      const parentPath = original.path || "";
      merged.value = this.mergeNestedFields(original.value, fullStructure, parentPath);
    } else {
      // Merge all fields directly
      for (const key of Object.keys(fullStructure)) {
        const fullValue = fullStructure[key];
        const origValue = original[key];

        merged[key] = this.mergeSingleField(origValue, fullValue, key);
      }
    }

    return merged;
  }

  /**
   * Merge nested fields inside "value" objects
   */
  private mergeNestedFields(originalValue: any, fullStructure: any, parentPath?: string): any {
    if (!originalValue || typeof originalValue !== "object") {
      return fullStructure;
    }

    if (!fullStructure || typeof fullStructure !== "object") {
      return originalValue;
    }

    const merged: any = {};

    // Preserve all original fields with metadata (except 'error' which is added per-field)
    for (const key of Object.keys(originalValue)) {
      if (key !== "error") {  // Skip section-level error, fields will have their own
        merged[key] = originalValue[key];
      }
    }

    // Update values from fullStructure
    for (const key of Object.keys(fullStructure)) {
      const fullValue = fullStructure[key];
      const origValue = originalValue[key];
      const fieldPath = parentPath ? `${parentPath}.${key}` : key;

      merged[key] = this.mergeSingleField(origValue, fullValue, fieldPath);
    }

    return merged;
  }

  /**
   * Merge array items, preserving field metadata within each item
   */
  private mergeArrayItems(origArray: any[], fullArray: any[], parentPath?: string): any[] {
    return fullArray.map((fullItem, index) => {
      const origItem = origArray[index];
      if (!origItem || typeof origItem !== "object") {
        return fullItem;
      }

      const merged: any = {};
      const itemPath = parentPath ? `${parentPath}.${index}` : `${index}`;

      // Merge each field in the item
      for (const key of Object.keys(fullItem)) {
        const fullFieldValue = fullItem[key];
        const origField = origItem[key];
        const fieldPath = `${itemPath}.${key}`;

        if (origField && typeof origField === "object" && "value" in origField) {
          // Preserve metadata structure
          merged[key] = {
            ...origField,
            value: fullFieldValue,
          };
        } else {
          // No metadata in original, use flat value
          merged[key] = fullFieldValue;
        }
      }

      return merged;
    });
  }

  /**
   * Merge a single field, preserving metadata if it exists
   */
  private mergeSingleField(origValue: any, fullValue: any, fieldPath?: string): any {
    if (!origValue || typeof origValue !== "object" || Array.isArray(origValue)) {
      // Original doesn't have this field - check if we can add template metadata
      if (fieldPath && this.templateFieldMap.has(fieldPath.toLowerCase())) {
        const templateMeta = this.templateFieldMap.get(fieldPath.toLowerCase())!;
        return {
          value: fullValue,
          id: templateMeta.id,
          path: templateMeta.path,
          error: null,  // Add error field for calculated fields
        };
      }
      // No template metadata - use fullValue as-is (likely a nested object like VAT)
      return fullValue;
    }

    // Check if this is a leaf field with metadata (has "value", "id", "confidence", etc.)
    if ("value" in origValue || "id" in origValue || "confidence" in origValue || "path" in origValue) {
      // Handle array values (like lineItems.items.value)
      if (Array.isArray(origValue.value) && Array.isArray(fullValue)) {
        return {
          ...origValue, // Keep all metadata (id, path)
          value: this.mergeArrayItems(origValue.value, fullValue, fieldPath),
        };
      }

      // Check if fullValue is an object and origValue.value is also an object
      // This means we need to recursively merge nested fields
      if (fullValue && typeof fullValue === "object" && !Array.isArray(fullValue) &&
          origValue.value && typeof origValue.value === "object" && !Array.isArray(origValue.value)) {
        return {
          ...origValue, // Keep all metadata (id, path, error)
          value: this.mergeNestedFields(origValue.value, fullValue, fieldPath), // Recursively merge nested fields
        };
      } else {
        // This is a simple value replacement
        return {
          ...origValue, // Keep all metadata (id, path, confidence, source, error)
          value: fullValue, // Replace only the value
        };
      }
    }

    // This is a nested object - handle special cases
    if (fullValue && typeof fullValue === "object" && !Array.isArray(fullValue)) {
      // Check if origValue also has nested "value" structure
      if ("value" in origValue) {
        return {
          ...origValue,
          value: this.mergeNestedFields(origValue.value, fullValue),
        };
      } else {
        // Recursively merge
        return this.mergeWithMetadata(origValue, fullValue);
      }
    }

    // Primitive fullValue, but origValue is an object - replace completely
    return fullValue;
  }

  /**
   * Extract OCR data from merger format
   */
  private extractOcrData(mergerData: any): any {
    if (mergerData?.ocr) {
      return mergerData.ocr;
    } else if (mergerData?.ocrData) {
      return mergerData.ocrData;
    }
    return {};
  }

  /**
   * Extract LLM data from merger format
   */
  private extractLlmData(mergerData: any): any {
    if (mergerData?.llmData) {
      return this.deepCopy(mergerData.llmData);
    } else if (mergerData?.document?.structured_data) {
      return this.deepCopy(mergerData.document.structured_data);
    }
    return {};
  }

  /**
   * Apply LLM corrections and track which ones couldn't be applied
   */
  private applyCorrectionsWithTracking(
    llmData: any,
    corrections: Record<string, { value: any; error: string }>
  ): {
    corrections_applied: number;
    fields_added: number;
    fields_updated: number;
    unapplied: Record<string, any>;
  } {
    let corrections_applied = 0;
    let fields_added = 0;
    let fields_updated = 0;
    const unapplied: Record<string, any> = {};

    for (const [fieldPath, correctionInfo] of Object.entries(corrections)) {
      // Extract value and error from correction
      const newValue = correctionInfo.value;
      const newError = correctionInfo.error;

      // Try to find and update existing field
      const fieldRef = this.findFieldByPath(llmData, fieldPath);

      if (fieldRef !== null) {
        // Field exists - update it
        const success = this.updateExistingField(fieldRef, newValue, newError);
        if (success) {
          fields_updated++;
          corrections_applied++;
        } else {
          // Couldn't update - add to unapplied
          unapplied[fieldPath] = correctionInfo;
        }
      } else {
        // Field doesn't exist - try to create it
        const success = this.createNestedField(llmData, fieldPath, newValue, newError);
        if (success) {
          fields_added++;
          corrections_applied++;
        } else {
          // Couldn't create - add to unapplied (groqFindings)
          unapplied[fieldPath] = correctionInfo;
        }
      }
    }

    return {
      corrections_applied,
      fields_added,
      fields_updated,
      unapplied,
    };
  }

  /**
   * Update an existing field with new value/error
   */
  private updateExistingField(
    fieldRef: any,
    newValue: any,
    newError: string | undefined
  ): boolean {
    try {
      if (fieldRef && typeof fieldRef === "object" && !Array.isArray(fieldRef)) {
        // Update error if provided
        if (newError) {
          fieldRef.error = newError;
        }

        // Update value if provided
        if (newValue !== undefined && newValue !== null) {
          if ("value" in fieldRef) {
            fieldRef.value = newValue;
          } else {
            // No value key - might be a simple object, try to add both
            fieldRef.value = newValue;
            if (newError) {
              fieldRef.error = newError;
            }
          }
        }

        return true;
      }
      return false;
    } catch (error) {
      return false;
    }
  }

  /**
   * Find field by path with support for array indices
   */
  private findFieldByPath(data: any, fieldPath: string): any | null {
    try {
      const parts = this.parseFieldPath(fieldPath);
      let current = data;

      for (const part of parts) {
        if (typeof part === "number") {
          // Array index
          if (Array.isArray(current) && part < current.length) {
            current = current[part];
          } else if (current && typeof current === "object" && "items" in current) {
            const items = current.items;
            if (Array.isArray(items) && part < items.length) {
              current = items[part];
            } else {
              return null;
            }
          } else {
            return null;
          }
        } else {
          // Object key
          if (current && typeof current === "object" && part in current) {
            current = current[part];
          } else {
            return null;
          }
        }
      }

      return current;
    } catch (error) {
      return null;
    }
  }

  /**
   * Create a new field in the correct nested location
   */
  private createNestedField(
    data: any,
    fieldPath: string,
    value: any,
    error: string | undefined
  ): boolean {
    try {
      const parts = this.parseFieldPath(fieldPath);
      let current = data;

      // Navigate to parent and create missing intermediate objects
      for (let i = 0; i < parts.length - 1; i++) {
        const part = parts[i];

        if (typeof part === "number") {
          // Array index navigation
          if (current && typeof current === "object" && "items" in current) {
            const items = current.items;
            if (Array.isArray(items)) {
              // Don't expand array - field doesn't exist
              if (part >= items.length) {
                return false;
              }
              current = items[part];
            } else {
              return false;
            }
          } else {
            return false;
          }
        } else {
          // Object key navigation
          if (current && typeof current === "object") {
            if (!(part in current)) {
              // Create missing intermediate object
              current[part] = {};
            }
            current = current[part];
          } else {
            return false;
          }
        }
      }

      // Create the final field
      const finalKey = parts[parts.length - 1];

      if (typeof finalKey === "number") {
        // Final part is array index - can't create new array items
        return false;
      }

      if (current && typeof current === "object") {
        // Create the field with value and error
        if (value !== undefined && value !== null && error) {
          current[finalKey] = {
            value,
            error,
          };
        } else if (error) {
          current[finalKey] = {
            error,
          };
        } else if (value !== undefined && value !== null) {
          current[finalKey] = value;
        } else {
          return false;
        }

        return true;
      }

      return false;
    } catch (error) {
      return false;
    }
  }

  /**
   * Parse field path into parts, handling array indices
   */
  private parseFieldPath(fieldPath: string): Array<string | number> {
    const parts: Array<string | number> = [];
    const tokens = fieldPath.split(/\.|\[|\]/).filter(t => t.trim());

    for (const token of tokens) {
      if (/^\d+$/.test(token)) {
        parts.push(parseInt(token, 10));
      } else {
        parts.push(token);
      }
    }

    return parts;
  }

  /**
   * Remove error fields from container objects
   * Keep error only on leaf data fields (objects with value that are NOT containers)
   *
   * Containers have: id, path, value (where value is an object with nested fields)
   * Leaf fields have: id, path, value (where value is a primitive or simple data), confidence/source
   */
  private removeContainerErrors(obj: any): any {
    if (obj === null || obj === undefined) {
      return obj;
    }

    if (Array.isArray(obj)) {
      return obj.map((item) => this.removeContainerErrors(item));
    }

    if (typeof obj === "object") {
      // First, determine if this object itself is a container
      let isContainer = false;

      if (("id" in obj) && ("path" in obj) && ("value" in obj) && !("confidence" in obj)) {
        // Container if value is an array OR if value is an object with nested fields
        if (Array.isArray(obj.value)) {
          isContainer = true;
        } else if (typeof obj.value === "object" && obj.value !== null) {
          // Check if value contains nested objects with "value" key
          isContainer = Object.values(obj.value).some(v => v && typeof v === "object" && !Array.isArray(v) && "value" in v);
        }
      }

      const cleaned: any = {};

      for (const [key, value] of Object.entries(obj)) {
        // Skip error field if this is a container
        if (key === "error" && isContainer) {
          continue;
        }
        // Recursively clean nested objects
        cleaned[key] = this.removeContainerErrors(value);
      }

      return cleaned;
    }

    return obj;
  }

  /**
   * Remove validation metadata but keep core fields (id, confidence, source, path, value, error)
   */
  private cleanValidationFields(obj: any): any {
    if (obj === null || obj === undefined) {
      return obj;
    }

    if (Array.isArray(obj)) {
      return obj.map((item) => this.cleanValidationFields(item));
    }

    if (typeof obj === "object") {
      const cleaned: any = {};
      // Only remove these validation/internal fields, keep id, confidence, source, path
      const fieldsToRemove = new Set([
        "validationStatus",
        "validationTimestamp",
        "rounded",
        "original_value",
      ]);

      for (const [key, value] of Object.entries(obj)) {
        if (!fieldsToRemove.has(key)) {
          cleaned[key] = this.cleanValidationFields(value);
        }
      }

      return cleaned;
    }

    return obj;
  }

  /**
   * Deep copy an object
   */
  private deepCopy(obj: any): any {
    if (obj === null || typeof obj !== "object") {
      return obj;
    }

    if (obj instanceof Date) {
      return new Date(obj.getTime());
    }

    if (Array.isArray(obj)) {
      return obj.map((item) => this.deepCopy(item));
    }

    const copy: any = {};
    for (const [key, value] of Object.entries(obj)) {
      copy[key] = this.deepCopy(value);
    }

    return copy;
  }

  /**
   * Round all coordinate values in OCR data to 2 decimal places to save space
   */
  private roundOcrCoordinates(obj: any): any {
    if (obj === null || obj === undefined) {
      return obj;
    }

    // Round numbers to 2 decimal places
    if (typeof obj === "number") {
      return Math.round(obj * 100) / 100;
    }

    // Process arrays recursively
    if (Array.isArray(obj)) {
      return obj.map((item) => this.roundOcrCoordinates(item));
    }

    // Process objects recursively
    if (typeof obj === "object") {
      const rounded: any = {};
      for (const [key, value] of Object.entries(obj)) {
        rounded[key] = this.roundOcrCoordinates(value);
      }
      return rounded;
    }

    return obj;
  }
}
