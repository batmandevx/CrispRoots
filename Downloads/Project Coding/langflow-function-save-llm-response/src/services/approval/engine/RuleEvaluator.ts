/**
 * Rule Evaluator - Single rule evaluation logic
 * @module services/approval/engine/RuleEvaluator
 */

import { InvocationContext } from '@azure/functions';
import {
  ApprovalRule,
  RuleCondition,
  CompositeCondition,
  ConditionEvaluationResult,
  ConditionEvaluationContext,
  isCompositeCondition,
  isSimpleCondition,
  SkippedRuleInfo,
  RuleEvaluationContext,
} from '../types';
import {ConditionEvaluatorFactory } from '../conditions/ConditionEvaluatorFactory';
import { FieldValueResolver } from './FieldValueResolver';

/**
 * Result of single rule evaluation
 */
export interface SingleRuleEvaluationResult {
  /** Whether rule matched */
  matched: boolean;

  /** Rule ID */
  ruleId: string;

  /** Condition results */
  conditionResults: ConditionEvaluationResult[];

  /** Skip info if rule was skipped */
  skipInfo?: SkippedRuleInfo;

  /** Evaluation duration */
  durationMs: number;
}

/**
 * Rule Evaluator Options
 */
export interface RuleEvaluatorOptions {
  /** Enable debug logging */
  debug?: boolean;

  /** Azure Functions context for logging */
  context?: InvocationContext;
}

/**
 * Rule Evaluator
 * Evaluates a single rule against document data
 */
export class RuleEvaluator {
  private readonly evaluatorFactory: ConditionEvaluatorFactory;
  private readonly fieldResolver: FieldValueResolver;
  private readonly options: RuleEvaluatorOptions;

  constructor(options: RuleEvaluatorOptions = {}) {
    this.options = options;
    this.evaluatorFactory = ConditionEvaluatorFactory.getInstance();
    this.fieldResolver = new FieldValueResolver({ silent: true });
  }

  /**
   * Evaluate a single rule
   */
  evaluate(rule: ApprovalRule, context: RuleEvaluationContext): SingleRuleEvaluationResult {
    const startTime = Date.now();
    const conditionResults: ConditionEvaluationResult[] = [];

    // Check if rule should be skipped
    const skipInfo = this.checkSkipConditions(rule, context);
    if (skipInfo) {
      return {
        matched: false,
        ruleId: rule.id,
        conditionResults: [],
        skipInfo,
        durationMs: Date.now() - startTime,
      };
    }

    // Evaluate conditions
    const matched = this.evaluateConditions(
      rule.conditions,
      context.extractedData,
      conditionResults
    );

    this.log(`Rule '${rule.name}' evaluation: ${matched ? 'MATCHED' : 'NOT MATCHED'}`);

    return {
      matched,
      ruleId: rule.id,
      conditionResults,
      durationMs: Date.now() - startTime,
    };
  }

  /**
   * Check if rule should be skipped based on filters
   */
  private checkSkipConditions(
    rule: ApprovalRule,
    context: RuleEvaluationContext
  ): SkippedRuleInfo | null {
    // Check if rule is disabled
    if (!rule.enabled) {
      return {
        ruleId: rule.id,
        ruleName: rule.name,
        reason: 'disabled',
        details: 'Rule is disabled',
      };
    }

    // Check organization filter
    if (rule.organizationIds && rule.organizationIds.length > 0) {
      if (!rule.organizationIds.includes(context.organizationId)) {
        return {
          ruleId: rule.id,
          ruleName: rule.name,
          reason: 'wrong_org',
          details: `Rule restricted to orgs: ${rule.organizationIds.join(', ')}`,
        };
      }
    }

    // Check document type filter
    if (rule.documentTypes && rule.documentTypes.length > 0 && context.documentType) {
      if (!rule.documentTypes.includes(context.documentType)) {
        return {
          ruleId: rule.id,
          ruleName: rule.name,
          reason: 'wrong_doc_type',
          details: `Rule restricted to doc types: ${rule.documentTypes.join(', ')}`,
        };
      }
    }

    // Check template filter
    if (rule.templateIds && rule.templateIds.length > 0 && context.templateId) {
      if (!rule.templateIds.includes(context.templateId)) {
        return {
          ruleId: rule.id,
          ruleName: rule.name,
          reason: 'wrong_template',
          details: `Rule restricted to templates: ${rule.templateIds.join(', ')}`,
        };
      }
    }

    return null;
  }

  /**
   * Evaluate conditions (handles both simple array and composite)
   */
  private evaluateConditions(
    conditions: RuleCondition[] | CompositeCondition,
    data: Record<string, unknown>,
    results: ConditionEvaluationResult[]
  ): boolean {
    // Handle array of conditions (implicit AND)
    if (Array.isArray(conditions)) {
      return this.evaluateConditionArray(conditions, data, results, 'AND');
    }

    // Handle composite condition (explicit AND/OR)
    if (isCompositeCondition(conditions)) {
      return this.evaluateCompositeCondition(conditions, data, results);
    }

    // Single condition (shouldn't happen with current types, but handle gracefully)
    if (isSimpleCondition(conditions)) {
      const result = this.evaluateSingleCondition(conditions, data);
      results.push(result);
      return result.passed;
    }

    return false;
  }

  /**
   * Evaluate composite condition (AND/OR)
   */
  private evaluateCompositeCondition(
    composite: CompositeCondition,
    data: Record<string, unknown>,
    results: ConditionEvaluationResult[]
  ): boolean {
    const { logic, conditions } = composite;

    for (const condition of conditions) {
      let passed: boolean;

      if (isCompositeCondition(condition)) {
        // Nested composite condition
        passed = this.evaluateCompositeCondition(condition, data, results);
      } else if (isSimpleCondition(condition)) {
        const result = this.evaluateSingleCondition(condition, data);
        results.push(result);
        passed = result.passed;
      } else {
        passed = false;
      }

      // Short-circuit evaluation
      if (logic === 'OR' && passed) {
        return true; // OR: any true = overall true
      }
      if (logic === 'AND' && !passed) {
        return false; // AND: any false = overall false
      }
    }

    // OR with all false = false, AND with all true = true
    return logic === 'AND';
  }

  /**
   * Evaluate array of conditions with specified logic
   */
  private evaluateConditionArray(
    conditions: (RuleCondition | CompositeCondition)[],
    data: Record<string, unknown>,
    results: ConditionEvaluationResult[],
    logic: 'AND' | 'OR'
  ): boolean {
    for (const condition of conditions) {
      let passed: boolean;

      if (isCompositeCondition(condition)) {
        passed = this.evaluateCompositeCondition(condition, data, results);
      } else if (isSimpleCondition(condition)) {
        const result = this.evaluateSingleCondition(condition, data);
        results.push(result);
        passed = result.passed;
      } else {
        passed = false;
      }

      if (logic === 'OR' && passed) return true;
      if (logic === 'AND' && !passed) return false;
    }

    return logic === 'AND';
  }

  /**
   * Evaluate a single condition
   */
  private evaluateSingleCondition(
    condition: RuleCondition,
    data: Record<string, unknown>
  ): ConditionEvaluationResult {
    const startTime = Date.now();

    try {
      // Resolve field value
      const resolution = this.fieldResolver.resolve(data, condition.field);
      const actualValue = resolution.value;

      this.log(
        `Evaluating: ${condition.field} ${condition.operator} ${JSON.stringify(condition.value)} (actual: ${JSON.stringify(actualValue)})`
      );

      // Get evaluator for operator
      const evaluator = this.evaluatorFactory.getEvaluator(condition.operator);

      // Build evaluation context
      const evalContext: ConditionEvaluationContext = {
        condition,
        actualValue,
        caseSensitive: condition.caseSensitive ?? false,
      };

      // Evaluate
      return evaluator.evaluate(evalContext);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return {
        conditionId: condition.id,
        field: condition.field,
        operator: condition.operator,
        expectedValue: condition.value,
        actualValue: undefined,
        passed: false,
        errorMessage,
        durationMs: Date.now() - startTime,
      };
    }
  }

  /**
   * Log message if debug mode enabled
   */
  private log(message: string): void {
    if (this.options.debug) {
      if (this.options.context) {
        this.options.context.log(`[RuleEvaluator] ${message}`);
      } else {
        console.log(`[RuleEvaluator] ${message}`);
      }
    }
  }
}
