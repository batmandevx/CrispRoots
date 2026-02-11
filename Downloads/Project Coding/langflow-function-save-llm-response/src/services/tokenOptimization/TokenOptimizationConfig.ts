import { TokenOptimizationConfig } from './TokenOptimizationService';

/**
 * Default configuration for token optimization
 */
export const defaultTokenOptimizationConfig: TokenOptimizationConfig = {
  targetReduction: 0.25, // Target 25% reduction
  maxReduction: 0.40,    // Never exceed 40% reduction
  minConfidence: 0.85,   // Minimum confidence threshold

  enabledStrategies: {
    whitespaceNormalization: true,
    boilerplateRemoval: true,
    sectionTruncation: true,
    deduplication: true,
    jsonOptimization: false, // Disabled by default
    truncation: true,
  },

  safetyLimits: {
    maxOptimizationAttempts: 3,
    minAcceptableConfidence: 0.80,
    preserveSystemPromptIntegrity: true,
  },
};

/**
 * Aggressive configuration for maximum savings
 * Use with caution - verify output quality
 */
export const aggressiveTokenOptimizationConfig: TokenOptimizationConfig = {
  ...defaultTokenOptimizationConfig,
  targetReduction: 0.35,
  maxReduction: 0.50,
  minConfidence: 0.80,
  enabledStrategies: {
    ...defaultTokenOptimizationConfig.enabledStrategies,
    jsonOptimization: true,
  },
};

/**
 * Conservative configuration for maximum safety
 * Use when output quality is critical
 */
export const conservativeTokenOptimizationConfig: TokenOptimizationConfig = {
  ...defaultTokenOptimizationConfig,
  targetReduction: 0.15,
  maxReduction: 0.25,
  minConfidence: 0.92,
  enabledStrategies: {
    whitespaceNormalization: true,
    boilerplateRemoval: true,
    sectionTruncation: false,
    deduplication: false,
    jsonOptimization: false,
    truncation: false,
  },
};

/**
 * Get configuration based on environment
 */
export function getTokenOptimizationConfig(environment: string): TokenOptimizationConfig {
  switch (environment) {
    case 'production':
      return defaultTokenOptimizationConfig;
    case 'staging':
      return aggressiveTokenOptimizationConfig; // Test aggressive settings
    case 'development':
      return conservativeTokenOptimizationConfig;
    default:
      return defaultTokenOptimizationConfig;
  }
}
