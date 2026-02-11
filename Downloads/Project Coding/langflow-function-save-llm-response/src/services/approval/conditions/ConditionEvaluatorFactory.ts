/**
 * Condition Evaluator Factory - Factory Pattern Implementation
 * Creates and manages condition evaluators for different operators
 * @module services/approval/conditions/ConditionEvaluatorFactory
 */

import { RuleOperator } from '../types';
import { IConditionEvaluator } from './IConditionEvaluator';
import {
  EqualsEvaluator,
  NotEqualsEvaluator,
  GreaterThanEvaluator,
  GreaterThanOrEqualsEvaluator,
  LessThanEvaluator,
  LessThanOrEqualsEvaluator,
  BetweenEvaluator,
  ContainsEvaluator,
  NotContainsEvaluator,
  StartsWithEvaluator,
  EndsWithEvaluator,
  RegexEvaluator,
  InArrayEvaluator,
  NotInArrayEvaluator,
  ExistsEvaluator,
  NotExistsEvaluator,
  IsEmptyEvaluator,
  IsNotEmptyEvaluator,
} from './evaluators';

/**
 * Factory for creating condition evaluators
 * Implements Singleton pattern for efficient reuse
 */
export class ConditionEvaluatorFactory {
  private static instance: ConditionEvaluatorFactory | null = null;
  private readonly evaluators: Map<RuleOperator, IConditionEvaluator>;

  private constructor() {
    this.evaluators = new Map();
    this.registerBuiltInEvaluators();
  }

  /**
   * Get singleton instance
   */
  static getInstance(): ConditionEvaluatorFactory {
    if (!ConditionEvaluatorFactory.instance) {
      ConditionEvaluatorFactory.instance = new ConditionEvaluatorFactory();
    }
    return ConditionEvaluatorFactory.instance;
  }

  /**
   * Reset singleton instance (useful for testing)
   */
  static resetInstance(): void {
    ConditionEvaluatorFactory.instance = null;
  }

  /**
   * Register all built-in evaluators
   */
  private registerBuiltInEvaluators(): void {
    // Equality operators
    this.register(new EqualsEvaluator());
    this.register(new NotEqualsEvaluator());

    // Comparison operators
    this.register(new GreaterThanEvaluator());
    this.register(new GreaterThanOrEqualsEvaluator());
    this.register(new LessThanEvaluator());
    this.register(new LessThanOrEqualsEvaluator());
    this.register(new BetweenEvaluator());

    // String operators
    this.register(new ContainsEvaluator());
    this.register(new NotContainsEvaluator());
    this.register(new StartsWithEvaluator());
    this.register(new EndsWithEvaluator());
    this.register(new RegexEvaluator());

    // Array operators
    this.register(new InArrayEvaluator());
    this.register(new NotInArrayEvaluator());

    // Existence operators
    this.register(new ExistsEvaluator());
    this.register(new NotExistsEvaluator());
    this.register(new IsEmptyEvaluator());
    this.register(new IsNotEmptyEvaluator());
  }

  /**
   * Register a custom evaluator
   * @param evaluator - The evaluator to register
   * @param overwrite - Whether to overwrite existing evaluator for same operator
   */
  register(evaluator: IConditionEvaluator, overwrite = false): void {
    if (this.evaluators.has(evaluator.operator) && !overwrite) {
      throw new Error(`Evaluator for operator '${evaluator.operator}' is already registered`);
    }
    this.evaluators.set(evaluator.operator, evaluator);
  }

  /**
   * Get evaluator for a specific operator
   * @param operator - The operator to get evaluator for
   * @throws Error if operator is not supported
   */
  getEvaluator(operator: RuleOperator): IConditionEvaluator {
    const evaluator = this.evaluators.get(operator);
    if (!evaluator) {
      throw new Error(`Unsupported operator: ${operator}. Available operators: ${this.getSupportedOperators().join(', ')}`);
    }
    return evaluator;
  }

  /**
   * Check if an operator is supported
   */
  hasEvaluator(operator: RuleOperator): boolean {
    return this.evaluators.has(operator);
  }

  /**
   * Get list of all supported operators
   */
  getSupportedOperators(): RuleOperator[] {
    return Array.from(this.evaluators.keys());
  }

  /**
   * Get count of registered evaluators
   */
  getEvaluatorCount(): number {
    return this.evaluators.size;
  }
}

/**
 * Convenience function to get evaluator factory instance
 */
export function getEvaluatorFactory(): ConditionEvaluatorFactory {
  return ConditionEvaluatorFactory.getInstance();
}
