/**
 * API Response Types - External API response definitions
 * @module services/approval/types/ApiResponse.types
 */

import { Department } from './Department.types';

// ═══════════════════════════════════════════════════════════════════════════════
// GENERIC API RESPONSE
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Base API response interface
 */
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: ApiError;
  message?: string;
}

/**
 * API error structure
 */
export interface ApiError {
  code?: string;
  message: string;
  details?: Record<string, unknown>;
}

// ═══════════════════════════════════════════════════════════════════════════════
// DEPARTMENT API RESPONSES
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Response from GET /api/departments/list
 */
export interface DepartmentListResponse extends ApiResponse<Department[]> {
  departments?: Department[];
}

/**
 * Normalized department list result
 */
export interface DepartmentListResult {
  success: boolean;
  departments: Department[];
  error?: string;
}

// ═══════════════════════════════════════════════════════════════════════════════
// APPROVAL API RESPONSES
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Request body for POST /api/approvals/multi-level
 */
export interface CreateApprovalRequest {
  /** Document ID to approve */
  document_id: string;

  /** Approval type */
  approval_type: 'auto' | 'single' | 'multi_level';

  /** Total number of approvals required (for multi_level) */
  total_approval?: number;

  /** Department ID(s) in approval order */
  department_id?: string | string[];

  /** Organization ID (optional, inferred from document if not provided) */
  organization_id?: string;

  /** Reason for approval request */
  reason?: string;

  /** Expiration in hours */
  expires_in_hours?: number;
}

/**
 * Response data from approval creation
 */
export interface ApprovalResponseData {
  request_id: string;
  document_id: string;
  approval_type: 'auto' | 'single' | 'multi_level';
  status: string;
  current_level?: number;
  total_levels?: number;
  expires_at?: string;
}

/**
 * Response from POST /api/approvals/multi-level
 */
export interface CreateApprovalResponse extends ApiResponse<ApprovalResponseData> {
  request_id?: string;
  status?: string;
  message?: string;
}

/**
 * Normalized approval creation result
 */
export interface ApprovalCreationResult {
  success: boolean;
  requestId?: string;
  status?: string;
  approvalType?: 'auto' | 'single' | 'multi_level';
  currentLevel?: number;
  totalLevels?: number;
  totalApprovals?: number;
  departmentIds?: string[];
  expiresAt?: string;
  error?: string;
}

// ═══════════════════════════════════════════════════════════════════════════════
// API CLIENT CONFIGURATION
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Configuration for API client
 */
export interface ApiClientConfig {
  /** Base URL for API calls */
  baseUrl: string;

  /** API key for authentication */
  apiKey: string;

  /** Request timeout in milliseconds */
  timeoutMs?: number;

  /** Number of retry attempts */
  maxRetries?: number;

  /** Delay between retries in milliseconds */
  retryDelayMs?: number;
}
