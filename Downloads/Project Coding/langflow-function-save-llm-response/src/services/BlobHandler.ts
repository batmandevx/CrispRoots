import { BlobServiceClient } from "@azure/storage-blob";
import { InvocationContext } from "@azure/functions";

export interface BlobMetadata {
  docId: string;
  userId: string;
  organizationId: string;
  departmentId: string;
  templateId: string;
  templateName?: string;
  title?: string;
  description?: string | null;
  uploadedAt: string;
  originalFileName?: string;
  uploadedBy?: string;
  aiResponseBaseUrl?: string;
}

export interface BlobData {
  buffer: Buffer;
  metadata: BlobMetadata;
  contentLength: number;
}

export interface BlobInfo {
  url: string;
  metadata: BlobMetadata;
  contentLength: number;
}

export class BlobHandler {
  private blobServiceClient: BlobServiceClient;
  private context: InvocationContext;

  constructor(connectionString: string, context: InvocationContext) {
    this.blobServiceClient = BlobServiceClient.fromConnectionString(connectionString);
    this.context = context;
  }

  async getBlobInfo(containerName: string, blobName: string): Promise<BlobInfo> {
    const containerClient = this.blobServiceClient.getContainerClient(containerName);
    const blobClient = containerClient.getBlobClient(blobName);

    // Get blob properties (no download)
    const properties = await blobClient.getProperties();
    const contentLength = properties.contentLength || 0;

    this.context.log(`📄 Got blob info: ${blobName} (${contentLength} bytes)`);

    // Get metadata - extract all 12 fields from Azure Blob Storage
    const rawMetadata = properties.metadata || {};
    this.context.log(`Metadata: ${JSON.stringify(rawMetadata)}`);

    // Extract required fields
    const docId = rawMetadata.docid;
    const organizationId = rawMetadata.organizationid;
    const templateId = rawMetadata.templateid;

    // Validate required fields
    if (!organizationId || !docId || !templateId) {
      throw new Error("Required metadata (organizationId, docId, templateId) is missing");
    }

    // Log warning if aiResponseBaseUrl is missing (not critical, has fallback)
    if (!rawMetadata.airesponsebaseurl) {
      this.context.warn("⚠️ aiResponseBaseUrl not found in blob metadata. Will use fallback URL.");
    }

    // Build metadata object with all 12 fields
    const metadata: BlobMetadata = {
      // Required fields
      docId,
      userId: rawMetadata.userid || "",
      organizationId,
      departmentId: rawMetadata.departmentid || "",
      templateId,
      uploadedAt: rawMetadata.uploadedat || new Date().toISOString(),

      // Optional fields
      templateName: rawMetadata.templatename,
      title: rawMetadata.title,
      description: rawMetadata.description,
      originalFileName: rawMetadata.originalfilename,
      uploadedBy: rawMetadata.uploadedby,
      aiResponseBaseUrl: rawMetadata.airesponsebaseurl
    };

    // Get blob URL (without SAS token for now)
    const url = blobClient.url;

    return { url, metadata, contentLength };
  }

  /**
   * Wait for metadata to be available (handles race condition)
   * Lightweight operation - only reads properties, no download
   */
  async waitForMetadata(
    containerName: string,
    blobName: string,
    maxRetries: number = 3,
    delayMs: number = 1000
  ): Promise<BlobMetadata> {
    const containerClient = this.blobServiceClient.getContainerClient(containerName);
    const blobClient = containerClient.getBlobClient(blobName);

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        // Get blob properties (lightweight, no download)
        const properties = await blobClient.getProperties();
        const rawMetadata = properties.metadata || {};

        // Extract required fields
        const docId = rawMetadata.docid;
        const organizationId = rawMetadata.organizationid;
        const templateId = rawMetadata.templateid;

        // Check if required metadata is present
        if (organizationId && docId && templateId) {
          this.context.log(`✅ Metadata found for ${blobName}`);

          // Build and return metadata object
          const metadata: BlobMetadata = {
            // Required fields
            docId,
            userId: rawMetadata.userid || "",
            organizationId,
            departmentId: rawMetadata.departmentid || "",
            templateId,
            uploadedAt: rawMetadata.uploadedat || new Date().toISOString(),

            // Optional fields
            templateName: rawMetadata.templatename,
            title: rawMetadata.title,
            description: rawMetadata.description,
            originalFileName: rawMetadata.originalfilename,
            uploadedBy: rawMetadata.uploadedby,
            aiResponseBaseUrl: rawMetadata.airesponsebaseurl
          };

          return metadata;
        }

        // Metadata incomplete
        if (attempt < maxRetries) {
          this.context.warn(
            `⚠️ Metadata incomplete on attempt ${attempt}/${maxRetries}. ` +
            `Waiting ${delayMs}ms before retry...`
          );
          await new Promise(resolve => setTimeout(resolve, delayMs));
        }
      } catch (error: any) {
        const errorDetails = error.message || error.code || error.statusCode || JSON.stringify(error);
        const statusInfo = error.statusCode ? ` (Status: ${error.statusCode})` : '';
        const codeInfo = error.code ? ` [${error.code}]` : '';
        
        if (attempt < maxRetries) {
          this.context.warn(
            `⚠️ Error checking metadata on attempt ${attempt}/${maxRetries}${statusInfo}${codeInfo}: ${errorDetails}. ` +
            `Waiting ${delayMs}ms before retry...`
          );
          await new Promise(resolve => setTimeout(resolve, delayMs));
        } else {
          this.context.error(
            `❌ Final metadata check error${statusInfo}${codeInfo}: ${errorDetails}`
          );
          throw error;
        }
      }
    }

    throw new Error(
      `Required metadata (organizationId, docId, templateId) not available after ${maxRetries} attempts`
    );
  }

  async downloadBlob(containerName: string, blobName: string): Promise<BlobData> {
    const containerClient = this.blobServiceClient.getContainerClient(containerName);
    const blobClient = containerClient.getBlobClient(blobName);

    // Get blob properties
    const properties = await blobClient.getProperties();
    const contentLength = properties.contentLength || 0;

    // Download the blob
    const buffer = await blobClient.downloadToBuffer();
    this.context.log(`📄 Downloaded document: ${blobName} (${buffer.length} bytes)`);

    // Get metadata - extract all 12 fields from Azure Blob Storage
    const rawMetadata = properties.metadata || {};
    this.context.log(`Metadata: ${JSON.stringify(rawMetadata)}`);

    // Extract required fields
    const docId = rawMetadata.docid;
    const organizationId = rawMetadata.organizationid;
    const templateId = rawMetadata.templateid;

    // Validate required fields
    if (!organizationId || !docId || !templateId) {
      throw new Error("Required metadata (organizationId, docId, templateId) is missing");
    }

    // Log warning if aiResponseBaseUrl is missing (not critical, has fallback)
    if (!rawMetadata.airesponsebaseurl) {
      this.context.warn("⚠️ aiResponseBaseUrl not found in blob metadata. Will use fallback URL.");
    }

    // Build metadata object with all 12 fields
    const metadata: BlobMetadata = {
      // Required fields
      docId,
      userId: rawMetadata.userid || "",
      organizationId,
      departmentId: rawMetadata.departmentid || "",
      templateId,
      uploadedAt: rawMetadata.uploadedat || new Date().toISOString(),

      // Optional fields
      templateName: rawMetadata.templatename,
      title: rawMetadata.title,
      description: rawMetadata.description,
      originalFileName: rawMetadata.originalfilename,
      uploadedBy: rawMetadata.uploadedby,
      aiResponseBaseUrl: rawMetadata.airesponsebaseurl
    };

    return { buffer, metadata, contentLength };
  }
}
