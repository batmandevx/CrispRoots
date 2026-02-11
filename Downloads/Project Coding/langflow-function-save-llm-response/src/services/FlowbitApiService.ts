import { InvocationContext } from "@azure/functions";
import axios from "axios";
import { generateAppSecretHeader } from "./AppSecretService";

/**
 * Flowbit API Service
 * Sends final processed data to Flowbit endpoint
 * 
 * Includes App-Secret header for time-based authentication with Next.js API
 */
export class FlowbitApiService {
  private readonly endpoint: string;

  constructor(
    private context: InvocationContext,
    private apiKey: string,
    endpoint: string
  ) {
    if (!endpoint || endpoint.trim() === "") {
      throw new Error("Flowbit API endpoint is required");
    }
    this.endpoint = endpoint.trim();
  }

  /**
   * Send final data to Flowbit API with retry logic
   * Retries 3 times with 2 second delay before giving up
   */
  async sendToFlowbit(data: any): Promise<{ success: boolean; error?: string }> {
    const maxAttempts = 3;
    const delayMs = 2000;

    this.context.log(`📤 Sending data to Flowbit API...`);
    this.context.log(`   Endpoint: ${this.endpoint}`);
    this.context.log(`   Document ID: ${data.docId || "N/A"}`);

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        this.context.log(`   Attempt ${attempt}/${maxAttempts}...`);

        // Generate time-based App-Secret header for authentication
        const appSecret = generateAppSecretHeader(this.apiKey);

        const response = await axios.post(
          this.endpoint,
          data,
          {
            headers: {
              "x-api-key": this.apiKey,
              "App-Secret": appSecret,
              "Content-Type": "application/json",
            },
            timeout: 60000, // 1 minute
          }
        );

        if (response.status >= 200 && response.status < 300) {
          // Validate response body if present
          if (response.data) {
            const responseData = response.data;
            if (typeof responseData === 'object' && responseData.success === false) {
              // API returned 2xx but indicated failure in body
              const errorMsg = responseData.error?.message || responseData.message || 'Unknown API error';
              throw new Error(`API indicated failure: ${errorMsg}`);
            }
          }

          this.context.log(`✅ Data sent to Flowbit successfully`);
          this.context.log(`   Response status: ${response.status}`);
          return { success: true };
        }

        // Non-2xx status - treat as error
        throw new Error(`API returned status ${response.status}`);

      } catch (error: any) {
        const isLastAttempt = attempt === maxAttempts;

        // Log detailed error info
        if (error.response) {
          this.context.error(`   Response status: ${error.response.status}`);
          this.context.error(`   Response data: ${JSON.stringify(error.response.data)}`);
        }

        if (!isLastAttempt) {
          this.context.warn(
            `⚠️ Flowbit send failed (attempt ${attempt}/${maxAttempts}): ${error.message}. ` +
            `Retrying in ${delayMs}ms...`
          );
          await new Promise(resolve => setTimeout(resolve, delayMs));
        } else {
          this.context.error(
            `❌ Flowbit send failed after ${maxAttempts} attempts: ${error.message}`
          );
          return {
            success: false,
            error: error.message,
          };
        }
      }
    }

    return { success: false, error: "Max retries exceeded" };
  }
}
