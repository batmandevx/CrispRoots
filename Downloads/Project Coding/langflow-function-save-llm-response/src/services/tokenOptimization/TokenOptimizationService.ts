import { InvocationContext } from '@azure/functions';
import { TokenCounter } from './TokenCounter';
import { TokenAnalysisReporter, TokenAnalysisReport } from './TokenAnalysisReport';
import { OptimizationStrategy, OptimizationContext } from './strategies/OptimizationStrategy';
import { WhitespaceNormalizationStrategy } from './strategies/WhitespaceNormalizationStrategy';
import { BoilerplateRemovalStrategy } from './strategies/BoilerplateRemovalStrategy';
import { SectionTruncationStrategy } from './strategies/SectionTruncationStrategy';
import { RedundantDataEliminationStrategy } from './strategies/RedundantDataEliminationStrategy';
import { SmartLineItemLimitingStrategy } from './strategies/SmartLineItemLimitingStrategy';

export interface TokenOptimizationConfig {
  // Target token reduction (0.20 - 0.35)
  targetReduction: number;

  // Maximum acceptable reduction (safety limit)
  maxReduction: number;

  // Minimum confidence threshold for optimization
  minConfidence: number;

  // Enable/disable specific strategies
  enabledStrategies: {
    whitespaceNormalization: boolean;
    boilerplateRemoval: boolean;
    sectionTruncation: boolean;
    deduplication: boolean;
    jsonOptimization: boolean;
    truncation: boolean;
  };

  // Safety limits
  safetyLimits: {
    maxOptimizationAttempts: number;
    minAcceptableConfidence: number;
    preserveSystemPromptIntegrity: boolean;
  };
}

export interface TokenOptimizationResult {
  success: boolean;
  original: {
    systemPrompt: string;
    userPrompt: string;
    totalTokens: number;
  };
  optimized: {
    systemPrompt: string;
    userPrompt: string;
    totalTokens: number;
  };
  savings: {
    tokens: number;
    percentage: number;
    estimatedCostSavings: number;
  };
  report: TokenAnalysisReport;
  appliedStrategies: string[];
  warnings: string[];
  errors: string[];
}

/**
 * TokenOptimizationService
 *
 * Pre-processes prompts to reduce token count while preserving semantic meaning.
 * Uses multiple strategies in a pipeline to achieve 20-30% token reduction.
 *
 * Safety guarantees:
 * - Never reduces tokens below minConfidence threshold
 * - Never applies optimization if it would break JSON structure
 * - Preserves critical system prompt instructions
 * - Falls back to original prompts if optimization fails
 */
export class TokenOptimizationService {
  private readonly tokenCounter: TokenCounter;
  private readonly reporter: TokenAnalysisReporter;
  private readonly strategies: OptimizationStrategy[];
  private readonly config: TokenOptimizationConfig;

  constructor(
    private readonly context: InvocationContext,
    config?: Partial<TokenOptimizationConfig>
  ) {
    this.tokenCounter = new TokenCounter();
    this.reporter = new TokenAnalysisReporter();

    // Default configuration
    this.config = {
      targetReduction: 0.25,
      maxReduction: 0.40,
      minConfidence: 0.85,
      enabledStrategies: {
        whitespaceNormalization: true,
        boilerplateRemoval: true,
        sectionTruncation: true,
        deduplication: true,
        jsonOptimization: false, // Disabled by default - too aggressive
        truncation: true,
      },
      safetyLimits: {
        maxOptimizationAttempts: 3,
        minAcceptableConfidence: 0.80,
        preserveSystemPromptIntegrity: true,
      },
      ...config,
    };

    // Initialize strategies in priority order
    this.strategies = this.initializeStrategies();
  }

  /**
   * Main entry point: Optimize prompts for token efficiency
   */
  async optimizePrompts(
    systemPrompt: string,
    userPrompt: string,
    documentMetadata: {
      documentType: string;
      fieldCount: number;
      lineItemCount: number;
      hasMarkdownContent: boolean;
      hasOcrData: boolean;
      documentId: string;
    }
  ): Promise<TokenOptimizationResult> {
    const startTime = Date.now();

    this.context.log(`Starting token optimization for document ${documentMetadata.documentId}`);

    // Count original tokens
    const originalCount = this.tokenCounter.countPromptTokens(systemPrompt, userPrompt);

    // Create optimization context
    const optContext: OptimizationContext = {
      documentType: documentMetadata.documentType,
      fieldCount: documentMetadata.fieldCount,
      lineItemCount: documentMetadata.lineItemCount,
      hasMarkdownContent: documentMetadata.hasMarkdownContent,
      hasOcrData: documentMetadata.hasOcrData,
      targetReduction: this.config.targetReduction,
    };

    // Apply optimizations
    let optimizedSystem = systemPrompt;
    let optimizedUser = userPrompt;
    const appliedStrategies: string[] = [];
    const warnings: string[] = [];
    const errors: string[] = [];

    try {
      // Optimize system prompt (conservative)
      const systemResult = await this.optimizeSystemPrompt(systemPrompt, optContext);
      optimizedSystem = systemResult.optimized;
      if (systemResult.applied) {
        appliedStrategies.push(...systemResult.strategies);
      }

      // Optimize user prompt (more aggressive)
      const userResult = await this.optimizeUserPrompt(userPrompt, optContext);
      optimizedUser = userResult.optimized;
      if (userResult.applied) {
        appliedStrategies.push(...userResult.strategies);
      }

      // Validate optimization
      const validation = this.validateOptimization(
        { system: systemPrompt, user: userPrompt },
        { system: optimizedSystem, user: optimizedUser },
        appliedStrategies
      );

      warnings.push(...validation.warnings);
      errors.push(...validation.errors);

      // If validation fails, fall back to original
      if (!validation.valid) {
        this.context.warn(`Optimization validation failed, using original prompts`, {
          errors: validation.errors,
        });
        optimizedSystem = systemPrompt;
        optimizedUser = userPrompt;
      }

    } catch (error: any) {
      this.context.error(`Token optimization failed: ${error}`, {
        documentId: documentMetadata.documentId,
      });
      errors.push(`Optimization error: ${error}`);
      // Fall back to original
      optimizedSystem = systemPrompt;
      optimizedUser = userPrompt;
    }

    // Count optimized tokens
    const optimizedCount = this.tokenCounter.countPromptTokens(optimizedSystem, optimizedUser);

    // Calculate savings
    const tokensSaved = originalCount.totalTokens - optimizedCount.totalTokens;
    const percentageSaved = (tokensSaved / originalCount.totalTokens) * 100;

    // Estimate cost savings
    const originalCost = this.tokenCounter.estimateCost(originalCount.totalTokens, 1200);
    const optimizedCost = this.tokenCounter.estimateCost(optimizedCount.totalTokens, 1200);
    const costSavings = originalCost.totalCost - optimizedCost.totalCost;

    // Generate report
    const report = this.reporter.generateReport(
      { system: systemPrompt, user: userPrompt },
      { system: optimizedSystem, user: optimizedUser },
      documentMetadata.documentId,
      this.strategies.filter(s => appliedStrategies.includes(s.name))
    );

    const duration = Date.now() - startTime;

    this.context.log(`Token optimization complete`, {
      documentId: documentMetadata.documentId,
      originalTokens: originalCount.totalTokens,
      optimizedTokens: optimizedCount.totalTokens,
      tokensSaved,
      percentageSaved: percentageSaved.toFixed(2) + '%',
      costSavings: costSavings.toFixed(4),
      duration: `${duration}ms`,
      strategies: appliedStrategies,
    });

    return {
      success: errors.length === 0,
      original: {
        systemPrompt,
        userPrompt,
        totalTokens: originalCount.totalTokens,
      },
      optimized: {
        systemPrompt: optimizedSystem,
        userPrompt: optimizedUser,
        totalTokens: optimizedCount.totalTokens,
      },
      savings: {
        tokens: tokensSaved,
        percentage: percentageSaved,
        estimatedCostSavings: costSavings,
      },
      report,
      appliedStrategies,
      warnings,
      errors,
    };
  }

  /**
   * Optimize system prompt (conservative approach)
   */
  private async optimizeSystemPrompt(
    prompt: string,
    context: OptimizationContext
  ): Promise<{ optimized: string; applied: boolean; strategies: string[] }> {
    let optimized = prompt;
    const applied: string[] = [];

    // Only apply whitespace normalization to system prompt (safest)
    if (this.config.enabledStrategies.whitespaceNormalization) {
      const strategy = new WhitespaceNormalizationStrategy();
      const result = strategy.optimize(optimized, context);

      if (result.applied && result.confidence >= this.config.minConfidence) {
        optimized = result.optimized;
        applied.push(strategy.name);
      }
    }

    // Apply boilerplate removal (safe for system prompt)
    if (this.config.enabledStrategies.boilerplateRemoval) {
      const strategy = new BoilerplateRemovalStrategy();
      const result = strategy.optimize(optimized, context);

      if (result.applied && result.confidence >= this.config.minConfidence) {
        optimized = result.optimized;
        applied.push(strategy.name);
      }
    }

    return { optimized, applied: applied.length > 0, strategies: applied };
  }

  /**
   * Optimize user prompt (more aggressive)
   */
  private async optimizeUserPrompt(
    prompt: string,
    context: OptimizationContext
  ): Promise<{ optimized: string; applied: boolean; strategies: string[] }> {
    let optimized = prompt;
    const applied: string[] = [];

    // Apply all enabled strategies in priority order
    const strategiesToApply = this.strategies.filter(s =>
      this.config.enabledStrategies[s.type as keyof typeof this.config.enabledStrategies]
    );

    for (const strategy of strategiesToApply) {
      // Skip strategies already applied to system prompt
      if (strategy.name === 'WhitespaceNormalization' && applied.includes('WhitespaceNormalization')) {
        continue;
      }

      const result = strategy.optimize(optimized, context);

      if (result.applied && result.confidence >= this.config.minConfidence) {
        optimized = result.optimized;
        applied.push(strategy.name);
      }
    }

    return { optimized, applied: applied.length > 0, strategies: applied };
  }

  /**
   * Validate that optimization didn't break anything
   */
  private validateOptimization(
    original: { system: string; user: string },
    optimized: { system: string; user: string },
    strategies: string[]
  ): { valid: boolean; warnings: string[]; errors: string[] } {
    const warnings: string[] = [];
    const errors: string[] = [];

    // Check that optimized prompts are not empty
    if (!optimized.system.trim()) {
      errors.push('Optimized system prompt is empty');
    }
    if (!optimized.user.trim()) {
      errors.push('Optimized user prompt is empty');
    }

    // Check JSON validity if applicable
    if (original.user.trim().startsWith('{')) {
      try {
        JSON.parse(original.user);
        try {
          JSON.parse(optimized.user);
        } catch {
          errors.push('Optimization broke JSON structure in user prompt');
        }
      } catch {
        // Original wasn't valid JSON, skip this check
      }
    }

    // Check for critical system prompt elements
    const criticalElements = [
      'function',
      'JSON',
      'calculateVatAmount',
      'determineBUSchluessel',
    ];

    for (const element of criticalElements) {
      if (original.system.includes(element) && !optimized.system.includes(element)) {
        errors.push(`Critical element '${element}' removed from system prompt`);
      }
    }

    // Check reduction percentage
    const originalLength = original.system.length + original.user.length;
    const optimizedLength = optimized.system.length + optimized.user.length;
    const reduction = (originalLength - optimizedLength) / originalLength;

    if (reduction > this.config.maxReduction) {
      warnings.push(`Reduction of ${(reduction * 100).toFixed(1)}% exceeds maximum ${(this.config.maxReduction * 100).toFixed(0)}%`);
    }

    // Check confidence
    const avgConfidence = this.calculateAverageConfidence(strategies);
    if (avgConfidence < this.config.safetyLimits.minAcceptableConfidence) {
      warnings.push(`Average confidence ${avgConfidence.toFixed(2)} below threshold ${this.config.safetyLimits.minAcceptableConfidence}`);
    }

    return {
      valid: errors.length === 0,
      warnings,
      errors,
    };
  }

  private calculateAverageConfidence(strategies: string[]): number {
    if (strategies.length === 0) return 1;

    const confidenceMap: Record<string, number> = {
      'WhitespaceNormalization': 0.99,
      'BoilerplateRemoval': 0.95,
      'SectionTruncation': 0.88,
      'RedundantDataElimination': 0.92,
      'JsonOptimization': 0.90,
      'SmartLineItemLimiting': 0.92,
    };

    const total = strategies.reduce((sum, s) => sum + (confidenceMap[s] || 0.8), 0);
    return total / strategies.length;
  }

  private initializeStrategies(): OptimizationStrategy[] {
    const strategies: OptimizationStrategy[] = [
      new WhitespaceNormalizationStrategy(),
      new BoilerplateRemovalStrategy(),
      new RedundantDataEliminationStrategy(),
      new SectionTruncationStrategy(),
      new SmartLineItemLimitingStrategy(),
    ];

    // Sort by priority (higher first)
    return strategies.sort((a, b) => b.priority - a.priority);
  }
}
