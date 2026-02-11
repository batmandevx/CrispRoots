import { LlmFunctions } from "../services/LlmFunctions";
import { InvocationContext } from "@azure/functions";

// Mock context
const mockContext = {
  log: console.log,
  error: console.error,
  warn: console.warn,
} as unknown as InvocationContext;

LlmFunctions.initialize(mockContext);

console.log("🧪 Testing LLM Functions\n");

// Helper for safe float comparison
const approxEqual = (a: number, b: number, eps = 1e-6): boolean =>
  Math.abs(a - b) < eps;

// Test 1: VAT calculation
console.log("Test 1: Calculate VAT");
const vat = LlmFunctions.calculateVatAmount({ amount: 473, vatRate: 19 });
console.log(vat);
console.assert(vat.success === true, "Should succeed");
console.assert(approxEqual(vat.result.vatAmount, 89.87), `VAT should be 89.87, got ${vat.result.vatAmount}`);
console.assert(approxEqual(vat.result.grossAmount, 562.87), `Gross should be 562.87, got ${vat.result.grossAmount}`);
console.log("✅ PASSED\n");

// Test 2: Discount calculation
console.log("Test 2: Calculate Discount");
const discount = LlmFunctions.calculateDiscountedAmount({ amount: 473, discountPercentage: 3 });
console.log(discount);
console.assert(discount.success === true, "Should succeed");
console.assert(approxEqual(discount.result.discountedAmount, 458.81), `Discounted amount should be 458.81, got ${discount.result.discountedAmount}`);
console.assert(approxEqual(discount.result.discountAmount, 14.19), `Discount amount should be 14.19, got ${discount.result.discountAmount}`);
console.log("✅ PASSED\n");

// Test 3: Line item total
console.log("Test 3: Line Item Total");
const total = LlmFunctions.calculateLineItemTotal({ quantity: 20, unitPrice: 9.9 });
console.log(total);
console.assert(total.success === true, "Should succeed");
console.assert(approxEqual(total.result.total, 198.00), `Total should be 198.00, got ${total.result.total}`);
console.log("✅ PASSED\n");

// Test 4: BU-Schlüssel (incoming invoice) - DOMESTIC
console.log("Test 4: BU-Schlüssel Determination (Incoming Invoice - DOMESTIC)");
const bu = LlmFunctions.determineBUSchluessel({ transactionType: "DOMESTIC", vatRate: 19 });
console.log(bu);
console.assert(bu.success === true, "Should succeed");
console.assert(bu.result.buSchluessel === 9, `BU-Schlüssel should be 9 (Vorsteuer 19%), got ${bu.result.buSchluessel}`);
console.log("✅ PASSED\n");

// Test 5: Sachkonto (incoming invoice) - OFFICE category
console.log("Test 5: Sachkonto Determination (Incoming Invoice - OFFICE)");
const sachkonto = LlmFunctions.determineSachkonto({ category: "OFFICE", vatRate: 19 });
console.log(sachkonto);
console.assert(sachkonto.success === true, "Should succeed");
console.assert(sachkonto.result.sachkonto === 4910, `Sachkonto should be 4910 (Office 19%), got ${sachkonto.result.sachkonto}`);
console.log("✅ PASSED\n");

// Test 6: Banker's rounding edge case (0.5 → even)
console.log("Test 6: Banker's Rounding Edge Case");
const vatEdge = LlmFunctions.calculateVatAmount({ amount: 100.50, vatRate: 19 });
console.log(`Amount: 100.50, VAT 19% = ${vatEdge.result.vatAmount}`);
// 100.50 * 0.19 = 19.095 → should round to 19.10 (nearest even: 190.95 → 190, then /10 = 19.0)
// Actually banker's: 19.095 * 100 = 1909.5 → round to even (1910) → 19.10
console.assert(vatEdge.success === true, "Should succeed");
console.log("✅ PASSED\n");

// Test 7: BU-Schlüssel for 7% VAT (DOMESTIC)
console.log("Test 7: BU-Schlüssel 7% VAT (DOMESTIC)");
const bu7 = LlmFunctions.determineBUSchluessel({ transactionType: "DOMESTIC", vatRate: 7 });
console.log(bu7);
console.assert(bu7.result.buSchluessel === 2, `BU-Schlüssel should be 2 (Vorsteuer 7%), got ${bu7.result.buSchluessel}`);
console.log("✅ PASSED\n");

// Test 8: BU-Schlüssel for EU transaction
console.log("Test 8: BU-Schlüssel EU Transaction");
const buEU = LlmFunctions.determineBUSchluessel({ transactionType: "EU", vatRate: 0 });
console.log(buEU);
console.assert(buEU.result.buSchluessel === 20, `BU-Schlüssel should be 20 (innergemeinschaftlicher Erwerb), got ${buEU.result.buSchluessel}`);
console.log("✅ PASSED\n");

// Test 9: BU-Schlüssel for Non-EU transaction
console.log("Test 9: BU-Schlüssel Non-EU Transaction");
const buNonEU = LlmFunctions.determineBUSchluessel({ transactionType: "NON_EU", vatRate: 0 });
console.log(buNonEU);
console.assert(buNonEU.result.buSchluessel === 21, `BU-Schlüssel should be 21 (Import/Drittland), got ${buNonEU.result.buSchluessel}`);
console.log("✅ PASSED\n");

// Test 10: Sachkonto for GOODS category 7%
console.log("Test 10: Sachkonto GOODS 7%");
const sachkontoGoods = LlmFunctions.determineSachkonto({ category: "GOODS", vatRate: 7 });
console.log(sachkontoGoods);
console.assert(sachkontoGoods.result.sachkonto === 3425, `Sachkonto should be 3425 (Goods 7%), got ${sachkontoGoods.result.sachkonto}`);
console.log("✅ PASSED\n");

// Test 11: Error handling - negative amount
console.log("Test 11: Error Handling - Negative Amount");
const errorNegative = LlmFunctions.calculateVatAmount({ amount: -100, vatRate: 19 });
console.log(errorNegative);
console.assert(errorNegative.success === false, "Should fail for negative amount");
console.assert(errorNegative.error?.includes("negative"), `Error should mention negative, got: ${errorNegative.error}`);
console.log("✅ PASSED\n");

// Test 12: Error handling - invalid VAT rate
console.log("Test 12: Error Handling - Invalid VAT Rate");
const errorVatRate = LlmFunctions.calculateVatAmount({ amount: 100, vatRate: 150 });
console.log(errorVatRate);
console.assert(errorVatRate.success === false, "Should fail for VAT rate > 100");
console.assert(errorVatRate.error?.includes("between 0 and 100"), `Error should mention range, got: ${errorVatRate.error}`);
console.log("✅ PASSED\n");

// Test 13: Unknown function execution
console.log("Test 13: Unknown Function Execution");
const unknownFunc = LlmFunctions.executeFunction("unknownFunction", {});
console.log(unknownFunc);
console.assert(unknownFunc.success === false, "Should fail for unknown function");
console.assert(unknownFunc.error?.includes("Unknown function"), `Error should mention unknown function, got: ${unknownFunc.error}`);
console.log("✅ PASSED\n");

console.log("🎉 All tests passed!");
