import { InvocationContext } from "@azure/functions";

/**
 * Rounding method types supported by ZUGFeRD
 */
export enum RoundingMethod {
  STANDARD = "standard",           // Math.round()
  BANKERS = "bankers",             // Round half to even (ZUGFeRD default)
  HALF_UP = "half_up",             // Always round 0.5 up
  TRUNCATE = "truncate",           // Remove decimals
  DOWN = "down",                   // Always round down
}

/**
 * Configuration for rounding rules
 */
export interface RoundingConfig {
  method: RoundingMethod;
  decimalPlaces: number;
  cashRounding?: number;           // e.g., 0.05 for cash payments
  applyToFields?: string[];        // Specific fields to round, if empty applies to all numeric
  autoFix?: boolean;               // Apply corrections automatically
}

/**
 * Rounding adjustment tracking
 */
export interface RoundingAdjustment {
  field: string;
  originalValue: number;
  roundedValue: number;
  adjustment: number;
  method: RoundingMethod;
}

/**
 * Rounding results with consistency check
 */
export interface RoundingResult {
  roundedData: any;
  adjustments: RoundingAdjustment[];
  consistencyCheck: {
    subtotalPlusTax: number;
    grandTotal: number;
    matches: boolean;
    difference: number;
  };
  summary: {
    fieldsProcessed: number;
    totalAdjustment: number;
    maxAdjustment: number;
  };
}

/**
 * ZUGFeRD-compliant rounding rules component
 * Applies configurable rounding methods with adjustment tracking and consistency checks
 */
export class RoundingRulesComponent {
  private context: InvocationContext;
  private config: RoundingConfig;

  constructor(context: InvocationContext, config?: Partial<RoundingConfig>) {
    this.context = context;
    this.config = {
      method: RoundingMethod.BANKERS,  // ZUGFeRD default
      decimalPlaces: 2,
      autoFix: false,
      ...config,
    };
  }

  /**
   * Static helper for simple rounding without context
   * Useful for LLM functions and other lightweight calculations
   */
  static round(value: number, config: { method: RoundingMethod; decimalPlaces: number }): number {
    const multiplier = Math.pow(10, config.decimalPlaces);

    switch (config.method) {
      case RoundingMethod.BANKERS:
        return RoundingRulesComponent.bankersRoundStatic(value * multiplier) / multiplier;

      case RoundingMethod.HALF_UP:
        return Math.round(value * multiplier) / multiplier;

      case RoundingMethod.TRUNCATE:
        return Math.trunc(value * multiplier) / multiplier;

      case RoundingMethod.DOWN:
        return Math.floor(value * multiplier) / multiplier;

      case RoundingMethod.STANDARD:
      default:
        return Math.round(value * multiplier) / multiplier;
    }
  }

  /**
   * Static banker's rounding helper
   */
  private static bankersRoundStatic(value: number): number {
    const floor = Math.floor(value);
    const fraction = value - floor;

    // Use epsilon for safer float comparison
    if (Math.abs(fraction - 0.5) < 1e-10) {
      return floor % 2 === 0 ? floor : floor + 1;
    } else {
      return Math.round(value);
    }
  }

  /**
   * Apply rounding rules to all numeric fields in data
   */
  public applyRounding(data: any): RoundingResult {
    const adjustments: RoundingAdjustment[] = [];
    const roundedData = this.roundDataRecursive(data, "", adjustments);

    // Perform consistency check if we have totals
    const consistencyCheck = this.checkConsistency(roundedData);

    // Calculate summary
    const summary = this.calculateSummary(adjustments);

    this.context.log(
      `🔄 Rounding applied: ${summary.fieldsProcessed} fields, ` +
      `method: ${this.config.method}, ` +
      `total adjustment: ${summary.totalAdjustment.toFixed(4)}`
    );

    return {
      roundedData,
      adjustments,
      consistencyCheck,
      summary,
    };
  }

  /**
   * Recursively round all numeric fields in nested object
   */
  private roundDataRecursive(
    data: any,
    path: string,
    adjustments: RoundingAdjustment[]
  ): any {
    if (data === null || data === undefined) {
      return data;
    }

    // Handle arrays
    if (Array.isArray(data)) {
      return data.map((item, index) =>
        this.roundDataRecursive(item, `${path}[${index}]`, adjustments)
      );
    }

    // Handle objects
    if (typeof data === "object") {
      const result: any = {};

      for (const [key, value] of Object.entries(data)) {
        const fieldPath = path ? `${path}.${key}` : key;

        // Check if this field should be rounded
        if (this.shouldRoundField(fieldPath)) {
          if (typeof value === "number") {
            const rounded = this.roundValue(value, fieldPath);
            result[key] = rounded.value;

            if (rounded.adjusted) {
              adjustments.push({
                field: fieldPath,
                originalValue: value,
                roundedValue: rounded.value,
                adjustment: rounded.value - value,
                method: this.config.method,
              });
            }
          } else {
            result[key] = this.roundDataRecursive(value, fieldPath, adjustments);
          }
        } else {
          // Recurse even if not rounding this specific field
          result[key] = this.roundDataRecursive(value, fieldPath, adjustments);
        }
      }

      return result;
    }

    // Return primitives unchanged
    return data;
  }

  /**
   * Check if field should be rounded based on configuration
   */
  private shouldRoundField(fieldPath: string): boolean {
    // Skip metadata fields
    const skipFields = ["id", "path", "confidence", "source", "status"];
    const fieldName = fieldPath.split(".").pop()?.toLowerCase() || "";

    if (skipFields.includes(fieldName)) {
      return false;
    }

    // If specific fields are configured, only round those
    if (this.config.applyToFields && this.config.applyToFields.length > 0) {
      return this.config.applyToFields.some(
        (pattern) =>
          fieldPath.toLowerCase().includes(pattern.toLowerCase()) ||
          fieldName.includes(pattern.toLowerCase())
      );
    }

    // By default, round all numeric amount/price/tax/total fields
    const numericFieldPatterns = [
      "amount", "price", "total", "tax", "vat", "subtotal",
      "grandtotal", "nettotal", "grosstotal", "discount",
    ];

    return numericFieldPatterns.some((pattern) =>
      fieldName.includes(pattern.toLowerCase())
    );
  }

  /**
   * Round a single value using configured method
   */
  private roundValue(
    value: number,
    fieldPath: string
  ): { value: number; adjusted: boolean } {
    const original = value;
    let rounded: number;

    // Apply cash rounding if configured
    if (this.config.cashRounding) {
      rounded = this.applyCashRounding(value, this.config.cashRounding);
    } else {
      // Apply standard decimal rounding
      const multiplier = Math.pow(10, this.config.decimalPlaces);

      switch (this.config.method) {
        case RoundingMethod.BANKERS:
          rounded = this.bankersRound(value * multiplier) / multiplier;
          break;

        case RoundingMethod.HALF_UP:
          rounded = Math.round(value * multiplier) / multiplier;
          break;

        case RoundingMethod.TRUNCATE:
          rounded = Math.trunc(value * multiplier) / multiplier;
          break;

        case RoundingMethod.DOWN:
          rounded = Math.floor(value * multiplier) / multiplier;
          break;

        case RoundingMethod.STANDARD:
        default:
          rounded = Math.round(value * multiplier) / multiplier;
          break;
      }
    }

    return {
      value: rounded,
      adjusted: Math.abs(rounded - original) > 1e-10,
    };
  }

  /**
   * Bankers rounding (round half to even) - ZUGFeRD standard
   */
  private bankersRound(value: number): number {
    const floor = Math.floor(value);
    const fraction = value - floor;

    if (fraction === 0.5) {
      // If exactly 0.5, round to nearest even number
      return floor % 2 === 0 ? floor : floor + 1;
    } else {
      // Otherwise, standard rounding
      return Math.round(value);
    }
  }

  /**
   * Apply cash rounding (e.g., 0.05 for 5 cent rounding)
   */
  private applyCashRounding(value: number, roundingUnit: number): number {
    return Math.round(value / roundingUnit) * roundingUnit;
  }

  /**
   * Check consistency: subtotal + tax = grand total
   */
  private checkConsistency(data: any): {
    subtotalPlusTax: number;
    grandTotal: number;
    matches: boolean;
    difference: number;
  } {
    try {
      // Try to find subtotal, tax, and grand total
      const subtotal = this.findNumericValue(data, [
        "summary.subTotal",
        "summary.subtotal",
        "summary.netTotal",
        "lineTotalAmount",
        "taxBasisAmount",
      ]);

      const tax = this.findNumericValue(data, [
        "summary.totalTax",
        "summary.tax",
        "summary.taxAmount",
        "taxAmount",
      ]);

      const grandTotal = this.findNumericValue(data, [
        "summary.grandTotal",
        "summary.total",
        "summary.grossTotal",
        "grandTotalAmount",
      ]);

      if (subtotal !== null && tax !== null && grandTotal !== null) {
        const calculated = subtotal + tax;
        const difference = Math.abs(grandTotal - calculated);
        const matches = difference < 0.01; // Allow 1 cent tolerance

        if (!matches) {
          this.context.warn(
            `⚠️ Consistency check failed: ${subtotal} + ${tax} = ${calculated}, ` +
            `but grandTotal = ${grandTotal} (diff: ${difference.toFixed(4)})`
          );
        }

        return {
          subtotalPlusTax: calculated,
          grandTotal,
          matches,
          difference,
        };
      }
    } catch (error) {
      this.context.log("Could not perform consistency check: " + error);
    }

    return {
      subtotalPlusTax: 0,
      grandTotal: 0,
      matches: true,
      difference: 0,
    };
  }

  /**
   * Find numeric value in nested object by trying multiple paths
   */
  private findNumericValue(data: any, paths: string[]): number | null {
    for (const path of paths) {
      const value = this.getNestedValue(data, path);
      if (typeof value === "number") {
        return value;
      }
    }
    return null;
  }

  /**
   * Get nested value using dot notation
   */
  private getNestedValue(obj: any, path: string): any {
    const keys = path.split(".");
    let current = obj;

    for (const key of keys) {
      if (current && typeof current === "object" && key in current) {
        current = current[key];
      } else {
        return null;
      }
    }

    return current;
  }

  /**
   * Calculate summary statistics for adjustments
   */
  private calculateSummary(adjustments: RoundingAdjustment[]): {
    fieldsProcessed: number;
    totalAdjustment: number;
    maxAdjustment: number;
  } {
    if (adjustments.length === 0) {
      return {
        fieldsProcessed: 0,
        totalAdjustment: 0,
        maxAdjustment: 0,
      };
    }

    const totalAdjustment = adjustments.reduce(
      (sum, adj) => sum + Math.abs(adj.adjustment),
      0
    );

    const maxAdjustment = Math.max(
      ...adjustments.map((adj) => Math.abs(adj.adjustment))
    );

    return {
      fieldsProcessed: adjustments.length,
      totalAdjustment,
      maxAdjustment,
    };
  }

  /**
   * Auto-fix consistency issues by adjusting grand total
   */
  public autoFixConsistency(roundingResult: RoundingResult): any {
    if (!this.config.autoFix) {
      return roundingResult.roundedData;
    }

    const { consistencyCheck, roundedData } = roundingResult;

    if (!consistencyCheck.matches && consistencyCheck.difference > 0) {
      this.context.log(
        `🔧 Auto-fixing consistency issue: adjusting by ${consistencyCheck.difference.toFixed(4)}`
      );

      // Try to adjust grandTotal
      const adjusted = this.adjustGrandTotal(
        roundedData,
        consistencyCheck.subtotalPlusTax
      );

      return adjusted;
    }

    return roundedData;
  }

  /**
   * Adjust grand total to match subtotal + tax
   */
  private adjustGrandTotal(data: any, correctTotal: number): any {
    const paths = [
      "summary.grandTotal",
      "summary.total",
      "summary.grossTotal",
      "grandTotalAmount",
    ];

    for (const path of paths) {
      if (this.setNestedValue(data, path, correctTotal)) {
        this.context.log(`✅ Adjusted ${path} to ${correctTotal}`);
        break;
      }
    }

    return data;
  }

  /**
   * Set nested value using dot notation
   */
  private setNestedValue(obj: any, path: string, value: any): boolean {
    const keys = path.split(".");
    let current = obj;

    for (let i = 0; i < keys.length - 1; i++) {
      const key = keys[i];
      if (current && typeof current === "object" && key in current) {
        current = current[key];
      } else {
        return false;
      }
    }

    const lastKey = keys[keys.length - 1];
    if (current && typeof current === "object") {
      current[lastKey] = value;
      return true;
    }

    return false;
  }
}
