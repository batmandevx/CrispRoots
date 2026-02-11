import { InvocationContext } from "@azure/functions";

interface FetchOptions {
  maxRetries?: number;
  timeoutMs?: number;
  initialRetryDelayMs?: number;
}

interface FetchError extends Error {
  name: string;
}

/**
 * Utility function for fetch with timeout and retry logic
 * Consolidates duplicate implementations from LLMDocumentTrigger and LangflowXmlClient
 */
export async function fetchWithRetry(
  url: string, 
  options: RequestInit, 
  context: InvocationContext,
  fetchOptions: FetchOptions = {}
): Promise<Response> {
  const {
    maxRetries = 3,
    timeoutMs = 30000,
    initialRetryDelayMs = 1000
  } = fetchOptions;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    let timeoutId: NodeJS.Timeout | undefined;
    
    try {
      const controller = new AbortController();
      timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      
      const response = await fetch(url, {
        ...options,
        signal: controller.signal
      });
      
      clearTimeout(timeoutId);
      return response;
      
    } catch (error) {
      // Ensure timeout is cleared in error paths
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
      
      const fetchError = error as FetchError;
      const isLastAttempt = attempt === maxRetries;
      
      if (fetchError.name === 'AbortError') {
        context.log(`⏱️ Request timeout on attempt ${attempt}/${maxRetries}`);
      } else {
        context.log(`❌ Network error on attempt ${attempt}/${maxRetries}: ${fetchError.message}`);
      }
      
      if (isLastAttempt) {
        throw error;
      }
      
      // Exponential backoff: 1s, 2s, 4s
      const delayMs = initialRetryDelayMs * Math.pow(2, attempt - 1);
      context.log(`⏳ Retrying in ${delayMs}ms...`);
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
  
  throw new Error('Max retries exceeded');
}

/**
 * Validates that a URL uses HTTPS protocol
 */
export function validateHttpsUrl(url: string): void {
  if (!url.startsWith('https://')) {
    throw new Error(`URL must use HTTPS protocol. Got: ${url}`);
  }
}