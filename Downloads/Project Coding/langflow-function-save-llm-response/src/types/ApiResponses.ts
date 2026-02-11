/**
 * API Response Types
 * Strict interfaces for validating external API responses
 */

// =============================================================================
// Organization Configuration
// =============================================================================

export interface OrganizationConfigData {
  ocrEndpoint: string;
  ocrApiKey: string;
  llmEndpoint: string;
  llmApiKey: string;
  llmModel?: string;
}

export interface OrganizationConfigResponse {
  success: boolean;
  data?: OrganizationConfigData;
  error?: {
    code: string;
    message: string;
  };
}

// =============================================================================
// Template Data
// =============================================================================

export interface TemplateField {
  id: string;
  name: string;
  type: string;
  required?: boolean;
  description?: string;
}

export interface TemplateDataData {
  id: string;
  name: string;
  fields: TemplateField[];
  [key: string]: unknown; // Allow additional properties
}

export interface TemplateDataResponse {
  success: boolean;
  data?: TemplateDataData;
  error?: {
    code: string;
    message: string;
  };
}

// =============================================================================
// Azure Document Intelligence
// =============================================================================

export interface AzureAIContent {
  markdown: string;
  fields: Record<string, unknown>;
}

export interface AzureAIAnalyzeResult {
  status: string;
  result?: {
    contents: AzureAIContent[];
  };
  // Some API versions use 'analyzeResult' instead of 'result'
  analyzeResult?: {
    documents?: unknown[];
    pages?: unknown[];
    [key: string]: unknown;
  };
  // Allow additional properties for flexibility
  [key: string]: unknown;
}

// =============================================================================
// LLM Parsing Result
// =============================================================================

export interface ParseResult {
  success: boolean;
  corrections: Record<string, { value: unknown; error: string }>;
  parseError?: string;
}

// =============================================================================
// Flowbit API Response
// =============================================================================

export interface FlowbitApiResponse {
  success: boolean;
  data?: unknown;
  error?: {
    code: string;
    message: string;
  };
}

// =============================================================================
// Validation Functions
// =============================================================================

/**
 * Validate organization config response structure
 */
export function validateOrgConfigResponse(response: unknown): OrganizationConfigResponse {
  if (typeof response !== 'object' || response === null) {
    throw new Error('Organization config response must be an object');
  }

  const res = response as Record<string, unknown>;

  if (typeof res.success !== 'boolean') {
    throw new Error('Organization config response must have a boolean "success" field');
  }

  if (res.success && res.data) {
    const data = res.data as Record<string, unknown>;

    // Validate required fields exist (can be empty strings for later validation)
    if (typeof data.ocrEndpoint !== 'string') {
      throw new Error('Organization config data must have "ocrEndpoint" string field');
    }
    if (typeof data.llmEndpoint !== 'string') {
      throw new Error('Organization config data must have "llmEndpoint" string field');
    }
  }

  return response as OrganizationConfigResponse;
}

/**
 * Validate that required config fields are not empty
 */
export function validateRequiredConfigFields(config: OrganizationConfigData): void {
  if (!config.ocrEndpoint) {
    throw new Error('Organization config: ocrEndpoint is required but empty');
  }
  if (!config.llmEndpoint) {
    throw new Error('Organization config: llmEndpoint is required but empty');
  }
  if (!config.ocrApiKey) {
    throw new Error('Organization config: ocrApiKey is required but empty');
  }
  if (!config.llmApiKey) {
    throw new Error('Organization config: llmApiKey is required but empty');
  }
}

/**
 * Validate template data response structure
 */
export function validateTemplateResponse(response: unknown): TemplateDataResponse {
  if (typeof response !== 'object' || response === null) {
    throw new Error('Template response must be an object');
  }

  const res = response as Record<string, unknown>;

  // Handle both wrapped and unwrapped responses
  if (res.success === true && res.data) {
    return response as TemplateDataResponse;
  }

  // If response is not wrapped, treat the whole response as data
  // This maintains backward compatibility
  if (res.fields || res.template) {
    return {
      success: true,
      data: response as TemplateDataData
    };
  }

  // Return as-is if it has success: false
  if (res.success === false) {
    return response as TemplateDataResponse;
  }

  throw new Error('Template response has invalid structure');
}

/**
 * Validate Azure AI analyze response structure
 */
export function validateAzureAIResponse(response: unknown): AzureAIAnalyzeResult {
  if (typeof response !== 'object' || response === null) {
    throw new Error('Azure AI response must be an object');
  }

  const res = response as Record<string, unknown>;

  if (typeof res.status !== 'string') {
    throw new Error('Azure AI response must have a "status" string field');
  }

  if (res.status === 'succeeded' && res.result) {
    const result = res.result as Record<string, unknown>;

    if (!Array.isArray(result.contents)) {
      throw new Error('Azure AI response result must have a "contents" array');
    }

    if (result.contents.length === 0) {
      throw new Error('Azure AI response must have at least one content item');
    }

    const firstContent = result.contents[0] as Record<string, unknown>;
    if (typeof firstContent.fields !== 'object') {
      throw new Error('Azure AI response content must have a "fields" object');
    }
  }

  return response as AzureAIAnalyzeResult;
}

/**
 * Safely parse JSON with error context
 */
export function safeJsonParse<T>(jsonString: string, context: string): { success: true; data: T } | { success: false; error: string } {
  try {
    const parsed = JSON.parse(jsonString);
    return { success: true, data: parsed as T };
  } catch (error) {
    const err = error as Error;
    return {
      success: false,
      error: `Failed to parse JSON in ${context}: ${err.message}`
    };
  }
}
