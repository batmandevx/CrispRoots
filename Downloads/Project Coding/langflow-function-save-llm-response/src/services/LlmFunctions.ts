import { InvocationContext } from "@azure/functions";
import { RoundingRulesComponent, RoundingMethod } from "../processors/pdf/utils/RoundingRules";

/**
 * Result of a function call
 */
export interface FunctionCallResult {
  success: boolean;
  result?: any;
  error?: string;
}

/**
 * LLM Function Implementations
 * All functions use Banker's rounding (ZUGFeRD standard)
 */
export class LlmFunctions {
  private static context: InvocationContext;

  /**
   * Initialize with context for logging
   */
  static initialize(context: InvocationContext): void {
    this.context = context;
  }

  /**
   * Round number using Banker's rounding (round half to even)
   * Uses existing RoundingRulesComponent for consistency with ZUGFeRD processing
   */
  private static bankersRound(value: number, decimalPlaces: number = 2): number {
    try {
      // Use existing RoundingRulesComponent.round() for single source of truth
      return RoundingRulesComponent.round(value, {
        method: RoundingMethod.BANKERS,
        decimalPlaces,
      });
    } catch (error) {
      // Fallback implementation if RoundingRulesComponent fails
      const multiplier = Math.pow(10, decimalPlaces);
      const scaledValue = value * multiplier;
      const floor = Math.floor(scaledValue);
      const fraction = scaledValue - floor;

      // Use epsilon for float comparison (avoid exact 0.5 comparison)
      if (Math.abs(fraction - 0.5) < 1e-8) {
        return (floor % 2 === 0 ? floor : floor + 1) / multiplier;
      } else {
        return Math.round(scaledValue) / multiplier;
      }
    }
  }

  /**
   * Calculate VAT amount from net amount and VAT rate
   * Supports negative amounts for credit notes
   */
  static calculateVatAmount(params: {
    amount: number;
    vatRate: number;
  }): FunctionCallResult {
    try {
      const { amount, vatRate } = params;

      if (typeof amount !== 'number' || typeof vatRate !== 'number') {
        return { success: false, error: 'Invalid parameters: amount and vatRate must be numbers' };
      }

      // Allow negative amounts for credit notes

      if (vatRate < 0 || vatRate > 100) {
        return { success: false, error: 'VAT rate must be between 0 and 100' };
      }

      const vatAmount = this.bankersRound(amount * (vatRate / 100));
      const grossAmount = this.bankersRound(amount + vatAmount);

      this.context?.log(`🔢 calculateVatAmount(${amount}, ${vatRate}%) → VAT: ${vatAmount}, Gross: ${grossAmount}`);

      return {
        success: true,
        result: {
          vatAmount,
          grossAmount,
          netAmount: amount
        }
      };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }

  /**
   * Calculate line item total: quantity × unitPrice
   * Supports negative quantities for credit notes (returns/refunds)
   */
  static calculateLineItemTotal(params: {
    quantity: number;
    unitPrice: number;
  }): FunctionCallResult {
    try {
      const { quantity, unitPrice } = params;

      if (typeof quantity !== 'number' || typeof unitPrice !== 'number') {
        return { success: false, error: 'Invalid parameters: quantity and unitPrice must be numbers' };
      }

      // Allow negative quantities for credit notes (returns/refunds)

      const total = this.bankersRound(quantity * unitPrice);

      this.context?.log(`🔢 calculateLineItemTotal(${quantity} × ${unitPrice}) → ${total}`);

      return {
        success: true,
        result: { total }
      };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }

  /**
   * Calculate discounted amount: amount - (amount × discountPercentage / 100)
   * Supports negative amounts for credit notes
   */
  static calculateDiscountedAmount(params: {
    amount: number;
    discountPercentage: number;
  }): FunctionCallResult {
    try {
      const { amount, discountPercentage } = params;

      if (typeof amount !== 'number' || typeof discountPercentage !== 'number') {
        return { success: false, error: 'Invalid parameters: amount and discountPercentage must be numbers' };
      }

      // Allow negative amounts for credit notes

      if (discountPercentage < 0 || discountPercentage > 100) {
        return { success: false, error: 'Discount percentage must be between 0 and 100' };
      }

      const discountAmount = this.bankersRound(amount * (discountPercentage / 100));
      const discountedAmount = this.bankersRound(amount - discountAmount);

      this.context?.log(`🔢 calculateDiscountedAmount(${amount}, ${discountPercentage}%) → Discount: ${discountAmount}, Final: ${discountedAmount}`);

      return {
        success: true,
        result: {
          discountAmount,
          discountedAmount,
          originalAmount: amount
        }
      };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }

  /**
   * Determine DATEV BU-Schlüssel for INCOMING (supplier) invoices.
   *
   * LLM-driven approach: The LLM analyzes the invoice and determines the
   * transaction type based on vendor information (address, VAT ID, country).
   *
   * Transaction Types:
   * - DOMESTIC: Vendor is in Germany (DE)
   * - EU: Vendor is in EU country (AT, BE, FR, IT, NL, etc.) but not Germany
   * - NON_EU: Vendor is outside EU (US, CH, UK, CN, etc.)
   *
   * BU-Schlüssel Mapping (INCOMING invoices):
   * - DOMESTIC + 19% → 9 (Vorsteuer 19%)
   * - DOMESTIC + 7%  → 2 (Vorsteuer 7%)
   * - DOMESTIC + 0%  → 0 (Steuerfrei im Inland)
   * - EU (any VAT)   → 20 (Innergemeinschaftlicher Erwerb)
   * - NON_EU (any)   → 21 (Import / Drittland)
   */
  static determineBUSchluessel(params: {
    transactionType: "DOMESTIC" | "EU" | "NON_EU";
    vatRate: number;
    documentType?: string;  // "380" = invoice, "381" = credit note
  }): FunctionCallResult {
    try {
      const { transactionType, vatRate, documentType = "380" } = params;

      // Validate transactionType
      const validTypes = ["DOMESTIC", "EU", "NON_EU"];
      const normalizedType = (transactionType || '').toUpperCase().trim();

      if (!validTypes.includes(normalizedType)) {
        return {
          success: false,
          error: `Invalid transactionType: "${transactionType}". Must be one of: DOMESTIC, EU, NON_EU. ` +
            `Analyze the vendor's country from their address or VAT ID to determine the correct type.`
        };
      }

      let buSchluessel: number;

      // Determine BU-Schlüssel based on transaction type
      if (normalizedType === 'DOMESTIC') {
        // German vendor → German company
        if (vatRate === 19) buSchluessel = 9;      // Vorsteuer 19%
        else if (vatRate === 7) buSchluessel = 2;  // Vorsteuer 7%
        else if (vatRate === 0) buSchluessel = 0;  // Steuerfrei
        else buSchluessel = 9; // Default to 19% if unknown rate
      } else if (normalizedType === 'EU') {
        // EU vendor → German company (intra-community acquisition)
        buSchluessel = 20;
      } else {
        // Non-EU vendor → German company (import/third country)
        buSchluessel = 21;
      }

      // Log credit note if applicable
      if (documentType === "381") {
        this.context?.log(`📋 Credit note detected - BU-Schlüssel ${buSchluessel} for reversal posting`);
      }

      this.context?.log(
        `🔢 determineBUSchluessel(${normalizedType}, ${vatRate}%, doc=${documentType}) → ${buSchluessel}`
      );

      return {
        success: true,
        result: {
          buSchluessel,
          transactionType: normalizedType,
          documentType
        }
      };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }

  /**
   * Determine DATEV Sachkonto (expense GL account) for INCOMING invoices.
   *
   * LLM-driven approach: The LLM analyzes the item description and determines
   * the appropriate category based on semantic understanding.
   *
   * Categories:
   * - OFFICE: Office supplies, stationery, printer consumables
   * - GOODS: Physical products, merchandise, raw materials
   * - SERVICES: Consulting, professional services, maintenance
   * - FREIGHT: Shipping, delivery, transport costs
   * - IT: Software, licenses, hosting, cloud services
   * - OTHER: Default fallback (treated as goods)
   *
   * Sachkonto Mapping (SKR03/SKR04 expense accounts):
   * | Category | 19% | 7% | 0% |
   * |----------|-----|----|----|
   * | OFFICE   | 4910| 4920| 4930|
   * | GOODS    | 3400| 3425| 3450|
   * | SERVICES | 4400| 4425| 4450|
   * | FREIGHT  | 4200| 4200| 4200|
   * | IT       | 4964| 4964| 4964|
   * | OTHER    | 3400| 3425| 3450|
   */
  static determineSachkonto(params: {
    category: "OFFICE" | "GOODS" | "SERVICES" | "FREIGHT" | "IT" | "OTHER";
    vatRate: number;
  }): FunctionCallResult {
    try {
      const { category, vatRate } = params;

      // Validate category
      const validCategories = ["OFFICE", "GOODS", "SERVICES", "FREIGHT", "IT", "OTHER"];
      const normalizedCategory = (category || '').toUpperCase().trim();

      if (!validCategories.includes(normalizedCategory)) {
        return {
          success: false,
          error: `Invalid category: "${category}". Must be one of: OFFICE, GOODS, SERVICES, FREIGHT, IT, OTHER. ` +
            `Analyze the item description to determine the correct category.`
        };
      }

      // Sachkonto mapping by category and VAT rate
      const sachkontoMap: Record<string, Record<number, number>> = {
        OFFICE: { 19: 4910, 7: 4920, 0: 4930 },
        GOODS: { 19: 3400, 7: 3425, 0: 3450 },
        SERVICES: { 19: 4400, 7: 4425, 0: 4450 },
        FREIGHT: { 19: 4200, 7: 4200, 0: 4200 },
        IT: { 19: 4964, 7: 4964, 0: 4964 },
        OTHER: { 19: 3400, 7: 3425, 0: 3450 },
      };

      // Get sachkonto for category and VAT rate
      const categoryMap = sachkontoMap[normalizedCategory];
      const sachkonto = categoryMap[vatRate] ?? categoryMap[19]; // Default to 19% if unknown rate

      this.context?.log(`🔢 determineSachkonto(${normalizedCategory}, ${vatRate}%) → ${sachkonto}`);

      return {
        success: true,
        result: {
          sachkonto,
          category: normalizedCategory,
          vatRate
        }
      };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }

  /**
   * Calculate skonto (early payment discount) for German invoices.
   *
   * German payment terms example: "14 Tage 2% Skonto, 30 Tage netto"
   * - Pay within 14 days → get 2% discount
   * - Pay within 30 days → pay full amount
   *
   * @param invoiceTotal - Total invoice amount
   * @param skontoPercentage - Discount percentage (e.g., 2 for 2%)
   * @param invoiceDate - Invoice date (ISO format YYYY-MM-DD)
   * @param skontoDays - Days for early payment (e.g., 14)
   */
  static calculateSkontoAmount(params: {
    invoiceTotal: number;
    skontoPercentage: number;
    invoiceDate: string;
    skontoDays: number;
    documentType?: string;
  }): FunctionCallResult {
    try {
      const { invoiceTotal, skontoPercentage, invoiceDate, skontoDays, documentType = "380" } = params;

      // CRITICAL: Credit notes (381) cannot have skonto - they are refunds, not payments
      if (documentType === "381") {
        return {
          success: false,
          error: 'Credit notes (documentType=381) are not eligible for skonto/early payment discount. Skonto only applies to invoices (documentType=380).'
        };
      }

      // Validate parameters
      if (typeof invoiceTotal !== 'number') {
        return { success: false, error: 'Invalid parameter: invoiceTotal must be a number' };
      }
      if (typeof skontoPercentage !== 'number') {
        return { success: false, error: 'Invalid parameter: skontoPercentage must be a number' };
      }
      if (typeof skontoDays !== 'number') {
        return { success: false, error: 'Invalid parameter: skontoDays must be a number' };
      }
      if (!invoiceDate || typeof invoiceDate !== 'string') {
        return { success: false, error: 'Invalid parameter: invoiceDate must be a string in ISO format (YYYY-MM-DD)' };
      }

      if (invoiceTotal < 0) {
        return { success: false, error: 'Invoice total must be positive (negative amounts indicate credit notes which are not eligible for skonto)' };
      }

      if (skontoPercentage < 0 || skontoPercentage > 100) {
        return { success: false, error: 'Skonto percentage must be between 0 and 100' };
      }

      if (skontoDays < 0) {
        return { success: false, error: 'Skonto days cannot be negative' };
      }

      // Parse invoice date and calculate deadline
      const invoiceDateObj = new Date(invoiceDate);
      if (isNaN(invoiceDateObj.getTime())) {
        return { success: false, error: 'Invalid invoiceDate format. Use ISO format (YYYY-MM-DD)' };
      }

      // Calculate skonto deadline
      const skontoDeadlineObj = new Date(invoiceDateObj);
      skontoDeadlineObj.setDate(skontoDeadlineObj.getDate() + skontoDays);
      const skontoDeadline = skontoDeadlineObj.toISOString().split('T')[0]; // YYYY-MM-DD format

      // Calculate skonto amount using Banker's rounding
      const skontoAmount = this.bankersRound(invoiceTotal * (skontoPercentage / 100));
      const amountAfterSkonto = this.bankersRound(invoiceTotal - skontoAmount);

      this.context?.log(
        `🔢 calculateSkontoAmount(${invoiceTotal}, ${skontoPercentage}%, ${skontoDays} days from ${invoiceDate}) → ` +
        `Skonto: ${skontoAmount}, Final: ${amountAfterSkonto}, Deadline: ${skontoDeadline}`
      );

      return {
        success: true,
        result: {
          skontoAmount,
          amountAfterSkonto,
          originalAmount: invoiceTotal,
          skontoDeadline,
          skontoDays,
          skontoPercentage
        }
      };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }

  /**
   * Calculate early payment discount using template field names.
   * Wrapper for calculateSkontoAmount that uses discountPercentage/discountDays
   * instead of skontoPercentage/skontoDays to match template field naming.
   *
   * IMPORTANT: Credit notes (documentType='381') are NOT eligible for discounts.
   *
   * Returns fields matching template structure:
   * - discountAmount: The discount value
   * - discountedTotal: Invoice total minus discount (amountAfterSkonto)
   * - discountDueDate: Deadline to pay for discount (skontoDeadline)
   */
  static calculateEarlyPaymentDiscount(params: {
    invoiceTotal: number;
    discountPercentage: number;
    invoiceDate: string;
    discountDays: number;
    documentType?: string;
  }): FunctionCallResult {
    // Map discount* params to skonto* params and call existing function

    if (params.discountPercentage === 0) {
      return {
        success: true,
        result: {
          discountAmount: null,
          discountedTotal: null,
          discountDueDate: null,
          originalAmount: null,
          discountPercentage: null,
          discountDays: null
        }
      }
    }

    const result = this.calculateSkontoAmount({
      invoiceTotal: params.invoiceTotal,
      skontoPercentage: params.discountPercentage,
      invoiceDate: params.invoiceDate,
      skontoDays: params.discountDays,
      documentType: params.documentType,
    });

    // Remap result fields to match template field names
    if (result.success && result.result) {
      return {
        success: true,
        result: {
          discountAmount: result.result.skontoAmount,
          discountedTotal: result.result.amountAfterSkonto,
          discountDueDate: result.result.skontoDeadline,
          originalAmount: result.result.originalAmount,
          discountPercentage: result.result.skontoPercentage,
          discountDays: result.result.skontoDays
        }
      };
    }

    return result;
  }

  /**
   * Execute function by name (used by LlmService)
   */
  static executeFunction(name: string, params: any): FunctionCallResult {
    switch (name) {
      case 'calculateVatAmount':
        return this.calculateVatAmount(params);
      case 'calculateLineItemTotal':
        return this.calculateLineItemTotal(params);
      case 'calculateDiscountedAmount':
        return this.calculateDiscountedAmount(params);
      case 'determineBUSchluessel':
        return this.determineBUSchluessel(params);
      case 'determineSachkonto':
        return this.determineSachkonto(params);
      case 'calculateSkontoAmount':
        return this.calculateSkontoAmount(params);
      case 'calculateEarlyPaymentDiscount':
        return this.calculateEarlyPaymentDiscount(params);
      default:
        return {
          success: false,
          error: `Unknown function: ${name}`
        };
    }
  }
}
