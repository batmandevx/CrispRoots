/**
 * Department Types - Department-related type definitions
 * @module services/approval/types/Department.types
 */

// ═══════════════════════════════════════════════════════════════════════════════
// DEPARTMENT ENTITY
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Department entity from NextJS API
 */
export interface Department {
  /** Unique department identifier */
  id: string;

  /** Department display name */
  name: string;

  /** Number of members in department */
  memberCount?: number;

  /** Department creation timestamp */
  createdAt?: Date | string;

  /** Department last update timestamp */
  updatedAt?: Date | string;

  /** Optional: Parent department ID for hierarchical structures */
  parentId?: string;

  /** Optional: Department metadata */
  metadata?: Record<string, unknown>;
}

// ═══════════════════════════════════════════════════════════════════════════════
// DEPARTMENT SELECTION STRATEGIES
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Base interface for all department selectors
 */
export interface BaseDepartmentSelector {
  type: string;
}

/**
 * Select specific department(s) by ID
 * Use when you know exactly which departments should approve
 */
export interface SpecificDepartmentSelector extends BaseDepartmentSelector {
  type: 'specific';

  /** Ordered list of department IDs */
  departmentIds: string[];
}

/**
 * Select department from a field in the extracted document data
 * Useful for routing based on vendor, cost center, etc.
 */
export interface FieldBasedDepartmentSelector extends BaseDepartmentSelector {
  type: 'byField';

  /** Path to field containing department ID(s) */
  fieldPath: string;

  /** Fallback department ID if field is empty or not found */
  fallbackDepartmentId?: string;
}

/**
 * Select first N departments from the available list
 * Useful for generic multi-level approval without specific department requirements
 */
export interface FirstNDepartmentSelector extends BaseDepartmentSelector {
  type: 'first';

  /** Number of departments to select */
  count: number;

  /** Optional: Sort departments before selection */
  sortBy?: 'name' | 'createdAt' | 'memberCount';

  /** Sort order */
  sortOrder?: 'asc' | 'desc';
}

/**
 * Select all available departments
 * Use with caution - typically for small organizations
 */
export interface AllDepartmentSelector extends BaseDepartmentSelector {
  type: 'all';

  /** Maximum number of departments to include */
  maxCount?: number;
}

/**
 * Select departments based on amount thresholds
 * Different approval chains for different invoice amounts
 */
export interface AmountBasedDepartmentSelector extends BaseDepartmentSelector {
  type: 'byAmount';

  /** Path to amount field in document data */
  amountField: string;

  /** Threshold configurations */
  thresholds: AmountThreshold[];
}

/**
 * Amount threshold configuration
 */
export interface AmountThreshold {
  /** Minimum amount (inclusive) */
  minAmount: number;

  /** Maximum amount (exclusive, undefined = no upper limit) */
  maxAmount?: number;

  /** Department IDs to use when amount falls in this range */
  departmentIds: string[];
}

/**
 * Union type of all department selectors
 */
export type DepartmentSelector =
  | SpecificDepartmentSelector
  | FieldBasedDepartmentSelector
  | FirstNDepartmentSelector
  | AllDepartmentSelector
  | AmountBasedDepartmentSelector;

// ═══════════════════════════════════════════════════════════════════════════════
// TYPE GUARDS
// ═══════════════════════════════════════════════════════════════════════════════

export function isSpecificSelector(s: DepartmentSelector): s is SpecificDepartmentSelector {
  return s.type === 'specific';
}

export function isFieldBasedSelector(s: DepartmentSelector): s is FieldBasedDepartmentSelector {
  return s.type === 'byField';
}

export function isFirstNSelector(s: DepartmentSelector): s is FirstNDepartmentSelector {
  return s.type === 'first';
}

export function isAllSelector(s: DepartmentSelector): s is AllDepartmentSelector {
  return s.type === 'all';
}

export function isAmountBasedSelector(s: DepartmentSelector): s is AmountBasedDepartmentSelector {
  return s.type === 'byAmount';
}
