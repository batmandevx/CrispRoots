/**
 * Department API Service - Fetches departments from NextJS API
 * @module services/approval/api/DepartmentApiService
 */

import { InvocationContext } from '@azure/functions';
import { ApiClientBase } from './ApiClientBase';
import {
  Department,
  DepartmentListResult,
  DepartmentListResponse,
  ApiClientConfig,
  ApiResponse,
} from '../types';

/**
 * Department API Service Options
 */
export interface DepartmentApiServiceOptions {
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
 * Department API Service
 * Fetches department list from NextJS API for use in approval rules
 */
export class DepartmentApiService extends ApiClientBase {
  constructor(options: DepartmentApiServiceOptions) {
    const config: ApiClientConfig = {
      baseUrl: options.baseUrl,
      apiKey: options.apiKey,
      timeoutMs: options.timeoutMs ?? 15000,
      maxRetries: 2,
      retryDelayMs: 1000,
    };

    super(config, options.context);
  }

  /**
   * Get departments for an organization
   * @param organizationId - Organization ID to fetch departments for
   * @returns List of departments
   */
  async getDepartments(organizationId: string): Promise<DepartmentListResult> {
    this.log(`Fetching departments for organization: ${organizationId}`);

    try {
      // Call the department list endpoint
      // This endpoint should be accessible with API key auth
      const response = await this.get<DepartmentListResponse>(
        '/api/departments/list',
        { organization_id: organizationId }
      );

      if (!response.success) {
        return {
          success: false,
          departments: [],
          error: response.error?.message ?? 'Failed to fetch departments',
        };
      }

      // Normalize response data
      const departments = this.normalizeDepartments(response);

      this.log(`Fetched ${departments.length} departments`);

      return {
        success: true,
        departments,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      this.logError(`Failed to fetch departments: ${errorMessage}`);

      return {
        success: false,
        departments: [],
        error: errorMessage,
      };
    }
  }

  /**
   * Get departments by IDs (validates that departments exist)
   * @param organizationId - Organization ID
   * @param departmentIds - Department IDs to validate
   * @returns List of valid departments
   */
  async getDepartmentsByIds(
    organizationId: string,
    departmentIds: string[]
  ): Promise<DepartmentListResult> {
    const result = await this.getDepartments(organizationId);

    if (!result.success) {
      return result;
    }

    // Filter to only requested departments
    const filteredDepartments = result.departments.filter((dept) =>
      departmentIds.includes(dept.id)
    );

    // Log any missing departments
    const missingIds = departmentIds.filter(
      (id) => !filteredDepartments.some((dept) => dept.id === id)
    );

    if (missingIds.length > 0) {
      this.log(`Warning: Departments not found: ${missingIds.join(', ')}`);
    }

    return {
      success: true,
      departments: filteredDepartments,
    };
  }

  /**
   * Normalize department data from various response formats
   * 
   * Handles multiple response formats:
   * 1. { success: true, departments: [...] } - Direct API response (returned as-is by normalizeResponse)
   * 2. { success: true, data: { departments: [...] } } - Wrapped in data property
   * 3. { success: true, data: [...] } - Array wrapped in data
   * 4. Direct array response
   */
  private normalizeDepartments(response: ApiResponse<DepartmentListResponse>): Department[] {
    // Handle case where API response with 'success' is returned directly
    // (normalizeResponse returns it as-is when 'success' property exists)
    const responseWithDepartments = response as unknown as { departments?: unknown[]; data?: unknown };
    
    // Try multiple extraction paths
    const rawDepartments = 
      // Path 1: { success: true, departments: [...] } - API returns departments at top level
      (Array.isArray(responseWithDepartments.departments) ? responseWithDepartments.departments : null) ??
      // Path 2: { success: true, data: { departments: [...] } } - Nested in data
      (response.data as DepartmentListResponse)?.departments ??
      // Path 3: { success: true, data: [...] } - Array in data
      (Array.isArray(response.data) ? response.data : null) ??
      // Path 4: Empty array fallback
      [];

    if (!Array.isArray(rawDepartments)) {
      this.log(`Warning: Could not extract departments array from response`);
      return [];
    }

    this.log(`Extracted ${rawDepartments.length} raw departments from response`);
    return rawDepartments.map((dept) => this.normalizeDepartment(dept as Record<string, unknown>));
  }

  /**
   * Normalize single department object
   */
  private normalizeDepartment(dept: Record<string, unknown>): Department {
    return {
      id: String(dept.id ?? ''),
      name: String(dept.name ?? ''),
      memberCount: typeof dept.memberCount === 'number' ? dept.memberCount : undefined,
      createdAt: dept.createdAt ? new Date(dept.createdAt as string) : undefined,
      updatedAt: dept.updatedAt ? new Date(dept.updatedAt as string) : undefined,
      parentId: dept.parentId ? String(dept.parentId) : undefined,
      metadata: typeof dept.metadata === 'object' ? (dept.metadata as Record<string, unknown>) : undefined,
    };
  }
}

/**
 * Factory function to create DepartmentApiService
 */
export function createDepartmentApiService(
  options: DepartmentApiServiceOptions
): DepartmentApiService {
  return new DepartmentApiService(options);
}
