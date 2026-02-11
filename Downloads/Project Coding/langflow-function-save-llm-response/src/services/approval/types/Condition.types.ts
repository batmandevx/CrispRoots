/**
 * Condition Types - Rule condition definitions
 * @module services/approval/types/Condition.types
 */

// ═══════════════════════════════════════════════════════════════════════════════
// RULE OPERATORS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Supported comparison operators for rule conditions
 * Extensible via Strategy Pattern - add new operators by implementing IConditionEvaluator
 */
export type RuleOperator =
  | 'eq'           // equals (==)
  | 'neq'          // not equals (!=)
  | 'gt'           // greater than (>)
  | 'gte'          // greater than or equals (>=)
  | 'lt'           // less than (<)
  | 'lte'          // less than or equals (<=)
  | 'contains'     // string contains substring
  | 'notContains'  // string does not contain substring
  | 'startsWith'   // string starts with
  | 'endsWith'     // string ends with
  | 'in'           // value in array
  | 'notIn'        // value not in array
  | 'exists'       // field exists and is not null/undefined
  | 'notExists'    // field is null/undefined
  | 'regex'        // matches regex pattern
  | 'between'      // value between [min, max] inclusive
  | 'isEmpty'      // empty string/array/object
  | 'isNotEmpty';  // non-empty string/array/object

// ═══════════════════════════════════════════════════════════════════════════════
// VALUE TYPES
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Supported value types for condition comparison
 */
export type ConditionValueType = 'string' | 'number' | 'boolean' | 'date' | 'array';

/**
 * Range value for 'between' operator
 */
export interface RangeValue {
  min: number;
  max: number;
}

/**
 * All possible condition values
 */
export type RuleConditionValue =
  | string
  | number
  | boolean
  | string[]
  | number[]
  | RangeValue
  | RegExp;

// ═══════════════════════════════════════════════════════════════════════════════
// CONDITION DEFINITIONS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Single rule condition definition
 */
export interface RuleCondition {
  /** Unique identifier for tracking (auto-generated if not provided) */
  id?: string;

  /** Path to field in extracted data (supports dot notation: "llmData.summary.totalAmount") */
  field: string;

  /** Comparison operator */
  operator: RuleOperator;

  /** 
   * Expected value(s) for comparison
   * Optional for 'exists' and 'notExists' operators
   */
  value?: RuleConditionValue;

  /** Case sensitivity for string comparisons (default: false) */
  caseSensitive?: boolean;

  /** Explicit type coercion hint */
  valueType?: ConditionValueType;

  /** Custom error message when condition fails */
  errorMessage?: string;
}

/**
 * Composite condition for complex AND/OR logic
 */
export interface CompositeCondition {
  /** Logical operator for combining nested conditions */
  logic: 'AND' | 'OR';

  /** Nested conditions (can be simple or composite) */
  conditions: Array<RuleCondition | CompositeCondition>;
}

/**
 * Type guard to check if a condition is composite
 */
export function isCompositeCondition(
  condition: RuleCondition | CompositeCondition
): condition is CompositeCondition {
  return 'logic' in condition && 'conditions' in condition;
}

/**
 * Type guard to check if a condition is simple
 */
export function isSimpleCondition(
  condition: RuleCondition | CompositeCondition
): condition is RuleCondition {
  return 'field' in condition && 'operator' in condition;
}

// ═══════════════════════════════════════════════════════════════════════════════
// EVALUATION RESULTS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Result of evaluating a single condition
 */
export interface ConditionEvaluationResult {
  /** Condition ID (if provided) */
  conditionId?: string;

  /** Field path that was evaluated */
  field: string;

  /** Operator used */
  operator: RuleOperator;

  /** Expected value from rule (optional for exists/notExists operators) */
  expectedValue?: RuleConditionValue;

  /** Actual value found in data */
  actualValue: unknown;

  /** Whether condition passed */
  passed: boolean;

  /** Error message if evaluation failed */
  errorMessage?: string;

  /** Evaluation duration in milliseconds */
  durationMs?: number;
}

/**
 * Context passed to condition evaluators
 */
export interface ConditionEvaluationContext {
  /** Condition being evaluated */
  condition: RuleCondition;

  /** Actual value from the document data */
  actualValue: unknown;

  /** Whether to use case-sensitive comparison */
  caseSensitive: boolean;
}
