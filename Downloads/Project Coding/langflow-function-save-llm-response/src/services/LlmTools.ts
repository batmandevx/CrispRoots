/**
 * Vercel AI SDK tool definitions for LLM function calling
 * These tools wrap the existing LlmFunctions implementations
 */
import { tool } from "ai";
import { z } from "zod";
import { LlmFunctions } from "./LlmFunctions";
import {
  calculateVatAmountSchema,
  calculateLineItemTotalSchema,
  calculateDiscountedAmountSchema,
  determineBUSchluesselSchema,
  determineSachkontoSchema,
  calculateSkontoAmountSchema,
  calculateEarlyPaymentDiscountSchema,
  CalculateVatAmountParams,
  CalculateLineItemTotalParams,
  CalculateDiscountedAmountParams,
  DetermineBUSchluesselParams,
  DetermineSachkontoParams,
  CalculateSkontoAmountParams,
  CalculateEarlyPaymentDiscountParams,
} from "./LlmToolSchemas";

/**
 * Execute a function and format the result for tool response
 */
function executeAndFormat(functionName: string, params: Record<string, unknown>) {
  const result = LlmFunctions.executeFunction(functionName, params);

  if (!result.success) {
    return {
      success: false,
      error: result.error,
      action_required:
        "DO NOT use this result. Either retry with corrected parameters or set the field value to null and add this error to validation warnings.",
      failed_function: functionName,
      failed_parameters: params,
    };
  }

  return { success: true, ...result.result };
}

/**
 * Vercel AI SDK compatible tool definitions
 * Each tool uses the existing LlmFunctions implementation
 */
export const LLM_TOOLS = {
  calculateVatAmount: tool({
    description:
      "MUST BE CALLED for ANY VAT calculation. DO NOT calculate VAT manually. Computes VAT amount and gross from net amount using Banker's rounding (ZUGFeRD standard). Call when you need vatAmount, grossAmount, or netAmount. Returns: {vatAmount, grossAmount, netAmount}",
    inputSchema: calculateVatAmountSchema,
    execute: async (params: CalculateVatAmountParams) => {
      return executeAndFormat("calculateVatAmount", params);
    },
  }),

  calculateLineItemTotal: tool({
    description:
      "MUST BE CALLED for ANY line item total. DO NOT multiply quantity × price manually. Uses Banker's rounding for ZUGFeRD compliance. Call for each line item that needs a total. Returns: {total}",
    inputSchema: calculateLineItemTotalSchema,
    execute: async (params: CalculateLineItemTotalParams) => {
      return executeAndFormat("calculateLineItemTotal", params);
    },
  }),

  calculateDiscountedAmount: tool({
    description:
      "MUST BE CALLED for ANY discount calculation. DO NOT calculate discounts manually. Uses Banker's rounding for ZUGFeRD compliance. Call when applying percentage discounts. Returns: {discountAmount, discountedAmount, originalAmount}",
    inputSchema: calculateDiscountedAmountSchema,
    execute: async (params: CalculateDiscountedAmountParams) => {
      return executeAndFormat("calculateDiscountedAmount", params);
    },
  }),

  determineBUSchluessel: tool({
    description:
      "MUST BE CALLED to get DATEV BU-Schlüssel (posting key) for INCOMING invoices. First analyze vendor's country from address/VAT ID, then call with: DOMESTIC(DE), EU(AT,BE,FR,IT,NL,etc), or NON_EU(US,CH,UK,CN). Returns correct BU code for DATEV. Returns: {buSchluessel, transactionType, documentType}",
    inputSchema: determineBUSchluesselSchema,
    execute: async (params: DetermineBUSchluesselParams) => {
      return executeAndFormat("determineBUSchluessel", params);
    },
  }),

  determineSachkonto: tool({
    description:
      "MUST BE CALLED to get DATEV Sachkonto (GL account) for INCOMING invoices. Analyze item description to categorize: OFFICE(supplies), GOODS(products), SERVICES(consulting), FREIGHT(shipping), IT(software), OTHER. Returns correct expense account. Returns: {sachkonto, category, vatRate}",
    inputSchema: determineSachkontoSchema,
    execute: async (params: DetermineSachkontoParams) => {
      return executeAndFormat("determineSachkonto", params);
    },
  }),

  calculateSkontoAmount: tool({
    description:
      "MUST BE CALLED for Skonto (early payment discount). DO NOT calculate manually. SKIP for credit notes (381). Uses Banker's rounding. Call when paymentTerms mentions Skonto percentage and days. Returns: {skontoAmount, amountAfterSkonto, originalAmount, skontoDeadline, skontoDays}",
    inputSchema: calculateSkontoAmountSchema,
    execute: async (params: CalculateSkontoAmountParams) => {
      return executeAndFormat("calculateSkontoAmount", params);
    },
  }),

  calculateEarlyPaymentDiscount: tool({
    description:
      "MUST BE CALLED for early payment discount fields (discountedTotal, discountDueDate). SKIP for credit notes (381). Extract discountPercentage and discountDays from paymentTerms, then call this. Uses Banker's rounding. Returns: {discountAmount, discountedTotal, discountDueDate}",
    inputSchema: calculateEarlyPaymentDiscountSchema,
    execute: async (params: CalculateEarlyPaymentDiscountParams) => {
      return executeAndFormat("calculateEarlyPaymentDiscount", params);
    },
  }),
};

// Export tool type for use in LlmService
export type LlmToolsType = typeof LLM_TOOLS;
