/**
 * Approval API Service - Calls approval endpoints on NextJS API
 * @module services/approval/api/ApprovalApiService
 */

import { InvocationContext } from '@azure/functions';
import { ApiClientBase } from './ApiClientBase';
import {
  ApprovalType,
  ApprovalPriority,
  ApprovalCreationResult,
  CreateApprovalRequest,
  CreateApprovalResponse,
  ApiClientConfig,
} from '../types';

/**
 * Approval API Service Options
 */
export interface ApprovalApiServiceOptions {
  /** Base URL for the API */
  baseUrl: string;

  /** API key for authentication */
  apiKey: string;

  /** Request timeout in milliseconds */
  timeoutMs?: number;

  /** Azure Functions context for logging */
  context?: InvocationContext;
}

/**
 * Parameters for creating an approval request
 */
export interface CreateApprovalParams {
  /** Document ID to create approval for */
  documentId: string;

  /** Organization ID */
  organizationId: string;

  /** Type of approval workflow */
  approvalType: ApprovalType;

  /** Department IDs in approval order */
  departmentIds: string[];

  /** Total number of approvals (auto-calculated if not provided) */
  totalApprovals?: number;

  /** Reason for approval request */
  reason?: string;

  /** Expiration in hours */
  expiresInHours?: number;

  /** Priority level */
  priority?: ApprovalPriority;
}

/**
 * Approval API Service
 * Creates approval requests via NextJS API
 */
export class ApprovalApiService extends ApiClientBase {
  constructor(options: ApprovalApiServiceOptions) {
    const config: ApiClientConfig = {
      baseUrl: options.baseUrl,
      apiKey: options.apiKey,
      timeoutMs: options.timeoutMs ?? 30000,
      maxRetries: 3,
      retryDelayMs: 2000,
    };

    super(config, options.context);
  }

  /**
   * Create an approval request
   * @param params - Approval request parameters
   * @returns Approval creation result
   */
  async createApprovalRequest(params: CreateApprovalParams): Promise<ApprovalCreationResult> {
    const {
      documentId,
      organizationId,
      approvalType,
      departmentIds,
      totalApprovals,
      reason,
      expiresInHours = 48,
    } = params;

    this.log(`Creating ${approvalType} approval request for document: ${documentId}`);
    this.log(`Department chain: ${departmentIds.join(' → ')}`);

    // Validate parameters
    const validationError = this.validateParams(params);
    if (validationError) {
      return {
        success: false,
        departmentIds,
        totalApprovals: totalApprovals ?? departmentIds.length,
        error: validationError,
      };
    }

    try {
      // Build request body (snake_case for API compatibility)
      const requestBody: CreateApprovalRequest = {
        document_id: documentId,
        approval_type: approvalType,
        organization_id: organizationId,
        reason: reason ?? this.generateDefaultReason(approvalType, departmentIds.length),
        expires_in_hours: expiresInHours,
      };

      // Add department IDs based on approval type
      if (approvalType === 'multi_level') {
        requestBody.total_approval = totalApprovals ?? departmentIds.length;
        requestBody.department_id = departmentIds;
      } else if (approvalType === 'single') {
        requestBody.department_id = departmentIds[0];
      }
      // 'auto' type doesn't need department_id

      // Make API call
      const response = await this.post<CreateApprovalResponse>(
        '/api/approvals/multi-level',
        requestBody
      );

      if (!response.success) {
        return {
          success: false,
          departmentIds,
          totalApprovals: totalApprovals ?? departmentIds.length,
          error: response.error?.message ?? 'Failed to create approval request',
        };
      }

      // Extract response data
      const responseData = response.data;

      this.log(`✅ Approval request created: ${responseData?.request_id ?? 'unknown'}`);

      return {
        success: true,
        requestId: responseData?.request_id,
        status: responseData?.status,
        approvalType,
        currentLevel: responseData?.data?.current_level ?? 1,
        totalLevels: responseData?.data?.total_levels ?? departmentIds.length,
        expiresAt: responseData?.data?.expires_at,
        departmentIds,
        totalApprovals: totalApprovals ?? departmentIds.length,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      this.logError(`Failed to create approval request: ${errorMessage}`);

      return {
        success: false,
        departmentIds,
        totalApprovals: totalApprovals ?? departmentIds.length,
        error: errorMessage,
      };
    }
  }

  /**
   * Validate creation parameters
   */
  private validateParams(params: CreateApprovalParams): string | null {
    if (!params.documentId || params.documentId.trim() === '') {
      return 'Document ID is required';
    }

    if (!params.organizationId || params.organizationId.trim() === '') {
      return 'Organization ID is required';
    }

    if (!params.approvalType) {
      return 'Approval type is required';
    }

    if (params.approvalType === 'multi_level') {
      if (!params.departmentIds || params.departmentIds.length < 2) {
        return 'Multi-level approval requires at least 2 departments';
      }
    }

    if (params.approvalType === 'single') {
      if (!params.departmentIds || params.departmentIds.length === 0) {
        return 'Single approval requires at least 1 department';
      }
    }

    return null;
  }

  /**
   * Generate default reason message
   */
  private generateDefaultReason(approvalType: ApprovalType, departmentCount: number): string {
    switch (approvalType) {
      case 'auto':
        return 'Auto-approved based on document rules';
      case 'single':
        return 'Single-level approval required';
      case 'multi_level':
        return `Multi-level approval required (${departmentCount} levels)`;
      default:
        return 'Approval required';
    }
  }
}

/**
 * Factory function to create ApprovalApiService
 */
export function createApprovalApiService(
  options: ApprovalApiServiceOptions
): ApprovalApiService {
  return new ApprovalApiService(options);
}
