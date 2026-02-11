import { InvocationContext } from "@azure/functions";
import { BlobMetadata } from "../services/BlobHandler";
import { PdfPipeline } from "./pdf/PdfPipeline";

const MAX_BLOB_SIZE_MB = 50;

export class PdfProcessor {
  private context: InvocationContext;

  constructor(context: InvocationContext) {
    this.context = context;
  }

  validate(blobName: string, contentLength: number): void {
    if (!blobName.toLowerCase().endsWith('.pdf')) {
      throw new Error(`Only PDF files are supported. Got: ${blobName}`);
    }

    const sizeInMB = contentLength / (1024 * 1024);
    if (sizeInMB > MAX_BLOB_SIZE_MB) {
      throw new Error(`File too large: ${sizeInMB.toFixed(2)}MB. Maximum allowed: ${MAX_BLOB_SIZE_MB}MB`);
    }
  }

  async process(sasUrl: string, metadata: BlobMetadata, blobName: string, contentLength: number): Promise<any> {
    this.context.log("\n🔄 Routing to PDF flow...");

    this.validate(blobName, contentLength);
    this.context.log(`✅ PDF validation passed: ${blobName} (${(contentLength / (1024 * 1024)).toFixed(2)}MB)`);

    // Execute PDF pipeline
    const pipeline = new PdfPipeline(this.context);
    const result = await pipeline.execute({
      sasUrl,
      metadata,
      blobName,
      contentLength
    });

    if (!result.success) {
      throw new Error(result.error || "PDF processing failed");
    }

    this.context.log("\n✅ PDF flow execution completed successfully!");
    this.context.log("🎉 Processed PDF via SAS URL.");

    return result;
  }
}
