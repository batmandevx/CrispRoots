/**
 * Test SAS Token Endpoint Accessibility
 *
 * This script tests if your Vercel endpoint is accessible and returns valid SAS tokens
 */

import * as dotenv from "dotenv";
dotenv.config();

async function testSasEndpoint() {
  console.log("🧪 Testing SAS Token Endpoint");
  console.log("=".repeat(50));
  console.log("");

  const serverBaseUrl = process.env.SERVER_BASE_URL;
  const serverApiKey = process.env.SERVER_API_KEY || process.env.FLOWBIT_API_KEY;

  if (!serverBaseUrl) {
    console.error("❌ Missing SERVER_BASE_URL environment variable");
    console.error("   Add to local.settings.json or .env file");
    process.exit(1);
  }

  if (!serverApiKey) {
    console.error("❌ Missing SERVER_API_KEY or FLOWBIT_API_KEY environment variable");
    console.error("   Add to local.settings.json or .env file");
    process.exit(1);
  }

  console.log(`📍 Testing endpoint: ${serverBaseUrl}`);
  console.log(`🔑 Using API key: ${serverApiKey.substring(0, 10)}...`);
  console.log("");

  // Test payload
  const testPayload = {
    containerName: "flowbitprod",
    blobName: "test-file.pdf",
    action: "get_url"
  };

  const sasTokenUrl = `${serverBaseUrl}/api/azure/sas-token`;

  try {
    console.log(`📤 Sending request to: ${sasTokenUrl}`);
    console.log(`   Payload:`, testPayload);
    console.log("");

    const response = await fetch(sasTokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': serverApiKey
      },
      body: JSON.stringify(testPayload)
    });

    console.log(`📨 Response Status: ${response.status} ${response.statusText}`);
    console.log("");

    const responseText = await response.text();

    if (response.status === 200) {
      const result = JSON.parse(responseText);

      console.log("=".repeat(50));
      console.log("✅ SUCCESS! Endpoint is working correctly");
      console.log("=".repeat(50));
      console.log("");
      console.log("📊 Response Data:");
      console.log(`   SAS URL: ${result.data?.sasUrl?.substring(0, 100)}...`);
      console.log(`   Container: ${result.data?.containerName}`);
      console.log(`   Blob: ${result.data?.blobName}`);
      console.log(`   Expires At: ${result.data?.expiresAt}`);
      console.log(`   Expires In: ${Math.floor(result.data?.expiresIn / 1000 / 60)} minutes`);
      console.log(`   Token Generated: ${result.data?.tokenGenerated}`);
      console.log(`   Cache Hit: ${result.data?.cacheHit}`);
      console.log("");
      console.log("🎉 Your SAS token endpoint is properly configured!");

    } else {
      console.error("=".repeat(50));
      console.error("❌ FAILED! Endpoint returned error");
      console.error("=".repeat(50));
      console.error("");
      console.error(`Status: ${response.status}`);
      console.error(`Response:`, responseText);
      console.error("");

      if (response.status === 404) {
        console.error("💡 Troubleshooting Steps:");
        console.error("   1. Verify SERVER_BASE_URL points to correct Vercel deployment");
        console.error("   2. Check if custom domain is configured in Vercel");
        console.error("   3. Try using Vercel default URL (https://your-project.vercel.app)");
        console.error("   4. Ensure /api/azure/sas-token endpoint exists in your Vercel project");
      } else if (response.status === 401) {
        console.error("💡 Troubleshooting Steps:");
        console.error("   1. Verify SERVER_API_KEY matches API_SECRET_TOKEN in Vercel");
        console.error("   2. OR use a valid Better Auth API key");
        console.error("   3. Check Vercel environment variables");
      } else if (response.status === 400) {
        console.error("💡 Issue: Invalid request parameters");
        console.error("   Check container and blob name format");
      }
      process.exit(1);
    }

  } catch (error: any) {
    console.error("");
    console.error("=".repeat(50));
    console.error("❌ Network Error");
    console.error("=".repeat(50));
    console.error(`Error: ${error.message}`);
    console.error("");

    if (error.code === 'ENOTFOUND') {
      console.error("💡 DNS Resolution Failed:");
      console.error(`   The domain '${new URL(serverBaseUrl).hostname}' could not be resolved`);
      console.error("   Possible causes:");
      console.error("   1. Custom domain not configured in Vercel");
      console.error("   2. DNS records not propagated");
      console.error("   3. Typo in SERVER_BASE_URL");
      console.error("");
      console.error("   Try using Vercel's default URL instead:");
      console.error("   https://your-project-name.vercel.app");
    } else if (error.code === 'ECONNREFUSED') {
      console.error("💡 Connection Refused:");
      console.error("   The server actively refused the connection");
      console.error("   Check if the deployment is active on Vercel");
    } else {
      console.error("Stack trace:");
      console.error(error.stack);
    }

    process.exit(1);
  }
}

// Run the test
testSasEndpoint();
