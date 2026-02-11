/**
 * Test Auto-Approval System
 * Tests the rule-based approval engine with sample document data
 * 
 * Run: npx ts-node src/test/testAutoApproval.ts
 */

import { InvocationContext } from "@azure/functions";
import {
  AutoApprovalOrchestrator,
  ApprovalRuleEngine,
  FieldValueResolver,
  RuleEvaluator,
  selectDepartments,
  DEFAULT_APPROVAL_RULES,
  getEnabledRules,
  getRulesByTag,
  getRuleById,
} from "../services/approval";
import type {
  ApprovalRule,
  RuleCondition,
  CompositeCondition,
  RuleEvaluationContext,
  Department,
  ConditionEvaluationContext,
} from "../services/approval";
import { ConditionEvaluatorFactory } from "../services/approval/conditions/ConditionEvaluatorFactory";
// ═══════════════════════════════════════════════════════════════════════════════
// MOCK CONTEXT
// ═══════════════════════════════════════════════════════════════════════════════

class MockInvocationContext implements Partial<InvocationContext> {
  invocationId = "test-invocation-id";
  functionName = "testAutoApproval";
  
  log(...args: unknown[]): void {
    console.log("[LOG]", ...args);
  }

  warn(...args: unknown[]): void {
    console.warn("[WARN]", ...args);
  }

  error(...args: unknown[]): void {
    console.error("[ERROR]", ...args);
  }

  info(...args: unknown[]): void {
    console.info("[INFO]", ...args);
  }

  debug(...args: unknown[]): void {
    console.debug("[DEBUG]", ...args);
  }

  trace(...args: unknown[]): void {
    console.log("[TRACE]", ...args);
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// SAMPLE TEST DATA
// ═══════════════════════════════════════════════════════════════════════════════

const SAMPLE_DEPARTMENTS: Department[] = [
  { id: "dept-finance", name: "Finance Department" },
  { id: "dept-management", name: "Management" },
  { id: "dept-accounting", name: "Accounting" },
  { id: "dept-operations", name: "Operations" },
];

const SAMPLE_DOCUMENTS = {
  // Test Case 1: Paid invoice (should auto-approve)
  paidInvoice: {
    documentId: "doc-paid-001",
    organizationId: "org-test-001",
    templateId: "tmpl-invoice",
    extractedData: {
      llmData: {
        summary: {
          documentType: "380",
          paymentStatus: "PAID",
          totalAmount: 1500.00,
          invoiceNumber: "INV-2024-001",
          currency: "EUR",
        },
        lineItems: [
          { description: "Service A", amount: 1000.00 },
          { description: "Service B", amount: 500.00 },
        ],
      },
    },
  },

  // Test Case 2: High-value unpaid invoice (should trigger 2-level approval)
  highValueInvoice: {
    documentId: "doc-high-001",
    organizationId: "org-test-001",
    templateId: "tmpl-invoice",
    extractedData: {
      llmData: {
        summary: {
          documentType: "380",
          paymentStatus: "UNPAID",
          totalAmount: 25000.00,
          invoiceNumber: "INV-2024-002",
          currency: "EUR",
        },
        lineItems: [
          { description: "Consulting Services", amount: 25000.00 },
        ],
      },
    },
  },

  // Test Case 3: Medium-value invoice (should trigger single-level approval)
  mediumValueInvoice: {
    documentId: "doc-medium-001",
    organizationId: "org-test-001",
    templateId: "tmpl-invoice",
    extractedData: {
      llmData: {
        summary: {
          documentType: "INVOICE",
          paymentStatus: "PENDING",
          totalAmount: 5000.00,
          invoiceNumber: "INV-2024-003",
          currency: "EUR",
        },
      },
    },
  },

  // Test Case 4: Small credit note (should auto-approve)
  smallCreditNote: {
    documentId: "doc-credit-001",
    organizationId: "org-test-001",
    templateId: "tmpl-credit",
    extractedData: {
      llmData: {
        summary: {
          documentType: "381",
          paymentStatus: "N/A",
          totalAmount: 250.00,
          creditNoteNumber: "CN-2024-001",
        },
      },
    },
  },

  // Test Case 5: Small invoice (should trigger single-level approval)
  smallInvoice: {
    documentId: "doc-small-001",
    organizationId: "org-test-001",
    templateId: "tmpl-invoice",
    extractedData: {
      llmData: {
        summary: {
          documentType: "380",
          paymentStatus: "UNPAID",
          totalAmount: 500.00,
          invoiceNumber: "INV-2024-004",
        },
      },
    },
  },
};

// ═══════════════════════════════════════════════════════════════════════════════
// TEST FUNCTIONS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Test 1: ConditionEvaluatorFactory - Singleton and operator registration
 */
function testConditionEvaluatorFactory(): void {
  console.log("\n" + "═".repeat(60));
  console.log("TEST 1: ConditionEvaluatorFactory");
  console.log("═".repeat(60));

  // Test singleton
  const factory1 = ConditionEvaluatorFactory.getInstance();
  const factory2 = ConditionEvaluatorFactory.getInstance();
  console.log(`✅ Singleton test: ${factory1 === factory2 ? "PASS" : "FAIL"}`);

  // Test operator registration
  const operators = ["eq", "neq", "gt", "gte", "lt", "lte", "contains", "in", "exists", "between"];
  let allRegistered = true;

  for (const op of operators) {
    try {
      const evaluator = factory1.getEvaluator(op as any);
      if (!evaluator) {
        console.log(`❌ Missing evaluator for: ${op}`);
        allRegistered = false;
      }
    } catch {
      console.log(`❌ Missing evaluator for: ${op}`);
      allRegistered = false;
    }
  }

  console.log(`✅ Operator registration: ${allRegistered ? "PASS" : "FAIL"}`);
  console.log(`📋 Registered operators: ${factory1.getSupportedOperators().join(", ")}`);
}

/**
 * Test 2: FieldValueResolver - Dot notation path resolution
 */
function testFieldValueResolver(): void {
  console.log("\n" + "═".repeat(60));
  console.log("TEST 2: FieldValueResolver");
  console.log("═".repeat(60));

  const resolver = new FieldValueResolver();
  const testData = {
    llmData: {
      summary: {
        totalAmount: 1500,
        paymentStatus: "PAID",
      },
      lineItems: [
        { amount: 1000 },
        { amount: 500 },
      ],
    },
    metadata: {
      docId: "test-123",
    },
  };

  // Test simple path
  const amountResult = resolver.resolve(testData, "llmData.summary.totalAmount");
  console.log(`✅ Simple path (llmData.summary.totalAmount): ${amountResult.found && amountResult.value === 1500 ? "PASS" : "FAIL"} (${amountResult.value})`);

  // Test nested path
  const statusResult = resolver.resolve(testData, "llmData.summary.paymentStatus");
  console.log(`✅ Nested path (llmData.summary.paymentStatus): ${statusResult.found && statusResult.value === "PAID" ? "PASS" : "FAIL"} (${statusResult.value})`);

  // Test array path
  const firstItemResult = resolver.resolve(testData, "llmData.lineItems.0.amount");
  console.log(`✅ Array path (llmData.lineItems.0.amount): ${firstItemResult.found && firstItemResult.value === 1000 ? "PASS" : "FAIL"} (${firstItemResult.value})`);

  // Test non-existent path
  const missingResult = resolver.resolve(testData, "llmData.nonexistent.field");
  console.log(`✅ Missing path returns not found: ${!missingResult.found ? "PASS" : "FAIL"} (found: ${missingResult.found})`);
}

/**
 * Test 3: Individual condition evaluation
 */
function testConditionEvaluation(): void {
  console.log("\n" + "═".repeat(60));
  console.log("TEST 3: Condition Evaluation");
  console.log("═".repeat(60));

  const factory = ConditionEvaluatorFactory.getInstance();

  // Create helper to build evaluation context
  const createContext = (actualValue: unknown, expectedValue: number | string | string[] | { min: number; max: number }, operator: string, caseSensitive = false): ConditionEvaluationContext => ({
    condition: {
      field: "test",
      operator: operator as any,
      value: expectedValue as any,
    },
    actualValue,
    caseSensitive,
  });

  // Test eq
  const eqEvaluator = factory.getEvaluator("eq");
  const eqCtx = createContext(1500, 1500, "eq");
  const eqResult = eqEvaluator.evaluate(eqCtx);
  console.log(`✅ eq (1500 == 1500): ${eqResult.passed ? "PASS" : "FAIL"}`);

  // Test gt
  const gtEvaluator = factory.getEvaluator("gt");
  const gtCtx = createContext(1500, 1000, "gt");
  const gtResult = gtEvaluator.evaluate(gtCtx);
  console.log(`✅ gt (1500 > 1000): ${gtResult.passed ? "PASS" : "FAIL"}`);

  // Test lte
  const lteEvaluator = factory.getEvaluator("lte");
  const lteCtx = createContext(1500, 2000, "lte");
  const lteResult = lteEvaluator.evaluate(lteCtx);
  console.log(`✅ lte (1500 <= 2000): ${lteResult.passed ? "PASS" : "FAIL"}`);

  // Test contains
  const containsEvaluator = factory.getEvaluator("contains");
  const containsCtx = createContext("PAID", "AI", "contains");
  const containsResult = containsEvaluator.evaluate(containsCtx);
  console.log(`✅ contains ("PAID" contains "AI"): ${containsResult.passed ? "PASS" : "FAIL"}`);

  // Test in
  const inEvaluator = factory.getEvaluator("in");
  const inCtx = createContext("PAID", ["PAID", "UNPAID", "PENDING"], "in");
  const inResult = inEvaluator.evaluate(inCtx);
  console.log(`✅ in ("PAID" in ["PAID", "UNPAID", "PENDING"]): ${inResult.passed ? "PASS" : "FAIL"}`);

  // Test between
  const betweenEvaluator = factory.getEvaluator("between");
  const betweenCtx = createContext(1500, { min: 1000, max: 2000 }, "between");
  const betweenResult = betweenEvaluator.evaluate(betweenCtx);
  console.log(`✅ between (1500 in [1000, 2000]): ${betweenResult.passed ? "PASS" : "FAIL"}`);
}

/**
 * Test 4: RuleEvaluator - Single rule evaluation
 */
function testRuleEvaluator(): void {
  console.log("\n" + "═".repeat(60));
  console.log("TEST 4: RuleEvaluator");
  console.log("═".repeat(60));

  const invContext = new MockInvocationContext() as InvocationContext;
  const evaluator = new RuleEvaluator({ debug: true, context: invContext });

  // Test with paid invoice rule
  const paidInvoiceRule: ApprovalRule = {
    id: "test-auto-approve",
    name: "Test Auto Approve Paid",
    description: "Test rule for auto-approving paid invoices",
    enabled: true,
    priority: 1,
    conditions: [
      { field: "llmData.summary.paymentStatus", operator: "eq", value: "PAID" },
    ],
    action: {
      approvalType: "auto",
      departmentSelector: { type: "first", count: 0 },
      reason: "Auto-approved: PAID invoice",
    },
  };

  // Create evaluation context
  const paidContext: RuleEvaluationContext = {
    documentId: SAMPLE_DOCUMENTS.paidInvoice.documentId,
    organizationId: SAMPLE_DOCUMENTS.paidInvoice.organizationId,
    extractedData: SAMPLE_DOCUMENTS.paidInvoice.extractedData,
    availableDepartments: SAMPLE_DEPARTMENTS,
  };

  const result = evaluator.evaluate(paidInvoiceRule, paidContext);
  console.log(`✅ Rule evaluation (paid invoice): ${result.matched ? "PASS - Matched" : "FAIL - Not matched"}`);
  console.log(`   Duration: ${result.durationMs}ms`);

  // Test with unpaid invoice (should NOT match)
  const unpaidContext: RuleEvaluationContext = {
    documentId: SAMPLE_DOCUMENTS.highValueInvoice.documentId,
    organizationId: SAMPLE_DOCUMENTS.highValueInvoice.organizationId,
    extractedData: SAMPLE_DOCUMENTS.highValueInvoice.extractedData,
    availableDepartments: SAMPLE_DEPARTMENTS,
  };

  const result2 = evaluator.evaluate(paidInvoiceRule, unpaidContext);
  console.log(`✅ Rule evaluation (unpaid invoice): ${!result2.matched ? "PASS - Not matched" : "FAIL - Should not match"}`);
}

/**
 * Test 5: DepartmentSelector - Department selection strategies
 */
function testDepartmentSelector(): void {
  console.log("\n" + "═".repeat(60));
  console.log("TEST 5: DepartmentSelector");
  console.log("═".repeat(60));

  // Test 'first' selector
  const firstResult = selectDepartments(
    { type: "first", count: 2 },
    SAMPLE_DEPARTMENTS,
    {}
  );
  console.log(`✅ First 2 departments: ${firstResult.length === 2 ? "PASS" : "FAIL"}`);
  console.log(`   Selected: ${firstResult.join(", ")}`);

  // Test 'all' selector
  const allResult = selectDepartments(
    { type: "all" },
    SAMPLE_DEPARTMENTS,
    {}
  );
  console.log(`✅ All departments: ${allResult.length === SAMPLE_DEPARTMENTS.length ? "PASS" : "FAIL"}`);

  // Test 'specific' selector
  const specificResult = selectDepartments(
    { type: "specific", departmentIds: ["dept-finance", "dept-management"] },
    SAMPLE_DEPARTMENTS,
    {}
  );
  console.log(`✅ Specific departments: ${specificResult.length === 2 ? "PASS" : "FAIL"}`);
  console.log(`   Selected: ${specificResult.join(", ")}`);
}

/**
 * Test 6: ApprovalRuleEngine - Full rule engine
 */
function testApprovalRuleEngine(): void {
  console.log("\n" + "═".repeat(60));
  console.log("TEST 6: ApprovalRuleEngine");
  console.log("═".repeat(60));

  const context = new MockInvocationContext() as InvocationContext;
  const engine = new ApprovalRuleEngine({
    debug: true,
    context,
    stopOnFirstMatch: true,
  });

  // Test with paid invoice
  console.log("\n📄 Testing: Paid Invoice");
  const paidContext = ApprovalRuleEngine.createContext(
    SAMPLE_DOCUMENTS.paidInvoice.documentId,
    SAMPLE_DOCUMENTS.paidInvoice.organizationId,
    SAMPLE_DOCUMENTS.paidInvoice.extractedData,
    SAMPLE_DEPARTMENTS
  );
  const paidResult = engine.evaluate(DEFAULT_APPROVAL_RULES, paidContext);
  console.log(`   Matched: ${paidResult.matched}`);
  console.log(`   Rule: ${paidResult.matchedRule?.name || "None"}`);
  console.log(`   Type: ${paidResult.approvalType}`);

  // Test with high-value invoice
  console.log("\n📄 Testing: High-Value Invoice (€25,000)");
  const highValueContext = ApprovalRuleEngine.createContext(
    SAMPLE_DOCUMENTS.highValueInvoice.documentId,
    SAMPLE_DOCUMENTS.highValueInvoice.organizationId,
    SAMPLE_DOCUMENTS.highValueInvoice.extractedData,
    SAMPLE_DEPARTMENTS
  );
  const highValueResult = engine.evaluate(DEFAULT_APPROVAL_RULES, highValueContext);
  console.log(`   Matched: ${highValueResult.matched}`);
  console.log(`   Rule: ${highValueResult.matchedRule?.name || "None"}`);
  console.log(`   Type: ${highValueResult.approvalType}`);
  console.log(`   Departments: ${highValueResult.selectedDepartmentIds.length}`);
  console.log(`   Total Approvals: ${highValueResult.totalApprovals}`);

  // Test with medium-value invoice
  console.log("\n📄 Testing: Medium-Value Invoice (€5,000)");
  const mediumContext = ApprovalRuleEngine.createContext(
    SAMPLE_DOCUMENTS.mediumValueInvoice.documentId,
    SAMPLE_DOCUMENTS.mediumValueInvoice.organizationId,
    SAMPLE_DOCUMENTS.mediumValueInvoice.extractedData,
    SAMPLE_DEPARTMENTS
  );
  const mediumResult = engine.evaluate(DEFAULT_APPROVAL_RULES, mediumContext);
  console.log(`   Matched: ${mediumResult.matched}`);
  console.log(`   Rule: ${mediumResult.matchedRule?.name || "None"}`);
  console.log(`   Type: ${mediumResult.approvalType}`);

  // Test with small credit note
  console.log("\n📄 Testing: Small Credit Note (€250)");
  const creditContext = ApprovalRuleEngine.createContext(
    SAMPLE_DOCUMENTS.smallCreditNote.documentId,
    SAMPLE_DOCUMENTS.smallCreditNote.organizationId,
    SAMPLE_DOCUMENTS.smallCreditNote.extractedData,
    SAMPLE_DEPARTMENTS
  );
  const creditResult = engine.evaluate(DEFAULT_APPROVAL_RULES, creditContext);
  console.log(`   Matched: ${creditResult.matched}`);
  console.log(`   Rule: ${creditResult.matchedRule?.name || "None"}`);
  console.log(`   Type: ${creditResult.approvalType}`);
}

/**
 * Test 7: Default Rules Configuration
 */
function testDefaultRulesConfig(): void {
  console.log("\n" + "═".repeat(60));
  console.log("TEST 7: Default Rules Configuration");
  console.log("═".repeat(60));

  console.log(`📋 Total rules: ${DEFAULT_APPROVAL_RULES.length}`);
  console.log(`📋 Enabled rules: ${getEnabledRules().length}`);

  // Test getRulesByTag
  const autoApprovalRules = getRulesByTag("auto-approval");
  console.log(`📋 Auto-approval rules: ${autoApprovalRules.length}`);

  // Test getRuleById
  const highValueRule = getRuleById("multi-level-high-value");
  console.log(`📋 High-value rule found: ${highValueRule ? "YES" : "NO"}`);

  // List all rules
  console.log("\n📝 All Rules:");
  DEFAULT_APPROVAL_RULES.forEach((rule, i) => {
    console.log(`   ${i + 1}. [P${rule.priority}] ${rule.name} (${rule.action.approvalType})`);
  });
}

/**
 * Test 8: Full Integration Test (without API calls)
 */
async function testFullIntegration(): Promise<void> {
  console.log("\n" + "═".repeat(60));
  console.log("TEST 8: Full Integration Test (Dry Run)");
  console.log("═".repeat(60));

  const context = new MockInvocationContext() as InvocationContext;

  // Note: This tests the orchestrator configuration without making actual API calls
  console.log("\n📋 AutoApprovalOrchestrator Configuration Test");
  
  try {
    const orchestrator = new AutoApprovalOrchestrator(context, {
      baseUrl: "https://flowbit-idp-p3xv.vercel.app",
      apiKey: "test-api-key",
      debug: true,
      skipDepartmentFetch: true,
      departments: SAMPLE_DEPARTMENTS,
    });

    console.log("✅ Orchestrator initialized successfully");

    // Note: We can't test process() without mocking API responses
    // But we can verify the configuration is correct
    console.log("✅ Ready for API integration");
  } catch (error) {
    console.error("❌ Orchestrator initialization failed:", error);
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN TEST RUNNER
// ═══════════════════════════════════════════════════════════════════════════════

async function runAllTests(): Promise<void> {
  console.log("\n");
  console.log("╔══════════════════════════════════════════════════════════╗");
  console.log("║         AUTO-APPROVAL SYSTEM TEST SUITE                  ║");
  console.log("╚══════════════════════════════════════════════════════════╝");
  console.log(`📅 Date: ${new Date().toISOString()}`);

  try {
    // Run all tests
    testConditionEvaluatorFactory();
    testFieldValueResolver();
    testConditionEvaluation();
    testRuleEvaluator();
    testDepartmentSelector();
    testApprovalRuleEngine();
    testDefaultRulesConfig();
    await testFullIntegration();

    console.log("\n" + "═".repeat(60));
    console.log("✅ ALL TESTS COMPLETED");
    console.log("═".repeat(60));
  } catch (error) {
    console.error("\n❌ TEST SUITE FAILED:", error);
    process.exit(1);
  }
}

// Run tests
runAllTests().catch(console.error);
