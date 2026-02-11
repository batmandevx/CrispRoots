import { OptimizationStrategy, OptimizationContext, OptimizationResult } from './OptimizationStrategy';

/**
 * Strategy: Smart Line Item Limiting
 *
 * Intelligently limits line items while preserving important ones:
 * - Keep items with highest amounts (likely to be significant)
 * - Keep items with unusual VAT rates (need verification)
 * - Keep first N items (usually most important)
 * - Summarize remaining items with totals only
 *
 * Expected savings: 50-70% when many line items
 */
export class SmartLineItemLimitingStrategy extends OptimizationStrategy {
  readonly name = 'SmartLineItemLimiting';
  readonly type = 'truncation';
  readonly priority = 6;

  // Configuration
  private readonly config = {
    defaultLimit: 10,
    minLimit: 5,
    maxLimit: 20,
    preserveHighValueItems: true,
    preserveUnusualVatItems: true,
  };

  optimize(content: string, context: OptimizationContext): OptimizationResult {
    // Find line items in the content
    const itemsMatch = content.match(/"items"\s*:\s*(\[[\s\S]*?\])/);
    if (!itemsMatch) {
      return {
        optimized: content,
        tokensSaved: 0,
        confidence: 1,
        applied: false,
        reason: 'No line items found'
      };
    }

    try {
      const items: any[] = JSON.parse(itemsMatch[1]);

      if (items.length <= this.config.defaultLimit) {
        return {
          optimized: content,
          tokensSaved: 0,
          confidence: 1,
          applied: false,
          reason: `Only ${items.length} items, within limit`
        };
      }

      const limit = this.calculateDynamicLimit(context);
      const selectedItems = this.selectImportantItems(items, limit);
      const remainingItems = items.filter(item => !selectedItems.includes(item));

      // Create summary for remaining items
      const summary = this.createSummary(remainingItems);
      const finalItems = [...selectedItems, summary];

      // Replace in content
      const newItemsJson = JSON.stringify(finalItems);
      const originalLength = itemsMatch[1].length;
      const newLength = newItemsJson.length;
      const tokensSaved = this.estimateTokensSaved(originalLength, newLength);

      const optimized = content.replace(itemsMatch[1], newItemsJson);

      return {
        optimized,
        tokensSaved,
        confidence: 0.92,
        applied: true,
        reason: `Limited ${items.length} items to ${finalItems.length} (with summary)`
      };
    } catch {
      return {
        optimized: content,
        tokensSaved: 0,
        confidence: 1,
        applied: false,
        reason: 'Failed to parse items'
      };
    }
  }

  private calculateDynamicLimit(context: OptimizationContext): number {
    // Adjust limit based on total field count
    if (context.fieldCount > 50) {
      return this.config.minLimit;
    }
    if (context.fieldCount < 20) {
      return this.config.maxLimit;
    }
    return this.config.defaultLimit;
  }

  private selectImportantItems(items: any[], limit: number): any[] {
    const scored = items.map((item, index) => ({
      item,
      index,
      score: this.calculateItemScore(item, index, items.length)
    }));

    // Sort by score descending
    scored.sort((a, b) => b.score - a.score);

    // Take top N, then sort back by original index
    const selected = scored.slice(0, limit);
    selected.sort((a, b) => a.index - b.index);

    return selected.map(s => s.item);
  }

  private calculateItemScore(item: any, index: number, totalCount: number): number {
    let score = 0;

    // Position score (earlier items more important)
    score += (totalCount - index) / totalCount * 30;

    // Amount score (higher amounts more important)
    const amount = parseFloat(item.totalPrice || item.total || item.amount || 0);
    if (amount > 1000) score += 40;
    else if (amount > 500) score += 30;
    else if (amount > 100) score += 20;
    else score += 10;

    // VAT rate uniqueness (unusual VAT rates need verification)
    const vatRate = parseFloat(item.vatRate || item.vat || 0);
    if (vatRate !== 19 && vatRate !== 0) {
      score += 25; // Unusual VAT rate - keep for verification
    }

    return score;
  }

  private createSummary(items: any[]): any {
    const total = items.reduce((sum, item) => {
      return sum + parseFloat(item.totalPrice || item.total || item.amount || 0);
    }, 0);

    const vatGroups: Record<string, number> = {};
    for (const item of items) {
      const vat = item.vatRate || item.vat || 'unknown';
      vatGroups[vat] = (vatGroups[vat] || 0) +
        parseFloat(item.totalPrice || item.total || item.amount || 0);
    }

    return {
      description: `[${items.length} additional items - total: ${total.toFixed(2)}]`,
      _truncated: true,
      _summary: {
        count: items.length,
        total,
        vatBreakdown: vatGroups
      }
    };
  }
}
