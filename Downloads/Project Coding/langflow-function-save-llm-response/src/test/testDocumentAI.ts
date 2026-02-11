/**
 * Test Azure Document AI with Public Blob URL
 *
 * Tests if Azure Document Intelligence can access a public blob URL
 */

import { InvocationContext } from "@azure/functions";
import { DocumentIntelligenceService } from "../processors/pdf/extraction/DocumentIntelligenceService";
import { ConfigurationService } from "../processors/pdf/extraction/ConfigurationService";
import { DecryptionService } from "../processors/pdf/security/DecryptionService";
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

async function testDocumentAI() {
  console.log("🧪 Testing Azure Document AI with Public Blob URL");
  console.log("=".repeat(50));
  console.log("");

  const context = new MockInvocationContext() as InvocationContext;

  // Load environment variables
  const apiKey = process.env.FLOWBIT_API_KEY;
  const organizationId = "cmbixj7sb0000jx04bom93cfz";

  if (!apiKey) {
    console.error("❌ Missing FLOWBIT_API_KEY environment variable");
    process.exit(1);
  }

  // Test blob URL
  const testBlobUrl = "https://bechtleflowbit.blob.core.windows.net/flowbitdocument/0d72b916-9447-4618-985d-681e53163d5f-zugferd.pdf";

  try {
    // Step 1: Get organization config to get OCR endpoint and key
    console.log("📋 Step 1: Fetching Organization Config...");
    const configService = new ConfigurationService(apiKey, context);
    const orgConfig = await configService.getOrganizationConfig(organizationId);
    console.log(`✅ OCR Endpoint: ${orgConfig.ocrEndpoint}`);
    console.log("");

    // Step 2: Decrypt OCR API key
    console.log("🔓 Step 2: Decrypting OCR API Key...");
    const decryptionService = new DecryptionService(context);
    let ocrApiKey = orgConfig.ocrApiKey;

    if (ocrApiKey && ocrApiKey.includes(':')) {
      ocrApiKey = decryptionService.decryptOcrApiKey(ocrApiKey);
      console.log(`✅ OCR API Key decrypted`);
    } else {
      console.log(`✅ OCR API Key (not encrypted)`);
    }
    console.log("");

    // Step 3: Call Azure Document Intelligence with public blob URL
    console.log("🔍 Step 3: Testing Azure Document Intelligence...");
    console.log(`   Blob URL: ${testBlobUrl}`);
    console.log(`   OCR Endpoint: ${orgConfig.ocrEndpoint}`);
    console.log("");

    const documentIntelligenceService = new DocumentIntelligenceService(
      orgConfig.ocrEndpoint,
      ocrApiKey,
      context
    );

    const analysisResult = await documentIntelligenceService.analyzeDocument(testBlobUrl);

    if (analysisResult.success) {
      console.log("");
      console.log("=".repeat(50));
      console.log("✅ SUCCESS! Azure Document AI accepted the public blob URL!");
      console.log("=".repeat(50));
      console.log("");
      console.log("📊 Analysis Results:");
      console.log(`   Pages: ${analysisResult.data?.analyzeResult?.pages?.length || 0}`);
      console.log(`   Documents: ${analysisResult.data?.analyzeResult?.documents?.length || 0}`);
      console.log("");
      console.log("🎉 Your setup is production ready!");
      console.log("   Azure Document AI can access public blob URLs without SAS tokens.");
    } else {
      console.error("");
      console.error("=".repeat(50));
      console.error("❌ FAILED! Azure Document AI rejected the URL");
      console.error("=".repeat(50));
      console.error(`Error: ${analysisResult.error}`);
      console.error("");
      console.error("💡 This means you need SAS token authentication.");
    }

  } catch (error: any) {
    console.error("");
    console.error("=".repeat(50));
    console.error("❌ Test Failed");
    console.error("=".repeat(50));
    console.error(`Error: ${error.message}`);
    console.error("");
    if (error.stack) {
      console.error("Stack trace:");
      console.error(error.stack);
    }
    process.exit(1);
  }
}

// Run the test
testDocumentAI();
