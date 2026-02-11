/**
 * String Evaluators - contains, notContains, startsWith, endsWith, regex operators
 * @module services/approval/conditions/evaluators/StringEvaluators
 */

import { RuleCondition, RuleOperator } from '../../types';
import { BaseConditionEvaluator } from '../IConditionEvaluator';

/**
 * Contains Evaluator (contains)
 * Checks if string contains substring
 * 
 * Supports:
 * - Single string value: Check if actual contains expected
 * - Array of strings: Check if actual contains ANY of the expected values
 */
export class ContainsEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'contains';

  protected doEvaluate(
    actualValue: unknown,
    expectedValue: unknown,
    caseSensitive: boolean
  ): boolean {
    if (actualValue === null || actualValue === undefined) {
      return false;
    }

    const actualStr = this.normalizeString(actualValue, caseSensitive);

    // Handle array of expected values (check if actual contains ANY of them)
    if (Array.isArray(expectedValue)) {
      return expectedValue.some((expected) => {
        const expectedStr = this.normalizeString(expected, caseSensitive);
        return actualStr.includes(expectedStr);
      });
    }

    // Handle single string value
    const expectedStr = this.normalizeString(expectedValue, caseSensitive);
    return actualStr.includes(expectedStr);
  }

  validateCondition(condition: RuleCondition): boolean {
    super.validateCondition(condition);
    if (typeof condition.value !== 'string' && !Array.isArray(condition.value)) {
      throw new Error(`Operator 'contains' requires a string or array of strings`);
    }
    return true;
  }
}

/**
 * Not Contains Evaluator (notContains)
 * Checks if string does not contain substring
 * 
 * Supports:
 * - Single string value: Check if actual does not contain expected
 * - Array of strings: Check if actual does not contain ALL of the expected values
 */
export class NotContainsEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'notContains';

  private containsEvaluator = new ContainsEvaluator();

  protected doEvaluate(
    actualValue: unknown,
    expectedValue: unknown,
    caseSensitive: boolean
  ): boolean {
    return !this.containsEvaluator['doEvaluate'](actualValue, expectedValue, caseSensitive);
  }

  validateCondition(condition: RuleCondition): boolean {
    super.validateCondition(condition);
    if (typeof condition.value !== 'string' && !Array.isArray(condition.value)) {
      throw new Error(`Operator 'notContains' requires a string or array of strings`);
    }
    return true;
  }
}

/**
 * Starts With Evaluator (startsWith)
 */
export class StartsWithEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'startsWith';

  protected doEvaluate(
    actualValue: unknown,
    expectedValue: unknown,
    caseSensitive: boolean
  ): boolean {
    if (actualValue === null || actualValue === undefined) {
      return false;
    }

    const actualStr = this.normalizeString(actualValue, caseSensitive);
    const expectedStr = this.normalizeString(expectedValue, caseSensitive);

    return actualStr.startsWith(expectedStr);
  }

  validateCondition(condition: RuleCondition): boolean {
    super.validateCondition(condition);
    if (typeof condition.value !== 'string') {
      throw new Error(`Operator 'startsWith' requires a string value`);
    }
    return true;
  }
}

/**
 * Ends With Evaluator (endsWith)
 */
export class EndsWithEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'endsWith';

  protected doEvaluate(
    actualValue: unknown,
    expectedValue: unknown,
    caseSensitive: boolean
  ): boolean {
    if (actualValue === null || actualValue === undefined) {
      return false;
    }

    const actualStr = this.normalizeString(actualValue, caseSensitive);
    const expectedStr = this.normalizeString(expectedValue, caseSensitive);

    return actualStr.endsWith(expectedStr);
  }

  validateCondition(condition: RuleCondition): boolean {
    super.validateCondition(condition);
    if (typeof condition.value !== 'string') {
      throw new Error(`Operator 'endsWith' requires a string value`);
    }
    return true;
  }
}

/**
 * Regex Evaluator (regex)
 * Checks if string matches regex pattern
 */
export class RegexEvaluator extends BaseConditionEvaluator {
  readonly operator: RuleOperator = 'regex';

  protected doEvaluate(
    actualValue: unknown,
    expectedValue: unknown,
    caseSensitive: boolean
  ): boolean {
    if (actualValue === null || actualValue === undefined) {
      return false;
    }

    const actualStr = String(actualValue);
    let regex: RegExp;

    if (expectedValue instanceof RegExp) {
      regex = expectedValue;
    } else if (typeof expectedValue === 'string') {
      // Create regex from string pattern
      const flags = caseSensitive ? '' : 'i';
      regex = new RegExp(expectedValue, flags);
    } else {
      return false;
    }

    return regex.test(actualStr);
  }

  validateCondition(condition: RuleCondition): boolean {
    super.validateCondition(condition);

    if (!(condition.value instanceof RegExp) && typeof condition.value !== 'string') {
      throw new Error(`Operator 'regex' requires a RegExp or string pattern`);
    }

    // Validate regex pattern if string
    if (typeof condition.value === 'string') {
      try {
        new RegExp(condition.value);
      } catch {
        throw new Error(`Invalid regex pattern: ${condition.value}`);
      }
    }

    return true;
  }
}
