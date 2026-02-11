/**
 * Auto-Approval Orchestrator - Main coordinator for rule-based approval workflow
 * @module services/approval/orchestration/AutoApprovalOrchestrator
 */

import { InvocationContext } from '@azure/functions';
import {
  ApprovalRule,
  AutoApprovalResult,
  RuleEvaluationResult,
  RuleEvaluationContext,
  Department,
} from '../types';
import { ApprovalRuleEngine } from '../engine';
import {
  DepartmentApiService,
  ApprovalApiService,
  CreateApprovalParams,
} from '../api';
import { DEFAULT_APPROVAL_RULES } from '../config/DefaultRules';

/**
 * Orchestrator Configuration
 */
export interface AutoApprovalOrchestratorConfig {
  /** Base URL for NextJS API */
  baseUrl: string;

  /** API key for authentication */
  apiKey: string;

  /** Custom rules (optional, uses defaults if not provided) */
  rules?: ApprovalRule[];

  /** Enable debug logging */
  debug?: boolean;

  /** Skip department fetch (use provided departments) */
  skipDepartmentFetch?: boolean;

  /** Pre-fetched departments (when skipDepartmentFetch is true) */
  departments?: Department[];
}

/**
 * Input for auto-approval processing
 */
export interface AutoApprovalInput {
  /** Document ID */
  documentId: string;

  /** Organization ID */
  organizationId: string;

  /** Template ID (optional) */
  templateId?: string;

  /** Document type (e.g., '380' for invoice) */
  documentType?: string;

  /** Extracted document data */
  extractedData: Record<string, unknown>;
}

/**
 * Auto-Approval Orchestrator
 * Coordinates the entire rule-based approval workflow
 */
export class AutoApprovalOrchestrator {
  private readonly config: AutoApprovalOrchestratorConfig;
  private readonly context: InvocationContext;
  private readonly ruleEngine: ApprovalRuleEngine;
  private readonly departmentApi: DepartmentApiService;
  private readonly approvalApi: ApprovalApiService;
  private readonly rules: ApprovalRule[];

  constructor(context: InvocationContext, config: AutoApprovalOrchestratorConfig) {
    this.context = context;
    this.config = config;

    // Initialize rule engine
    this.ruleEngine = new ApprovalRuleEngine({
      debug: config.debug ?? false,
      context,
      stopOnFirstMatch: true,
    });

    // Initialize API services
    this.departmentApi = new DepartmentApiService({
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      context,
    });

    this.approvalApi = new ApprovalApiService({
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      context,
    });

    // Use custom rules or defaults
    this.rules = config.rules ?? DEFAULT_APPROVAL_RULES;

    // Validate rules on initialization
    const validationErrors = this.ruleEngine.validateRules(this.rules);
    if (validationErrors.length > 0) {
      this.context.warn(`Rule validation warnings: ${validationErrors.join(', ')}`);
    }
  }

  /**
   * Process auto-approval for a document
   * Main entry point called from PdfPipeline
   */
  async process(input: AutoApprovalInput): Promise<AutoApprovalResult> {
    const startTime = Date.now();

    this.context.log(`Starting auto-approval processing for document: ${input.documentId}`);

    try {
      // Step 1: Fetch available departments
      const departments = await this.fetchDepartments(input.organizationId);

      if (departments.length === 0) {
        this.context.warn(' No departments available, skipping auto-approval');
        return this.createSkippedResult(
          'No departments available for approval',
          Date.now() - startTime
        );
      }

      this.context.log(` Found ${departments.length} departments`);

      // Step 2: Create evaluation context
      const evalContext = ApprovalRuleEngine.createContext(
        input.documentId,
        input.organizationId,
        input.extractedData,
        departments,
        {
          templateId: input.templateId,
          documentType: input.documentType,
        }
      );

      // Step 3: Evaluate rules
      this.context.log(` Evaluating ${this.rules.length} approval rules...`);
      const evaluationResult = this.ruleEngine.evaluate(this.rules, evalContext);

      // Step 4: Check if any rule matched
      if (!evaluationResult.matched || !evaluationResult.matchedRule) {
        this.context.log('No approval rules matched');
        return this.createNoMatchResult(evaluationResult, Date.now() - startTime);
      }

      const matchedRule = evaluationResult.matchedRule;
      this.context.log(`Rule matched: "${matchedRule.name}" (${matchedRule.id})`);

      // Step 5: Validate department selection
      if (evaluationResult.selectedDepartmentIds.length === 0 && matchedRule.action.approvalType !== 'auto') {
        this.context.warn(' No departments selected by rule, skipping approval creation');
        return this.createSkippedResult(
          'No departments selected by rule action',
          Date.now() - startTime,
          evaluationResult
        );
      }

      // Step 6: Create approval request
      const approvalResult = await this.createApproval(
        input,
        matchedRule,
        evaluationResult
      );

      return {
        triggered: approvalResult.success,
        ruleId: matchedRule.id,
        ruleName: matchedRule.name,
        approvalRequestId: approvalResult.requestId,
        approvalStatus: approvalResult.status,
        departmentIds: evaluationResult.selectedDepartmentIds,
        approvalType: matchedRule.action.approvalType,
        totalApprovals: evaluationResult.totalApprovals,
        error: approvalResult.error,
        evaluationResult,
        timestamp: new Date(),
        durationMs: Date.now() - startTime,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      this.context.error(`Auto-approval processing failed: ${errorMessage}`);

      return this.createErrorResult(errorMessage, Date.now() - startTime);
    }
  }

  /**
   * Fetch departments from API or use cached
   */
  private async fetchDepartments(organizationId: string): Promise<Department[]> {
    // Use pre-fetched departments if available
    if (this.config.skipDepartmentFetch && this.config.departments) {
      return this.config.departments;
    }

    const result = await this.departmentApi.getDepartments(organizationId);

    if (!result.success) {
      this.context.warn(`Failed to fetch departments: ${result.error}`);
      return [];
    }

    return result.departments;
  }

  /**
   * Create approval request via API
   */
  private async createApproval(
    input: AutoApprovalInput,
    rule: ApprovalRule,
    evaluationResult: RuleEvaluationResult
  ): Promise<{ success: boolean; requestId?: string; status?: string; error?: string }> {
    const { approvalType, departmentSelector, reason, expiresInHours } = rule.action;

    this.context.log(` Creating ${approvalType} approval request...`);

    if (approvalType === 'auto') {
      this.context.log(' Auto-approval: Creating auto-approved request');
    } else {
      this.context.log(` Department chain: ${evaluationResult.selectedDepartmentIds.join(' → ')}`);
    }

    const params: CreateApprovalParams = {
      documentId: input.documentId,
      organizationId: input.organizationId,
      approvalType,
      departmentIds: evaluationResult.selectedDepartmentIds,
      totalApprovals: evaluationResult.totalApprovals,
      reason: reason ?? `Auto-triggered by rule: ${rule.name}`,
      expiresInHours: expiresInHours ?? 48,
    };

    const result = await this.approvalApi.createApprovalRequest(params);

    if (result.success) {
      this.context.log(` Approval request created: ${result.requestId}`);
    } else {
      this.context.error(` Failed to create approval: ${result.error}`);
    }

    return {
      success: result.success,
      requestId: result.requestId,
      status: result.status,
      error: result.error,
    };
  }

  /**
   * Create result for skipped scenario
   */
  private createSkippedResult(
    reason: string,
    durationMs: number,
    evaluationResult?: RuleEvaluationResult
  ): AutoApprovalResult {
    return {
      triggered: false,
      departmentIds: [],
      totalApprovals: 0,
      error: reason,
      evaluationResult: evaluationResult ?? this.createEmptyEvaluationResult(),
      timestamp: new Date(),
      durationMs,
    };
  }

  /**
   * Create result for no match scenario
   */
  private createNoMatchResult(
    evaluationResult: RuleEvaluationResult,
    durationMs: number
  ): AutoApprovalResult {
    return {
      triggered: false,
      departmentIds: [],
      totalApprovals: 0,
      evaluationResult,
      timestamp: new Date(),
      durationMs,
    };
  }

  /**
   * Create result for error scenario
   */
  private createErrorResult(error: string, durationMs: number): AutoApprovalResult {
    return {
      triggered: false,
      departmentIds: [],
      totalApprovals: 0,
      error,
      evaluationResult: this.createEmptyEvaluationResult(),
      timestamp: new Date(),
      durationMs,
    };
  }

  /**
   * Create empty evaluation result
   */
  private createEmptyEvaluationResult(): RuleEvaluationResult {
    return {
      matched: false,
      selectedDepartmentIds: [],
      totalApprovals: 0,
      conditionResults: [],
      skippedRules: [],
      rulesEvaluated: 0,
      evaluatedAt: new Date(),
      evaluationDurationMs: 0,
    };
  }

  /**
   * Get currently loaded rules (for debugging/inspection)
   */
  getRules(): ApprovalRule[] {
    return [...this.rules];
  }

  /**
   * Check if auto-approval is enabled (has any enabled rules)
   */
  isEnabled(): boolean {
    return this.rules.some((rule) => rule.enabled);
  }
}

/**
 * Factory function to create orchestrator
 */
export function createAutoApprovalOrchestrator(
  context: InvocationContext,
  config: AutoApprovalOrchestratorConfig
): AutoApprovalOrchestrator {
  return new AutoApprovalOrchestrator(context, config);
}
