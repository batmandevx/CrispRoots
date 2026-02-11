import { Tiktoken, get_encoding } from 'tiktoken';

export interface TokenCount {
  systemTokens: number;
  userTokens: number;
  totalTokens: number;
  encoding: string;
}

export interface CostEstimate {
  inputCost: number;
  outputCost: number;
  totalCost: number;
  currency: string;
}

interface ModelPricing {
  inputPer1K: number;
  outputPer1K: number;
}

/**
 * Token counting using OpenAI's tiktoken library
 * - cl100k_base encoding for GPT-4/GPT-3.5-turbo
 * - o200k_base encoding for GPT-4o/o1 models
 */
export class TokenCounter {
  private encoders: Map<string, Tiktoken> = new Map();

  constructor() {
    // Initialize common encoders
    this.encoders.set('cl100k_base', get_encoding('cl100k_base'));
    try {
      this.encoders.set('o200k_base', get_encoding('o200k_base'));
    } catch {
      // o200k_base might not be available in all tiktoken versions
    }
  }

  /**
   * Count tokens in text
   */
  countTokens(text: string, encoding: string = 'cl100k_base'): number {
    const encoder = this.encoders.get(encoding);
    if (!encoder) {
      // Fallback to cl100k_base if requested encoding not available
      const fallbackEncoder = this.encoders.get('cl100k_base');
      if (!fallbackEncoder) {
        throw new Error(`No encoder available`);
      }
      const tokens = fallbackEncoder.encode(text);
      return tokens.length;
    }

    const tokens = encoder.encode(text);
    return tokens.length;
  }

  /**
   * Count tokens in a prompt object (system + user)
   */
  countPromptTokens(
    systemPrompt: string,
    userPrompt: string,
    encoding: string = 'cl100k_base'
  ): TokenCount {
    // System prompt tokens
    const systemTokens = this.countTokens(systemPrompt, encoding);

    // User prompt tokens
    const userTokens = this.countTokens(userPrompt, encoding);

    // Message overhead (OpenAI format)
    // Each message has ~3-4 tokens of overhead
    const overhead = 7;

    return {
      systemTokens,
      userTokens,
      totalTokens: systemTokens + userTokens + overhead,
      encoding
    };
  }

  /**
   * Estimate cost based on token count
   */
  estimateCost(
    inputTokens: number,
    outputTokens: number,
    model: string = 'gpt-4'
  ): CostEstimate {
    const pricing = this.getModelPricing(model);

    return {
      inputCost: (inputTokens / 1000) * pricing.inputPer1K,
      outputCost: (outputTokens / 1000) * pricing.outputPer1K,
      totalCost: ((inputTokens / 1000) * pricing.inputPer1K) +
        ((outputTokens / 1000) * pricing.outputPer1K),
      currency: 'USD'
    };
  }

  private getModelPricing(model: string): ModelPricing {
    const pricing: Record<string, ModelPricing> = {
      'gpt-4': { inputPer1K: 0.03, outputPer1K: 0.06 },
      'gpt-4-turbo': { inputPer1K: 0.01, outputPer1K: 0.03 },
      'gpt-4o': { inputPer1K: 0.0025, outputPer1K: 0.01 },
      'gpt-3.5-turbo': { inputPer1K: 0.0005, outputPer1K: 0.0015 },
      'llama-3.3-70b-versatile': { inputPer1K: 0.00059, outputPer1K: 0.00079 },
      'groq-llama': { inputPer1K: 0.00059, outputPer1K: 0.00079 },
    };

    return pricing[model] || pricing['gpt-4'];
  }

  /**
   * Dispose of encoders to free memory
   */
  dispose(): void {
    for (const encoder of this.encoders.values()) {
      encoder.free();
    }
    this.encoders.clear();
  }
}
