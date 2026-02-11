import { InvocationContext } from "@azure/functions";
import {
  validateOrgConfigResponse,
  validateRequiredConfigFields,
  validateTemplateResponse,
} from "../../../types/ApiResponses";

export interface OrganizationConfig {
  ocrEndpoint: string;
  llmEndpoint: string;
  llmModel?: string;
  llmApiKey: string;
  ocrApiKey: string;
}

export interface TemplateData {
  // Template structure - allow additional properties for flexibility
  fields?: Array<Record<string, unknown>>;
  template?: { fields?: Array<Record<string, unknown>> };
  [key: string]: unknown;
}

export class ConfigurationService {
  private baseUrl: string;
  private apiKey: string;
  private context: InvocationContext;

  constructor(apiKey: string, context: InvocationContext) {
    this.apiKey = apiKey;
    this.context = context;
    // Use SERVER_BASE_URL from environment, fallback to default
    // Remove trailing slash if present
    const baseUrl = process.env.SERVER_BASE_URL || "https://flowbit-idp-p3xv.vercel.app";
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  /**
   * Fetch organization configuration
   * GET /api/organizations/{organizationId}
   */
  async getOrganizationConfig(organizationId: string): Promise<OrganizationConfig> {
    const url = `${this.baseUrl}/api/organizations/${organizationId}`;

    this.context.log(`🔧 Fetching organization config for: ${organizationId}`);

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'x-api-key': this.apiKey
      }
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch organization config: ${response.status} ${response.statusText}`);
    }

    const result = await response.json();

    // Validate response structure
    const validatedResponse = validateOrgConfigResponse(result);

    if (!validatedResponse.success || !validatedResponse.data) {
      const errorMsg = validatedResponse.error?.message || 'Unknown error';
      throw new Error(`Invalid organization config response: ${errorMsg}`);
    }

    const data = validatedResponse.data;

    const config: OrganizationConfig = {
      ocrEndpoint: data.ocrEndpoint || "",
      llmEndpoint: data.llmEndpoint || "https://api.groq.com",
      llmModel: process.env.LLM_MODEL || data.llmModel || "llama-3.3-70b-versatile",
      llmApiKey: data.llmApiKey || "",
      ocrApiKey: data.ocrApiKey || ""
    };

    // Validate that required fields are not empty
    validateRequiredConfigFields(config);

    this.context.log(`✅ Organization config fetched and validated successfully`);
    return config;
  }

  /**
   * Fetch template data
   * GET /api/document-templates/public/{templateId}
   */
  async getTemplateData(templateId: string): Promise<TemplateData> {
    const url = `${this.baseUrl}/api/document-templates/public/${templateId}`;

    this.context.log(`📄 Fetching template data for: ${templateId}`);

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'x-api-key': this.apiKey
      }
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch template data: ${response.status} ${response.statusText}`);
    }

    const result = await response.json();

    // Validate response structure (handles both wrapped and unwrapped responses)
    const validatedResponse = validateTemplateResponse(result);

    if (!validatedResponse.success || !validatedResponse.data) {
      const errorMsg = validatedResponse.error?.message || 'Unknown error';
      throw new Error(`Invalid template response: ${errorMsg}`);
    }

    this.context.log(`✅ Template data fetched and validated successfully`);
    return validatedResponse.data as unknown as TemplateData;
  }
}
