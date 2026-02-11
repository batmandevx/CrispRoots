/**
 * Test Hetzner PDF with Checkpoint Architecture
 *
 * This script simulates Event Grid trigger for the Hetzner invoice
 * to test the complete checkpoint-based retry architecture.
 *
 * PREREQUISITES:
 * 1. Run: npm run test:upload-hetzner (to upload PDF first)
 * 2. Ensure .env is configured
 *
 * USAGE:
 * npm run test:hetzner
 */

import { InvocationContext, EventGridEvent } from "@azure/functions";
import { LLMDocumentTrigger } from "../functions/LLMDocumentTrigger";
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

async function testHetzner() {
  console.log("🧪 TESTING HETZNER PDF WITH CHECKPOINT ARCHITECTURE");
  console.log("=".repeat(50));
  console.log("");

  // Load test config
  const configPath = path.join(process.cwd(), "debug", "hetzner-test-config.json");
  if (!fs.existsSync(configPath)) {
    console.error("❌ Test config not found!");
    console.error("   Please run: npm run test:upload-hetzner first");
    process.exit(1);
  }

  const testConfig = JSON.parse(fs.readFileSync(configPath, "utf-8"));
  console.log("📋 Test Configuration:");
  console.log(`   Container: ${testConfig.containerName}`);
  console.log(`   Blob: ${testConfig.blobName}`);
  console.log(`   Doc ID: ${testConfig.docId}`);
  console.log(`   Organization: ${testConfig.organizationId}`);
  console.log(`   Template: ${testConfig.templateId} (German Invoice)`);
  console.log("");
  console.log("=" + "=".repeat(49));
  console.log("");

  // Create mock Event Grid event
  const blobUrl = `https://flowbitprod.blob.core.windows.net/${testConfig.containerName}/${encodeURIComponent(testConfig.blobName)}`;

  const mockEvent: EventGridEvent = {
    id: `test-${Date.now()}`,
    topic: "/subscriptions/test/resourceGroups/test/providers/Microsoft.Storage/storageAccounts/test",
    subject: `/blobServices/default/containers/${testConfig.containerName}/blobs/${testConfig.blobName}`,
    eventType: "Microsoft.Storage.BlobCreated",
    eventTime: new Date().toISOString(),
    data: {
      api: "PutBlob",
      clientRequestId: "test-client-id",
      requestId: "test-request-id",
      eTag: "test-etag",
      contentType: "application/pdf",
      contentLength: 62792,
      blobType: "BlockBlob",
      url: blobUrl,
      sequencer: "test-sequencer",
      storageDiagnostics: {
        batchId: "test-batch-id"
      }
    },
    dataVersion: "1.0",
    metadataVersion: "1"
  };

  const context = new MockInvocationContext() as InvocationContext;

  try {
    console.log("🚀 Triggering LLMDocumentTrigger (simulating Event Grid)...");
    console.log("");

    // This will test the complete checkpoint architecture:
    // - Stage 1: Metadata check, blob download, SAS URL, document type (with retries)
    // - Checkpoint 1: Check for cached AI results
    // - Stage 2: Azure AI call (expensive, runs once)
    // - Checkpoint 2: Save AI results
    // - Stage 3: Post-AI processing (field matching, LLM, Flowbit)
    // - Cleanup: Delete AI cache

    await LLMDocumentTrigger(mockEvent, context);

    console.log("");
    console.log("=" + "=".repeat(49));
    console.log("✅ TEST COMPLETED SUCCESSFULLY!");
    console.log("=" + "=".repeat(49));
    console.log("");
    console.log("🔍 Check debug/test-outputs/ for detailed results");
    console.log("");

  } catch (error: any) {
    console.error("");
    console.error("=" + "=".repeat(49));
    console.error("❌ TEST FAILED");
    console.error("=" + "=".repeat(49));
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

testHetzner();
