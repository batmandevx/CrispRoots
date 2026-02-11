/**
 * Comparison Evaluators - gt, gte, lt, lte, between operators
 * @module services/approval/conditions/evaluators/ComparisonEvaluators
 */

import { RuleCondition, RuleOperator, RangeValue } from '../../types';
import { BaseConditionEvaluator } from '../IConditionEvaluator';

/**
 * Greater Than Evaluator (gt)
 */
export class GreaterThanEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'gt';

  protected doEvaluate(
    actualValue: unknown,
    expectedValue: unknown,
    _caseSensitive: boolean
  ): boolean {
    const numActual = this.toNumber(actualValue);
    const numExpected = this.toNumber(expectedValue);

    if (numActual === null || numExpected === null) {
      return false;
    }

    return numActual > numExpected;
  }

  validateCondition(condition: RuleCondition): boolean {
    super.validateCondition(condition);
    if (typeof condition.value !== 'number' && typeof condition.value !== 'string') {
      throw new Error(`Operator 'gt' requires a numeric value`);
    }
    return true;
  }
}

/**
 * Greater Than or Equals Evaluator (gte)
 */
export class GreaterThanOrEqualsEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'gte';

  protected doEvaluate(
    actualValue: unknown,
    expectedValue: unknown,
    _caseSensitive: boolean
  ): boolean {
    const numActual = this.toNumber(actualValue);
    const numExpected = this.toNumber(expectedValue);

    if (numActual === null || numExpected === null) {
      return false;
    }

    return numActual >= numExpected;
  }

  validateCondition(condition: RuleCondition): boolean {
    super.validateCondition(condition);
    if (typeof condition.value !== 'number' && typeof condition.value !== 'string') {
      throw new Error(`Operator 'gte' requires a numeric value`);
    }
    return true;
  }
}

/**
 * Less Than Evaluator (lt)
 */
export class LessThanEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'lt';

  protected doEvaluate(
    actualValue: unknown,
    expectedValue: unknown,
    _caseSensitive: boolean
  ): boolean {
    const numActual = this.toNumber(actualValue);
    const numExpected = this.toNumber(expectedValue);

    if (numActual === null || numExpected === null) {
      return false;
    }

    return numActual < numExpected;
  }

  validateCondition(condition: RuleCondition): boolean {
    super.validateCondition(condition);
    if (typeof condition.value !== 'number' && typeof condition.value !== 'string') {
      throw new Error(`Operator 'lt' requires a numeric value`);
    }
    return true;
  }
}

/**
 * Less Than or Equals Evaluator (lte)
 */
export class LessThanOrEqualsEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'lte';

  protected doEvaluate(
    actualValue: unknown,
    expectedValue: unknown,
    _caseSensitive: boolean
  ): boolean {
    const numActual = this.toNumber(actualValue);
    const numExpected = this.toNumber(expectedValue);

    if (numActual === null || numExpected === null) {
      return false;
    }

    return numActual <= numExpected;
  }

  validateCondition(condition: RuleCondition): boolean {
    super.validateCondition(condition);
    if (typeof condition.value !== 'number' && typeof condition.value !== 'string') {
      throw new Error(`Operator 'lte' requires a numeric value`);
    }
    return true;
  }
}

/**
 * Between Evaluator (between)
 * Checks if value is between min and max (inclusive)
 */
export class BetweenEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'between';

  protected doEvaluate(
    actualValue: unknown,
    expectedValue: unknown,
    _caseSensitive: boolean
  ): boolean {
    const numActual = this.toNumber(actualValue);
    const range = expectedValue as RangeValue;

    if (numActual === null) {
      return false;
    }

    return numActual >= range.min && numActual <= range.max;
  }

  validateCondition(condition: RuleCondition): boolean {
    super.validateCondition(condition);
    const value = condition.value;

    if (typeof value !== 'object' || value === null) {
      throw new Error(`Operator 'between' requires an object with min and max properties`);
    }

    const range = value as RangeValue;
    if (typeof range.min !== 'number' || typeof range.max !== 'number') {
      throw new Error(`Operator 'between' requires numeric min and max values`);
    }

    if (range.min > range.max) {
      throw new Error(`Operator 'between': min value cannot be greater than max`);
    }

    return true;
  }
}
