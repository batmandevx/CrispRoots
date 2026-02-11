/**
 * Equality Evaluators - eq, neq operators
 * @module services/approval/conditions/evaluators/EqualityEvaluators
 */

import { RuleOperator } from '../../types';
import { BaseConditionEvaluator } from '../IConditionEvaluator';

/**
 * Equals Evaluator (eq)
 * Checks if actual value equals expected value
 */
export class EqualsEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'eq';

  protected doEvaluate(
    actualValue: unknown,
    expectedValue: unknown,
    caseSensitive: boolean
  ): boolean {
    // Handle null/undefined
    if (actualValue === null || actualValue === undefined) {
      return expectedValue === null || expectedValue === undefined;
    }

    // Number comparison
    if (typeof expectedValue === 'number') {
      const numActual = this.toNumber(actualValue);
      return numActual !== null && numActual === expectedValue;
    }

    // Boolean comparison
    if (typeof expectedValue === 'boolean') {
      if (typeof actualValue === 'boolean') return actualValue === expectedValue;
      if (typeof actualValue === 'string') {
        const lower = actualValue.toLowerCase();
        return expectedValue === (lower === 'true' || lower === '1' || lower === 'yes');
      }
      return Boolean(actualValue) === expectedValue;
    }

    // String comparison
    const actualStr = this.normalizeString(actualValue, caseSensitive);
    const expectedStr = this.normalizeString(expectedValue, caseSensitive);
    return actualStr === expectedStr;
  }
}

/**
 * Not Equals Evaluator (neq)
 * Checks if actual value does not equal expected value
 */
export class NotEqualsEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'neq';

  private equalsEvaluator = new EqualsEvaluator();

  protected doEvaluate(
    actualValue: unknown,
    expectedValue: unknown,
    caseSensitive: boolean
  ): boolean {
    // Reuse equals logic and negate
    return !this.equalsEvaluator['doEvaluate'](actualValue, expectedValue, caseSensitive);
  }
}
