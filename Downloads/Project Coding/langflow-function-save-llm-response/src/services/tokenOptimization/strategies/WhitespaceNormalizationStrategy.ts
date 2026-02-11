import { OptimizationStrategy, OptimizationContext, OptimizationResult } from './OptimizationStrategy';

/**
 * Strategy: Whitespace Normalization
 *
 * Reduces token count by:
 * - Collapsing multiple newlines to single newline
 * - Removing leading/trailing whitespace per line
 * - Converting tabs to spaces
 * - Removing empty lines at start/end
 * - Normalizing multiple spaces to single space (except in code blocks)
 *
 * Expected savings: 40-60% of whitespace tokens
 */
export class WhitespaceNormalizationStrategy extends OptimizationStrategy {
  readonly name = 'WhitespaceNormalization';
  readonly type = 'whitespace';
  readonly priority = 10; // Run first

  private readonly codeBlockPattern = /```[\s\S]*?```/g;
  private readonly inlineCodePattern = /`[^`]+`/g;

  optimize(content: string, context: OptimizationContext): OptimizationResult {
    const originalLength = content.length;

    // Protect code blocks from normalization
    const codeBlocks: string[] = [];
    let processed = content.replace(this.codeBlockPattern, (match) => {
      codeBlocks.push(match);
      return `__CODE_BLOCK_${codeBlocks.length - 1}__`;
    });

    // Protect inline code
    const inlineCodes: string[] = [];
    processed = processed.replace(this.inlineCodePattern, (match) => {
      inlineCodes.push(match);
      return `__INLINE_CODE_${inlineCodes.length - 1}__`;
    });

    // Apply normalization
    processed = this.normalizeWhitespace(processed);

    // Restore code blocks
    codeBlocks.forEach((block, i) => {
      processed = processed.replace(`__CODE_BLOCK_${i}__`, block);
    });

    // Restore inline code
    inlineCodes.forEach((code, i) => {
      processed = processed.replace(`__INLINE_CODE_${i}__`, code);
    });

    const optimizedLength = processed.length;
    const tokensSaved = this.estimateTokensSaved(originalLength, optimizedLength);

    return {
      optimized: processed,
      tokensSaved,
      confidence: 0.99, // Very high confidence - whitespace doesn't affect meaning
      applied: tokensSaved > 0,
      reason: tokensSaved > 0 ? `Normalized whitespace, saved ~${tokensSaved} tokens` : 'No whitespace to normalize'
    };
  }

  private normalizeWhitespace(text: string): string {
    return text
      // Remove BOM and zero-width characters
      .replace(/^\uFEFF/, '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      // Normalize line endings
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      // Collapse 3+ newlines to 2 (preserve paragraph breaks)
      .replace(/\n{3,}/g, '\n\n')
      // Remove leading/trailing whitespace per line
      .split('\n')
      .map(line => line.trim())
      .join('\n')
      // Collapse multiple spaces to single (but not in tables)
      .replace(/([^|])  +/g, '$1 ')
      // Remove empty lines at start/end
      .replace(/^\n+/, '')
      .replace(/\n+$/, '');
  }
}
