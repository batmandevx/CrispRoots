import { InvocationContext } from "@azure/functions";

/**
 * OCR data in compact format
 */
export interface OcrData {
  p: any[];
  [key: string]: any;
}

/**
 * Merged data result combining OCR + Final JSON
 */
export interface MergedData {
  ocr: OcrData;
  llmData?: any;
  combinedFields?: any;
  validationResults?: any;
  roundingResults?: any;
  [key: string]: any;  // Allow dynamic fields from final JSON
}

/**
 * Data Merger Component
 * Combines OCR + Final JSON - preserves ALL original structure without modifications
 * Equivalent to Langflow's DataMergerComponent
 */
export class DataMerger {
  constructor(private context: InvocationContext) {}

  /**
   * Preserve-everything merge: Combines OCR + Final JSON without ANY modifications.
   * Returns: { "ocr": {...}, "llmData": {...}, "combinedFields": {...}, ...everything else }
   */
  public mergePreserving(ocrData: any, finalJson: any): MergedData {
    try {
      // Extract OCR data
      const ocrContent = this.getOcrData(ocrData);

      // Extract final JSON (preserve complete structure)
      const finalData = this.getFinalJsonData(finalJson);

      // Create output: OCR + everything from final JSON
      const result: MergedData = {
        ocr: ocrContent,
      };

      // Add ALL fields from final JSON without modification
      for (const [key, value] of Object.entries(finalData)) {
        result[key] = this.deepCopy(value);
      }

      // Count sections for summary
      const sections = Object.keys(result);

      this.context.log(
        `✅ Merged: ${sections.length} sections preserved (${sections.join(", ")})`
      );

      return result;
    } catch (error: any) {
      this.context.error(`❌ Merge Error: ${error.message}`);
      throw error;
    }
  }

  /**
   * Extract OCR data in compact 'p' format (pages array)
   */
  private getOcrData(input: any): OcrData {
    if (!input) {
      return { p: [] };
    }

    // Get raw OCR data
    const raw = this.extractData(input);

    if (!raw || typeof raw !== "object") {
      return { p: [] };
    }

    // Handle different OCR formats
    // Format 1: {"ocrData": {"p": [...]}}
    if ("ocrData" in raw && typeof raw.ocrData === "object") {
      const pages = raw.ocrData.p || [];
      return { p: Array.isArray(pages) ? pages : [] };
    }

    // Format 2: {"p": [...]} - preferred format
    if ("p" in raw) {
      const pages = raw.p || [];
      return { p: Array.isArray(pages) ? pages : [] };
    }

    // Format 3: {"pages": [...]} - convert to "p"
    if ("pages" in raw && Array.isArray(raw.pages)) {
      return { p: raw.pages };
    }

    // Format 4: Already in correct format or unknown
    return raw as OcrData;
  }

  /**
   * Extract final JSON data - preserve EVERYTHING
   */
  private getFinalJsonData(input: any): Record<string, any> {
    if (!input) {
      return {};
    }

    // Get raw final JSON
    const final = this.extractData(input);

    if (!final || typeof final !== "object" || Array.isArray(final)) {
      return {};
    }

    // Return complete data without ANY modifications
    return final;
  }

  /**
   * Extract data from Data object or plain object
   */
  private extractData(input: any): any {
    if (!input) return null;

    // Check if it has a 'data' property
    if (input && typeof input === "object" && "data" in input) {
      return input.data;
    }

    return input;
  }

  /**
   * Deep copy an object to avoid mutations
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
