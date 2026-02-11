// Export main service and types
export { TokenOptimizationService } from './TokenOptimizationService';
export type { TokenOptimizationConfig, TokenOptimizationResult } from './TokenOptimizationService';

// Export config
export {
  defaultTokenOptimizationConfig,
  aggressiveTokenOptimizationConfig,
  conservativeTokenOptimizationConfig,
  getTokenOptimizationConfig,
} from './TokenOptimizationConfig';

// Export token counter
export { TokenCounter, TokenCount, CostEstimate } from './TokenCounter';

// Export analysis report
export { TokenAnalysisReport, TokenAnalysisReporter } from './TokenAnalysisReport';

// Export strategies
export { OptimizationStrategy, OptimizationContext, OptimizationResult } from './strategies/OptimizationStrategy';
export { WhitespaceNormalizationStrategy } from './strategies/WhitespaceNormalizationStrategy';
export { BoilerplateRemovalStrategy } from './strategies/BoilerplateRemovalStrategy';
export { SectionTruncationStrategy } from './strategies/SectionTruncationStrategy';
export { RedundantDataEliminationStrategy } from './strategies/RedundantDataEliminationStrategy';
export { SmartLineItemLimitingStrategy } from './strategies/SmartLineItemLimitingStrategy';
