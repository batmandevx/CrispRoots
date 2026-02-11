export interface OptimizationContext {
  documentType: string;
  fieldCount: number;
  lineItemCount: number;
  hasMarkdownContent: boolean;
  hasOcrData: boolean;
  targetReduction: number; // 0.20 - 0.35
}

export interface OptimizationResult {
  optimized: string;
  tokensSaved: number;
  confidence: number; // 0-1, confidence that meaning is preserved
  applied: boolean;
  reason?: string;
}

export abstract class OptimizationStrategy {
  abstract readonly name: string;
  abstract readonly type: string;
  abstract readonly priority: number; // 1-10, higher = earlier execution

  abstract optimize(content: string, context: OptimizationContext): OptimizationResult;

  protected calculateConfidence(original: string, optimized: string): number {
    // Base confidence calculation
    const lengthRatio = optimized.length / original.length;

    // Heuristic: If we're reducing by more than 50%, confidence drops
    if (lengthRatio < 0.5) return 0.6;
    if (lengthRatio < 0.7) return 0.75;
    if (lengthRatio < 0.85) return 0.9;
    return 0.95;
  }

  /**
   * Estimate tokens saved based on character reduction
   * Approx 4 characters per token
   */
  protected estimateTokensSaved(originalLength: number, optimizedLength: number): number {
    return Math.floor((originalLength - optimizedLength) / 4);
  }
}
