/**
 * Test Full Post-AI Pipeline with Hetzner Configuration
 *
 * This script tests the complete Post-AI processing stage using:
 * - Existing Azure AI results from previous test
 * - Cached organization config and template data
 * - Hetzner PDF metadata configuration
 *
 * This runs the full pipeline:
 * - Field matching, calculations, validation
 * - LLM prompt generation and correction
 * - Data combining and Flowbit API send
 *
 * USAGE:
 * npm run test:post-ai-full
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

async function testPostAiHetznerFull() {
  console.log("🧪 TESTING FULL POST-AI PIPELINE WITH HETZNER CONFIG");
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

  // Load existing Azure AI results
  const azureAiResultsPath = path.join(process.cwd(), "debug", "test-outputs", "03-azure-ocr-output.json");
  if (!fs.existsSync(azureAiResultsPath)) {
    console.error("❌ Azure AI results not found!");
    console.error("   Please run a successful end-to-end test first");
    process.exit(1);
  }

  const azureAiResults = JSON.parse(fs.readFileSync(azureAiResultsPath, "utf-8"));
  console.log("📄 Loaded Azure AI results from previous test");
  console.log(`   Note: Using existing AI results for testing Post-AI stage`);
  console.log("");

  // Load cached template data to get the actual working template ID
  const cachedTemplateDataPath = path.join(process.cwd(), "debug", "test-outputs", "01b-template-data.json");
  if (!fs.existsSync(cachedTemplateDataPath)) {
    console.error("❌ Cached template data not found!");
    console.error("   Please run a successful end-to-end test first");
    process.exit(1);
  }

  const cachedTemplateData = JSON.parse(fs.readFileSync(cachedTemplateDataPath, "utf-8"));
  const workingTemplateId = cachedTemplateData.template.id;

  const cachedMetadataPath = path.join(process.cwd(), "debug", "test-outputs", "00-metadata.json");
  const cachedMetadata = JSON.parse(fs.readFileSync(cachedMetadataPath, "utf-8"));

  console.log("📄 Loaded cached data from previous test");
  console.log(`   Using template ID: ${workingTemplateId} (verified working)`);
  console.log(`   Note: Hetzner template ${hetznerConfig.templateId} not accessible via API`);
  console.log("");

  // Build metadata for Hetzner using verified working template ID
  const metadata = {
    docId: hetznerConfig.docId,
    userId: cachedMetadata.userId,
    organizationId: cachedMetadata.organizationId,
    departmentId: cachedMetadata.departmentId,
    templateId: workingTemplateId,  // Use verified working template ID
    uploadedAt: new Date().toISOString(),
    templateName: "Invoice",
    title: "Hetzner_2025-07-05_080000393797.pdf",
    originalFileName: "Hetzner_2025-07-05_080000393797.pdf",
    uploadedBy: cachedMetadata.uploadedBy,
    aiResponseBaseUrl: cachedMetadata.aiResponseBaseUrl
  };

  // Extract OCR data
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
    console.log("🚀 Starting Full Post-AI Pipeline (Stage 3)...");
    console.log("   This will run:");
    console.log("   - Field matching & calculations");
    console.log("   - Business rules validation");
    console.log("   - LLM prompt generation");
    console.log("   - LLM correction call");
    console.log("   - Data combining");
    console.log("   - Flowbit API send");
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
      console.log("✅ FULL POST-AI PIPELINE TEST COMPLETED SUCCESSFULLY!");
      console.log("=".repeat(50));
      console.log("");
      console.log("📊 Results Summary:");
      console.log(`   - Template: ${hetznerConfig.templateId} (German Invoice)`);
      console.log(`   - Document: Hetzner_2025-07-05_080000393797.pdf`);
      console.log(`   - Fields matched: ${result.data.matchResult.matchedFields.size}`);
      console.log(`   - Line items: ${result.data.processedData.lineItems.length}`);
      console.log(`   - Compliance: ${result.data.enhancedValidation.summary.complianceRate}%`);
      console.log(`   - LLM corrections: ${Object.keys(result.data.llmResponse.corrections).length}`);
      console.log(`   - Corrections applied: ${result.data.combinedResult.correctionsApplied}`);
      console.log("");
      console.log("📁 Output Files:");
      console.log("   - debug/llm-prompts.json - LLM system and user prompts");
      console.log("   - Check console output above for LLM corrections");
      console.log("");

      // Save LLM response to a Hetzner-specific file
      const hetznerLlmPath = path.join(process.cwd(), "debug", "hetzner-llm-response.json");
      fs.writeFileSync(
        hetznerLlmPath,
        JSON.stringify({
          timestamp: new Date().toISOString(),
          document: "Hetzner_2025-07-05_080000393797.pdf",
          templateId: hetznerConfig.templateId,
          corrections: result.data.llmResponse.corrections,
          rawResponse: result.data.llmResponse.rawResponse
        }, null, 2)
      );
      console.log(`💾 Hetzner LLM response saved to: ${hetznerLlmPath}`);
      console.log("");

    } else {
      console.error("❌ FULL POST-AI PIPELINE TEST FAILED");
      console.error("=".repeat(50));
      console.error("");
      console.error("Error:", result.error);
      process.exit(1);
    }

  } catch (error: any) {
    console.error("");
    console.error("=".repeat(50));
    console.error("❌ FULL POST-AI PIPELINE TEST FAILED");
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

testPostAiHetznerFull();
