import { BlobServiceClient } from "@azure/storage-blob";
import { InvocationContext } from "@azure/functions";

export interface AiResultsCache {
  docId: string;
  timestamp: string;
  azureAiResults: any;
  ocrData: any;
}

export class CheckpointService {
  private blobServiceClient: BlobServiceClient;
  private containerName = "ai-cache"; // Separate container for cache

  constructor(
    connectionString: string,
    private context: InvocationContext
  ) {
    this.blobServiceClient = BlobServiceClient.fromConnectionString(connectionString);
  }

  /**
   * Check if Azure AI results already exist (from previous retry)
   */
  async getAiResultsCache(docId: string): Promise<AiResultsCache | null> {
    try {
      const containerClient = this.blobServiceClient.getContainerClient(this.containerName);

      // Ensure container exists
      await containerClient.createIfNotExists();

      const blobName = `${docId}-ai-cache.json`;
      const blobClient = containerClient.getBlobClient(blobName);

      if (await blobClient.exists()) {
        this.context.log(`✅ Found cached AI results for ${docId} (function was retried)`);
        const downloadResponse = await blobClient.download();
        const downloaded = await this.streamToBuffer(downloadResponse.readableStreamBody!);
        return JSON.parse(downloaded.toString());
      }

      return null;
    } catch (error: any) {
      this.context.warn(`⚠️ Could not check AI cache: ${error.message}`);
      return null; // Safe to continue without cache
    }
  }

  /**
   * Save Azure AI results immediately after expensive call
   * This makes function retry-safe from this point onward
   */
  async saveAiResultsCache(docId: string, azureAiResults: any, ocrData: any): Promise<void> {
    try {
      const containerClient = this.blobServiceClient.getContainerClient(this.containerName);

      // Ensure container exists
      await containerClient.createIfNotExists();

      const blobName = `${docId}-ai-cache.json`;
      const blockBlobClient = containerClient.getBlockBlobClient(blobName);

      const cache: AiResultsCache = {
        docId,
        timestamp: new Date().toISOString(),
        azureAiResults,
        ocrData
      };

      await blockBlobClient.upload(
        JSON.stringify(cache, null, 2),
        Buffer.byteLength(JSON.stringify(cache)),
        {
          blobHTTPHeaders: { blobContentType: "application/json" },
          metadata: {
            docid: docId,
            cachetype: "azure-ai-results",
            createdat: new Date().toISOString()
          }
        }
      );

      this.context.log(`💾 Cached AI results for ${docId} (retry-safe checkpoint)`);
    } catch (error: any) {
      // Don't fail if cache save fails - this is just optimization
      this.context.warn(`⚠️ Could not save AI cache: ${error.message}`);
    }
  }

  /**
   * Clean up cache after successful processing
   */
  async deleteAiResultsCache(docId: string): Promise<void> {
    try {
      const containerClient = this.blobServiceClient.getContainerClient(this.containerName);
      const blobName = `${docId}-ai-cache.json`;
      const blobClient = containerClient.getBlobClient(blobName);

      await blobClient.deleteIfExists();
      this.context.log(`🗑️ Cleaned up AI cache for ${docId}`);
    } catch (error: any) {
      // Don't fail if cleanup fails
      this.context.warn(`⚠️ Could not delete AI cache: ${error.message}`);
    }
  }

  private async streamToBuffer(readableStream: NodeJS.ReadableStream): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      readableStream.on("data", (data) => {
        chunks.push(data instanceof Buffer ? data : Buffer.from(data));
      });
      readableStream.on("end", () => {
        resolve(Buffer.concat(chunks));
      });
      readableStream.on("error", reject);
    });
  }
}
