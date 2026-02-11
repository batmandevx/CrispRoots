import { app, InvocationContext, Timer } from "@azure/functions";
import { BlobServiceClient } from "@azure/storage-blob";

/**
 * Configuration constants
 */
const dailyRunnerContainerName = process.env.DAILYRUNNERCONTAINER;
const connectionString = process.env.AzureStorageAccount;

/**
 * Azure Function that runs daily to manage blob storage access tiers
 * Moves blobs to Cool tier after 24 hours and Archive tier after 48 hours
 * @param myTimer - Timer trigger context
 * @param context - Azure function invocation context
 */
export async function DailyRunner(
  myTimer: Timer,
  context: InvocationContext
): Promise<void> {
  if (!dailyRunnerContainerName) {
    throw new Error("DAILYRUNNERCONTAINER is missing");
  }

  if (!connectionString) {
    throw new Error("AzureWebJobsStorage is missing");
  }

  context.log(`DailyRunner job started at ${Date.now()}`);

  try {
    const blobServiceClient = BlobServiceClient.fromConnectionString(connectionString);
    const containerClient = blobServiceClient.getContainerClient(dailyRunnerContainerName);

    context.log(`Checking blobs in container: ${dailyRunnerContainerName}`);

    for await (const blob of containerClient.listBlobsFlat()) {
      const blobClient = containerClient.getBlobClient(blob.name);
      const properties = await blobClient.getProperties();

      if (!properties.lastModified) {
        continue;
      }

      const lastModifiedTime = properties.lastModified.getTime();
      const currentTime = Date.now();
      const hoursSinceModified = (currentTime - lastModifiedTime) / (1000 * 60 * 60); // ms to hours

      let newTier: "Cool" | "Archive" | null = null;

      if (hoursSinceModified > 48 && blob.properties.accessTier !== "Archive") {
        newTier = "Archive";
      } else if (hoursSinceModified > 24 && blob.properties.accessTier !== "Cool") {
        newTier = "Cool";
      }

      if (newTier) {
        context.log(`Updating ${blob.name} to ${newTier} tier.`);
        await blobClient.setAccessTier(newTier);
      }
    }
  } catch (error) {
    const err = error as Error;
    context.error("Error updating blob access tiers:", err.message);
  }
}

app.timer("DailyRunner", {
  schedule: "0 8 * * *", // Every day at 8am
  handler: DailyRunner,
  runOnStartup: true,
});
