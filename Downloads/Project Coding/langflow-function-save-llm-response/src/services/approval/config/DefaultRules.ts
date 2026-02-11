/**
 * Default Approval Rules - Simplified 2-Rule Configuration
 * @module services/approval/config/DefaultRules
 *
 * Two rules with reversible priority:
 * - RULE 1: Auto-approve (small invoices from trusted vendors)
 * - RULE 2: Multi-level 2-step approval (requires 2 departments)
 *
 * To switch behavior, simply swap the priority values:
 * - Auto-approve first: priority 1 (auto), priority 2 (multi-level)
 * - Multi-level first: priority 1 (multi-level), priority 2 (auto)
 *
 * Data Structure Reference (from normalized extractedData):
 * - llmData.summary.invoiceTotal: Total invoice amount (number)
 * - llmData.summary.documentType: 'invoice', '380', '381', etc.
 * - llmData.vendor.vendorName: Vendor company name (string)
 * - validationResults.complianceScore: Validation score (0-100)
 */

import { ApprovalRule } from '../types';

// ═══════════════════════════════════════════════════════════════════════════
// PRIORITY CONFIGURATION - Change these to reverse rule order
// ═══════════════════════════════════════════════════════════════════════════
const PRIORITY = {
  AUTO_APPROVE: 2,      // Lower = evaluated first
  MULTI_LEVEL: 1,       // Swap with AUTO_APPROVE to reverse
} as const;

/**
 * Default approval rules - 2 rules only
 */
export const DEFAULT_APPROVAL_RULES: ApprovalRule[] = [
  // ═══════════════════════════════════════════════════════════════════════════
  // RULE 1: Auto-approve small invoices from trusted vendors
  // Condition: Vendor contains trusted names AND amount <= €500
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: 'auto-approve-trusted-vendor',
    name: 'Auto-approve Trusted Vendor Invoices',
    description: 'Invoices from trusted cloud vendors (Hetzner, AWS, etc.) under €500 are auto-approved',
    enabled: true,
    priority: PRIORITY.AUTO_APPROVE,
    version: '1.0.0',
    conditions: {
      logic: 'AND',
      conditions: [
        {
          id: 'check-trusted-vendor',
          field: 'llmData.vendor.vendorName',
          operator: 'contains',
          value: ['Hetzner', 'AWS', 'Amazon', 'Microsoft', 'Google', 'Azure', 'DigitalOcean', 'Cloudflare'],
          caseSensitive: false,
        },
        {
          id: 'check-max-amount',
          field: 'llmData.summary.invoiceTotal',
          operator: 'lte',
          value: 500,
          valueType: 'number',
        },
      ],
    },
    action: {
      approvalType: 'auto',
      departmentSelector: { type: 'first', count: 0 },
      reason: 'Auto-approved: Trusted vendor invoice under €500',
    },
    metadata: {
      tags: ['auto-approval', 'trusted-vendor'],
      createdAt: new Date('2024-12-27'),
    },
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // RULE 2: Multi-level 2-step approval (fallback for all other invoices)
  // Requires 2 department approvals in sequence
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: 'multi-level-2-step',
    name: '2-Step Multi-Level Approval',
    description: 'All invoices require 2-step approval from 2 departments',
    enabled: true,
    priority: PRIORITY.MULTI_LEVEL,
    version: '1.0.0',
    conditions: [
      {
        id: 'check-has-invoice-total',
        field: 'llmData.summary.invoiceTotal',
        operator: 'exists',
      },
    ],
    action: {
      approvalType: 'multi_level',
      totalApprovals: 2,
      departmentSelector: {
        type: 'first',
        count: 2,
        sortBy: 'name',
        sortOrder: 'asc',
      },
      reason: 'Invoice requires 2-step approval',
      expiresInHours: 48,
      priority: 'normal',
    },
    metadata: {
      tags: ['multi-level', '2-step'],
      createdAt: new Date('2024-12-27'),
    },
  },
];

/**
 * Get enabled rules only
 */
export function getEnabledRules(): ApprovalRule[] {
  return DEFAULT_APPROVAL_RULES.filter((rule) => rule.enabled);
}

/**
 * Get rules by tag
 */
export function getRulesByTag(tag: string): ApprovalRule[] {
  return DEFAULT_APPROVAL_RULES.filter(
    (rule) => rule.metadata?.tags?.includes(tag)
  );
}

/**
 * Get rule by ID
 */
export function getRuleById(id: string): ApprovalRule | undefined {
  return DEFAULT_APPROVAL_RULES.find((rule) => rule.id === id);
}

/**
 * Swap priorities between auto-approve and multi-level rules
 * Call this to reverse which rule fires first
 */
export function swapRulePriorities(): void {
  const autoRule = DEFAULT_APPROVAL_RULES.find(r => r.id === 'auto-approve-trusted-vendor');
  const multiRule = DEFAULT_APPROVAL_RULES.find(r => r.id === 'multi-level-2-step');
  
  if (autoRule && multiRule) {
    const temp = autoRule.priority;
    autoRule.priority = multiRule.priority;
    multiRule.priority = temp;
  }
}
