import { InvocationContext } from "@azure/functions";

export interface RetryOptions {
  maxAttempts: number;
  delayMs: number;
  operationName: string;
}

/**
 * Retry helper for cheap operations
 * Retries internally, does NOT throw until all attempts exhausted
 */
export class RetryHelper {
  static async retryOperation<T>(
    context: InvocationContext,
    operation: () => Promise<T>,
    options: RetryOptions
  ): Promise<T> {
    const { maxAttempts, delayMs, operationName } = options;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        context.log(`🔄 ${operationName} (attempt ${attempt}/${maxAttempts})...`);
        const result = await operation();

        if (attempt > 1) {
          context.log(`✅ ${operationName} succeeded on attempt ${attempt}/${maxAttempts}`);
        }

        return result;
      } catch (error: any) {
        const errorDetails = error.message || error.code || error.statusCode || 'Unknown error';
        const statusInfo = error.statusCode ? ` (Status: ${error.statusCode})` : '';
        const codeInfo = error.code ? ` [${error.code}]` : '';
        
        if (attempt < maxAttempts) {
          context.warn(
            `⚠️ ${operationName} failed on attempt ${attempt}/${maxAttempts}${statusInfo}${codeInfo}: ${errorDetails}. ` +
            `Retrying in ${delayMs}ms...`
          );
          await new Promise(resolve => setTimeout(resolve, delayMs));
        } else {
          context.error(
            `❌ ${operationName} failed after ${maxAttempts} attempts${statusInfo}${codeInfo}: ${errorDetails}`
          );
          throw error;
        }
      }
    }

    throw new Error(`${operationName} failed after ${maxAttempts} attempts`);
  }
}
