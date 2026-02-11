/**
 * Upload Hetzner PDF to Blob Storage with Metadata
 *
 * This script uploads the German Hetzner invoice to Azure Blob Storage
 * with proper metadata for testing the checkpoint architecture.
 *
 * USAGE:
 * npm run test:upload-hetzner
 */

import { BlobServiceClient } from "@azure/storage-blob";
import * as fs from "fs";
import * as path from "path";
import * as dotenv from "dotenv";
import { randomUUID } from "crypto";

dotenv.config({ override: true });

async function uploadHetzner() {
  console.log("📤 UPLOADING HETZNER PDF TO BLOB STORAGE");
  console.log("=".repeat(50));
  console.log("");

  // Load environment
  const storageConnectionString = process.env.AzureStorageAccount;
  const serverBaseUrl = process.env.SERVER_BASE_URL;

  if (!storageConnectionString) {
    console.error("❌ Missing AzureWebJobsStorage environment variable");
    process.exit(1);
  }

  // Generate docId
  const docId = `hetzner-test-${randomUUID()}`;

  // Configuration
  const config = {
    pdfPath: path.join(process.cwd(), "debug", "Hetzner_2025-07-05_080000393797.pdf"),
    containerName: "flowbitprod",
    blobName: `${docId}-Hetzner_2025-07-05_080000393797.pdf`,

    // Metadata for German invoice
    metadata: {
      docid: docId,
      userid: "cmeoiwj10000cjp04od3rrgou",
      organizationid: "cmeiu8m6q000ioeb459o69620",
      departmentid: "cmejyxunk0007jp04ovm062u8",
      templateid: "cmgf076nz0061udik12k6wigl", // German invoice template
      templatename: "Invoice",
      title: "Hetzner_2025-07-05_080000393797.pdf",
      uploadedat: new Date().toISOString(),
      originalfilename: "Hetzner_2025-07-05_080000393797.pdf",
      uploadedby: "cmeoiwj10000cjp04od3rrgou",
      airesponsebaseurl: serverBaseUrl
        ? `${serverBaseUrl}/api/encrypt/ai_response`
        : "https://staging2.flowbitai.com/api/encrypt/ai_response"
    }
  };

  try {
    // Check if file exists
    if (!fs.existsSync(config.pdfPath)) {
      console.error(`❌ File not found: ${config.pdfPath}`);
      process.exit(1);
    }

    const fileSize = fs.statSync(config.pdfPath).size;
    console.log(`📄 File: ${path.basename(config.pdfPath)}`);
    console.log(`📦 Size: ${(fileSize / 1024).toFixed(2)} KB`);
    console.log("");

    // Read PDF file
    console.log("📖 Reading PDF file...");
    const fileBuffer = fs.readFileSync(config.pdfPath);
    console.log(`✅ File loaded: ${fileBuffer.length} bytes`);
    console.log("");

    // Create blob client
    console.log("🔗 Connecting to Azure Blob Storage...");
    const blobServiceClient = BlobServiceClient.fromConnectionString(storageConnectionString);
    const containerClient = blobServiceClient.getContainerClient(config.containerName);

    // Ensure container exists
    await containerClient.createIfNotExists();
    console.log(`✅ Container: ${config.containerName}`);
    console.log("");

    // Upload blob
    console.log("⬆️  Uploading blob with metadata...");
    console.log(`   Blob name: ${config.blobName}`);
    console.log(`   Doc ID: ${config.metadata.docid}`);
    console.log(`   Organization: ${config.metadata.organizationid}`);
    console.log(`   Template: ${config.metadata.templateid} (German Invoice)`);
    console.log("");

    const blockBlobClient = containerClient.getBlockBlobClient(config.blobName);

    await blockBlobClient.upload(fileBuffer, fileBuffer.length, {
      blobHTTPHeaders: {
        blobContentType: "application/pdf"
      },
      metadata: config.metadata
    });

    console.log("✅ Upload complete!");
    console.log("");
    console.log("=" + "=".repeat(49));
    console.log("📋 UPLOAD SUMMARY");
    console.log("=" + "=".repeat(49));
    console.log(`Container: ${config.containerName}`);
    console.log(`Blob Name: ${config.blobName}`);
    console.log(`Doc ID: ${config.metadata.docid}`);
    console.log(`Blob URL: ${blockBlobClient.url}`);
    console.log("");
    console.log("🎯 Next steps:");
    console.log("   1. Run: npm run test:hetzner");
    console.log("   2. Or wait for Event Grid to trigger automatically");
    console.log("");

    // Save config for test script
    const testConfig = {
      containerName: config.containerName,
      blobName: config.blobName,
      docId: config.metadata.docid,
      organizationId: config.metadata.organizationid,
      templateId: config.metadata.templateid,
      aiResponseBaseUrl: config.metadata.airesponsebaseurl
    };

    const configPath = path.join(process.cwd(), "debug", "hetzner-test-config.json");
    fs.writeFileSync(configPath, JSON.stringify(testConfig, null, 2));
    console.log(`💾 Test config saved: ${configPath}`);

  } catch (error: any) {
    console.error("❌ Upload failed:", error.message);
    console.error(error);
    process.exit(1);
  }
}

uploadHetzner();
