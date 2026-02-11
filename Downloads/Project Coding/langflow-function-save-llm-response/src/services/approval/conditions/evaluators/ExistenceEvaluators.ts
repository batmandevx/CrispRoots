/**
 * Existence Evaluators - exists, notExists, isEmpty, isNotEmpty operators
 * @module services/approval/conditions/evaluators/ExistenceEvaluators
 */

import { RuleCondition, RuleOperator } from '../../types';
import { BaseConditionEvaluator } from '../IConditionEvaluator';

/**
 * Exists Evaluator (exists)
 * Checks if field exists and is not null/undefined
 */
export class ExistsEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'exists';

  protected doEvaluate(
    actualValue: unknown,
    _expectedValue: unknown,
    _caseSensitive: boolean
  ): boolean {
    return actualValue !== null && actualValue !== undefined;
  }

  validateCondition(condition: RuleCondition): boolean {
    // Exists operator doesn't require a specific value
    if (!condition.field || condition.field.trim() === '') {
      throw new Error('Condition field path is required');
    }
    return true;
  }
}

/**
 * Not Exists Evaluator (notExists)
 * Checks if field is null/undefined
 */
export class NotExistsEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'notExists';

  protected doEvaluate(
    actualValue: unknown,
    _expectedValue: unknown,
    _caseSensitive: boolean
  ): boolean {
    return actualValue === null || actualValue === undefined;
  }

  validateCondition(condition: RuleCondition): boolean {
    if (!condition.field || condition.field.trim() === '') {
      throw new Error('Condition field path is required');
    }
    return true;
  }
}

/**
 * Is Empty Evaluator (isEmpty)
 * Checks if value is empty (null, undefined, empty string, empty array, empty object)
 */
export class IsEmptyEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'isEmpty';

  protected doEvaluate(
    actualValue: unknown,
    _expectedValue: unknown,
    _caseSensitive: boolean
  ): boolean {
    return this.isEmpty(actualValue);
  }

  validateCondition(condition: RuleCondition): boolean {
    if (!condition.field || condition.field.trim() === '') {
      throw new Error('Condition field path is required');
    }
    return true;
  }
}

/**
 * Is Not Empty Evaluator (isNotEmpty)
 * Checks if value is not empty
 */
export class IsNotEmptyEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'isNotEmpty';

  protected doEvaluate(
    actualValue: unknown,
    _expectedValue: unknown,
    _caseSensitive: boolean
  ): boolean {
    return !this.isEmpty(actualValue);
  }

  validateCondition(condition: RuleCondition): boolean {
    if (!condition.field || condition.field.trim() === '') {
      throw new Error('Condition field path is required');
    }
    return true;
  }
}
