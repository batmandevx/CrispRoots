/**
 * API Client Base - Base class for HTTP API clients
 * @module services/approval/api/ApiClientBase
 */

import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import { InvocationContext } from '@azure/functions';
import { ApiClientConfig, ApiResponse, ApiError } from '../types';
import { generateAppSecretHeader } from '../../AppSecretService';

/**
 * Default API client configuration
 */
const DEFAULT_CONFIG: Partial<ApiClientConfig> = {
  timeoutMs: 30000,
  maxRetries: 3,
  retryDelayMs: 1000,
};

/**
 * Base API Client
 * Provides common HTTP functionality with retry logic and error handling
 */
export abstract class ApiClientBase {
  protected readonly config: Required<ApiClientConfig>;
  protected readonly client: AxiosInstance;
  protected readonly context?: InvocationContext;

  constructor(config: ApiClientConfig, context?: InvocationContext) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config,
    } as Required<ApiClientConfig>;

    this.context = context;

    // Create axios instance
    this.client = axios.create({
      baseURL: this.config.baseUrl,
      timeout: this.config.timeoutMs,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    // Add request interceptor for auth headers
    this.client.interceptors.request.use((requestConfig) => {
      // Add API key header
      requestConfig.headers['x-api-key'] = this.config.apiKey;

      // Add App-Secret header for time-based auth
      requestConfig.headers['App-Secret'] = generateAppSecretHeader(this.config.apiKey);

      return requestConfig;
    });
  }

  /**
   * Make HTTP GET request with retry logic
   */
  protected async get<T>(
    path: string,
    params?: Record<string, string | number | boolean>
  ): Promise<ApiResponse<T>> {
    return this.requestWithRetry<T>({
      method: 'GET',
      url: path,
      params,
    });
  }

  /**
   * Make HTTP POST request with retry logic
   */
  protected async post<T>(path: string, data?: unknown): Promise<ApiResponse<T>> {
    return this.requestWithRetry<T>({
      method: 'POST',
      url: path,
      data,
    });
  }

  /**
   * Make HTTP request with retry logic
   */
  private async requestWithRetry<T>(config: AxiosRequestConfig): Promise<ApiResponse<T>> {
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= this.config.maxRetries; attempt++) {
      try {
        this.log(`API Request [${attempt}/${this.config.maxRetries}]: ${config.method} ${config.url}`);

        const response: AxiosResponse = await this.client.request(config);

        // Check for successful response
        if (response.status >= 200 && response.status < 300) {
          return this.normalizeResponse<T>(response);
        }

        // Non-2xx status - throw to trigger retry
        throw new Error(`API returned status ${response.status}`);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        const isLastAttempt = attempt === this.config.maxRetries;

        // Log error details
        if (axios.isAxiosError(error) && error.response) {
          this.logError(
            `Request failed [${attempt}/${this.config.maxRetries}]: Status ${error.response.status}`
          );
        } else {
          this.logError(`Request failed [${attempt}/${this.config.maxRetries}]: ${lastError.message}`);
        }

        // Retry if not last attempt
        if (!isLastAttempt) {
          const delay = this.config.retryDelayMs * attempt; // Exponential backoff
          this.log(`Retrying in ${delay}ms...`);
          await this.sleep(delay);
        }
      }
    }

    // All retries failed
    return {
      success: false,
      error: {
        code: 'REQUEST_FAILED',
        message: lastError?.message ?? 'Request failed after all retries',
      },
    };
  }

  /**
   * Normalize API response to consistent format
   */
  private normalizeResponse<T>(response: AxiosResponse): ApiResponse<T> {
    const data = response.data;

    // If response is already in ApiResponse format
    if (data && typeof data === 'object' && 'success' in data) {
      return data as ApiResponse<T>;
    }

    // Wrap raw data
    return {
      success: true,
      data: data as T,
    };
  }

  /**
   * Sleep utility
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Log message
   */
  protected log(message: string): void {
    const formatted = `[${this.constructor.name}] ${message}`;
    if (this.context) {
      this.context.log(formatted);
    }
  }

  /**
   * Log error
   */
  protected logError(message: string): void {
    const formatted = `[${this.constructor.name}] ${message}`;
    if (this.context) {
      this.context.error(formatted);
    } else {
      console.error(formatted);
    }
  }
}
