import { app, InvocationContext, EventGridEvent } from "@azure/functions";
import { DocumentRouter } from "../utils/DocumentRouter";
import { BlobHandler } from "../services/BlobHandler";
import { SasTokenService } from "../services/SasTokenService";
import { PdfProcessor } from "../processors/PdfProcessor";
import { CheckpointService } from "../services/CheckpointService";
import { RetryHelper } from "../utils/RetryHelper";
import { PdfPipeline } from "../processors/pdf/PdfPipeline";

export async function LLMDocumentTrigger(
  event: EventGridEvent,
  context: InvocationContext
): Promise<void> {
  const storageConnectionString = process.env.AzureStorageAccount;
  const serverBaseUrl = process.env.SERVER_BASE_URL;
  const flowbitApiKey = process.env.FLOWBIT_API_KEY;
  const serverApiKey = process.env.SERVER_API_KEY;

  if (!storageConnectionString) {
    context.error("Storage connection string not found");
    return;
  }

  if (!serverBaseUrl || !flowbitApiKey) {
    context.error("Server configuration missing. Please check SERVER_BASE_URL and FLOWBIT_API_KEY environment variables.");
    return;
  }

  if (!serverApiKey) {
    context.error("SERVER_API_KEY environment variable is required for SAS token generation.");
    return;
  }

  try {
    context.log("🚀 Starting Document Processing with Checkpoint Architecture...");
    context.log("=" + "=".repeat(49));
    context.log(`Event triggered ${JSON.stringify(event)}`);

    // Parse blob info from event
    const blobUrl = (event.data as any).url;
    const urlParts = new URL(blobUrl);
    const [_, containerName, ...blobPath] = urlParts.pathname.split("/");
    const blobName = decodeURIComponent(blobPath.join("/"));
    context.log(`Container: ${containerName}, Blob: ${blobName}`);

    // Skip internal containers (cache files, checkpoints, etc.)
    const internalContainers = ["ai-cache", "checkpoints", "temp"];
    if (internalContainers.includes(containerName)) {
      context.log(`⏭️ Skipping internal container: ${containerName}`);
      return;
    }

    const blobHandler = new BlobHandler(storageConnectionString, context);
    const checkpointService = new CheckpointService(storageConnectionString, context);

    // ============================================================
    // STAGE 1: Pre-AI Processing (Retry Internally)
    // ============================================================

    context.log("\n📋 Stage 1: Pre-AI Processing (retry-safe)...");

    // Step 1: Wait and retry metadata check (internal retry, no function failure)
    const metadata = await RetryHelper.retryOperation(
      context,
      async () => {
        // Wait for upload to complete
        await new Promise(resolve => setTimeout(resolve, 1000));
        return await blobHandler.waitForMetadata(containerName, blobName, 3, 1000);
      },
      {
        maxAttempts: 3,
        delayMs: 1000,
        operationName: "Metadata check"
      }
    );

    // Step 2: Download blob (internal retry)
    const { buffer, contentLength } = await RetryHelper.retryOperation(
      context,
      () => blobHandler.downloadBlob(containerName, blobName),
      {
        maxAttempts: 3,
        delayMs: 1000,
        operationName: "Blob download"
      }
    );

    // Step 3: Generate SAS URL (internal retry)
    // Uses SERVER_API_KEY for internal server auth (different from FLOWBIT_API_KEY for org config)
    const sasTokenService = new SasTokenService(serverBaseUrl, serverApiKey, context);
    const sasUrl = await RetryHelper.retryOperation(
      context,
      () => sasTokenService.generateSasUrl(containerName, blobName, metadata.organizationId),
      {
        maxAttempts: 3,
        delayMs: 500,
        operationName: "SAS URL generation"
      }
    );

    // Step 4: Detect document type (internal retry)
    const documentRouter = new DocumentRouter(context);
    const documentInfo = await RetryHelper.retryOperation(
      context,
      () => documentRouter.detectDocumentType(blobName, buffer),
      {
        maxAttempts: 2,
        delayMs: 100,
        operationName: "Document type detection"
      }
    );

    context.log(`\n📋 Document Type: ${documentInfo.type.toUpperCase()}`);

    if (documentInfo.type !== 'pdf') {
      context.log(`⚠️ ${documentInfo.type.toUpperCase()} not supported. Skipping...`);
      return;
    }

    // ============================================================
    // CHECKPOINT 1: Check if AI results already cached
    // ============================================================

    context.log("\n🔍 Checkpoint: Checking for cached AI results...");
    const cachedResults = await checkpointService.getAiResultsCache(metadata.docId);

    let azureAiResults: any;
    let ocrData: any;

    if (cachedResults) {
      // Function was retried - use cached results
      context.log("♻️ Using cached AI results (function was retried, skipping expensive AI call)");
      azureAiResults = cachedResults.azureAiResults;
      ocrData = cachedResults.ocrData;
    } else {
      // ============================================================
      // STAGE 2: Azure AI (Expensive - Run ONCE)
      // ============================================================

      context.log("\n💰 Stage 2: Azure AI (expensive - no retry)...");

      // This is the ONLY place where Azure AI is called
      // NO retry wrapper here - if it fails, let function fail and Azure will retry ENTIRE function
      // But cache check above ensures we don't call AI twice

      const pipeline = new PdfPipeline(context);
      const pipelineInput = {
        sasUrl,
        metadata,
        blobName,
        contentLength
      };

      // Call Azure AI (no try-catch, let it fail and trigger function retry)
      azureAiResults = await pipeline.executeAzureAi(pipelineInput);
      ocrData = await pipeline.extractOcrData(azureAiResults);

      // ============================================================
      // CHECKPOINT 2: Save AI results immediately
      // ============================================================

      context.log("\n💾 Checkpoint: Saving AI results...");
      await checkpointService.saveAiResultsCache(metadata.docId, azureAiResults, ocrData);
      context.log("✅ AI results cached - function is now retry-safe");
    }

    // ============================================================
    // STAGE 3: Post-AI Processing (Cheap - Can Retry)
    // ============================================================

    context.log("\n📊 Stage 3: Post-AI Processing (retry-safe)...");

    // Continue with rest of pipeline using cached/fresh AI results
    const pipeline = new PdfPipeline(context);
    const result = await pipeline.executePostAi({
      sasUrl,
      metadata,
      blobName,
      contentLength,
      azureAiResults,
      ocrData
    });

    if (!result.success) {
      throw new Error(result.error || "Processing failed");
    }

    // ============================================================
    // SUCCESS: Clean up cache
    // ============================================================

    context.log("\n🧹 Cleaning up cache...");
    await checkpointService.deleteAiResultsCache(metadata.docId);

    context.log("\n" + "=".repeat(50));
    context.log("🎉 Document processing completed successfully!");

  } catch (error) {
    const err = error as Error;
    context.error("Error processing document:", err.message);
    throw error; // Let Azure Functions retry if needed
  }
}

app.eventGrid("EventGridTriggerFunction", {
  handler: LLMDocumentTrigger,
});
