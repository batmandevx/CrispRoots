/**
 * Approval Rule Types - Core rule definitions
 * @module services/approval/types/ApprovalRule.types
 */

import { RuleCondition, CompositeCondition, ConditionEvaluationResult } from './Condition.types';
import { DepartmentSelector } from './Department.types';

// ═══════════════════════════════════════════════════════════════════════════════
// APPROVAL ACTION CONFIGURATION
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Approval workflow type
 */
export type ApprovalType = 'auto' | 'single' | 'multi_level';

/**
 * Approval request priority
 */
export type ApprovalPriority = 'low' | 'normal' | 'high' | 'urgent';

/**
 * Action to take when rule conditions match
 */
export interface ApprovalActionConfig {
  /** Type of approval workflow */
  approvalType: ApprovalType;

  /** Number of approval levels (required for multi_level, auto-calculated if not provided) */
  totalApprovals?: number;

  /** Department selection strategy */
  departmentSelector: DepartmentSelector;

  /** Reason message for approval request */
  reason?: string;

  /** Request expiration in hours (default: 48) */
  expiresInHours?: number;

  /** Priority level for approval queue */
  priority?: ApprovalPriority;
}

// ═══════════════════════════════════════════════════════════════════════════════
// RULE DEFINITION
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Rule metadata for auditing and management
 */
export interface RuleMetadata {
  /** User who created the rule */
  createdBy?: string;

  /** Creation timestamp */
  createdAt?: Date;

  /** User who last updated the rule */
  updatedBy?: string;

  /** Last update timestamp */
  updatedAt?: Date;

  /** Tags for categorization */
  tags?: string[];

  /** Additional notes */
  notes?: string;
}

/**
 * Complete approval rule definition
 */
export interface ApprovalRule {
  /** Unique rule identifier */
  id: string;

  /** Human-readable rule name */
  name: string;

  /** Detailed description of what this rule does */
  description: string;

  /** Whether rule is active */
  enabled: boolean;

  /** Evaluation priority (lower number = higher priority, evaluated first) */
  priority: number;

  /** Rule version for tracking changes */
  version?: string;

  /** Rule conditions (simple array uses AND logic, use CompositeCondition for OR) */
  conditions: RuleCondition[] | CompositeCondition;

  /** Action to take when all conditions match */
  action: ApprovalActionConfig;

  /** Optional: Only apply to specific document types */
  documentTypes?: string[];

  /** Optional: Only apply to specific organizations */
  organizationIds?: string[];

  /** Optional: Only apply to specific templates */
  templateIds?: string[];

  /** Metadata for auditing */
  metadata?: RuleMetadata;
}

// ═══════════════════════════════════════════════════════════════════════════════
// EVALUATION RESULTS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Information about skipped rules
 */
export interface SkippedRuleInfo {
  ruleId: string;
  ruleName: string;
  reason: 'disabled' | 'wrong_org' | 'wrong_doc_type' | 'wrong_template' | 'conditions_failed';
  details?: string;
}

/**
 * Result of rule engine evaluation
 */
export interface RuleEvaluationResult {
  /** Whether any rule matched */
  matched: boolean;

  /** The rule that matched (first matching rule by priority) */
  matchedRule?: ApprovalRule;

  /** Selected department IDs based on rule action */
  selectedDepartmentIds: string[];

  /** Computed approval type from matched rule */
  approvalType?: ApprovalType;

  /** Total approvals required */
  totalApprovals: number;

  /** Reason from matched rule */
  reason?: string;

  /** Expiration hours from matched rule */
  expiresInHours?: number;

  /** Detailed condition evaluation results */
  conditionResults: ConditionEvaluationResult[];

  /** Rules that were skipped and why */
  skippedRules: SkippedRuleInfo[];

  /** All rules that were evaluated */
  rulesEvaluated: number;

  /** Evaluation timestamp */
  evaluatedAt: Date;

  /** Total evaluation duration in milliseconds */
  evaluationDurationMs: number;
}

// ═══════════════════════════════════════════════════════════════════════════════
// AUTO-APPROVAL ORCHESTRATION RESULT
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Complete result from auto-approval orchestration
 */
export interface AutoApprovalResult {
  /** Whether auto-approval workflow was triggered */
  triggered: boolean;

  /** ID of the rule that triggered */
  ruleId?: string;

  /** Name of the rule that triggered */
  ruleName?: string;

  /** Approval request ID from NextJS API */
  approvalRequestId?: string;

  /** Status returned from approval API */
  approvalStatus?: string;

  /** Selected department IDs */
  departmentIds: string[];

  /** Approval type that was used */
  approvalType?: ApprovalType;

  /** Total approval levels */
  totalApprovals: number;

  /** Error message if auto-approval failed */
  error?: string;

  /** Detailed rule evaluation result */
  evaluationResult: RuleEvaluationResult;

  /** Timestamp of orchestration */
  timestamp: Date;

  /** Total orchestration duration in milliseconds */
  durationMs: number;
}

// ═══════════════════════════════════════════════════════════════════════════════
// RULE EVALUATION CONTEXT
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Context provided to rule evaluation
 */
export interface RuleEvaluationContext {
  /** Document ID being processed */
  documentId: string;

  /** Organization ID */
  organizationId: string;

  /** Template ID (optional) */
  templateId?: string;

  /** Document type (e.g., '380' for invoice, '381' for credit note) */
  documentType?: string;

  /** Extracted document data */
  extractedData: Record<string, unknown>;

  /** Available departments for selection */
  availableDepartments: Array<{ id: string; name: string }>;
}
