/**
 * Condition Evaluator Interface - Strategy Pattern
 * @module services/approval/conditions/IConditionEvaluator
 */

import {
  RuleCondition,
  RuleOperator,
  ConditionEvaluationContext,
  ConditionEvaluationResult,
} from '../types';

/**
 * Interface for condition evaluators
 * Implements Strategy Pattern for extensible condition evaluation
 */
export interface IConditionEvaluator {
  /**
   * Get the operator this evaluator handles
   */
  readonly operator: RuleOperator;

  /**
   * Evaluate the condition against actual value
   * @param context - Evaluation context containing condition and actual value
   * @returns Evaluation result with pass/fail status and details
   */
  evaluate(context: ConditionEvaluationContext): ConditionEvaluationResult;

  /**
   * Validate that the condition value is appropriate for this operator
   * @param condition - The condition to validate
   * @returns true if valid, throws Error if invalid
   */
  validateCondition(condition: RuleCondition): boolean;
}

/**
 * Base abstract class for condition evaluators
 * Provides common functionality and template method pattern
 */
export abstract class BaseConditionEvaluator implements IConditionEvaluator {
  abstract readonly operator: RuleOperator;

  /**
   * Template method for evaluation
   */
  evaluate(context: ConditionEvaluationContext): ConditionEvaluationResult {
    const startTime = Date.now();
    const { condition, actualValue, caseSensitive } = context;

    try {
      // Validate condition first
      this.validateCondition(condition);

      // Perform the actual evaluation
      const passed = this.doEvaluate(actualValue, condition.value, caseSensitive);

      return {
        conditionId: condition.id,
        field: condition.field,
        operator: this.operator,
        expectedValue: condition.value,
        actualValue,
        passed,
        durationMs: Date.now() - startTime,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown evaluation error';
      return {
        conditionId: condition.id,
        field: condition.field,
        operator: this.operator,
        expectedValue: condition.value,
        actualValue,
        passed: false,
        errorMessage,
        durationMs: Date.now() - startTime,
      };
    }
  }

  /**
   * Abstract method to be implemented by concrete evaluators
   */
  protected abstract doEvaluate(
    actualValue: unknown,
    expectedValue: unknown,
    caseSensitive: boolean
  ): boolean;

  /**
   * Default validation - can be overridden by concrete classes
   */
  validateCondition(condition: RuleCondition): boolean {
    if (!condition.field || condition.field.trim() === '') {
      throw new Error('Condition field path is required');
    }
    if (condition.value === undefined) {
      throw new Error('Condition value is required');
    }
    return true;
  }

  /**
   * Helper: Normalize string for comparison
   */
  protected normalizeString(value: unknown, caseSensitive: boolean): string {
    const str = String(value ?? '');
    return caseSensitive ? str : str.toLowerCase();
  }

  /**
   * Helper: Safely convert to number
   */
  protected toNumber(value: unknown): number | null {
    if (value === null || value === undefined) return null;
    if (typeof value === 'number') return value;
    if (typeof value === 'string') {
      // Handle European number format (1.234,56 -> 1234.56)
      const normalized = value.replace(/\./g, '').replace(',', '.');
      const parsed = parseFloat(normalized);
      return isNaN(parsed) ? null : parsed;
    }
    return null;
  }

  /**
   * Helper: Check if value is empty
   */
  protected isEmpty(value: unknown): boolean {
    if (value === null || value === undefined) return true;
    if (typeof value === 'string') return value.trim() === '';
    if (Array.isArray(value)) return value.length === 0;
    if (typeof value === 'object') return Object.keys(value).length === 0;
    return false;
  }
}
