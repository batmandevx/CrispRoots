/**
 * Approval Rule Engine - Main engine for evaluating approval rules
 * @module services/approval/engine/ApprovalRuleEngine
 */

import { InvocationContext } from '@azure/functions';
import {
  ApprovalRule,
  RuleEvaluationResult,
  RuleEvaluationContext,
  ConditionEvaluationResult,
  SkippedRuleInfo,
  Department,
} from '../types';
import { RuleEvaluator, SingleRuleEvaluationResult } from './RuleEvaluator';
import { selectDepartments, calculateTotalApprovals } from './DepartmentSelector';

/**
 * Rule Engine Options
 */
export interface RuleEngineOptions {
  /** Enable debug logging */
  debug?: boolean;

  /** Azure Functions context for logging */
  context?: InvocationContext;

  /** Stop on first matching rule (default: true) */
  stopOnFirstMatch?: boolean;
}

/**
 * Approval Rule Engine
 * Evaluates approval rules against document data and selects departments
 */
export class ApprovalRuleEngine {
  private readonly options: Required<RuleEngineOptions>;
  private readonly ruleEvaluator: RuleEvaluator;

  constructor(options: RuleEngineOptions = {}) {
    this.options = {
      debug: options.debug ?? false,
      context: options.context as InvocationContext,
      stopOnFirstMatch: options.stopOnFirstMatch ?? true,
    };

    this.ruleEvaluator = new RuleEvaluator({
      debug: this.options.debug,
      context: this.options.context,
    });
  }

  /**
   * Evaluate all rules and return the first matching rule's action
   * @param rules - Approval rules to evaluate (should be sorted by priority)
   * @param context - Evaluation context with document data
   * @returns Evaluation result with matched rule and selected departments
   */
  evaluate(rules: ApprovalRule[], context: RuleEvaluationContext): RuleEvaluationResult {
    const startTime = Date.now();
    const allConditionResults: ConditionEvaluationResult[] = [];
    const skippedRules: SkippedRuleInfo[] = [];
    let matchedRule: ApprovalRule | undefined;
    let selectedDepartmentIds: string[] = [];

    this.log(`Evaluating ${rules.length} rules for document ${context.documentId}`);

    // Sort rules by priority (lower = higher priority)
    const sortedRules = [...rules].sort((a, b) => a.priority - b.priority);

    // Evaluate each rule
    for (const rule of sortedRules) {
      this.log(`Evaluating rule: ${rule.name} (priority: ${rule.priority})`);

      const result: SingleRuleEvaluationResult = this.ruleEvaluator.evaluate(rule, context);

      // Collect condition results
      allConditionResults.push(...result.conditionResults);

      // Track skipped rules
      if (result.skipInfo) {
        skippedRules.push(result.skipInfo);
        continue;
      }

      // Check if rule matched
      if (result.matched) {
        this.log(`✅ Rule matched: ${rule.name}`);
        matchedRule = rule;

        // Select departments based on rule action
        selectedDepartmentIds = selectDepartments(
          rule.action.departmentSelector,
          context.availableDepartments,
          context.extractedData
        );

        this.log(`Selected ${selectedDepartmentIds.length} departments: ${selectedDepartmentIds.join(', ')}`);

        if (this.options.stopOnFirstMatch) {
          break;
        }
      } else {
        // Add to skipped with conditions_failed reason
        skippedRules.push({
          ruleId: rule.id,
          ruleName: rule.name,
          reason: 'conditions_failed',
          details: 'One or more conditions did not match',
        });
      }
    }

    // Calculate total approvals
    const totalApprovals = matchedRule
      ? matchedRule.action.totalApprovals ??
        calculateTotalApprovals(matchedRule.action.departmentSelector, selectedDepartmentIds)
      : 0;

    const evaluationResult: RuleEvaluationResult = {
      matched: !!matchedRule,
      matchedRule,
      selectedDepartmentIds,
      approvalType: matchedRule?.action.approvalType,
      totalApprovals,
      reason: matchedRule?.action.reason,
      expiresInHours: matchedRule?.action.expiresInHours,
      conditionResults: allConditionResults,
      skippedRules,
      rulesEvaluated: sortedRules.length,
      evaluatedAt: new Date(),
      evaluationDurationMs: Date.now() - startTime,
    };

    this.log(
      `Evaluation complete: ${matchedRule ? `Matched rule '${matchedRule.name}'` : 'No rules matched'} (${evaluationResult.evaluationDurationMs}ms)`
    );

    return evaluationResult;
  }

  /**
   * Validate rules configuration
   * @param rules - Rules to validate
   * @returns Validation errors (empty array if valid)
   */
  validateRules(rules: ApprovalRule[]): string[] {
    const errors: string[] = [];

    // Check for duplicate IDs
    const ids = new Set<string>();
    for (const rule of rules) {
      if (ids.has(rule.id)) {
        errors.push(`Duplicate rule ID: ${rule.id}`);
      }
      ids.add(rule.id);

      // Validate rule structure
      if (!rule.name || rule.name.trim() === '') {
        errors.push(`Rule ${rule.id}: name is required`);
      }

      if (!rule.conditions) {
        errors.push(`Rule ${rule.id}: conditions are required`);
      }

      if (!rule.action) {
        errors.push(`Rule ${rule.id}: action is required`);
      } else {
        if (!rule.action.approvalType) {
          errors.push(`Rule ${rule.id}: action.approvalType is required`);
        }
        if (!rule.action.departmentSelector) {
          errors.push(`Rule ${rule.id}: action.departmentSelector is required`);
        }
      }
    }

    // Check for duplicate priorities (warning, not error)
    const priorities = new Map<number, string[]>();
    for (const rule of rules) {
      const existing = priorities.get(rule.priority) ?? [];
      existing.push(rule.id);
      priorities.set(rule.priority, existing);
    }

    for (const [priority, ruleIds] of priorities) {
      if (ruleIds.length > 1) {
        this.log(`Warning: Multiple rules have priority ${priority}: ${ruleIds.join(', ')}`);
      }
    }

    return errors;
  }

  /**
   * Create evaluation context from document data
   */
  static createContext(
    documentId: string,
    organizationId: string,
    extractedData: Record<string, unknown>,
    availableDepartments: Department[],
    options?: {
      templateId?: string;
      documentType?: string;
    }
  ): RuleEvaluationContext {
    return {
      documentId,
      organizationId,
      templateId: options?.templateId,
      documentType: options?.documentType,
      extractedData,
      availableDepartments,
    };
  }

  /**
   * Log message
   */
  private log(message: string): void {
    const formatted = `[ApprovalRuleEngine] ${message}`;
    if (this.options.context) {
      this.options.context.log(formatted);
    } else if (this.options.debug) {
      console.log(formatted);
    }
  }
}
