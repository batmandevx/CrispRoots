import { InvocationContext } from "@azure/functions";

/**
 * Session information metadata
 */
export interface SessionInfo {
  sessionName: string;
  processingTimestamp: string;
  componentsProcessed: string[];
  fieldsPreserved: string[];
}

/**
 * Markdown content section
 */
export interface MarkdownContent {
  type: "markdown";
  content: string;
  wordCount: number;
}

/**
 * Table structure
 */
export interface TableData {
  headers: string[];
  rows: string[][];
  dimensions: {
    rows: number;
    columns: number;
  };
}

/**
 * Tables data section
 */
export interface TablesData {
  type: "tables";
  count: number;
  tables: TableData[];
  error?: string;
}

/**
 * Complete organized data output
 */
export interface OrganizedData {
  markdownContent?: MarkdownContent;
  tablesData?: TablesData;
  llmData?: any;
  combinedFields?: any;
  validationResults?: any;
  roundingResults?: any;
  custom?: any;
  sessionInfo: SessionInfo;
  [key: string]: any;  // Allow dynamic fields
}

/**
 * Prompt Data Extractor Component
 * Extracts and organizes ALL data from Azure OCR and validation pipeline without omissions
 * Equivalent to Langflow's PromptDataExtractor
 */
export class PromptDataExtractor {
  constructor(
    private context: InvocationContext,
    private sessionName?: string,
    private includeRawText: boolean = true,
    private simplifyOutput: boolean = false
  ) {}

  /**
   * Extract and organize all document data into structured format WITHOUT omissions
   */
  public extractAndOrganize(azureOutput: any, roundingData?: any): OrganizedData {
    try {
      const sessionName = this.sessionName || `Extraction_${new Date().toISOString().replace(/[:.]/g, "_")}`;

      if (!azureOutput) {
        this.context.error("❌ Azure OCR output missing");
        throw new Error("Azure output is required");
      }

      // Extract data from inputs
      const azureData = this.extractData(azureOutput);
      const roundingContent = roundingData ? this.extractData(roundingData) : {};

      // Create organized output structure
      const organizedOutput: OrganizedData = {
        sessionInfo: {
          sessionName,
          processingTimestamp: new Date().toISOString(),
          componentsProcessed: [],
          fieldsPreserved: [],
        },
      };

      // Extract content components from Azure data
      const markdownContent = this.extractMarkdownContent(azureData);
      const tablesData = this.extractTablesData(azureData);

      // Add markdown content
      if (markdownContent && this.includeRawText) {
        organizedOutput.markdownContent = {
          type: "markdown",
          content: markdownContent,
          wordCount: markdownContent.split(/\s+/).length,
        };
      }

      // Add tables data
      if (tablesData && tablesData.tables.length > 0) {
        organizedOutput.tablesData = tablesData;
      }

      // Process ALL rounding data fields WITHOUT omissions
      if (roundingContent && Object.keys(roundingContent).length > 0) {
        // Extract and clean llmData
        if ("llmData" in roundingContent) {
          const llmDataContent = roundingContent.llmData;
          if (this.simplifyOutput) {
            organizedOutput.llmData = this.stripAllMetadata(llmDataContent);
          } else {
            organizedOutput.llmData = llmDataContent;
          }
        }

        // Extract combinedFields - PRESERVE ALL DATA
        if ("combinedFields" in roundingContent) {
          organizedOutput.combinedFields = roundingContent.combinedFields;
        }

        // Extract validationResults - PRESERVE ALL DATA
        if ("validationResults" in roundingContent) {
          organizedOutput.validationResults = roundingContent.validationResults;
        }

        // Extract roundingResults - PRESERVE ALL DATA
        if ("roundingResults" in roundingContent) {
          organizedOutput.roundingResults = roundingContent.roundingResults;
        }

        // Extract custom field - CRITICAL: This was being omitted
        if ("custom" in roundingContent) {
          organizedOutput.custom = roundingContent.custom;
        }

        // Extract ANY other fields dynamically to ensure NO omissions
        for (const [key, value] of Object.entries(roundingContent)) {
          if (!["llmData", "combinedFields", "validationResults", "roundingResults", "custom"].includes(key)) {
            organizedOutput[key] = value;
          }
        }
      }

      // Update session metadata
      organizedOutput.sessionInfo.componentsProcessed = this.getProcessedComponents(roundingContent);
      organizedOutput.sessionInfo.fieldsPreserved = Object.keys(organizedOutput);

      // Generate comprehensive summary
      const summary = this.generateProcessingSummary(organizedOutput);
      this.context.log(summary);

      return organizedOutput;
    } catch (error: any) {
      this.context.error(`❌ Extraction Error: ${error.message}`);
      throw error;
    }
  }

  /**
   * Extract data from Data object or plain object
   */
  private extractData(input: any): any {
    if (!input) return {};

    // Check if it has a 'data' property
    if (input && typeof input === "object" && "data" in input) {
      return input.data;
    }

    return input;
  }

  /**
   * Recursively strip ALL metadata fields from LLM data structure
   */
  private stripAllMetadata(llmData: any): any {
    // Metadata fields to remove
    const metadataFields = new Set([
      "id", "confidence", "source", "rounded", "path", "timestamp",
      "validationStatus", "validationTimestamp", "type", "original_value",
      "error_code", "calculation_method", "confidence_scores",
    ]);

    if (llmData === null || llmData === undefined) {
      return llmData;
    }

    if (Array.isArray(llmData)) {
      return llmData.map((item) => this.stripAllMetadata(item));
    }

    if (typeof llmData === "object") {
      const cleaned: any = {};

      for (const [key, value] of Object.entries(llmData)) {
        // Skip metadata fields
        if (metadataFields.has(key)) {
          continue;
        }

        // If this has a 'value' key, extract it directly
        if (value && typeof value === "object" && "value" in value) {
          const innerValue = (value as any).value;

          // Recursively clean nested structures
          if (typeof innerValue === "object" && innerValue !== null) {
            if (Array.isArray(innerValue)) {
              cleaned[key] = innerValue.map((item) => this.stripAllMetadata(item));
            } else {
              cleaned[key] = this.stripAllMetadata(innerValue);
            }
          } else {
            cleaned[key] = innerValue;
          }
        }
        // Otherwise recursively process
        else if (typeof value === "object" && value !== null) {
          if (Array.isArray(value)) {
            cleaned[key] = value.map((item) => this.stripAllMetadata(item));
          } else {
            cleaned[key] = this.stripAllMetadata(value);
          }
        } else {
          cleaned[key] = value;
        }
      }

      return cleaned;
    }

    return llmData;
  }

  /**
   * Extract clean text content from Azure Document Intelligence output
   */
  private extractMarkdownContent(azureData: any): string {
    try {
      if (!azureData || typeof azureData !== "object") {
        return "";
      }

      // Primary content extraction path
      const result = azureData.result || {};
      const contents = result.contents || [];

      if (Array.isArray(contents) && contents.length > 0) {
        const markdown = contents[0].markdown || "";
        if (markdown) {
          return this.cleanTextContent(markdown);
        }
      }

      return "";
    } catch (error: any) {
      this.context.error(`Error extracting text content: ${error.message}`);
      return "";
    }
  }

  /**
   * Clean and format text content
   */
  private cleanTextContent(text: string): string {
    if (typeof text !== "string") {
      return String(text || "");
    }

    // Remove HTML comments
    text = text.replace(/<!--[\s\S]*?-->/g, "");

    // Normalize whitespace but preserve structure
    text = text.replace(/ +/g, " ");
    text = text.replace(/\n\n+/g, "\n\n");

    return text.trim();
  }

  /**
   * Extract tables from Azure Document Intelligence output
   */
  private extractTablesData(azureData: any): TablesData {
    try {
      const result = azureData.result || {};
      const contents = result.contents || [];

      if (!Array.isArray(contents)) {
        return { type: "tables", count: 0, tables: [] };
      }

      const allTables: TableData[] = [];

      for (const content of contents) {
        if (content && typeof content === "object" && "tables" in content) {
          const azureTables = content.tables;

          if (Array.isArray(azureTables)) {
            for (const azureTable of azureTables) {
              if (azureTable && typeof azureTable === "object" && "cells" in azureTable) {
                const processedTable = this.processAzureTable(azureTable);
                if (processedTable) {
                  allTables.push(processedTable);
                }
              }
            }
          }
        }
      }

      return {
        type: "tables",
        count: allTables.length,
        tables: allTables,
      };
    } catch (error: any) {
      return {
        type: "tables",
        count: 0,
        tables: [],
        error: `Table extraction failed: ${error.message}`,
      };
    }
  }

  /**
   * Convert Azure table cell data into standardized format
   */
  private processAzureTable(azureTable: any): TableData | null {
    try {
      const cells = azureTable.cells || [];
      if (!Array.isArray(cells) || cells.length === 0) {
        return null;
      }

      let rowCount = azureTable.rowCount || 0;
      let colCount = azureTable.columnCount || 0;

      if (rowCount === 0 || colCount === 0) {
        rowCount = Math.max(...cells.map((c: any) => (c.rowIndex || 0) + 1), 0);
        colCount = Math.max(...cells.map((c: any) => (c.columnIndex || 0) + 1), 0);
      }

      if (rowCount === 0 || colCount === 0) {
        return null;
      }

      // Create grid
      const grid: (string | null)[][] = Array.from({ length: rowCount }, () =>
        Array.from({ length: colCount }, () => null)
      );

      // Fill grid
      for (const cell of cells) {
        const rowIdx = cell.rowIndex || 0;
        const colIdx = cell.columnIndex || 0;
        const content = (cell.content || "").trim();

        if (rowIdx < rowCount && colIdx < colCount) {
          grid[rowIdx][colIdx] = content;
        }
      }

      // Extract headers and rows
      const headers: string[] = [];
      const rows: string[][] = [];

      if (rowCount > 0) {
        // First row as headers
        headers.push(...grid[0].map((cell) => cell || ""));

        // Rest as data rows
        for (let i = 1; i < rowCount; i++) {
          const cleanRow = grid[i].map((cell) => cell || "");
          // Only add non-empty rows
          if (cleanRow.some((cell) => cell.trim())) {
            rows.push(cleanRow);
          }
        }
      }

      // Only return if meaningful
      if (headers.length > 0 || rows.length > 0) {
        return {
          headers,
          rows,
          dimensions: { rows: rowCount, columns: colCount },
        };
      }

      return null;
    } catch (error) {
      this.context.error(`Error processing table: ${error}`);
      return null;
    }
  }

  /**
   * Get list of components that processed the data
   */
  private getProcessedComponents(roundingContent: any): string[] {
    const components: string[] = [];

    if (roundingContent?.llmData) {
      components.push("LLM_Data_Formatter");
    }
    if (roundingContent?.validationResults) {
      components.push("Rules_Validator");
    }
    if (roundingContent?.roundingResults) {
      components.push("Rounding_Engine");
    }
    if (roundingContent?.combinedFields) {
      components.push("Field_Combiner");
    }
    if (roundingContent?.custom) {
      components.push("Custom_Processor");
    }

    return components;
  }

  /**
   * Generate comprehensive processing summary
   */
  private generateProcessingSummary(organizedOutput: OrganizedData): string {
    const summaryParts: string[] = ["📊 Data Organized Successfully"];

    if (organizedOutput.tablesData && organizedOutput.tablesData.count > 0) {
      summaryParts.push(`📋 Tables: ${organizedOutput.tablesData.count} extracted`);
    }

    if (organizedOutput.llmData) {
      summaryParts.push("✅ LLM Data: Processed");
    }

    if (organizedOutput.combinedFields) {
      summaryParts.push("✅ Combined Fields: Preserved");
    }

    if (organizedOutput.validationResults) {
      summaryParts.push("✅ Validation Results: Included");
    }

    if (organizedOutput.roundingResults) {
      summaryParts.push("✅ Rounding Results: Included");
    }

    if (organizedOutput.custom) {
      summaryParts.push("✅ Custom Data: Preserved");
    }

    summaryParts.push(`📦 Total Fields: ${organizedOutput.sessionInfo.fieldsPreserved.length}`);

    return summaryParts.join("\n");
  }
}
