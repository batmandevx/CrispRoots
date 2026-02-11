import { InvocationContext } from "@azure/functions";

/**
 * Error Field Adder Component
 * Add error fields exclusively to llmData structures, leaving OCR and other sections untouched
 * Equivalent to Langflow's ErrorFieldAdderComponent
 */
export class ErrorFieldAdder {
  constructor(
    private context: InvocationContext,
    private preserveExistingErrors: boolean = true,
    private errorFieldValue: any = null
  ) {}

  /**
   * Add error fields to llmData section only
   */
  public addErrorFieldsLlmOnly(dataMergerOutput: any): any {
    try {
      // Make a deep copy to avoid modifying original data
      const modifiedData = this.deepCopy(dataMergerOutput);

      if (!modifiedData || typeof modifiedData !== "object") {
        this.context.error("Input data must be an object");
        return dataMergerOutput;
      }

      // Check for llmData section
      if (!("llmData" in modifiedData)) {
        const availableKeys = Object.keys(modifiedData);
        this.context.warn(
          `No 'llmData' section found. Available sections: ${availableKeys.join(", ")}`
        );
        return modifiedData;
      }

      // Process ONLY the llmData section
      const llmData = modifiedData.llmData;

      if (!llmData || typeof llmData !== "object") {
        this.context.error(`llmData must be an object, got ${typeof llmData}`);
        return modifiedData;
      }

      // Add error fields recursively to llmData
      const fieldsModified = this.addErrorFieldsRecursive(
        llmData,
        this.errorFieldValue,
        this.preserveExistingErrors
      );

      this.context.log(
        `🔧 Error fields added to llmData: ${fieldsModified} fields modified`
      );

      return modifiedData;
    } catch (error: any) {
      this.context.error(`Error adding error fields: ${error.message}`);
      return dataMergerOutput;
    }
  }

  /**
   * Recursively add error fields to all nested structures in llmData
   * Handles both structured {value: ...} format AND simple key-value pairs
   */
  private addErrorFieldsRecursive(
    obj: any,
    errorVal: any,
    preserveExisting: boolean
  ): number {
    let fieldsCount = 0;

    if (!obj || typeof obj !== "object") {
      return 0;
    }

    // Add error field to current level if it's a data object
    if (this.shouldAddErrorField(obj, preserveExisting)) {
      obj.error = errorVal;
      fieldsCount++;
    }

    // Recursively process all nested structures
    for (const [key, value] of Object.entries(obj)) {
      // Skip metadata keys
      if (key === "error") {
        continue;
      }

      if (value && typeof value === "object") {
        if (Array.isArray(value)) {
          // Process each item in array
          for (const item of value) {
            if (item && typeof item === "object") {
              // Add error to array item if applicable
              if (this.shouldAddErrorField(item, preserveExisting)) {
                item.error = errorVal;
                fieldsCount++;
              }

              // Recursively process nested structures in array item
              fieldsCount += this.addErrorFieldsRecursive(
                item,
                errorVal,
                preserveExisting
              );
            }
          }
        } else {
          // Recursively process nested dict
          fieldsCount += this.addErrorFieldsRecursive(
            value,
            errorVal,
            preserveExisting
          );
        }
      }
    }

    return fieldsCount;
  }

  /**
   * Determine if error field should be added to this object
   * Only add to leaf data fields (objects with a "value" key), not containers
   */
  private shouldAddErrorField(obj: any, preserveExisting: boolean): boolean {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
      return false;
    }

    // Don't add if error already exists and we're preserving
    if (preserveExisting && "error" in obj) {
      return false;
    }

    // Don't add to empty dicts
    if (Object.keys(obj).length === 0) {
      return false;
    }

    // Don't add if only key is 'error'
    const keys = Object.keys(obj);
    if (keys.length === 1 && keys[0] === "error") {
      return false;
    }

    // ONLY add error to leaf data fields (objects that have a "value" key)
    // This excludes containers like invoice, vendor, customer sections
    if (!("value" in obj)) {
      return false;
    }

    // Add error field to data fields
    return true;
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
}
