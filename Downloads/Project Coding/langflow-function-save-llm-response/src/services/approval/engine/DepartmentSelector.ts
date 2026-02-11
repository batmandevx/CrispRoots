/**
 * Department Selector - Strategies for selecting departments
 * @module services/approval/engine/DepartmentSelector
 */

import {
  DepartmentSelector,
  Department,
  isSpecificSelector,
  isFieldBasedSelector,
  isFirstNSelector,
  isAllSelector,
  isAmountBasedSelector,
} from '../types';
import { FieldValueResolver, resolveFieldValue } from './FieldValueResolver';

/**
 * Select departments based on selector configuration
 */
export function selectDepartments(
  selector: DepartmentSelector,
  availableDepartments: Department[],
  extractedData?: Record<string, unknown>
): string[] {
  // Specific selector - return exact IDs (order preserved)
  if (isSpecificSelector(selector)) {
    // Validate that specified departments exist
    const validIds = selector.departmentIds.filter(id =>
      availableDepartments.some(d => d.id === id)
    );

    if (validIds.length === 0 && selector.departmentIds.length > 0) {
      console.warn(
        `[DepartmentSelector] None of the specified departments exist: ${selector.departmentIds.join(', ')}`
      );
    }

    return validIds;
  }

  // Field-based selector - get department from document data
  if (isFieldBasedSelector(selector)) {
    if (!extractedData) {
      return selector.fallbackDepartmentId ? [selector.fallbackDepartmentId] : [];
    }

    const fieldValue = resolveFieldValue(extractedData, selector.fieldPath);

    if (fieldValue === null || fieldValue === undefined) {
      return selector.fallbackDepartmentId ? [selector.fallbackDepartmentId] : [];
    }

    // Handle array of department IDs
    if (Array.isArray(fieldValue)) {
      const validIds = fieldValue.filter(
        id => typeof id === 'string' && availableDepartments.some(d => d.id === id)
      );
      return validIds.length > 0
        ? validIds
        : selector.fallbackDepartmentId
          ? [selector.fallbackDepartmentId]
          : [];
    }

    // Single department ID
    if (typeof fieldValue === 'string') {
      const exists = availableDepartments.some(d => d.id === fieldValue);
      return exists
        ? [fieldValue]
        : selector.fallbackDepartmentId
          ? [selector.fallbackDepartmentId]
          : [];
    }

    return selector.fallbackDepartmentId ? [selector.fallbackDepartmentId] : [];
  }

  // First N selector - return first N departments
  if (isFirstNSelector(selector)) {
    let sorted = [...availableDepartments];

    // Apply sorting if specified
    if (selector.sortBy) {
      sorted = sortDepartments(sorted, selector.sortBy, selector.sortOrder ?? 'asc');
    }

    return sorted.slice(0, selector.count).map(d => d.id);
  }

  // All selector - return all departments (with optional limit)
  if (isAllSelector(selector)) {
    const departments = selector.maxCount
      ? availableDepartments.slice(0, selector.maxCount)
      : availableDepartments;

    return departments.map(d => d.id);
  }

  // Amount-based selector - select based on amount thresholds
  if (isAmountBasedSelector(selector)) {
    if (!extractedData) {
      return [];
    }

    const amountValue = resolveFieldValue(extractedData, selector.amountField);
    const amount = parseAmount(amountValue);

    if (amount === null) {
      console.warn(`[DepartmentSelector] Could not parse amount from field: ${selector.amountField}`);
      return [];
    }

    // Find matching threshold
    for (const threshold of selector.thresholds) {
      const minMatch = amount >= threshold.minAmount;
      const maxMatch = threshold.maxAmount === undefined || amount < threshold.maxAmount;

      if (minMatch && maxMatch) {
        // Validate department IDs exist
        return threshold.departmentIds.filter(id =>
          availableDepartments.some(d => d.id === id)
        );
      }
    }

    return [];
  }

  return [];
}

/**
 * Sort departments by specified field
 */
function sortDepartments(
  departments: Department[],
  sortBy: 'name' | 'createdAt' | 'memberCount',
  sortOrder: 'asc' | 'desc'
): Department[] {
  return departments.sort((a, b) => {
    let comparison = 0;

    switch (sortBy) {
      case 'name':
        comparison = (a.name ?? '').localeCompare(b.name ?? '');
        break;
      case 'createdAt': {
        const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        comparison = dateA - dateB;
        break;
      }
      case 'memberCount':
        comparison = (a.memberCount ?? 0) - (b.memberCount ?? 0);
        break;
    }

    return sortOrder === 'desc' ? -comparison : comparison;
  });
}

/**
 * Parse amount from various formats
 */
function parseAmount(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return value;

  if (typeof value === 'string') {
    // Handle European format (1.234,56)
    const normalized = value
      .replace(/[€$£¥]/g, '') // Remove currency symbols
      .replace(/\s/g, '')      // Remove spaces
      .replace(/\./g, '')      // Remove thousand separators
      .replace(',', '.');      // Convert decimal separator

    const parsed = parseFloat(normalized);
    return isNaN(parsed) ? null : parsed;
  }

  return null;
}

/**
 * Calculate total approvals based on selector
 */
export function calculateTotalApprovals(
  selector: DepartmentSelector,
  selectedDepartmentIds: string[]
): number {
  // For specific selector with explicit ordering, count = number of departments
  if (isSpecificSelector(selector)) {
    return selectedDepartmentIds.length;
  }

  // For first N selector, use configured count (capped by actual selection)
  if (isFirstNSelector(selector)) {
    return Math.min(selector.count, selectedDepartmentIds.length);
  }

  // For other selectors, return actual selection count
  return selectedDepartmentIds.length;
}
