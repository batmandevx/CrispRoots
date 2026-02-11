import { InvocationContext } from "@azure/functions";

/**
 * Parser mode options
 */
export enum ParserMode {
  PARSER = "Parser",      // Template-based parsing
  STRINGIFY = "Stringify", // Convert to string
}

/**
 * DataFrame-like structure
 */
export interface DataFrame {
  columns: string[];
  data: any[][];
}

/**
 * Data object structure
 */
export interface Data {
  data: Record<string, any>;
  text?: string;
}

/**
 * Parser Component
 * Format a DataFrame or Data object into text using a template.
 * Enable 'Stringify' to convert input into a readable string instead.
 * Equivalent to Langflow's ParserComponent
 */
export class Parser {
  private mode: ParserMode;
  private pattern: string;
  private separator: string;
  private cleanData: boolean;

  constructor(
    private context: InvocationContext,
    config?: {
      mode?: ParserMode;
      pattern?: string;
      separator?: string;
      cleanData?: boolean;
    }
  ) {
    this.mode = config?.mode || ParserMode.PARSER;
    this.pattern = config?.pattern || "Text: {text}";
    this.separator = config?.separator || "\n";
    this.cleanData = config?.cleanData !== false; // Default true
  }

  /**
   * Parse all rows/items into a single text or convert input to string if 'stringify' is enabled
   */
  public parseCombinedText(inputData: any): string {
    try {
      // Early return for stringify option
      if (this.mode === ParserMode.STRINGIFY) {
        return this.convertToString(inputData);
      }

      const { dataFrame, data } = this.cleanArgs(inputData);

      const lines: string[] = [];

      if (dataFrame) {
        // Process DataFrame
        for (const row of dataFrame.data) {
          const rowDict = this.rowToDict(dataFrame.columns, row);
          const formattedText = this.formatPattern(this.pattern, rowDict);
          lines.push(formattedText);
        }
      } else if (data) {
        // Process Data object
        const formattedText = this.formatPattern(this.pattern, data.data);
        lines.push(formattedText);
      }

      const combinedText = lines.join(this.separator);
      this.context.log(`📝 Parsed ${lines.length} items`);
      return combinedText;
    } catch (error: any) {
      this.context.error(`❌ Parse Error: ${error.message}`);
      throw error;
    }
  }

  /**
   * Prepare arguments based on input type
   */
  private cleanArgs(inputData: any): { dataFrame?: DataFrame; data?: Data } {
    // Handle list of Data objects (not supported)
    if (Array.isArray(inputData) && inputData.every((item) => this.isData(item))) {
      throw new Error("List of Data objects is not supported");
    }

    // Handle DataFrame
    if (this.isDataFrame(inputData)) {
      return { dataFrame: inputData };
    }

    // Handle Data object
    if (this.isData(inputData)) {
      return { data: inputData };
    }

    // Handle dict with 'data' property
    if (inputData && typeof inputData === "object" && "data" in inputData) {
      try {
        // Check if it's a DataFrame structure
        if ("columns" in inputData) {
          return { dataFrame: inputData as DataFrame };
        }
        // Likely a Data object
        return { data: inputData as Data };
      } catch (error) {
        throw new Error(`Invalid structured input provided: ${error}`);
      }
    }

    throw new Error(`Unsupported input type: ${typeof inputData}. Expected DataFrame or Data.`);
  }

  /**
   * Convert DataFrame row to dictionary
   */
  private rowToDict(columns: string[], row: any[]): Record<string, any> {
    const dict: Record<string, any> = {};
    for (let i = 0; i < columns.length; i++) {
      dict[columns[i]] = row[i];
    }
    return dict;
  }

  /**
   * Format pattern with values from dictionary
   * Uses {key} syntax for variable substitution
   */
  private formatPattern(pattern: string, values: Record<string, any>): string {
    let result = pattern;

    // Replace all {key} with corresponding values
    for (const [key, value] of Object.entries(values)) {
      const placeholder = `{${key}}`;
      const replacement = value !== null && value !== undefined ? String(value) : "";
      result = result.split(placeholder).join(replacement);
    }

    return result;
  }

  /**
   * Check if input is a DataFrame
   */
  private isDataFrame(input: any): input is DataFrame {
    return (
      input &&
      typeof input === "object" &&
      "columns" in input &&
      "data" in input &&
      Array.isArray(input.columns) &&
      Array.isArray(input.data)
    );
  }

  /**
   * Check if input is a Data object
   */
  private isData(input: any): input is Data {
    return (
      input &&
      typeof input === "object" &&
      "data" in input &&
      typeof input.data === "object" &&
      !Array.isArray(input.data)
    );
  }

  /**
   * Safely convert input data to string
   */
  private safeConvert(data: any): string {
    try {
      if (typeof data === "string") {
        return data;
      }

      // Handle Data object with text property
      if (data && typeof data === "object" && "text" in data) {
        return String(data.text);
      }

      // Handle Data object
      if (this.isData(data)) {
        return JSON.stringify(data.data, null, 2);
      }

      // Handle DataFrame
      if (this.isDataFrame(data)) {
        if (this.cleanData) {
          // Clean DataFrame before converting
          data = this.cleanDataFrame(data);
        }
        return this.dataFrameToMarkdown(data);
      }

      return String(data);
    } catch (error) {
      throw new Error(`Error converting data: ${error}`);
    }
  }

  /**
   * Clean DataFrame by removing empty rows and lines
   */
  private cleanDataFrame(df: DataFrame): DataFrame {
    const cleanedData: any[][] = [];

    for (const row of df.data) {
      // Check if row is not all null/undefined/empty
      const hasValue = row.some((cell) => {
        if (cell === null || cell === undefined) return false;
        if (typeof cell === "string" && cell.trim() === "") return false;
        return true;
      });

      if (hasValue) {
        // Clean each cell
        const cleanedRow = row.map((cell) => {
          if (typeof cell === "string") {
            // Remove empty lines
            cell = cell.replace(/^\s*$/gm, "");
            // Replace multiple newlines with single newline
            cell = cell.replace(/\n+/g, "\n");
          }
          return cell;
        });
        cleanedData.push(cleanedRow);
      }
    }

    return {
      columns: df.columns,
      data: cleanedData,
    };
  }

  /**
   * Convert DataFrame to markdown table format
   */
  private dataFrameToMarkdown(df: DataFrame): string {
    if (df.data.length === 0) {
      return "";
    }

    const lines: string[] = [];

    // Header row
    lines.push(`| ${df.columns.join(" | ")} |`);

    // Separator row
    lines.push(`| ${df.columns.map(() => "---").join(" | ")} |`);

    // Data rows
    for (const row of df.data) {
      const cells = row.map((cell) => {
        if (cell === null || cell === undefined) return "";
        return String(cell).replace(/\|/g, "\\|"); // Escape pipes
      });
      lines.push(`| ${cells.join(" | ")} |`);
    }

    return lines.join("\n");
  }

  /**
   * Convert input data to string with proper error handling
   */
  private convertToString(inputData: any): string {
    let result = "";

    if (Array.isArray(inputData)) {
      result = inputData.map((item) => this.safeConvert(item)).join("\n");
    } else {
      result = this.safeConvert(inputData);
    }

    this.context.log(`📄 Converted to string with length: ${result.length}`);
    return result;
  }
}
