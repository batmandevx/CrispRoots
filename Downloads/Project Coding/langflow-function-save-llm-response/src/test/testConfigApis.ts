/**
 * Test Configuration APIs
 *
 * Tests the organization and template API endpoints
 * to ensure they are working correctly with the new base URL.
 */

import { InvocationContext } from "@azure/functions";
import { ConfigurationService } from "../processors/pdf/extraction/ConfigurationService";
import * as dotenv from "dotenv";
dotenv.config();

// Mock InvocationContext for testing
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

async function testConfigApis() {
  console.log("🧪 Testing Configuration APIs");
  console.log("=".repeat(50));
  console.log("");

  const context = new MockInvocationContext() as InvocationContext;

  // Load environment variables
  const apiKey = process.env.FLOWBIT_API_KEY;
  const serverBaseUrl = process.env.SERVER_BASE_URL;

  if (!apiKey) {
    console.error("❌ Missing FLOWBIT_API_KEY environment variable");
    process.exit(1);
  }

  console.log(`🔑 Using API Key: ${apiKey.substring(0, 20)}...`);
  console.log(`🌐 Base URL: ${serverBaseUrl || "default"}`);
  console.log("");

  // Test data
  const testData = {
    organizationId: "cmbixj7sb0000jx04bom93cfz",
    templateId: "cmgf076nz0061udik12k6wigl"
  };

  try {
    const configService = new ConfigurationService(apiKey, context);

    // Test 1: Fetch Organization Config
    console.log("📋 Test 1: Fetching Organization Config...");
    console.log(`   Organization ID: ${testData.organizationId}`);
    console.log(`   Full URL: ${serverBaseUrl}/api/organizations/${testData.organizationId}`);
    const orgConfig = await configService.getOrganizationConfig(testData.organizationId);
    console.log("✅ Organization Config fetched successfully!");
    console.log(`   OCR Endpoint: ${orgConfig.ocrEndpoint}`);
    console.log(`   LLM Endpoint: ${orgConfig.llmEndpoint}`);
    console.log(`   LLM Model: ${orgConfig.llmModel}`);
    console.log(`   OCR API Key: ${orgConfig.ocrApiKey ? "✓ Present" : "✗ Missing"}`);
    console.log(`   LLM API Key: ${orgConfig.llmApiKey ? "✓ Present" : "✗ Missing"}`);
    console.log("");

    // Test 2: Fetch Template Data
    console.log("📄 Test 2: Fetching Template Data...");
    console.log(`   Template ID: ${testData.templateId}`);
    const templateData = await configService.getTemplateData(testData.templateId);
    console.log("✅ Template Data fetched successfully!");
    console.log(`   Template fields: ${Object.keys(templateData).length}`);
    console.log(`   Template keys: ${Object.keys(templateData).slice(0, 5).join(", ")}...`);
    console.log("");

    console.log("=".repeat(50));
    console.log("🎉 All API tests passed!");
    console.log("");

  } catch (error: any) {
    console.error("");
    console.error("=".repeat(50));
    console.error("❌ API Test Failed");
    console.error("=".repeat(50));
    console.error(`Error: ${error.message}`);
    console.error("");
    if (error.stack) {
      console.error("Stack trace:");
      console.error(error.stack);
    }
    console.error("");
    console.error("💡 Possible issues:");
    console.error("   - Check SERVER_BASE_URL in .env");
    console.error("   - Check FLOWBIT_API_KEY in .env");
    console.error("   - Verify organization ID exists");
    console.error("   - Verify template ID exists");
    console.error("   - Check API endpoint is accessible");
    process.exit(1);
  }
}

// Run the test
testConfigApis();
