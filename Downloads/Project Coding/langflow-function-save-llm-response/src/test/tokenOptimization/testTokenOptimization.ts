/**
 * Token Optimization Test
 * 
 * Tests the token optimization service to ensure:
 * 1. Token count is reduced
 * 2. Meaning is preserved
 * 3. JSON structure remains valid
 */

import { InvocationContext } from "@azure/functions";
import { TokenOptimizationService } from "../../services/tokenOptimization/TokenOptimizationService";
import { getTokenOptimizationConfig } from "../../services/tokenOptimization/TokenOptimizationConfig";

// Mock InvocationContext
class MockInvocationContext implements Partial<InvocationContext> {
  log(...args: any[]): void {
    console.log(...args);
  }

  error(...args: any[]): void {
    console.error(...args);
  }

  warn(...args: any[]): void {
    console.warn(...args);
  }
}

async function testTokenOptimization() {
  console.log("🧪 Token Optimization Test");
  console.log("=".repeat(60));
  console.log();

  const context = new MockInvocationContext() as InvocationContext;

  // Sample prompts with realistic token waste patterns
  const systemPrompt = `





# CRITICAL: MANDATORY FUNCTION CALLING





You have access to calculation functions. You MUST use them - DO NOT calculate values manually.





## REQUIRED: Use These Functions





| Task | MUST Call | Why |

|------|-----------|-----|

| Any VAT calculation | calculateVatAmount(amount, vatRate) | Uses Banker's rounding |

| Line item totals | calculateLineItemTotal(quantity, unitPrice) | Precise multiplication |

| Any discount | calculateDiscountedAmount(amount, discountPercentage) | Accurate rounding |

| DATEV posting key | determineBUSchluessel(transactionType, vatRate) | Correct BU codes |

| GL account | determineSachkonto(category, vatRate) | Correct Sachkonto |





## RULES - YOU MUST FOLLOW





1. NEVER calculate financial values yourself - ALWAYS call the appropriate function

2. NEVER round numbers yourself - functions use ZUGFeRD Banker's rounding

3. Call functions for EVERY calculation - even simple ones like quantity × price

4. Credit notes (documentType='381') → skip discount/skonto functions

5. Multi-VAT invoices → call functions once per unique VAT rate





Mit freundlichen Grüßen

Your Invoice Processing Team





Dies ist eine automatisch generierte E-Mail. Bitte antworten Sie nicht auf diese Nachricht.




`;

  const userPrompt = JSON.stringify({
    markdownContent: `



RECHNUNG



Firma: Technische Dienstleistungen GmbH & Co. KG


Anschrift: Industriestraße 45, 80331 München, Deutschland



Datum: 15.01.2024



Wir freuen uns auf die Zusammenarbeit!


Mit freundlichen Grüßen


`,
    vendor: {
      name: "Technische Dienstleistungen GmbH & Co. KG",
      address: {
        street: "Industriestraße 45",
        city: "München",
        postalCode: "80331",
        country: "Deutschland"
      },
      taxId: "DE123456789"
    },
    lineItems: {
      items: [
        { description: "IT Consulting Services - Project Alpha implementation and deployment", quantity: 40, unit: "hours", unitPrice: 150.00, totalPrice: 6000.00, vatRate: 19 },
        { description: "Software Development - Backend API development and testing", quantity: 80, unit: "hours", unitPrice: 180.00, totalPrice: 14400.00, vatRate: 19 },
        { description: "Travel expenses - Munich to Berlin round trip", quantity: 1, unit: "trip", unitPrice: 250.00, totalPrice: 250.00, vatRate: 19 },
        { description: "Office supplies and stationery materials", quantity: 10, unit: "pieces", unitPrice: 25.00, totalPrice: 250.00, vatRate: 19 },
        { description: "Server hosting - Monthly cloud infrastructure", quantity: 1, unit: "month", unitPrice: 500.00, totalPrice: 500.00, vatRate: 19 },
        { description: "Consulting services - Additional support hours", quantity: 20, unit: "hours", unitPrice: 150.00, totalPrice: 3000.00, vatRate: 19 },
        { description: "Software license renewal - Annual subscription", quantity: 1, unit: "year", unitPrice: 1200.00, totalPrice: 1200.00, vatRate: 19 },
        { description: "Training materials and documentation", quantity: 5, unit: "sets", unitPrice: 100.00, totalPrice: 500.00, vatRate: 19 },
        { description: "Hardware components - Network equipment", quantity: 2, unit: "pieces", unitPrice: 800.00, totalPrice: 1600.00, vatRate: 19 },
        { description: "Maintenance services - Quarterly check", quantity: 1, unit: "quarter", unitPrice: 750.00, totalPrice: 750.00, vatRate: 19 },
        { description: "Additional item 11", quantity: 1, unit: "piece", unitPrice: 100.00, totalPrice: 100.00, vatRate: 19 },
        { description: "Additional item 12", quantity: 1, unit: "piece", unitPrice: 100.00, totalPrice: 100.00, vatRate: 19 },
        { description: "Additional item 13", quantity: 1, unit: "piece", unitPrice: 100.00, totalPrice: 100.00, vatRate: 19 },
        { description: "Additional item 14", quantity: 1, unit: "piece", unitPrice: 100.00, totalPrice: 100.00, vatRate: 19 },
        { description: "Additional item 15", quantity: 1, unit: "piece", unitPrice: 100.00, totalPrice: 100.00, vatRate: 19 },
      ]
    },
    summary: {
      subTotal: 30850.00,
      vatTotal: 5861.50,
      totalAmount: 36711.50,
      currency: "EUR"
    },
    ocrData: {
      // Simulated OCR data that duplicates markdown content
      pages: [
        {
          pageNumber: 1,
          words: [
            { text: "RECHNUNG", confidence: 0.99 },
            { text: "Firma:", confidence: 0.98 },
            { text: "Technische", confidence: 0.97 },
            { text: "Dienstleistungen", confidence: 0.96 },
            { text: "GmbH", confidence: 0.99 },
            // ... many more words
          ],
          lines: [
            { text: "RECHNUNG" },
            { text: "Firma: Technische Dienstleistungen GmbH" },
            // ... many more lines
          ]
        }
      ],
      tables: [],
      keyValuePairs: {}
    }
  }, null, 2);

  try {
    // Test with default config
    console.log("📊 Testing with Default Configuration");
    console.log("-".repeat(60));
    
    const config = getTokenOptimizationConfig('production');
    const service = new TokenOptimizationService(context, config);

    const result = await service.optimizePrompts(
      systemPrompt,
      userPrompt,
      {
        documentId: 'TEST-001',
        documentType: 'invoice',
        fieldCount: 25,
        lineItemCount: 15,
        hasMarkdownContent: true,
        hasOcrData: true,
      }
    );

    console.log();
    console.log("📈 Results:");
    console.log(`  Original tokens: ${result.original.totalTokens}`);
    console.log(`  Optimized tokens: ${result.optimized.totalTokens}`);
    console.log(`  Tokens saved: ${result.savings.tokens} (${result.savings.percentage.toFixed(2)}%)`);
    console.log(`  Cost savings: $${result.savings.estimatedCostSavings.toFixed(4)}`);
    console.log();

    console.log("🎯 Applied Strategies:");
    result.appliedStrategies.forEach(strategy => {
      console.log(`  ✓ ${strategy}`);
    });
    console.log();

    if (result.warnings.length > 0) {
      console.log("⚠️ Warnings:");
      result.warnings.forEach(warning => {
        console.log(`  ⚠️ ${warning}`);
      });
      console.log();
    }

    if (result.errors.length > 0) {
      console.log("❌ Errors:");
      result.errors.forEach(error => {
        console.log(`  ❌ ${error}`);
      });
      console.log();
    }

    // Verify JSON structure is preserved
    console.log("🔍 Validating JSON structure...");
    try {
      JSON.parse(result.optimized.userPrompt);
      console.log("  ✓ Optimized user prompt is valid JSON");
    } catch (e) {
      console.log("  ❌ Optimized user prompt is NOT valid JSON");
      throw e;
    }

    // Check critical elements preserved
    console.log();
    console.log("🔍 Checking critical elements...");
    const criticalElements = ['calculateVatAmount', 'calculateLineItemTotal', 'determineBUSchluessel'];
    for (const element of criticalElements) {
      if (result.optimized.systemPrompt.includes(element)) {
        console.log(`  ✓ '${element}' preserved in system prompt`);
      } else {
        console.log(`  ❌ '${element}' MISSING from system prompt`);
      }
    }

    // Success criteria
    console.log();
    console.log("=".repeat(60));
    if (result.savings.percentage >= 20) {
      console.log("✅ SUCCESS: Token reduction meets target (>= 20%)");
    } else if (result.savings.percentage >= 15) {
      console.log("⚠️ PARTIAL: Token reduction below target but acceptable (>= 15%)");
    } else {
      console.log("❌ FAIL: Token reduction too low (< 15%)");
    }

    if (result.success) {
      console.log("✅ Optimization completed successfully");
    } else {
      console.log("❌ Optimization had errors");
    }

  } catch (error: any) {
    console.error("❌ Test failed:", error.message);
    process.exit(1);
  }
}

// Run the test
testTokenOptimization().catch(console.error);
