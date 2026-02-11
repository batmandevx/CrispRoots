import { OptimizationStrategy, OptimizationContext, OptimizationResult } from './OptimizationStrategy';

/**
 * Strategy: Redundant Data Elimination
 *
 * Removes duplicate information that appears in multiple formats:
 * - OCR data + markdown content (keep markdown only)
 * - Calculated totals when line items present
 * - Redundant address components
 * - Duplicate vendor info in header and footer
 *
 * Expected savings: 20-40% when redundancy exists
 */
export class RedundantDataEliminationStrategy extends OptimizationStrategy {
  readonly name = 'RedundantDataElimination';
  readonly type = 'deduplication';
  readonly priority = 8;

  optimize(content: string, context: OptimizationContext): OptimizationResult {
    let processed = content;
    let tokensSaved = 0;

    // Remove OCR data if markdown is present (LLM can parse markdown)
    if (context.hasMarkdownContent && context.hasOcrData) {
      const ocrRemoval = this.removeOcrData(processed);
      processed = ocrRemoval.content;
      tokensSaved += ocrRemoval.tokensSaved;
    }

    // Remove calculated fields when source data present
    const calcRemoval = this.removeCalculatedFields(processed);
    processed = calcRemoval.content;
    tokensSaved += calcRemoval.tokensSaved;

    // Deduplicate addresses
    const addrDedup = this.deduplicateAddresses(processed);
    processed = addrDedup.content;
    tokensSaved += addrDedup.tokensSaved;

    return {
      optimized: processed,
      tokensSaved,
      confidence: 0.92,
      applied: tokensSaved > 0,
      reason: tokensSaved > 0 ? `Eliminated redundant data, saved ~${tokensSaved} tokens` : 'No redundancy found'
    };
  }

  private removeOcrData(content: string): { content: string; tokensSaved: number } {
    // Find and remove OCR data section by parsing to ensure proper matching
    const ocrDataIndex = content.indexOf('"ocrData"');
    if (ocrDataIndex === -1) return { content, tokensSaved: 0 };

    // Find the start of the value (after the colon)
    const colonIndex = content.indexOf(':', ocrDataIndex);
    if (colonIndex === -1) return { content, tokensSaved: 0 };

    // Find the matching closing brace for the object
    let braceCount = 0;
    let inString = false;
    let escapeNext = false;
    let endIndex = -1;

    for (let i = colonIndex + 1; i < content.length; i++) {
      const char = content[i];

      if (escapeNext) {
        escapeNext = false;
        continue;
      }

      if (char === '\\') {
        escapeNext = true;
        continue;
      }

      if (char === '"' && !inString) {
        inString = true;
        continue;
      }

      if (char === '"' && inString) {
        inString = false;
        continue;
      }

      if (inString) continue;

      if (char === '{') {
        braceCount++;
      } else if (char === '}') {
        braceCount--;
        if (braceCount === 0) {
          endIndex = i;
          break;
        }
      }
    }

    if (endIndex === -1) return { content, tokensSaved: 0 };

    // Check if there's a comma after the closing brace
    const afterBrace = content.substring(endIndex + 1).trim();
    const hasComma = afterBrace.startsWith(',');

    const fullMatch = content.substring(ocrDataIndex, endIndex + 1);
    const tokensSaved = Math.floor(fullMatch.length / 4);

    const replacement = hasComma
      ? '"ocrData":"[REMOVED - see markdownContent]"'
      : '"ocrData":"[REMOVED - see markdownContent]"';

    const newContent = content.substring(0, ocrDataIndex) + replacement + content.substring(endIndex + 1 + (hasComma ? 1 : 0));

    return { content: newContent, tokensSaved };
  }

  private removeCalculatedFields(content: string): { content: string; tokensSaved: number } {
    let tokensSaved = 0;
    let processed = content;

    // Fields that can be calculated from line items
    const redundantFields = [
      { pattern: /"subTotal"\s*:\s*[\d.]+/, name: 'subTotal' },
      { pattern: /"vatTotal"\s*:\s*[\d.]+/, name: 'vatTotal' },
      { pattern: /"totalAmount"\s*:\s*[\d.]+/, name: 'totalAmount' },
      { pattern: /"totalNet"\s*:\s*[\d.]+/, name: 'totalNet' },
      { pattern: /"totalGross"\s*:\s*[\d.]+/, name: 'totalGross' },
    ];

    // Only remove if line items are present
    if (content.includes('"items"') || content.includes('"lineItems"')) {
      for (const field of redundantFields) {
        const match = processed.match(field.pattern);
        if (match) {
          tokensSaved += Math.floor(match[0].length / 4);
          processed = processed.replace(field.pattern, `"${field.name}":"[CALCULATED]"`);
        }
      }
    }

    return { content: processed, tokensSaved };
  }

  private deduplicateAddresses(content: string): { content: string; tokensSaved: number } {
    // This is a simplified version - in production, use fuzzy matching
    let tokensSaved = 0;

    // Pattern to find vendor addresses
    const vendorPattern = /"vendor"\s*:\s*\{[\s\S]*?"address"\s*:\s*"([^"]*)"[\s\S]*?\}/;
    const customerPattern = /"customer"\s*:\s*\{[\s\S]*?"address"\s*:\s*"([^"]*)"[\s\S]*?\}/;

    const vendorMatch = content.match(vendorPattern);
    const customerMatch = content.match(customerPattern);

    if (vendorMatch && customerMatch) {
      // Check if they're the same (simplified check)
      if (this.addressesSimilar(vendorMatch[1], customerMatch[1])) {
        // Mark customer address as duplicate
        const replacement = customerMatch[0].replace(
          customerMatch[1],
          '[SAME AS VENDOR]'
        );
        tokensSaved += Math.floor(customerMatch[1].length / 4);
        content = content.replace(customerMatch[0], replacement);
      }
    }

    return { content, tokensSaved };
  }

  private addressesSimilar(addr1: string, addr2: string): boolean {
    const normalize = (s: string) =>
      s.toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .substring(0, 20);

    return normalize(addr1) === normalize(addr2);
  }
}
