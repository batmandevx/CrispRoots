import { InvocationContext } from "@azure/functions";
import { fetchWithRetry, validateHttpsUrl } from "../utils/httpUtils";

interface SASTokenResponse {
  success: boolean;
  data?: {
    sasUrl: string;
    containerName: string;
    blobName: string;
    expiresAt: string;
    expiresIn: number;
  };
  error?: {
    code: string;
    message: string;
  };
}

export class SasTokenService {
  private serverBaseUrl: string;
  private serverApiKey: string;
  private context: InvocationContext;

  constructor(serverBaseUrl: string, serverApiKey: string, context: InvocationContext) {
    // validateHttpsUrl(serverBaseUrl);
    // Remove trailing slash to prevent double slashes in URLs
    this.serverBaseUrl = serverBaseUrl.replace(/\/+$/, '');
    this.serverApiKey = serverApiKey;
    this.context = context;
  }

  async generateSasUrl(containerName: string, blobName: string, organizationId: string): Promise<string> {
    const sasTokenUrl = `${this.serverBaseUrl}/api/azure/sas-token`;

    this.context.log(`🔑 Requesting SAS URL from server for: ${containerName}/${blobName}`);

    const requestBody = {
      containerName,
      blobName,
      action: 'get_url',
      organizationId
    };

    const response = await fetchWithRetry(sasTokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.serverApiKey
      },
      body: JSON.stringify(requestBody)
    }, this.context);

    if (response.status !== 200) {
      const errorText = await response.text();
      throw new Error(`SAS token request failed with status ${response.status}: ${errorText}`);
    }

    const result: SASTokenResponse = await response.json();

    if (!result.success || !result.data?.sasUrl) {
      const errorMsg = result.error?.message || 'Unknown error';
      throw new Error(`SAS token generation failed: ${errorMsg}`);
    }

    this.context.log(`✅ SAS URL generated successfully, expires: ${result.data.expiresAt}`);
    return result.data.sasUrl;
  }
}
