/**
 * Test Post-AI Pipeline Stage with Hetzner Configuration
 *
 * This script tests Stage 3 (Post-AI processing) using:
 * - Existing Azure AI results from debug/test-outputs/03-azure-ocr-output.json
 * - Hetzner PDF metadata configuration
 *
 * This bypasses:
 * - Stage 1: Metadata check, blob download, SAS URL generation
 * - Stage 2: Azure AI call (expensive)
 *
 * USAGE:
 * npm run test:post-ai-hetzner
 */

import { InvocationContext } from "@azure/functions";
import { PdfPipeline } from "../processors/pdf/PdfPipeline";
import * as fs from "fs";
import * as path from "path";
import * as dotenv from "dotenv";

dotenv.config({ override: true });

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

async function testPostAiHetzner() {
  console.log("🧪 TESTING POST-AI PIPELINE WITH HETZNER CONFIGURATION");
  console.log("=".repeat(50));
  console.log("");

  // Load Hetzner test config
  const hetznerConfigPath = path.join(process.cwd(), "debug", "hetzner-test-config.json");
  if (!fs.existsSync(hetznerConfigPath)) {
    console.error("❌ Hetzner test config not found!");
    console.error("   Please run: npm run test:upload-hetzner first");
    process.exit(1);
  }

  const hetznerConfig = JSON.parse(fs.readFileSync(hetznerConfigPath, "utf-8"));
  console.log("📋 Hetzner Configuration:");
  console.log(`   Container: ${hetznerConfig.containerName}`);
  console.log(`   Blob: ${hetznerConfig.blobName}`);
  console.log(`   Doc ID: ${hetznerConfig.docId}`);
  console.log(`   Organization: ${hetznerConfig.organizationId}`);
  console.log(`   Template: ${hetznerConfig.templateId} (German Invoice)`);
  console.log("");

  // Load existing Azure AI results (from previous test with Indian document)
  const azureAiResultsPath = path.join(process.cwd(), "debug", "test-outputs", "03-azure-ocr-output.json");
  if (!fs.existsSync(azureAiResultsPath)) {
    console.error("❌ Azure AI results not found!");
    console.error("   Please run a successful end-to-end test first to generate Azure AI results");
    process.exit(1);
  }

  const azureAiResults = JSON.parse(fs.readFileSync(azureAiResultsPath, "utf-8"));
  console.log("📄 Loaded Azure AI results from previous test");
  console.log(`   Note: Using existing AI results for testing Post-AI stage`);
  console.log("");

  // Load cached template data (to avoid API call that might fail)
  const templateDataPath = path.join(process.cwd(), "debug", "test-outputs", "01b-template-data.json");
  if (!fs.existsSync(templateDataPath)) {
    console.error("❌ Template data not found!");
    console.error("   Please run a successful end-to-end test first");
    process.exit(1);
  }

  const cachedTemplateData = JSON.parse(fs.readFileSync(templateDataPath, "utf-8"));
  console.log("📄 Loaded cached template data from previous test");
  console.log(`   Template ID: ${cachedTemplateData.template.id}`);
  console.log(`   Note: Using cached template to avoid API dependency`);
  console.log("");

  // Build metadata for Hetzner
  const metadata = {
    docId: hetznerConfig.docId,
    userId: "cmeoiwj10000cjp04od3rrgou",
    organizationId: hetznerConfig.organizationId,
    departmentId: "cmejyxunk0007jp04ovm062u8",
    templateId: hetznerConfig.templateId,
    uploadedAt: new Date().toISOString(),
    templateName: "Invoice",
    title: "Hetzner_2025-07-05_080000393797.pdf",
    originalFileName: "Hetzner_2025-07-05_080000393797.pdf",
    uploadedBy: "cmeoiwj10000cjp04od3rrgou",
    aiResponseBaseUrl: hetznerConfig.aiResponseBaseUrl || "https://staging2.flowbitai.com/api/encrypt/ai_response"
  };

  // Extract OCR data from Azure AI results
  console.log("📄 Extracting OCR data...");
  const context = new MockInvocationContext() as InvocationContext;
  const pipeline = new PdfPipeline(context);

  let ocrData: any;
  try {
    ocrData = await pipeline.extractOcrData(azureAiResults);
    console.log("✅ OCR data extracted");
  } catch (error: any) {
    console.error("❌ Failed to extract OCR data:", error.message);
    process.exit(1);
  }
  console.log("");

  console.log("=".repeat(50));
  console.log("");

  try {
    console.log("🚀 Starting Post-AI Pipeline (Stage 3)...");
    console.log("");

    // Call Post-AI stage directly
    const result = await pipeline.executePostAi({
      sasUrl: "mock-sas-url", // Not needed for Post-AI stage
      metadata,
      blobName: hetznerConfig.blobName,
      contentLength: 62792,
      azureAiResults,
      ocrData
    });

    console.log("");
    console.log("=".repeat(50));

    if (result.success) {
      console.log("✅ POST-AI PIPELINE TEST COMPLETED SUCCESSFULLY!");
      console.log("=".repeat(50));
      console.log("");
      console.log("📊 Results Summary:");
      console.log(`   - Success: ${result.success}`);
      console.log(`   - Template: ${hetznerConfig.templateId} (German Invoice)`);
      console.log(`   - Document: Hetzner_2025-07-05_080000393797.pdf`);
      console.log("");
      console.log("🔍 Check debug/llm-prompts.json for LLM prompt details");
      console.log("");
    } else {
      console.error("❌ POST-AI PIPELINE TEST FAILED");
      console.error("=".repeat(50));
      console.error("");
      console.error("Error:", result.error);
      process.exit(1);
    }

  } catch (error: any) {
    console.error("");
    console.error("=".repeat(50));
    console.error("❌ POST-AI PIPELINE TEST FAILED");
    console.error("=".repeat(50));
    console.error("");
    console.error("Error:", error.message);
    console.error("");
    if (error.stack) {
      console.error("Stack trace:");
      console.error(error.stack);
    }
    process.exit(1);
  }
}

testPostAiHetzner();
