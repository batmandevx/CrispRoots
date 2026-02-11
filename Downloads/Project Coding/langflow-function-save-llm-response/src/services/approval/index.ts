/**
 * Approval System - Main Entry Point
 * @module services/approval
 *
 * Enterprise-grade rule-based auto-approval system for document processing.
 * Evaluates document data against configurable rules and triggers approval workflows.
 *
 * @example
 * ```typescript
 * import { AutoApprovalOrchestrator } from './services/approval';
 *
 * const orchestrator = new AutoApprovalOrchestrator(
 *   apiKey,
 *   'https://your-api.com',
 *   context
 * );
 *
 * const result = await orchestrator.process({
 *   documentId: 'doc-123',
 *   organizationId: 'org-456',
 *   templateId: 'tmpl-789',
 *   llmData: { summary: { totalAmount: 15000, paymentStatus: 'UNPAID' } }
 * });
 *
 * if (result.success && result.approvalCreated) {
 *   console.log(`Approval created: ${result.approvalId}`);
 * }
 * ```
 *
 * @see {@link AutoApprovalOrchestrator} - Main orchestrator class
 * @see {@link ApprovalRuleEngine} - Core rule evaluation engine
 * @see {@link DEFAULT_APPROVAL_RULES} - Pre-configured rules
 */

// ═══════════════════════════════════════════════════════════════════════════
// Type Definitions
// ═══════════════════════════════════════════════════════════════════════════
export * from './types';

// ═══════════════════════════════════════════════════════════════════════════
// Condition Evaluators (Strategy Pattern)
// ═══════════════════════════════════════════════════════════════════════════
export * from './conditions';

// ═══════════════════════════════════════════════════════════════════════════
// Rule Engine Components
// ═══════════════════════════════════════════════════════════════════════════
export * from './engine';

// ═══════════════════════════════════════════════════════════════════════════
// API Services
// ═══════════════════════════════════════════════════════════════════════════
export * from './api';

// ═══════════════════════════════════════════════════════════════════════════
// Configuration & Default Rules
// ═══════════════════════════════════════════════════════════════════════════
export * from './config';

// ═══════════════════════════════════════════════════════════════════════════
// Utility Functions
// ═══════════════════════════════════════════════════════════════════════════
export * from './utils';

// ═══════════════════════════════════════════════════════════════════════════
// Orchestration Layer (Main Entry Point)
// ═══════════════════════════════════════════════════════════════════════════
export * from './orchestration';
