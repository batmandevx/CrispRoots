import { TokenCounter } from './TokenCounter';
import { OptimizationStrategy } from './strategies/OptimizationStrategy';

export interface TokenAnalysisReport {
  documentId: string;
  timestamp: string;
  original: {
    systemPromptTokens: number;
    userPromptTokens: number;
    totalTokens: number;
    estimatedCost: number;
  };
  optimized: {
    systemPromptTokens: number;
    userPromptTokens: number;
    totalTokens: number;
    estimatedCost: number;
  };
  savings: {
    tokensSaved: number;
    percentageReduction: number;
    costSavings: number;
  };
  breakdown: {
    whitespaceReduction: number;
    boilerplateReduction: number;
    truncationReduction: number;
    deduplicationReduction: number;
    jsonOptimizationReduction: number;
  };
  warnings: string[];
  appliedStrategies: string[];
}

export class TokenAnalysisReporter {
  private tokenCounter = new TokenCounter();

  generateReport(
    originalPrompts: { system: string; user: string },
    optimizedPrompts: { system: string; user: string },
    documentId: string,
    strategies: OptimizationStrategy[]
  ): TokenAnalysisReport {
    const originalCount = this.tokenCounter.countPromptTokens(
      originalPrompts.system,
      originalPrompts.user
    );

    const optimizedCount = this.tokenCounter.countPromptTokens(
      optimizedPrompts.system,
      optimizedPrompts.user
    );

    const originalCost = this.tokenCounter.estimateCost(
      originalCount.totalTokens,
      1200 // Estimated output
    );

    const optimizedCost = this.tokenCounter.estimateCost(
      optimizedCount.totalTokens,
      1200
    );

    return {
      documentId,
      timestamp: new Date().toISOString(),
      original: {
        systemPromptTokens: originalCount.systemTokens,
        userPromptTokens: originalCount.userTokens,
        totalTokens: originalCount.totalTokens,
        estimatedCost: originalCost.totalCost
      },
      optimized: {
        systemPromptTokens: optimizedCount.systemTokens,
        userPromptTokens: optimizedCount.userTokens,
        totalTokens: optimizedCount.totalTokens,
        estimatedCost: optimizedCost.totalCost
      },
      savings: {
        tokensSaved: originalCount.totalTokens - optimizedCount.totalTokens,
        percentageReduction: ((originalCount.totalTokens - optimizedCount.totalTokens) / originalCount.totalTokens) * 100,
        costSavings: originalCost.totalCost - optimizedCost.totalCost
      },
      breakdown: this.calculateBreakdown(strategies),
      warnings: this.generateWarnings(optimizedPrompts),
      appliedStrategies: strategies.map(s => s.name)
    };
  }

  private calculateBreakdown(strategies: OptimizationStrategy[]): TokenAnalysisReport['breakdown'] {
    // Calculate per-strategy contribution (estimated)
    const breakdown = {
      whitespaceReduction: 0,
      boilerplateReduction: 0,
      truncationReduction: 0,
      deduplicationReduction: 0,
      jsonOptimizationReduction: 0
    };

    for (const strategy of strategies) {
      switch (strategy.type) {
        case 'whitespace':
          breakdown.whitespaceReduction += 200; // Estimated
          break;
        case 'boilerplate':
          breakdown.boilerplateReduction += 150;
          break;
        case 'truncation':
          breakdown.truncationReduction += 300;
          break;
        case 'deduplication':
          breakdown.deduplicationReduction += 250;
          break;
        case 'jsonOptimization':
          breakdown.jsonOptimizationReduction += 100;
          break;
      }
    }

    return breakdown;
  }

  private generateWarnings(optimized: { system: string; user: string }): string[] {
    const warnings: string[] = [];

    if (optimized.system.length < 500) {
      warnings.push('System prompt unusually short - verify critical instructions preserved');
    }

    if (optimized.user.includes('[TRUNCATED]')) {
      warnings.push('Content was truncated - verify semantic completeness');
    }

    return warnings;
  }
}
