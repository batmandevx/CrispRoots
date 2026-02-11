/**
 * Array Evaluators - in, notIn operators
 * @module services/approval/conditions/evaluators/ArrayEvaluators
 */

import { RuleCondition, RuleOperator } from '../../types';
import { BaseConditionEvaluator } from '../IConditionEvaluator';

/**
 * In Array Evaluator (in)
 * Checks if actual value is in the expected array
 */
export class InArrayEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'in';

  protected doEvaluate(
    actualValue: unknown,
    expectedValue: unknown,
    caseSensitive: boolean
  ): boolean {
    if (!Array.isArray(expectedValue)) {
      return false;
    }

    // Handle null/undefined actual value
    if (actualValue === null || actualValue === undefined) {
      return expectedValue.some(v => v === null || v === undefined);
    }

    // For number comparison
    if (expectedValue.every(v => typeof v === 'number')) {
      const numActual = this.toNumber(actualValue);
      if (numActual !== null) {
        return expectedValue.includes(numActual);
      }
    }

    // String comparison with case sensitivity
    const actualStr = this.normalizeString(actualValue, caseSensitive);
    return expectedValue.some(v => {
      const expectedStr = this.normalizeString(v, caseSensitive);
      return actualStr === expectedStr;
    });
  }

  validateCondition(condition: RuleCondition): boolean {
    super.validateCondition(condition);
    if (!Array.isArray(condition.value)) {
      throw new Error(`Operator 'in' requires an array value`);
    }
    if (condition.value.length === 0) {
      throw new Error(`Operator 'in' requires a non-empty array`);
    }
    return true;
  }
}

/**
 * Not In Array Evaluator (notIn)
 * Checks if actual value is NOT in the expected array
 */
export class NotInArrayEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'notIn';

  private inArrayEvaluator = new InArrayEvaluator();

  protected doEvaluate(
    actualValue: unknown,
    expectedValue: unknown,
    caseSensitive: boolean
  ): boolean {
    return !this.inArrayEvaluator['doEvaluate'](actualValue, expectedValue, caseSensitive);
  }

  validateCondition(condition: RuleCondition): boolean {
    super.validateCondition(condition);
    if (!Array.isArray(condition.value)) {
      throw new Error(`Operator 'notIn' requires an array value`);
    }
    if (condition.value.length === 0) {
      throw new Error(`Operator 'notIn' requires a non-empty array`);
    }
    return true;
  }
}
