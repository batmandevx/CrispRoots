import { InvocationContext } from "@azure/functions";

/**
 * OCR Data Extractor Component
 * Extracts OCR data from Azure AI output and formats like rawData structure
 * Output format: { "ocrData": { "p": [...pages] } }
 * Each page: { "n": pageNum, "w": width, "h": height, "ws": [[word, [bbox]], ...] }
 */

export interface OcrExtractorConfig {
  defaultWidth?: number;
  defaultHeight?: number;
  defaultPage?: number;
}

export interface OcrPage {
  n: number; // page number
  w: number; // width
  h: number; // height
  ws: Array<[string, number[]]>; // words: [text, [x1,y1,x2,y2,x3,y3,x4,y4]]
}

export interface OcrData {
  p: OcrPage[]; // pages array
}

export interface OcrExtractorResult {
  ocrData: OcrData;
  pageCount: number;
  wordCount: number;
}

export class OcrExtractor {
  private defaultWidth: number;
  private defaultHeight: number;
  private defaultPage: number;

  constructor(
    private context: InvocationContext,
    config?: OcrExtractorConfig
  ) {
    this.defaultWidth = config?.defaultWidth ?? 8.2639;
    this.defaultHeight = config?.defaultHeight ?? 11.6944;
    this.defaultPage = config?.defaultPage ?? 1;
  }

  /**
   * Extract OCR data from Azure AI output
   */
  public extract(azureOutput: any): OcrExtractorResult {
    try {
      this.context.log("📄 Extracting OCR data from Azure output...");

      // Extract OCR data from Azure output
      const ocrData = this.extractOcrFromAzure(azureOutput);

      // Calculate statistics
      const pageCount = ocrData.p.length;
      const wordCount = ocrData.p.reduce((sum, page) => sum + page.ws.length, 0);

      this.context.log(`✅ OCR extracted: ${pageCount} pages, ${wordCount} words`);

      return {
        ocrData,
        pageCount,
        wordCount,
      };
    } catch (error) {
      this.context.error("❌ OCR extraction failed:", error);
      throw error;
    }
  }

  /**
   * Extract and format OCR data from Azure AI output - supports multi-page
   */
  private extractOcrFromAzure(azureData: any): OcrData {
    const ocrResult: OcrData = { p: [] };

    // Navigate to the OCR content in Azure output
    const result = azureData?.result || {};

    // Try to find pages in contents (Azure AI structure)
    let pagesData: any[] = [];

    if (result.contents && Array.isArray(result.contents) && result.contents.length > 0) {
      const content = result.contents[0];
      pagesData = content.pages || [];
    }

    // Process each page with its own words
    if (pagesData.length > 0) {
      for (const pageData of pagesData) {
        const pageOcr: OcrPage = {
          n: pageData.pageNumber ?? this.defaultPage,
          w: pageData.width ?? this.defaultWidth,
          h: pageData.height ?? this.defaultHeight,
          ws: [],
        };

        // Extract words from THIS page's words array
        const pageWords = pageData.words || [];
        for (const wordData of pageWords) {
          const wordEntry = this.formatWordOcr(wordData);
          if (wordEntry) {
            pageOcr.ws.push(wordEntry);
          }
        }

        // Add page to result (maintains structure for multi-page documents)
        ocrResult.p.push(pageOcr);
      }
    }

    return ocrResult;
  }

  /**
   * Format a single word with its bounding box
   * Returns: [word_text, [x1,y1,x2,y2,x3,y3,x4,y4]]
   */
  private formatWordOcr(wordData: any): [string, number[]] | null {
    if (!wordData || typeof wordData !== "object") {
      return null;
    }

    // Extract word content
    const wordText = wordData.content || "";
    if (!wordText) {
      return null;
    }

    // Try to extract from source first (Azure AI format)
    const source = wordData.source || "";
    if (source) {
      const bbox = this.parseSourceCoordinates(source);
      if (bbox) {
        return [wordText, bbox];
      }
    }

    // Fallback: Extract bounding box coordinates from other fields
    const bbox = this.extractBoundingBox(wordData);
    if (bbox) {
      return [wordText, bbox];
    }

    return null;
  }

  /**
   * Extract bounding box coordinates from word data
   * Returns: [x1,y1,x2,y2,x3,y3,x4,y4]
   */
  private extractBoundingBox(wordData: any): number[] | null {
    // Check for polygon (most accurate)
    if (wordData.polygon) {
      const polygon = wordData.polygon;
      if (Array.isArray(polygon) && polygon.length >= 8) {
        // Convert polygon points to flat array
        return polygon.slice(0, 8);
      } else if (Array.isArray(polygon) && polygon.length === 4) {
        // Convert 4 points to flat array
        const bbox: number[] = [];
        for (const point of polygon) {
          if (typeof point === "object" && point !== null) {
            bbox.push(point.x ?? 0, point.y ?? 0);
          } else if (Array.isArray(point) && point.length >= 2) {
            bbox.push(point[0], point[1]);
          }
        }
        if (bbox.length === 8) {
          return bbox;
        }
      }
    }

    // Check for boundingBox
    if (wordData.boundingBox) {
      const bbox = wordData.boundingBox;
      if (Array.isArray(bbox) && bbox.length >= 8) {
        return bbox.slice(0, 8);
      }
    }

    // Check for spans with bounding regions
    if (wordData.spans && Array.isArray(wordData.spans)) {
      for (const span of wordData.spans) {
        if (span.boundingRegions && Array.isArray(span.boundingRegions)) {
          for (const region of span.boundingRegions) {
            if (region.polygon && Array.isArray(region.polygon) && region.polygon.length >= 8) {
              return region.polygon.slice(0, 8);
            }
          }
        }
      }
    }

    return null;
  }

  /**
   * Parse coordinates from source string like 'D(1,0.6328,4.4663,1.0313,4.4663,1.0313,4.6753,0.6328,4.6753)'
   * Returns: [x1,y1,x2,y2,x3,y3,x4,y4]
   */
  private parseSourceCoordinates(source: string): number[] | null {
    if (typeof source !== "string") {
      return null;
    }

    // Pattern to match the coordinate format
    const pattern = /D\([^,]+,([0-9.]+),([0-9.]+),([0-9.]+),([0-9.]+),([0-9.]+),([0-9.]+),([0-9.]+),([0-9.]+)\)/;
    const match = source.match(pattern);

    if (match) {
      try {
        // Extract the 8 coordinates
        const coords = [
          parseFloat(match[1]),
          parseFloat(match[2]),
          parseFloat(match[3]),
          parseFloat(match[4]),
          parseFloat(match[5]),
          parseFloat(match[6]),
          parseFloat(match[7]),
          parseFloat(match[8]),
        ];
        return coords;
      } catch (error) {
        return null;
      }
    }

    return null;
  }

  /**
   * Get the page number for a word
   */
  private getWordPage(wordData: any): number {
    // Check spans for page information
    if (wordData.spans && Array.isArray(wordData.spans)) {
      for (const span of wordData.spans) {
        if (span.boundingRegions && Array.isArray(span.boundingRegions)) {
          for (const region of span.boundingRegions) {
            if (region.pageNumber !== undefined) {
              return region.pageNumber;
            }
          }
        }
      }
    }

    // Check for direct page number
    if (wordData.pageNumber !== undefined) {
      return wordData.pageNumber;
    }

    // Default to configured default page
    return this.defaultPage;
  }
}
