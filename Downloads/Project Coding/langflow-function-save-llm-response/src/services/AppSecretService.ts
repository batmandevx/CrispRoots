import * as crypto from "crypto";

/**
 * App Secret Service - Time-based secret generation for API authentication
 * 
 * This module provides time-based secret generation for authenticated API requests.
 * It generates App-Secret header using FLOWBIT_API_KEY and a time-based hashing scheme.
 * 
 * How it works:
 * 1. Generate a secret by hashing: SHA256('{FLOWBIT_API_KEY}-{current_minute_timestamp}')
 * 2. Server validates against current minute ±2 minutes (allows for clock skew)
 * 3. Only App-Secret header is required (uses FLOWBIT_API_KEY from environment)
 * 
 * Compatible with Next.js validateAppSecret() implementation
 */

/**
 * Hash a string using SHA-256
 * @param data - The string to hash
 * @returns Hexadecimal hash string
 */
function sha256(data: string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

/**
 * Get the API key from environment variables
 * Uses FLOWBIT_API_KEY environment variable
 * 
 * @returns The API key or null if not configured
 */
function getApiKey(): string | null {
  return process.env.FLOWBIT_API_KEY || null;
}

/**
 * Generate App-Secret header value for outgoing requests
 * Creates a time-based hash that can be used when calling Next.js APIs
 * 
 * @param apiKey - Optional API key (defaults to FLOWBIT_API_KEY env var)
 * @returns The hashed App-Secret value ready to use in headers
 * @throws Error if FLOWBIT_API_KEY is not configured
 */
export function generateAppSecretHeader(apiKey?: string): string {
  const key = apiKey || getApiKey();
  
  if (!key) {
    throw new Error("FLOWBIT_API_KEY is not configured. Cannot generate App-Secret header.");
  }

  // Get current timestamp in minutes (Unix epoch)
  const timestampToMinute = Math.floor(Date.now() / 1000 / 60);
  
  // Generate plain secret: '{apiKey}-{timestamp}'
  const plainSecret = `${key}-${timestampToMinute}`;
  
  // Hash using SHA256
  const hashedSecret = sha256(plainSecret);
  
  return hashedSecret;
}

/**
 * Get headers object with App-Secret included
 * Convenience function for making authenticated requests to Next.js APIs
 * 
 * @param additionalHeaders - Optional additional headers to include
 * @param apiKey - Optional API key (defaults to FLOWBIT_API_KEY env var)
 * @returns Headers object with App-Secret included
 */
export function getAppSecretHeaders(
  additionalHeaders: Record<string, string> = {},
  apiKey?: string
): Record<string, string> {
  const appSecret = generateAppSecretHeader(apiKey);
  
  return {
    ...additionalHeaders,
    "App-Secret": appSecret,
  };
}

/**
 * AppSecretService class for object-oriented usage
 */
export class AppSecretService {
  private apiKey: string;

  constructor(apiKey?: string) {
    const key = apiKey || getApiKey();
    if (!key) {
      throw new Error("FLOWBIT_API_KEY is not configured. Cannot initialize AppSecretService.");
    }
    this.apiKey = key;
  }

  /**
   * Generate App-Secret header value
   * @returns The hashed App-Secret value
   */
  generateSecret(): string {
    return generateAppSecretHeader(this.apiKey);
  }

  /**
   * Get headers object with App-Secret included
   * @param additionalHeaders - Optional additional headers to include
   * @returns Headers object with App-Secret included
   */
  getHeaders(additionalHeaders: Record<string, string> = {}): Record<string, string> {
    return getAppSecretHeaders(additionalHeaders, this.apiKey);
  }
}
