/**
 * Zod schemas for LLM tool parameters
 * Used with Vercel AI SDK tool definitions
 */
import { z } from "zod";

/**
 * Schema for VAT calculation
 */
export const calculateVatAmountSchema = z.object({
  amount: z
    .number()
    .describe("Net amount before VAT (must be >= 0)"),
  vatRate: z
    .number()
    .describe(
      "VAT rate as percentage (0-100, e.g., 19 for 19%). MUST be percentage value (e.g., 19 for 19%) and NOT factor (e.g., 0.19 for 19%)"
    ),
});

/**
 * Schema for line item total calculation
 */
export const calculateLineItemTotalSchema = z.object({
  quantity: z
    .number()
    .describe("Quantity of items (must be >= 0)"),
  unitPrice: z
    .number()
    .describe("Unit price per item (must be >= 0)"),
});

/**
 * Schema for discount calculation
 */
export const calculateDiscountedAmountSchema = z.object({
  amount: z
    .number()
    .describe("Original amount before discount (must be >= 0)"),
  discountPercentage: z
    .number()
    .describe("Discount percentage (0-100, e.g., 3 for 3%)"),
});

/**
 * Schema for DATEV BU-Schlüssel determination
 */
export const determineBUSchluesselSchema = z.object({
  transactionType: z
    .enum(["DOMESTIC", "EU", "NON_EU"])
    .describe(
      "Transaction type based on vendor location: DOMESTIC=vendor in Germany (DE), EU=vendor in EU but not Germany (AT,BE,FR,IT,NL,etc), NON_EU=vendor outside EU (US,CH,UK,CN,etc). Analyze vendor address or VAT ID prefix to determine."
    ),
  vatRate: z
    .number()
    .describe("VAT rate as percentage (e.g., 19 for 19%, 7 for 7%, 0 for exempt)"),
  documentType: z
    .enum(["380", "381"])
    .optional()
    .describe("Document type: '380' for invoice (default), '381' for credit note"),
});

/**
 * Schema for DATEV Sachkonto determination
 */
export const determineSachkontoSchema = z.object({
  category: z
    .enum(["OFFICE", "GOODS", "SERVICES", "FREIGHT", "IT", "OTHER"])
    .describe(
      "Item category: OFFICE=office supplies/stationery/printer consumables, GOODS=physical products/merchandise/raw materials, SERVICES=consulting/professional services/maintenance, FREIGHT=shipping/delivery/transport, IT=software/licenses/hosting/cloud, OTHER=default fallback"
    ),
  vatRate: z
    .number()
    .describe("VAT rate as percentage (e.g., 19 for 19%, 7 for 7%, 0 for exempt)"),
});

/**
 * Schema for Skonto (early payment discount) calculation
 */
export const calculateSkontoAmountSchema = z.object({
  invoiceTotal: z
    .number()
    .describe("Total invoice amount before skonto discount (must be >= 0)"),
  skontoPercentage: z
    .number()
    .describe("Skonto discount percentage (0-100, e.g., 2 for 2%, 3 for 3%)"),
  invoiceDate: z
    .string()
    .describe("Invoice date in ISO format (YYYY-MM-DD) for calculating skonto deadline"),
  skontoDays: z
    .number()
    .describe("Number of days for early payment to receive skonto (e.g., 10, 14, 30)"),
  documentType: z
    .string()
    .optional()
    .describe(
      "Document type code: '380' for invoice (default), '381' for credit note. Credit notes cannot have skonto."
    ),
});

/**
 * Schema for early payment discount calculation
 */
export const calculateEarlyPaymentDiscountSchema = z.object({
  invoiceTotal: z
    .number()
    .describe("Total invoice amount from summary.invoiceTotal"),
  discountPercentage: z
    .number()
    .describe("Discount percentage you extracted from paymentTerms (e.g., 3 for 3%)"),
  invoiceDate: z
    .string()
    .describe("Invoice date from invoice.invoiceDate in YYYY-MM-DD format"),
  discountDays: z
    .number()
    .describe("Discount days you extracted from paymentTerms (e.g., 10, 14)"),
  documentType: z
    .string()
    .optional()
    .describe(
      "Document type code: '380' for invoice (default), '381' for credit note. Credit notes cannot have discounts."
    ),
});

// Type exports for use in LlmTools.ts
export type CalculateVatAmountParams = z.infer<typeof calculateVatAmountSchema>;
export type CalculateLineItemTotalParams = z.infer<typeof calculateLineItemTotalSchema>;
export type CalculateDiscountedAmountParams = z.infer<typeof calculateDiscountedAmountSchema>;
export type DetermineBUSchluesselParams = z.infer<typeof determineBUSchluesselSchema>;
export type DetermineSachkontoParams = z.infer<typeof determineSachkontoSchema>;
export type CalculateSkontoAmountParams = z.infer<typeof calculateSkontoAmountSchema>;
export type CalculateEarlyPaymentDiscountParams = z.infer<typeof calculateEarlyPaymentDiscountSchema>;
