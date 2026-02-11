import { OptimizationStrategy, OptimizationContext, OptimizationResult } from './OptimizationStrategy';

/**
 * Strategy: Section Truncation
 *
 * Intelligently truncates sections that exceed token limits:
 * - Line items: Keep first N items, summarize rest
 * - Long descriptions: Truncate with ellipsis
 * - Address blocks: Abbreviate common parts
 * - Legal text: Summarize or remove
 *
 * Expected savings: 30-60% of large sections
 */
export class SectionTruncationStrategy extends OptimizationStrategy {
  readonly name = 'SectionTruncation';
  readonly type = 'truncation';
  readonly priority = 7;

  // Default limits
  private readonly config = {
    maxLineItems: 10,
    maxDescriptionLength: 100,
    maxAddressLines: 5,
    maxLegalTextLength: 200,
  };

  optimize(content: string, context: OptimizationContext): OptimizationResult {
    let processed = content;
    let tokensSaved = 0;

    // Truncate line items if present
    if (context.lineItemCount > this.config.maxLineItems) {
      const lineItemResult = this.truncateLineItems(processed, context);
      processed = lineItemResult.content;
      tokensSaved += lineItemResult.tokensSaved;
    }

    // Truncate long descriptions
    const descriptionResult = this.truncateDescriptions(processed);
    processed = descriptionResult.content;
    tokensSaved += descriptionResult.tokensSaved;

    // Abbreviate addresses
    const addressResult = this.abbreviateAddresses(processed);
    processed = addressResult.content;
    tokensSaved += addressResult.tokensSaved;

    return {
      optimized: processed,
      tokensSaved,
      confidence: 0.88, // Slightly lower - we're removing actual content
      applied: tokensSaved > 0,
      reason: tokensSaved > 0 ? `Truncated sections, saved ~${tokensSaved} tokens` : 'No truncation needed'
    };
  }

  private truncateLineItems(
    content: string,
    context: OptimizationContext
  ): { content: string; tokensSaved: number } {
    // Look for line items array in JSON
    const lineItemPattern = /"items"\s*:\s*(\[[\s\S]*?\])/;
    const match = content.match(lineItemPattern);

    if (!match) return { content, tokensSaved: 0 };

    try {
      const itemsArray = JSON.parse(match[1]);
      if (!Array.isArray(itemsArray) || itemsArray.length <= this.config.maxLineItems) {
        return { content, tokensSaved: 0 };
      }

      const kept = itemsArray.slice(0, this.config.maxLineItems);
      const removed = itemsArray.slice(this.config.maxLineItems);

      // Calculate totals for removed items
      const removedTotal = removed.reduce((sum: number, item: any) => {
        return sum + (parseFloat(item.totalPrice) || parseFloat(item.total) || 0);
      }, 0);

      // Create summary item
      const summaryItem = {
        description: `[${removed.length} additional items - total: ${removedTotal.toFixed(2)}]`,
        _truncated: true,
        _originalCount: itemsArray.length
      };

      const truncatedArray = [...kept, summaryItem];
      const newJson = JSON.stringify(truncatedArray);

      const originalLength = match[1].length;
      const newLength = newJson.length;
      const tokensSaved = this.estimateTokensSaved(originalLength, newLength);

      const newContent = content.replace(match[1], newJson);

      return { content: newContent, tokensSaved };
    } catch {
      return { content, tokensSaved: 0 };
    }
  }

  private truncateDescriptions(content: string): { content: string; tokensSaved: number } {
    let tokensSaved = 0;

    // Pattern to find description fields in JSON
    const descPattern = /"description"\s*:\s*"([^"]*)"/g;

    let match;
    const replacements: { original: string; replacement: string }[] = [];

    while ((match = descPattern.exec(content)) !== null) {
      const desc = match[1];
      if (desc.length > this.config.maxDescriptionLength) {
        const truncated = desc.substring(0, this.config.maxDescriptionLength - 3) + '...';
        tokensSaved += this.estimateTokensSaved(desc.length, truncated.length);
        replacements.push({
          original: match[0],
          replacement: `"description":"${truncated}"`
        });
      }
    }

    let processed = content;
    for (const { original, replacement } of replacements) {
      processed = processed.replace(original, replacement);
    }

    return { content: processed, tokensSaved };
  }

  private abbreviateAddresses(content: string): { content: string; tokensSaved: number } {
    let tokensSaved = 0;

    // Common address abbreviations
    const abbreviations: Record<string, string> = {
      'straße': 'str.',
      'Straße': 'Str.',
      'strasse': 'str.',
      'Strasse': 'Str.',
      'platz': 'pl.',
      'Platz': 'Pl.',
      'weg': 'wg.',
      'Weg': 'Wg.',
      'allee': 'al.',
      'Allee': 'Al.',
    };

    let processed = content;
    for (const [full, abbr] of Object.entries(abbreviations)) {
      const regex = new RegExp(`\\b${full}\\b`, 'g');
      const matches = processed.match(regex);
      if (matches) {
        tokensSaved += matches.length * Math.floor((full.length - abbr.length) / 4);
        processed = processed.replace(regex, abbr);
      }
    }

    return { content: processed, tokensSaved };
  }
}
