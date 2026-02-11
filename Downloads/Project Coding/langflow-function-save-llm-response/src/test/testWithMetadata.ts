/**
 * Test Script with Static Metadata
 *
 * This script mirrors LLMDocumentTrigger.ts but:
 * - SKIPS: Blob download from Azure Storage
 * - USES: Static metadata (provided below)
 * - CALLS: Complete pipeline (SAS URL → PDF Processing → Flowbit API)
 * - SAVES: All intermediate outputs to debug/test-outputs/
 *
 * USAGE:
 * npm run test:metadata
 *
 * PREREQUISITES:
 * 1. .env file configured with all required variables
 * 2. Server running at SERVER_BASE_URL (for SAS token and config APIs)
 * 3. Endpoint running at aiResponseBaseUrl (for final result)
 *
 * OUTPUT:
 * All intermediate outputs are saved to: debug/test-outputs/
 * - 00-test-summary.json: Overview of all steps
 * - 01-sas-url.json: Generated SAS URL
 * - 01a-org-config.json: Organization configuration
 * - 01b-template-data.json: Template structure
 * - 03-azure-ocr-output.json: Azure OCR raw output
 * - ... and many more (see logs for complete list)
 */

// Load environment variables from .env file
import { InvocationContext } from "@azure/functions";
import { PdfProcessor } from "../processors/PdfProcessor";
import { BlobMetadata, BlobHandler } from "../services/BlobHandler";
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

/**
 * Helper function to save output to file
 */
function saveOutput(filename: string, data: any): void {
  const outputDir = path.join(process.cwd(), "debug", "test-outputs");

  // Create directory if it doesn't exist
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const filepath = path.join(outputDir, filename);
  const content = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  fs.writeFileSync(filepath, content, 'utf-8');
  console.log(`   💾 Saved: ${filename}`);
}

async function runTest() {
  console.log("🚀 TESTING WITH STATIC METADATA");
  console.log("=".repeat(50));
  console.log("");

  const context = new MockInvocationContext() as InvocationContext;

  // Load environment variables
  const storageConnectionString = process.env.AzureStorageAccount;

  if (!storageConnectionString) {
    console.error("❌ Missing required environment variable:");
    console.error("   - AzureWebJobsStorage");
    console.error("");
    console.error("Please check your .env file.");
    process.exit(1);
  }

  // Test configuration
  const config = {
    // Blob info (for SAS URL generation)
    containerName: "flowbitprod",  // Update with your container name
    blobName: "7becb865-6eb6-4928-8ffc-0bffa538b132-081000581974.pdf",
    contentLength: 57436.16,  // Mock file size in bytes

    // Static metadata (from your blob)
    metadata: {
      docId: "a1bba8be-272d-4742-9b52-473f90cacde6",
      userId: "cmeoiwj10000cjp04od3rrgou",
      organizationId: "cmeiu8m6q000ioeb459o69620",
      departmentId: "cmejyxunk0007jp04ovm062u8",
      templateId: "cmgf076nz0061udik12k6wigl",
      templateName: "Invoice",
      title: "4100071573 newtek.PDF",
      description: null,
      uploadedAt: "2025-10-14T12:53:12.298Z",
      originalFileName: "4100071573 newtek.PDF",
      uploadedBy: "cmeoiwj10000cjp04od3rrgou",
      aiResponseBaseUrl: process.env.SERVER_BASE_URL ? `${process.env.SERVER_BASE_URL}/api/encrypt/ai_response` : "https://staging2.flowbitai.com/api/encrypt/ai_response"
    } as BlobMetadata
  };

  try {
    console.log("📋 Test Configuration:");
    console.log(`   Container: ${config.containerName}`);
    console.log(`   Blob: ${config.blobName}`);
    console.log(`   Doc ID: ${config.metadata.docId}`);
    console.log(`   Organization ID: ${config.metadata.organizationId}`);
    console.log(`   Template ID: ${config.metadata.templateId}`);
    console.log(`   AI Response URL: ${config.metadata.aiResponseBaseUrl}`);
    console.log("");

    // Save test metadata
    saveOutput("00-metadata.json", config.metadata);

    console.log("=" + "=".repeat(49));
    console.log("");

    // ========================================================================
    // STEP 1: Get Blob Info (No Download)
    // ========================================================================
    console.log("📥 Step 1: Getting blob info from Azure Storage...");
    const blobHandler = new BlobHandler(storageConnectionString, context);
    const { url, metadata: blobMetadata, contentLength } = await blobHandler.getBlobInfo(config.containerName, config.blobName);
    console.log(`✅ Got blob info: ${contentLength} bytes`);
    console.log(`✅ Blob URL: ${url}`);

    // Merge config metadata with blob metadata
    const mergedMetadata = { ...config.metadata, ...blobMetadata };

    // Save blob info
    saveOutput("01-blob-info.json", {
      containerName: config.containerName,
      blobName: config.blobName,
      url: url,
      size: contentLength,
      timestamp: new Date().toISOString()
    });
    console.log("");

    // ========================================================================
    // STEP 2-12: Process PDF (Complete Pipeline)
    // ========================================================================
    console.log("📄 Step 2-12: Processing PDF (Complete Pipeline)...");
    console.log("=" + "=".repeat(49));
    console.log("");

    const pdfProcessor = new PdfProcessor(context);
    const result = await pdfProcessor.process(
      url,
      mergedMetadata,
      config.blobName,
      contentLength
    );

    if (!result || !result.success) {
      console.error("");
      console.error("❌ Processing failed.");
      process.exit(1);
    }

    // ========================================================================
    // SAVE ALL INTERMEDIATE OUTPUTS
    // ========================================================================
    console.log("");
    console.log("💾 Saving all intermediate outputs...");
    console.log("");

    if (result && result.data) {
      // Step 1: Configuration
      saveOutput("01a-org-config.json", result.data.orgConfig);
      saveOutput("01b-template-data.json", result.data.templateData);

      // Step 3: Azure OCR
      saveOutput("03-azure-ocr-output.json", result.data.analysisResult);

      // Step 4: Field Matching (convert Map to Object for JSON serialization)
      const matchResultData = {
        matchedFieldsCount: result.data.matchResult?.matchedFields?.size || 0,
        unmatchedTemplateFields: result.data.matchResult?.unmatchedTemplateFields || [],
        unmatchedAzureFields: result.data.matchResult?.unmatchedAzureFields || [],
        session: result.data.matchResult?.session,
        timestamp: result.data.matchResult?.timestamp,
        // Convert Map to Object for JSON serialization
        matchedFields: result.data.matchResult?.matchedFields ?
          Object.fromEntries(result.data.matchResult.matchedFields) : {}
      };
      saveOutput("04b-match-result.json", matchResultData);

      // Step 5: Calculations
      saveOutput("05-processed-data.json", result.data.processedData);

      // Step 6: Validation
      saveOutput("06-validation-results.json", result.data.enhancedValidation);

      // Step 7: Formatting
      saveOutput("07-formatted-data.json", result.data.enhancedFormattedData);

      // Step 8: Prompt Preparation
      saveOutput("08a-organized-data.json", result.data.organizedData);
      saveOutput("08b-merged-data.json", result.data.mergedData);

      // Step 9: LLM Response
      saveOutput("09-llm-response.json", result.data.llmResponse);

      // Step 11: Combined Result
      saveOutput("11-combined-result.json", result.data.combinedResult);

      // Step 12: Flowbit API Response
      saveOutput("12-send-result.json", result.data.flowbitSendResult);

      // Create comprehensive summary
      const summary = {
        testRun: new Date().toISOString(),
        testConfig: {
          containerName: config.containerName,
          blobName: config.blobName,
          contentLength: config.contentLength
        },
        metadata: config.metadata,
        blobUrl: url,
        steps: {
          step1_config: {
            orgConfigFetched: !!result.data.orgConfig,
            templateFetched: !!result.data.templateData,
            ocrEndpoint: result.data.orgConfig?.ocrEndpoint || "N/A",
            llmEndpoint: result.data.orgConfig?.llmEndpoint || "N/A",
            llmModel: result.data.orgConfig?.llmModel || "N/A"
          },
          step3_ocr: {
            success: !!result.data.analysisResult,
            pageCount: result.data.analysisResult?.analyzeResult?.pages?.length || 0,
            fieldsDetected: result.data.analysisResult?.analyzeResult?.documents?.[0]?.fields ?
              Object.keys(result.data.analysisResult.analyzeResult.documents[0].fields).length : 0
          },
          step4_matching: {
            totalFields: result.data.matchResult?.matchedFields?.size || 0,
            unmatchedTemplateFields: result.data.matchResult?.unmatchedTemplateFields?.length || 0,
            unmatchedAzureFields: result.data.matchResult?.unmatchedAzureFields?.length || 0
          },
          step5_calculations: {
            lineItems: result.data.processedData?.lineItems?.length || 0,
            vatRates: result.data.processedData?.vatRatesUsed || [],
            grandTotal: result.data.processedData?.documentTotals?.grandTotalAmount || 0,
            currency: result.data.processedData?.documentTotals?.currency || "",
            totalsMatch: result.data.processedData?.totalsMatch || false
          },
          step6_validation: {
            complianceRate: result.data.enhancedValidation?.summary?.complianceRate || 0,
            passed: result.data.enhancedValidation?.summary?.passed || 0,
            failed: result.data.enhancedValidation?.summary?.failed || 0,
            warnings: result.data.enhancedValidation?.summary?.warnings || 0,
            totalRulesChecked: result.data.enhancedValidation?.summary?.totalRulesChecked || 0
          },
          step7_formatting: {
            combinedFieldsCount: result.data.enhancedFormattedData?.combinedFields ?
              Object.keys(result.data.enhancedFormattedData.combinedFields).length : 0,
            llmDataFields: result.data.enhancedFormattedData?.llmData ?
              Object.keys(result.data.enhancedFormattedData.llmData).length : 0
          },
          step8_prompt: {
            fieldsPreserved: result.data.organizedData?.sessionInfo?.fieldsPreserved?.length || 0,
            mergedSections: result.data.mergedData ?
              Object.keys(result.data.mergedData).length : 0
          },
          step9_llm: {
            success: result.data.llmResponse?.success || false,
            correctionsReceived: Object.keys(result.data.llmResponse?.corrections || {}).length,
            error: result.data.llmResponse?.error || null
          },
          step11_combined: {
            correctionsApplied: result.data.combinedResult?.correctionsApplied || 0,
            fieldsAdded: result.data.combinedResult?.fieldsAdded || 0,
            fieldsUpdated: result.data.combinedResult?.fieldsUpdated || 0,
            unappliedCorrections: Object.keys(result.data.combinedResult?.unappliedCorrections || {}).length
          },
          step12_api: {
            success: result.data.flowbitSendResult?.success || false,
            endpoint: config.metadata.aiResponseBaseUrl,
            error: result.data.flowbitSendResult?.error || null
          }
        }
      };

      saveOutput("00-test-summary.json", summary);
    }

    // ========================================================================
    // SUCCESS
    // ========================================================================
    console.log("");
    console.log("=" + "=".repeat(49));
    console.log("🎉 TEST COMPLETED SUCCESSFULLY!");
    console.log("=" + "=".repeat(49));
    console.log("");
    console.log("📊 Summary:");
    console.log(`   ✅ SAS URL generated`);
    console.log(`   ✅ PDF pipeline executed`);
    console.log(`   ✅ Result sent to: ${config.metadata.aiResponseBaseUrl}`);
    console.log("");
    console.log("📂 Output Files Saved:");
    console.log(`   Location: debug/test-outputs/`);
    console.log(`   Total files: 14+`);
    console.log(`   Summary: 00-test-summary.json`);
    console.log("");
    console.log("💡 Check your server logs at http://localhost:3000 for the received data");
    console.log("");

  } catch (error: any) {
    console.error("");
    console.error("❌ TEST FAILED");
    console.error("=".repeat(50));
    console.error(`Error: ${error.message || '(no message)'}`);
    console.error(`Error type: ${error.constructor?.name || 'unknown'}`);
    if (error.code) console.error(`Error code: ${error.code}`);
    if (error.statusCode) console.error(`Status code: ${error.statusCode}`);
    if (error.details) console.error(`Details: ${JSON.stringify(error.details)}`);
    console.error("");
    console.error("Full error object:", JSON.stringify(error, null, 2));
    console.error("");
    if (error.stack) {
      console.error("Stack trace:");
      console.error(error.stack);
    }
    console.error("");
    process.exit(1);
  }
}

// Run the test
console.log("");
runTest();
