/**
 * Field Value Resolver - Utility for resolving nested field paths
 * @module services/approval/engine/FieldValueResolver
 */

/**
 * Options for field value resolution
 */
export interface FieldResolverOptions {
  /** Return undefined instead of throwing on missing path */
  silent?: boolean;

  /** Default value if path not found */
  defaultValue?: unknown;

  /** Handle array paths (e.g., "items[0].price") */
  handleArrays?: boolean;
}

/**
 * Result of field resolution
 */
export interface FieldResolutionResult {
  /** Whether the field was found */
  found: boolean;

  /** The resolved value */
  value: unknown;

  /** The actual path that was resolved (may differ from input due to normalization) */
  resolvedPath: string;

  /** Error message if resolution failed */
  error?: string;
}

/**
 * Field Value Resolver
 * Resolves nested field paths from complex objects
 *
 * Supports:
 * - Dot notation: "llmData.summary.totalAmount"
 * - Bracket notation: "items[0].price"
 * - Mixed notation: "llmData.lineItems[0].description"
 * - Wildcard arrays: "lineItems[*].amount" (returns array of all values)
 */
export class FieldValueResolver {
  private readonly options: Required<FieldResolverOptions>;

  constructor(options: FieldResolverOptions = {}) {
    this.options = {
      silent: options.silent ?? true,
      defaultValue: options.defaultValue ?? undefined,
      handleArrays: options.handleArrays ?? true,
    };
  }

  /**
   * Resolve a field path from an object
   * @param data - The data object to resolve from
   * @param fieldPath - The field path (e.g., "llmData.summary.totalAmount")
   * @returns Resolution result with value and metadata
   */
  resolve(data: unknown, fieldPath: string): FieldResolutionResult {
    if (!fieldPath || fieldPath.trim() === '') {
      return {
        found: false,
        value: this.options.defaultValue,
        resolvedPath: '',
        error: 'Field path is required',
      };
    }

    if (data === null || data === undefined) {
      return {
        found: false,
        value: this.options.defaultValue,
        resolvedPath: fieldPath,
        error: 'Data object is null or undefined',
      };
    }

    try {
      // Normalize and parse the path
      const pathSegments = this.parsePath(fieldPath);
      const result = this.resolveSegments(data, pathSegments);

      return {
        found: result.found,
        value: result.found ? result.value : this.options.defaultValue,
        resolvedPath: fieldPath,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown resolution error';

      if (!this.options.silent) {
        throw error;
      }

      return {
        found: false,
        value: this.options.defaultValue,
        resolvedPath: fieldPath,
        error: errorMessage,
      };
    }
  }

  /**
   * Get just the value (convenience method)
   */
  getValue(data: unknown, fieldPath: string): unknown {
    return this.resolve(data, fieldPath).value;
  }

  /**
   * Check if a path exists in the data
   */
  exists(data: unknown, fieldPath: string): boolean {
    return this.resolve(data, fieldPath).found;
  }

  /**
   * Parse a field path into segments
   * Handles dot notation and bracket notation
   */
  private parsePath(fieldPath: string): PathSegment[] {
    const segments: PathSegment[] = [];
    const normalizedPath = fieldPath.trim();

    // Match segments: either .propertyName or [index] or [*]
    const regex = /\.?([^.\[\]]+)|\[(\d+|\*)\]/g;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(normalizedPath)) !== null) {
      if (match[1] !== undefined) {
        // Property name
        segments.push({ type: 'property', key: match[1] });
      } else if (match[2] !== undefined) {
        // Array index or wildcard
        if (match[2] === '*') {
          segments.push({ type: 'wildcard' });
        } else {
          segments.push({ type: 'index', index: parseInt(match[2], 10) });
        }
      }
    }

    if (segments.length === 0) {
      // Fallback: treat entire path as single property
      segments.push({ type: 'property', key: normalizedPath });
    }

    return segments;
  }

  /**
   * Resolve path segments recursively
   */
  private resolveSegments(
    current: unknown,
    segments: PathSegment[],
    segmentIndex = 0
  ): { found: boolean; value: unknown } {
    // Base case: no more segments
    if (segmentIndex >= segments.length) {
      return { found: true, value: current };
    }

    // Current value is null/undefined - path not found
    if (current === null || current === undefined) {
      return { found: false, value: undefined };
    }

    const segment = segments[segmentIndex];

    if (segment.type === 'property') {
      // Handle property access
      if (typeof current !== 'object') {
        return { found: false, value: undefined };
      }

      const obj = current as Record<string, unknown>;
      const value = obj[segment.key];

      return this.resolveSegments(value, segments, segmentIndex + 1);
    }

    if (segment.type === 'index') {
      // Handle array index access
      if (!Array.isArray(current)) {
        return { found: false, value: undefined };
      }

      const value = current[segment.index];
      return this.resolveSegments(value, segments, segmentIndex + 1);
    }

    if (segment.type === 'wildcard') {
      // Handle wildcard array access - return array of all values
      if (!Array.isArray(current)) {
        return { found: false, value: undefined };
      }

      const remainingSegments = segments.slice(segmentIndex + 1);

      if (remainingSegments.length === 0) {
        // No more segments, return the array itself
        return { found: true, value: current };
      }

      // Resolve remaining path for each array element
      const results: unknown[] = [];
      for (const item of current) {
        const result = this.resolveSegments(item, remainingSegments, 0);
        if (result.found) {
          results.push(result.value);
        }
      }

      return { found: results.length > 0, value: results };
    }

    return { found: false, value: undefined };
  }
}

/**
 * Path segment types
 */
interface PropertySegment {
  type: 'property';
  key: string;
}

interface IndexSegment {
  type: 'index';
  index: number;
}

interface WildcardSegment {
  type: 'wildcard';
}

type PathSegment = PropertySegment | IndexSegment | WildcardSegment;

/**
 * Create a default field value resolver instance
 */
export function createFieldResolver(options?: FieldResolverOptions): FieldValueResolver {
  return new FieldValueResolver(options);
}

/**
 * Convenience function for quick value resolution
 */
export function resolveFieldValue(data: unknown, fieldPath: string): unknown {
  return new FieldValueResolver().getValue(data, fieldPath);
}
