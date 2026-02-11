import { InvocationContext } from "@azure/functions";
import { validateAzureAIResponse, AzureAIAnalyzeResult } from "../../../types/ApiResponses";

const API_VERSION = "2025-05-01-preview";
const ANALYZER_ID = "german_invoices2";
const DEFAULT_TIMEOUT_SECONDS = 3600;
const DEFAULT_POLLING_INTERVAL_SECONDS = 2;

export interface DocumentIntelligenceResult {
  success: boolean;
  data?: AzureAIAnalyzeResult;
  error?: string;
}

export class DocumentIntelligenceService {
  private context: InvocationContext;
  private endpoint: string;
  private apiKey: string;

  constructor(endpoint: string, apiKey: string, context: InvocationContext) {
    this.endpoint = this.normalizeEndpoint(endpoint);
    this.apiKey = apiKey;
    this.context = context;
  }

  private normalizeEndpoint(endpoint: string): string {
    let e = (endpoint || "").trim().replace(/\/+$/, "");
    if (!e.startsWith("http://") && !e.startsWith("https://")) {
      e = "https://" + e;
    }
    return e;
  }

  async analyzeDocument(sasUrl: string): Promise<DocumentIntelligenceResult> {
    try {
      this.context.log("Starting Azure Document Intelligence analysis...");

      const response = await this.beginAnalyze(sasUrl);
      const result = await this.pollResult(response);

      this.context.log("Document analysis completed successfully");

      return {
        success: true,
        data: result
      };

    } catch (error) {
      const err = error as Error;
      this.context.error(`Document analysis failed: ${err.message}`);
      return {
        success: false,
        error: err.message
      };
    }
  }

  private async beginAnalyze(sasUrl: string): Promise<Response> {
    const url = `${this.endpoint}/contentunderstanding/analyzers/${ANALYZER_ID}:analyze?api-version=${API_VERSION}&stringEncoding=utf16`;

    this.context.log(`Calling Azure API: ${this.endpoint}/contentunderstanding/analyzers/${ANALYZER_ID}:analyze`);
    this.context.log(`Using SAS URL: ${sasUrl}`);

    const headers = {
      "Ocp-Apim-Subscription-Key": this.apiKey,
      "Content-Type": "application/json",
      "x-ms-useragent": "azure-function-document-processor"
    };

    const requestBody = JSON.stringify({
      url: sasUrl
    });

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: requestBody
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Azure API request failed: ${response.status} ${response.statusText} - ${errorText}`);
    }

    this.context.log("Analysis request submitted successfully");
    return response;
  }

  private async pollResult(
    response: Response,
    timeoutSeconds: number = DEFAULT_TIMEOUT_SECONDS,
    pollingIntervalSeconds: number = DEFAULT_POLLING_INTERVAL_SECONDS
  ): Promise<any> {
    const operationLocation = response.headers.get("operation-location") || response.headers.get("Operation-Location");

    if (!operationLocation) {
      throw new Error("Operation location not found in response headers");
    }

    this.context.log(`Operation location: ${operationLocation}`);

    let opUrl = operationLocation.trim();
    if (!opUrl.toLowerCase().startsWith("http://") && !opUrl.toLowerCase().startsWith("https://")) {
      const baseUrl = new URL(response.url);
      opUrl = new URL(operationLocation, baseUrl.origin).toString();
    }

    const headers = {
      "Ocp-Apim-Subscription-Key": this.apiKey,
      "x-ms-useragent": "azure-function-document-processor"
    };

    const startTime = Date.now();

    while (true) {
      const elapsedTime = (Date.now() - startTime) / 1000;

      if (elapsedTime > timeoutSeconds) {
        throw new Error(`Operation timed out after ${timeoutSeconds} seconds`);
      }

      this.context.log(`Polling for results (elapsed: ${elapsedTime.toFixed(1)}s)...`);

      const pollResponse = await fetch(opUrl, {
        method: 'GET',
        headers
      });

      if (!pollResponse.ok) {
        throw new Error(`Polling failed: ${pollResponse.status} ${pollResponse.statusText}`);
      }

      const result = await pollResponse.json();
      const status = (result.status || "").toLowerCase();

      if (status === "succeeded") {
        this.context.log(`Analysis succeeded after ${elapsedTime.toFixed(1)}s`);

        // Validate the response structure before returning
        try {
          const validatedResult = validateAzureAIResponse(result);
          this.context.log(`✅ Azure AI response validated successfully`);
          return validatedResult;
        } catch (validationError: any) {
          this.context.warn(`⚠️ Azure AI response validation warning: ${validationError.message}`);
          // Return result anyway but log the validation issue
          return result;
        }
      }

      if (status === "failed") {
        this.context.error(`Analysis failed: ${JSON.stringify(result)}`);
        throw new Error("Analysis failed");
      }

      await new Promise(resolve => setTimeout(resolve, pollingIntervalSeconds * 1000));
    }
  }
}
