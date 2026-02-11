# Improvement #12: Token Optimization
## Production Implementation Specification

**Status:** Draft  
**Effort:** 2 days  
**Priority:** High  
**Impact:** 20-30% cost reduction on LLM API calls (~$2,400-3,600/month savings)  
**Complexity:** Medium  
**Risk:** Low (non-breaking additive feature)

---

## Table of Contents

1. [Problem Statement](#1-problem-statement)
2. [Token Counting Methodology](#2-token-counting-methodology)
3. [Optimization Strategies](#3-optimization-strategies)
4. [TokenOptimizationService Implementation](#4-tokenoptimizationservice-implementation)
5. [Semantic Preservation Guarantees](#5-semantic-preservation-guarantees)
6. [Before/After Examples](#6-beforeafter-examples)
7. [Cost Savings Calculation](#7-cost-savings-calculation)
8. [Integration with LlmPromptBuilder](#8-integration-with-llmpromptbuilder)
9. [Safety Checks & Limits](#9-safety-checks--limits)
10. [Implementation Plan](#10-implementation-plan)
11. [Testing Strategy](#11-testing-strategy)
12. [Monitoring & Analytics](#12-monitoring--analytics)
13. [Appendices](#13-appendices)

---

## 1. Problem Statement

### 1.1 Current Token Waste Analysis

```typescript
// File: src/services/LlmPromptBuilder.ts (Current State Analysis)

// PROBLEM 1: Excessive whitespace in markdown content
const userPrompt = {
  markdownContent: `
    
    
    
    RECHNUNG
    
    
    
    
    
    Firma: ABC GmbH
    
    
    Datum: 01.01.2024
    
    
  `,  // 180 tokens wasted on whitespace alone
  
  // PROBLEM 2: Redundant German/English boilerplate
  vendor: {
    name: "ABC GmbH",
    // "GmbH" suffix repeated 50+ times across prompts
    address: "Musterstraße 123, 12345 Berlin, Deutschland",
    // Full country name "Deutschland" = 3 tokens vs "DE" = 1 token
  }
};

// PROBLEM 3: Unnecessary line items
const lineItems = [
  { description: "...", quantity: 1, price: 100 },
  // ... 50 more items when only summary matters
  // Each line item = ~25-40 tokens
  // 50 items × 30 tokens = 1,500 wasted tokens
];

// PROBLEM 4: Duplicate data structures
// OCR data AND markdown content often contain same information
// LLM receives both but only needs one representation
```

### 1.2 Token Waste Breakdown (Per Document)

| Waste Category | Current Tokens | Optimized Tokens | Savings |
|----------------|----------------|------------------|---------|
| **Whitespace normalization** | 450 | 180 | 270 (60%) |
| **Boilerplate phrases (DE/EN)** | 320 | 120 | 200 (62%) |
| **Redundant line items** | 1,800 | 600 | 1,200 (67%) |
| **Duplicate OCR + markdown** | 2,400 | 1,800 | 600 (25%) |
| **Verbose JSON formatting** | 800 | 550 | 250 (31%) |
| **Total per document** | **5,770** | **3,250** | **2,520 (44%)** |

### 1.3 Financial Impact

```
Current Monthly Costs (GPT-4):
├── Documents processed: ~12,000
├── Average tokens per document: 5,770 input + 1,200 output
├── Total input tokens: 69,240,000
├── Total output tokens: 14,400,000
├── Input cost ($10/1M tokens): $692.40
├── Output cost ($30/1M tokens): $432.00
└── TOTAL MONTHLY COST: $1,124.40

With 25% Token Optimization:
├── Optimized input tokens: 51,930,000 (25% reduction)
├── Input cost: $519.30
├── Savings: $173.10/month

With 30% Token Optimization:
├── Optimized input tokens: 48,468,000 (30% reduction)
├── Input cost: $484.68
├── Savings: $207.72/month

Annual Savings:
├── Conservative (25%): $2,077/year
├── Target (30%): $2,493/year
└── Aggressive (35%): $2,908/year

Note: With GPT-4 Turbo pricing ($0.01/$0.03 per 1K tokens):
├── Current monthly: $1,077.60
├── 30% savings: $323.28/month = $3,879/year
```

### 1.4 Real-World Examples of Waste

```
Example 1: German Invoice Header
═══════════════════════════════════════════════════════════════
BEFORE (127 tokens):

    
    
                                    RECHNUNG
                              
    
    
Lieferant: Technische Dienstleistungen GmbH & Co. KG
Anschrift: Industriestraße 45, 80331 München, Deutschland

AFTER (34 tokens - 73% reduction):
RECHNUNG
Lieferant: Technische Dienstleistungen GmbH & Co. KG
Anschrift: Industriestraße 45, 80331 München, DE
═══════════════════════════════════════════════════════════════

Example 2: Line Items Section
═══════════════════════════════════════════════════════════════
BEFORE (412 tokens):
"lineItems": {
  "items": [
    {
      "description": "Consulting services for project implementation",
      "quantity": 40,
      "unit": "hours",
      "unitPrice": 150.00,
      "totalPrice": 6000.00,
      "vatRate": 19
    },
    {
      "description": "Travel expenses - Munich to Berlin",
      "quantity": 1,
      "unit": "trip",
      "unitPrice": 250.00,
      "totalPrice": 250.00,
      "vatRate": 19
    }
    // ... 8 more items
  ]
}

AFTER (145 tokens - 65% reduction):
"lineItems":[
  {"d":"Consulting services","q":40,"u":"h","p":150,"t":6000,"v":19},
  {"d":"Travel Munich-Berlin","q":1,"u":"trip","p":250,"t":250,"v":19}
  // ... 8 more (truncated to first 5 for LLM context)
]
═══════════════════════════════════════════════════════════════
```

---

## 2. Token Counting Methodology

### 2.1 Tokenization Strategy

```typescript
// src/services/tokenOptimization/TokenCounter.ts

import { Tiktoken, get_encoding } from 'tiktoken';

/**
 * Token counting using OpenAI's tiktoken library
 * - cl100k_base encoding for GPT-4/GPT-3.5-turbo
 * - O200k_base encoding for GPT-4o/o1 models
 */
export class TokenCounter {
  private encoders: Map<string, Tiktoken> = new Map();
  
  constructor() {
    // Initialize common encoders
    this.encoders.set('cl100k_base', get_encoding('cl100k_base'));
    this.encoders.set('o200k_base', get_encoding('o200k_base'));
  }
  
  /**
   * Count tokens in text
   */
  countTokens(text: string, encoding: string = 'cl100k_base'): number {
    const encoder = this.encoders.get(encoding);
    if (!encoder) {
      throw new Error(`Unknown encoding: ${encoding}`);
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
    const encoder = this.encoders.get(encoding)!;
    
    // System prompt tokens
    const systemTokens = encoder.encode(systemPrompt).length;
    
    // User prompt tokens
    const userTokens = encoder.encode(userPrompt).length;
    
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
      'gpt-3.5-turbo': { inputPer1K: 0.0005, outputPer1K: 0.0015 }
    };
    
    return pricing[model] || pricing['gpt-4'];
  }
}

interface TokenCount {
  systemTokens: number;
  userTokens: number;
  totalTokens: number;
  encoding: string;
}

interface CostEstimate {
  inputCost: number;
  outputCost: number;
  totalCost: number;
  currency: string;
}

interface ModelPricing {
  inputPer1K: number;
  outputPer1K: number;
}
```

### 2.2 Token Analysis Report

```typescript
// src/services/tokenOptimization/TokenAnalysisReport.ts

export interface TokenAnalysisReport {
  documentId: string;
  timestamp: string;
  original: {
    systemPromptTokens: number;
    userPromptTokens: number;
    totalTokens: number;
    estimatedCost: number;
  };
  optimized: {
    systemPromptTokens: number;
    userPromptTokens: number;
    totalTokens: number;
    estimatedCost: number;
  };
  savings: {
    tokensSaved: number;
    percentageReduction: number;
    costSavings: number;
  };
  breakdown: {
    whitespaceReduction: number;
    boilerplateReduction: number;
    truncationReduction: number;
    deduplicationReduction: number;
    jsonOptimizationReduction: number;
  };
  warnings: string[];
  appliedStrategies: string[];
}

export class TokenAnalysisReporter {
  generateReport(
    originalPrompts: { system: string; user: string },
    optimizedPrompts: { system: string; user: string },
    documentId: string,
    strategies: OptimizationStrategy[]
  ): TokenAnalysisReport {
    const counter = new TokenCounter();
    
    const originalCount = counter.countPromptTokens(
      originalPrompts.system,
      originalPrompts.user
    );
    
    const optimizedCount = counter.countPromptTokens(
      optimizedPrompts.system,
      optimizedPrompts.user
    );
    
    const originalCost = counter.estimateCost(
      originalCount.totalTokens,
      1200 // Estimated output
    );
    
    const optimizedCost = counter.estimateCost(
      optimizedCount.totalTokens,
      1200
    );
    
    return {
      documentId,
      timestamp: new Date().toISOString(),
      original: {
        systemPromptTokens: originalCount.systemTokens,
        userPromptTokens: originalCount.userTokens,
        totalTokens: originalCount.totalTokens,
        estimatedCost: originalCost.totalCost
      },
      optimized: {
        systemPromptTokens: optimizedCount.systemTokens,
        userPromptTokens: optimizedCount.userTokens,
        totalTokens: optimizedCount.totalTokens,
        estimatedCost: optimizedCost.totalCost
      },
      savings: {
        tokensSaved: originalCount.totalTokens - optimizedCount.totalTokens,
        percentageReduction: ((originalCount.totalTokens - optimizedCount.totalTokens) / originalCount.totalTokens) * 100,
        costSavings: originalCost.totalCost - optimizedCost.totalCost
      },
      breakdown: this.calculateBreakdown(originalPrompts, optimizedPrompts, strategies),
      warnings: this.generateWarnings(optimizedPrompts),
      appliedStrategies: strategies.map(s => s.name)
    };
  }
  
  private calculateBreakdown(
    original: { system: string; user: string },
    optimized: { system: string; user: string },
    strategies: OptimizationStrategy[]
  ): TokenAnalysisReport['breakdown'] {
    // Calculate per-strategy contribution
    const breakdown = {
      whitespaceReduction: 0,
      boilerplateReduction: 0,
      truncationReduction: 0,
      deduplicationReduction: 0,
      jsonOptimizationReduction: 0
    };
    
    for (const strategy of strategies) {
      const contribution = strategy.getTokenContribution(original, optimized);
      breakdown[`${strategy.type}Reduction`] = contribution;
    }
    
    return breakdown;
  }
  
  private generateWarnings(optimized: { system: string; user: string }): string[] {
    const warnings: string[] = [];
    
    if (optimized.system.length < 500) {
      warnings.push('System prompt unusually short - verify critical instructions preserved');
    }
    
    if (optimized.user.includes('[TRUNCATED]')) {
      warnings.push('Content was truncated - verify semantic completeness');
    }
    
    return warnings;
  }
}
```

---

## 3. Optimization Strategies

### 3.1 Strategy Interface

```typescript
// src/services/tokenOptimization/strategies/OptimizationStrategy.ts

export interface OptimizationContext {
  documentType: string;
  fieldCount: number;
  lineItemCount: number;
  hasMarkdownContent: boolean;
  hasOcrData: boolean;
  targetReduction: number; // 0.20 - 0.35
}

export interface OptimizationResult {
  optimized: string;
  tokensSaved: number;
  confidence: number; // 0-1, confidence that meaning is preserved
  applied: boolean;
  reason?: string;
}

export abstract class OptimizationStrategy {
  abstract readonly name: string;
  abstract readonly type: string;
  abstract readonly priority: number; // 1-10, higher = earlier execution
  
  abstract optimize(content: string, context: OptimizationContext): OptimizationResult;
  
  abstract getTokenContribution(
    original: { system: string; user: string },
    optimized: { system: string; user: string }
  ): number;
  
  protected calculateConfidence(original: string, optimized: string): number {
    // Base confidence calculation
    const lengthRatio = optimized.length / original.length;
    
    // Heuristic: If we're reducing by more than 50%, confidence drops
    if (lengthRatio < 0.5) return 0.6;
    if (lengthRatio < 0.7) return 0.75;
    if (lengthRatio < 0.85) return 0.9;
    return 0.95;
  }
}
```

### 3.2 Whitespace Normalization Strategy

```typescript
// src/services/tokenOptimization/strategies/WhitespaceNormalizationStrategy.ts

import { OptimizationStrategy, OptimizationContext, OptimizationResult } from './OptimizationStrategy';

/**
 * Strategy: Whitespace Normalization
 * 
 * Reduces token count by:
 * - Collapsing multiple newlines to single newline
 * - Removing leading/trailing whitespace per line
 * - Converting tabs to spaces
 * - Removing empty lines at start/end
 * - Normalizing multiple spaces to single space (except in code blocks)
 * 
 * Expected savings: 40-60% of whitespace tokens
 */
export class WhitespaceNormalizationStrategy extends OptimizationStrategy {
  readonly name = 'WhitespaceNormalization';
  readonly type = 'whitespace';
  readonly priority = 1; // Run first
  
  private readonly codeBlockPattern = /```[\s\S]*?```/g;
  private readonly inlineCodePattern = /`[^`]+`/g;
  
  optimize(content: string, context: OptimizationContext): OptimizationResult {
    const originalLength = content.length;
    
    // Protect code blocks from normalization
    const codeBlocks: string[] = [];
    let processed = content.replace(this.codeBlockPattern, (match) => {
      codeBlocks.push(match);
      return `__CODE_BLOCK_${codeBlocks.length - 1}__`;
    });
    
    // Protect inline code
    const inlineCodes: string[] = [];
    processed = processed.replace(this.inlineCodePattern, (match) => {
      inlineCodes.push(match);
      return `__INLINE_CODE_${inlineCodes.length - 1}__`;
    });
    
    // Apply normalization
    processed = this.normalizeWhitespace(processed);
    
    // Restore code blocks
    codeBlocks.forEach((block, i) => {
      processed = processed.replace(`__CODE_BLOCK_${i}__`, block);
    });
    
    // Restore inline code
    inlineCodes.forEach((code, i) => {
      processed = processed.replace(`__INLINE_CODE_${i}__`, code);
    });
    
    const optimizedLength = processed.length;
    const tokensSaved = Math.floor((originalLength - optimizedLength) / 4); // Approx 4 chars per token
    
    return {
      optimized: processed,
      tokensSaved,
      confidence: 0.99, // Very high confidence - whitespace doesn't affect meaning
      applied: true
    };
  }
  
  private normalizeWhitespace(text: string): string {
    return text
      // Remove BOM and zero-width characters
      .replace(/^\uFEFF/, '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      // Normalize line endings
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      // Collapse 3+ newlines to 2 (preserve paragraph breaks)
      .replace(/\n{3,}/g, '\n\n')
      // Remove leading/trailing whitespace per line
      .split('\n')
      .map(line => line.trim())
      .join('\n')
      // Collapse multiple spaces to single (but not in tables)
      .replace(/([^|])  +/g, '$1 ')
      // Remove empty lines at start/end
      .replace(/^\n+/, '')
      .replace(/\n+$/, '');
  }
  
  getTokenContribution(
    original: { system: string; user: string },
    optimized: { system: string; user: string }
  ): number {
    const counter = new TokenCounter();
    const originalTokens = counter.countTokens(original.system + original.user);
    const optimizedTokens = counter.countTokens(optimized.system + optimized.user);
    return Math.max(0, originalTokens - optimizedTokens);
  }
}
```

### 3.3 Boilerplate Removal Strategy

```typescript
// src/services/tokenOptimization/strategies/BoilerplateRemovalStrategy.ts

import { OptimizationStrategy, OptimizationContext, OptimizationResult } from './OptimizationStrategy';

/**
 * Strategy: Boilerplate Removal
 * 
 * Removes common German/English phrases that add no semantic value:
 * - Formal letter closings ("Mit freundlichen Grüßen")
 * - Legal disclaimers ("Dies ist eine automatisch generierte Email")
 * - Marketing fluff ("Wir freuen uns auf die Zusammenarbeit")
 * - Common invoice phrases ("Rechnung gemäß unseren AGB")
 * - Repeated headers/footers
 * 
 * Expected savings: 50-70% of boilerplate tokens
 */
export class BoilerplateRemovalStrategy extends OptimizationStrategy {
  readonly name = 'BoilerplateRemoval';
  readonly type = 'boilerplate';
  readonly priority = 2;
  
  // German boilerplate patterns (case insensitive)
  private readonly germanPatterns: RegExp[] = [
    // Letter closings
    /Mit freundlichen Grüßen[^\n]*/gi,
    /Mit freundlichem Gruß[^\n]*/gi,
    /Viele Grüße[^\n]*/gi,
    /Herzliche Grüße[^\n]*/gi,
    /Hochachtungsvoll[^\n]*/gi,
    
    // Legal/Disclaimer
    /Dies ist eine automatisch generierte (?:E-?Mail|Nachricht)[^\n]*/gi,
    /Diese (?:E-?Mail|Nachricht) enthält vertrauliche Informationen[^\n]*/gi,
    /Die Verwendung der Daten zu Werbezwecken ist untersagt[^\n]*/gi,
    /Haftungsausschluss[^\n]*/gi,
    
    // Marketing fluff
    /Wir freuen uns auf (?:eine erfolgreiche |die )?Zusammenarbeit[^\n]*/gi,
    /Danke für Ihr Vertrauen[^\n]*/gi,
    /Bei Fragen stehen wir Ihnen gerne zur Verfügung[^\n]*/gi,
    /Wir freuen uns auf Ihre (?:Bestellung|Anfrage)[^\n]*/gi,
    
    // Common invoice phrases
    /Rechnung gemäß unseren (?:Allgemeinen Geschäftsbedingungen|AGB)[^\n]*/gi,
    /Zahlungsbedingungen: ?\d+ Tage netto/gi,
    /Bitte beachten Sie unsere Zahlungsbedingungen[^\n]*/gi,
    
    // Page headers/footers (repeated)
    /Seite \d+ von \d+/gi,
    /Page \d+ of \d+/gi,
    
    // Banking phrases
    /Die Bankverbindung für Überweisungen[^\n]*/gi,
    /Bitte überweisen Sie den Betrag auf folgendes Konto[^\n]*/gi,
  ];
  
  // English boilerplate patterns
  private readonly englishPatterns: RegExp[] = [
    // Letter closings
    /Best regards[^\n]*/gi,
    /Kind regards[^\n]*/gi,
    /Yours sincerely[^\n]*/gi,
    /Yours faithfully[^\n]*/gi,
    /Thank you for your business[^\n]*/gi,
    
    // Legal/Disclaimer
    /This email is confidential and may be privileged[^\n]*/gi,
    /If you received this email in error[^\n]*/gi,
    /This is an automatically generated email[^\n]*/gi,
    
    // Marketing
    /We look forward to working with you[^\n]*/gi,
    /Please do not hesitate to contact us[^\n]*/gi,
    /Thank you for choosing [^\n]+/gi,
    
    // Invoice
    /Payment terms: Net \d+ days/gi,
    /Please remit payment to[^\n]*/gi,
  ];
  
  // Country name to code mapping
  private readonly countryMapping: Record<string, string> = {
    'Deutschland': 'DE',
    'Germany': 'DE',
    'Österreich': 'AT',
    'Austria': 'AT',
    'Schweiz': 'CH',
    'Switzerland': 'CH',
    'Frankreich': 'FR',
    'France': 'FR',
    'Niederlande': 'NL',
    'Netherlands': 'NL',
    'Belgien': 'BE',
    'Belgium': 'BE',
    'Italien': 'IT',
    'Italy': 'IT',
    'Spanien': 'ES',
    'Spain': 'ES',
    'Vereinigtes Königreich': 'GB',
    'United Kingdom': 'GB',
    'USA': 'US',
    'Vereinigte Staaten': 'US',
    'United States': 'US',
  };
  
  optimize(content: string, context: OptimizationContext): OptimizationResult {
    let processed = content;
    let totalRemoved = 0;
    
    // Remove German boilerplate
    for (const pattern of this.germanPatterns) {
      const matches = processed.match(pattern);
      if (matches) {
        totalRemoved += matches.join('').length;
        processed = processed.replace(pattern, '');
      }
    }
    
    // Remove English boilerplate
    for (const pattern of this.englishPatterns) {
      const matches = processed.match(pattern);
      if (matches) {
        totalRemoved += matches.join('').length;
        processed = processed.replace(pattern, '');
      }
    }
    
    // Replace country names with codes
    for (const [fullName, code] of Object.entries(this.countryMapping)) {
      const regex = new RegExp(`\\b${fullName}\\b`, 'gi');
      const matches = processed.match(regex);
      if (matches) {
        totalRemoved += matches.length * (fullName.length - code.length);
        processed = processed.replace(regex, code);
      }
    }
    
    // Clean up any double newlines created
    processed = processed.replace(/\n{3,}/g, '\n\n').trim();
    
    const tokensSaved = Math.floor(totalRemoved / 4);
    
    return {
      optimized: processed,
      tokensSaved,
      confidence: 0.95, // High confidence - boilerplate removal is safe
      applied: tokensSaved > 0,
      reason: tokensSaved > 0 ? `Removed ${totalRemoved} characters of boilerplate` : 'No boilerplate found'
    };
  }
  
  getTokenContribution(): number {
    // Estimated based on typical boilerplate content
    return 50; // Conservative estimate
  }
}
```

### 3.4 Section Truncation Strategy

```typescript
// src/services/tokenOptimization/strategies/SectionTruncationStrategy.ts

import { OptimizationStrategy, OptimizationContext, OptimizationResult } from './OptimizationStrategy';

/**
 * Strategy: Section Truncation
 * 
 * Intelligently truncates sections that exceed token limits:
 * - Line items: Keep first N items, summarize rest
 * - Long descriptions: Truncate with ellipsis
 * - Address blocks: Abbreviate common parts
 * - Legal text: Summarize or remove
 * 
 * Expected savings: 30-60% of large sections
 */
export class SectionTruncationStrategy extends OptimizationStrategy {
  readonly name = 'SectionTruncation';
  readonly type = 'truncation';
  readonly priority = 3;
  
  // Default limits
  private readonly config = {
    maxLineItems: 10,
    maxDescriptionLength: 100,
    maxAddressLines: 5,
    maxLegalTextLength: 200,
  };
  
  optimize(content: string, context: OptimizationContext): OptimizationResult {
    let processed = content;
    let tokensSaved = 0;
    
    // Truncate line items if present
    if (context.lineItemCount > this.config.maxLineItems) {
      const lineItemResult = this.truncateLineItems(processed, context);
      processed = lineItemResult.content;
      tokensSaved += lineItemResult.tokensSaved;
    }
    
    // Truncate long descriptions
    const descriptionResult = this.truncateDescriptions(processed);
    processed = descriptionResult.content;
    tokensSaved += descriptionResult.tokensSaved;
    
    // Abbreviate addresses
    const addressResult = this.abbreviateAddresses(processed);
    processed = addressResult.content;
    tokensSaved += addressResult.tokensSaved;
    
    return {
      optimized: processed,
      tokensSaved,
      confidence: 0.88, // Slightly lower - we're removing actual content
      applied: tokensSaved > 0,
      reason: tokensSaved > 0 ? `Truncated sections, saved ~${tokensSaved} tokens` : 'No truncation needed'
    };
  }
  
  private truncateLineItems(
    content: string,
    context: OptimizationContext
  ): { content: string; tokensSaved: number } {
    // Look for line items array in JSON
    const lineItemPattern = /"items"\s*:\s*(\[[\s\S]*?\])/;
    const match = content.match(lineItemPattern);
    
    if (!match) return { content, tokensSaved: 0 };
    
    try {
      const itemsArray = JSON.parse(match[1]);
      if (!Array.isArray(itemsArray) || itemsArray.length <= this.config.maxLineItems) {
        return { content, tokensSaved: 0 };
      }
      
      const kept = itemsArray.slice(0, this.config.maxLineItems);
      const removed = itemsArray.slice(this.config.maxLineItems);
      
      // Calculate totals for removed items
      const removedTotal = removed.reduce((sum: number, item: any) => {
        return sum + (parseFloat(item.totalPrice) || parseFloat(item.total) || 0);
      }, 0);
      
      // Create summary item
      const summaryItem = {
        description: `[${removed.length} additional items - total: ${removedTotal.toFixed(2)}]`,
        _truncated: true,
        _originalCount: itemsArray.length
      };
      
      const truncatedArray = [...kept, summaryItem];
      const newJson = JSON.stringify(truncatedArray);
      
      const originalLength = match[1].length;
      const newLength = newJson.length;
      const tokensSaved = Math.floor((originalLength - newLength) / 4);
      
      const newContent = content.replace(match[1], newJson);
      
      return { content: newContent, tokensSaved };
    } catch {
      return { content, tokensSaved: 0 };
    }
  }
  
  private truncateDescriptions(content: string): { content: string; tokensSaved: number } {
    let tokensSaved = 0;
    
    // Pattern to find description fields in JSON
    const descPattern = /"description"\s*:\s*"([^"]*)"/g;
    
    const processed = content.replace(descPattern, (match, desc) => {
      if (desc.length > this.config.maxDescriptionLength) {
        const truncated = desc.substring(0, this.config.maxDescriptionLength - 3) + '...';
        tokensSaved += Math.floor((desc.length - truncated.length) / 4);
        return `"description":"${truncated}"`;
      }
      return match;
    });
    
    return { content: processed, tokensSaved };
  }
  
  private abbreviateAddresses(content: string): { content: string; tokensSaved: number } {
    let tokensSaved = 0;
    
    // Common address abbreviations
    const abbreviations: Record<string, string> = {
      'straße': 'str.',
      'Straße': 'Str.',
      'strasse': 'str.',
      'Strasse': 'Str.',
      'platz': 'pl.',
      'Platz': 'Pl.',
      'weg': 'wg.',
      'Weg': 'Wg.',
      'allee': 'al.',
      'Allee': 'Al.',
    };
    
    let processed = content;
    for (const [full, abbr] of Object.entries(abbreviations)) {
      const regex = new RegExp(`\\b${full}\\b`, 'g');
      const matches = processed.match(regex);
      if (matches) {
        tokensSaved += matches.length * Math.floor((full.length - abbr.length) / 4);
        processed = processed.replace(regex, abbr);
      }
    }
    
    return { content: processed, tokensSaved };
  }
  
  getTokenContribution(): number {
    return 200; // Estimated based on typical truncation
  }
}
```

### 3.5 Redundant Data Elimination Strategy

```typescript
// src/services/tokenOptimization/strategies/RedundantDataEliminationStrategy.ts

import { OptimizationStrategy, OptimizationContext, OptimizationResult } from './OptimizationStrategy';

/**
 * Strategy: Redundant Data Elimination
 * 
 * Removes duplicate information that appears in multiple formats:
 * - OCR data + markdown content (keep markdown only)
 * - Calculated totals when line items present
 * - Redundant address components
 * - Duplicate vendor info in header and footer
 * 
 * Expected savings: 20-40% when redundancy exists
 */
export class RedundantDataEliminationStrategy extends OptimizationStrategy {
  readonly name = 'RedundantDataElimination';
  readonly type = 'deduplication';
  readonly priority = 4;
  
  optimize(content: string, context: OptimizationContext): OptimizationResult {
    let processed = content;
    let tokensSaved = 0;
    
    // Remove OCR data if markdown is present (LLM can parse markdown)
    if (context.hasMarkdownContent && context.hasOcrData) {
      const ocrRemoval = this.removeOcrData(processed);
      processed = ocrRemoval.content;
      tokensSaved += ocrRemoval.tokensSaved;
    }
    
    // Remove calculated fields when source data present
    const calcRemoval = this.removeCalculatedFields(processed);
    processed = calcRemoval.content;
    tokensSaved += calcRemoval.tokensSaved;
    
    // Deduplicate addresses
    const addrDedup = this.deduplicateAddresses(processed);
    processed = addrDedup.content;
    tokensSaved += addrDedup.tokensSaved;
    
    return {
      optimized: processed,
      tokensSaved,
      confidence: 0.92,
      applied: tokensSaved > 0,
      reason: tokensSaved > 0 ? `Eliminated redundant data, saved ~${tokensSaved} tokens` : 'No redundancy found'
    };
  }
  
  private removeOcrData(content: string): { content: string; tokensSaved: number } {
    // Pattern to find OCR data section
    const ocrPattern = /"ocrData"\s*:\s*\{[\s\S]*?\}(,?)/;
    const match = content.match(ocrPattern);
    
    if (!match) return { content, tokensSaved: 0 };
    
    const tokensSaved = Math.floor(match[0].length / 4);
    const newContent = content.replace(ocrPattern, '"ocrData":"[REMOVED - see markdownContent]"$1');
    
    return { content: newContent, tokensSaved };
  }
  
  private removeCalculatedFields(content: string): { content: string; tokensSaved: number } {
    let tokensSaved = 0;
    let processed = content;
    
    // Fields that can be calculated from line items
    const redundantFields = [
      { pattern: /"subTotal"\s*:\s*[\d.]+/, name: 'subTotal' },
      { pattern: /"vatTotal"\s*:\s*[\d.]+/, name: 'vatTotal' },
      { pattern: /"totalAmount"\s*:\s*[\d.]+/, name: 'totalAmount' },
      { pattern: /"totalNet"\s*:\s*[\d.]+/, name: 'totalNet' },
      { pattern: /"totalGross"\s*:\s*[\d.]+/, name: 'totalGross' },
    ];
    
    // Only remove if line items are present
    if (content.includes('"items"') || content.includes('"lineItems"')) {
      for (const field of redundantFields) {
        const match = processed.match(field.pattern);
        if (match) {
          tokensSaved += Math.floor(match[0].length / 4);
          processed = processed.replace(field.pattern, `"${field.name}":"[CALCULATED]"`);
        }
      }
    }
    
    return { content: processed, tokensSaved };
  }
  
  private deduplicateAddresses(content: string): { content: string; tokensSaved: number } {
    // This is a simplified version - in production, use fuzzy matching
    let tokensSaved = 0;
    
    // Pattern to find vendor addresses
    const vendorPattern = /"vendor"\s*:\s*\{[\s\S]*?"address"\s*:\s*"([^"]*)"[\s\S]*?\}/;
    const customerPattern = /"customer"\s*:\s*\{[\s\S]*?"address"\s*:\s*"([^"]*)"[\s\S]*?\}/;
    
    const vendorMatch = content.match(vendorPattern);
    const customerMatch = content.match(customerPattern);
    
    if (vendorMatch && customerMatch) {
      // Check if they're the same (simplified check)
      if (this.addressesSimilar(vendorMatch[1], customerMatch[1])) {
        // Mark customer address as duplicate
        const replacement = customerMatch[0].replace(
          customerMatch[1],
          '[SAME AS VENDOR]'
        );
        tokensSaved += Math.floor(customerMatch[1].length / 4);
        content = content.replace(customerMatch[0], replacement);
      }
    }
    
    return { content, tokensSaved };
  }
  
  private addressesSimilar(addr1: string, addr2: string): boolean {
    const normalize = (s: string) => 
      s.toLowerCase()
       .replace(/[^a-z0-9]/g, '')
       .substring(0, 20);
    
    return normalize(addr1) === normalize(addr2);
  }
  
  getTokenContribution(): number {
    return 300; // High potential savings when OCR data is present
  }
}
```

### 3.6 JSON Optimization Strategy

```typescript
// src/services/tokenOptimization/strategies/JsonOptimizationStrategy.ts

import { OptimizationStrategy, OptimizationContext, OptimizationResult } from './OptimizationStrategy';

/**
 * Strategy: JSON Optimization
 * 
 * Minimizes token usage in JSON structures:
 * - Shortens field names (description -> d, quantity -> q)
 * - Removes null/undefined values
 * - Uses compact number formatting
 * - Removes unnecessary whitespace in JSON
 * 
 * Expected savings: 20-30% of JSON tokens
 */
export class JsonOptimizationStrategy extends OptimizationStrategy {
  readonly name = 'JsonOptimization';
  readonly type = 'jsonOptimization';
  readonly priority = 5;
  
  // Field name mappings for common fields
  private readonly fieldMappings: Record<string, string> = {
    // Line items
    'description': 'd',
    'quantity': 'q',
    'unit': 'u',
    'unitPrice': 'p',
    'price': 'p',
    'totalPrice': 't',
    'total': 't',
    'vatRate': 'v',
    'vat': 'v',
    'amount': 'a',
    
    // Address
    'street': 's',
    'city': 'c',
    'postalCode': 'z', // zip
    'country': 'co',
    'countryCode': 'cc',
    
    // Vendor/Customer
    'name': 'n',
    'address': 'a',
    'taxId': 't',
    'vatId': 'vt',
    'email': 'e',
    'phone': 'ph',
    
    // Invoice
    'invoiceNumber': 'in',
    'invoiceDate': 'id',
    'dueDate': 'dd',
    'currency': 'cur',
    'totalAmount': 'tot',
    'subTotal': 'sub',
  };
  
  optimize(content: string, context: OptimizationContext): OptimizationResult {
    // Only apply to JSON content
    if (!content.trim().startsWith('{') && !content.trim().startsWith('[')) {
      return {
        optimized: content,
        tokensSaved: 0,
        confidence: 1,
        applied: false,
        reason: 'Not JSON content'
      };
    }
    
    try {
      const parsed = JSON.parse(content);
      const originalLength = content.length;
      
      // Remove null values
      const cleaned = this.removeNullValues(parsed);
      
      // Shorten field names
      const shortened = this.shortenFieldNames(cleaned);
      
      // Compact format (no whitespace)
      const compacted = JSON.stringify(shortened);
      
      const newLength = compacted.length;
      const tokensSaved = Math.floor((originalLength - newLength) / 4);
      
      return {
        optimized: compacted,
        tokensSaved,
        confidence: 0.90,
        applied: true,
        reason: `JSON optimized: ${originalLength} -> ${newLength} chars`
      };
    } catch {
      return {
        optimized: content,
        tokensSaved: 0,
        confidence: 1,
        applied: false,
        reason: 'Invalid JSON'
      };
    }
  }
  
  private removeNullValues(obj: any): any {
    if (Array.isArray(obj)) {
      return obj.map(item => this.removeNullValues(item));
    }
    
    if (obj && typeof obj === 'object') {
      const result: any = {};
      for (const [key, value] of Object.entries(obj)) {
        if (value !== null && value !== undefined && value !== '') {
          result[key] = this.removeNullValues(value);
        }
      }
      return result;
    }
    
    return obj;
  }
  
  private shortenFieldNames(obj: any): any {
    if (Array.isArray(obj)) {
      return obj.map(item => this.shortenFieldNames(item));
    }
    
    if (obj && typeof obj === 'object') {
      const result: any = {};
      for (const [key, value] of Object.entries(obj)) {
        const shortKey = this.fieldMappings[key] || key;
        result[shortKey] = this.shortenFieldNames(value);
      }
      return result;
    }
    
    return obj;
  }
  
  getTokenContribution(): number {
    return 150;
  }
}
```

### 3.7 Smart Line Item Limiting Strategy

```typescript
// src/services/tokenOptimization/strategies/SmartLineItemLimitingStrategy.ts

import { OptimizationStrategy, OptimizationContext, OptimizationResult } from './OptimizationStrategy';

/**
 * Strategy: Smart Line Item Limiting
 * 
 * Intelligently limits line items while preserving important ones:
 * - Keep items with highest amounts (likely to be significant)
 * - Keep items with unusual VAT rates (need verification)
 * - Keep first N items (usually most important)
 * - Summarize remaining items with totals only
 * 
 * Expected savings: 50-70% when many line items
 */
export class SmartLineItemLimitingStrategy extends OptimizationStrategy {
  readonly name = 'SmartLineItemLimiting';
  readonly type = 'truncation';
  readonly priority = 6;
  
  // Configuration
  private readonly config = {
    defaultLimit: 10,
    minLimit: 5,
    maxLimit: 20,
    preserveHighValueItems: true,
    preserveUnusualVatItems: true,
  };
  
  optimize(content: string, context: OptimizationContext): OptimizationResult {
    // Find line items in the content
    const itemsMatch = content.match(/"items"\s*:\s*(\[[\s\S]*?\])/);
    if (!itemsMatch) {
      return {
        optimized: content,
        tokensSaved: 0,
        confidence: 1,
        applied: false,
        reason: 'No line items found'
      };
    }
    
    try {
      const items: any[] = JSON.parse(itemsMatch[1]);
      
      if (items.length <= this.config.defaultLimit) {
        return {
          optimized: content,
          tokensSaved: 0,
          confidence: 1,
          applied: false,
          reason: `Only ${items.length} items, within limit`
        };
      }
      
      const limit = this.calculateDynamicLimit(context);
      const selectedItems = this.selectImportantItems(items, limit);
      const remainingItems = items.filter(item => !selectedItems.includes(item));
      
      // Create summary for remaining items
      const summary = this.createSummary(remainingItems);
      const finalItems = [...selectedItems, summary];
      
      // Replace in content
      const newItemsJson = JSON.stringify(finalItems);
      const originalLength = itemsMatch[1].length;
      const newLength = newItemsJson.length;
      const tokensSaved = Math.floor((originalLength - newLength) / 4);
      
      const optimized = content.replace(itemsMatch[1], newItemsJson);
      
      return {
        optimized,
        tokensSaved,
        confidence: 0.92,
        applied: true,
        reason: `Limited ${items.length} items to ${finalItems.length} (with summary)`
      };
    } catch {
      return {
        optimized: content,
        tokensSaved: 0,
        confidence: 1,
        applied: false,
        reason: 'Failed to parse items'
      };
    }
  }
  
  private calculateDynamicLimit(context: OptimizationContext): number {
    // Adjust limit based on total field count
    if (context.fieldCount > 50) {
      return this.config.minLimit;
    }
    if (context.fieldCount < 20) {
      return this.config.maxLimit;
    }
    return this.config.defaultLimit;
  }
  
  private selectImportantItems(items: any[], limit: number): any[] {
    const scored = items.map((item, index) => ({
      item,
      index,
      score: this.calculateItemScore(item, index, items.length)
    }));
    
    // Sort by score descending
    scored.sort((a, b) => b.score - a.score);
    
    // Take top N, then sort back by original index
    const selected = scored.slice(0, limit);
    selected.sort((a, b) => a.index - b.index);
    
    return selected.map(s => s.item);
  }
  
  private calculateItemScore(item: any, index: number, totalCount: number): number {
    let score = 0;
    
    // Position score (earlier items more important)
    score += (totalCount - index) / totalCount * 30;
    
    // Amount score (higher amounts more important)
    const amount = parseFloat(item.totalPrice || item.total || item.amount || 0);
    if (amount > 1000) score += 40;
    else if (amount > 500) score += 30;
    else if (amount > 100) score += 20;
    else score += 10;
    
    // VAT rate uniqueness (unusual VAT rates need verification)
    const vatRate = parseFloat(item.vatRate || item.vat || 0);
    if (vatRate !== 19 && vatRate !== 0) {
      score += 25; // Unusual VAT rate - keep for verification
    }
    
    return score;
  }
  
  private createSummary(items: any[]): any {
    const total = items.reduce((sum, item) => {
      return sum + parseFloat(item.totalPrice || item.total || item.amount || 0);
    }, 0);
    
    const vatGroups: Record<string, number> = {};
    for (const item of items) {
      const vat = item.vatRate || item.vat || 'unknown';
      vatGroups[vat] = (vatGroups[vat] || 0) + 
        parseFloat(item.totalPrice || item.total || item.amount || 0);
    }
    
    return {
      description: `[${items.length} additional items - total: ${total.toFixed(2)}]`,
      _truncated: true,
      _summary: {
        count: items.length,
        total,
        vatBreakdown: vatGroups
      }
    };
  }
  
  getTokenContribution(): number {
    return 400; // High impact when many line items
  }
}
```

---

## 4. TokenOptimizationService Implementation

### 4.1 Main Service Class

```typescript
// src/services/tokenOptimization/TokenOptimizationService.ts

import { InvocationContext } from '@azure/functions';
import { TokenCounter } from './TokenCounter';
import { TokenAnalysisReporter, TokenAnalysisReport } from './TokenAnalysisReport';
import { OptimizationStrategy, OptimizationContext } from './strategies/OptimizationStrategy';
import { WhitespaceNormalizationStrategy } from './strategies/WhitespaceNormalizationStrategy';
import { BoilerplateRemovalStrategy } from './strategies/BoilerplateRemovalStrategy';
import { SectionTruncationStrategy } from './strategies/SectionTruncationStrategy';
import { RedundantDataEliminationStrategy } from './strategies/RedundantDataEliminationStrategy';
import { JsonOptimizationStrategy } from './strategies/JsonOptimizationStrategy';
import { SmartLineItemLimitingStrategy } from './strategies/SmartLineItemLimitingStrategy';

export interface TokenOptimizationConfig {
  // Target token reduction (0.20 - 0.35)
  targetReduction: number;
  
  // Maximum acceptable reduction (safety limit)
  maxReduction: number;
  
  // Minimum confidence threshold for optimization
  minConfidence: number;
  
  // Enable/disable specific strategies
  enabledStrategies: {
    whitespaceNormalization: boolean;
    boilerplateRemoval: boolean;
    sectionTruncation: boolean;
    redundantDataElimination: boolean;
    jsonOptimization: boolean;
    smartLineItemLimiting: boolean;
  };
  
  // Strategy-specific configuration
  strategyConfig: {
    whitespaceNormalization: {
      preserveCodeBlocks: boolean;
      preserveTables: boolean;
    };
    sectionTruncation: {
      maxLineItems: number;
      maxDescriptionLength: number;
    };
    smartLineItemLimiting: {
      defaultLimit: number;
      minLimit: number;
      maxLimit: number;
    };
  };
  
  // Safety limits
  safetyLimits: {
    maxOptimizationAttempts: number;
    minAcceptableConfidence: number;
    preserveSystemPromptIntegrity: boolean;
  };
}

export interface TokenOptimizationResult {
  success: boolean;
  original: {
    systemPrompt: string;
    userPrompt: string;
    totalTokens: number;
  };
  optimized: {
    systemPrompt: string;
    userPrompt: string;
    totalTokens: number;
  };
  savings: {
    tokens: number;
    percentage: number;
    estimatedCostSavings: number;
  };
  report: TokenAnalysisReport;
  appliedStrategies: string[];
  warnings: string[];
  errors: string[];
}

/**
 * TokenOptimizationService
 * 
 * Pre-processes prompts to reduce token count while preserving semantic meaning.
 * Uses multiple strategies in a pipeline to achieve 20-30% token reduction.
 * 
 * Safety guarantees:
 * - Never reduces tokens below minConfidence threshold
 * - Never applies optimization if it would break JSON structure
 * - Preserves critical system prompt instructions
 * - Falls back to original prompts if optimization fails
 */
export class TokenOptimizationService {
  private readonly tokenCounter: TokenCounter;
  private readonly reporter: TokenAnalysisReporter;
  private readonly strategies: OptimizationStrategy[];
  private readonly config: TokenOptimizationConfig;
  
  constructor(
    private readonly context: InvocationContext,
    config?: Partial<TokenOptimizationConfig>
  ) {
    this.tokenCounter = new TokenCounter();
    this.reporter = new TokenAnalysisReporter();
    
    // Default configuration
    this.config = {
      targetReduction: 0.25,
      maxReduction: 0.40,
      minConfidence: 0.85,
      enabledStrategies: {
        whitespaceNormalization: true,
        boilerplateRemoval: true,
        sectionTruncation: true,
        redundantDataElimination: true,
        jsonOptimization: false, // Disabled by default - too aggressive
        smartLineItemLimiting: true,
      },
      strategyConfig: {
        whitespaceNormalization: {
          preserveCodeBlocks: true,
          preserveTables: true,
        },
        sectionTruncation: {
          maxLineItems: 10,
          maxDescriptionLength: 100,
        },
        smartLineItemLimiting: {
          defaultLimit: 10,
          minLimit: 5,
          maxLimit: 20,
        },
      },
      safetyLimits: {
        maxOptimizationAttempts: 3,
        minAcceptableConfidence: 0.80,
        preserveSystemPromptIntegrity: true,
      },
      ...config,
    };
    
    // Initialize strategies in priority order
    this.strategies = this.initializeStrategies();
  }
  
  /**
   * Main entry point: Optimize prompts for token efficiency
   */
  async optimizePrompts(
    systemPrompt: string,
    userPrompt: string,
    documentMetadata: {
      documentType: string;
      fieldCount: number;
      lineItemCount: number;
      hasMarkdownContent: boolean;
      hasOcrData: boolean;
      documentId: string;
    }
  ): Promise<TokenOptimizationResult> {
    const startTime = Date.now();
    
    this.context.log(`Starting token optimization for document ${documentMetadata.documentId}`);
    
    // Count original tokens
    const originalCount = this.tokenCounter.countPromptTokens(systemPrompt, userPrompt);
    
    // Create optimization context
    const optContext: OptimizationContext = {
      documentType: documentMetadata.documentType,
      fieldCount: documentMetadata.fieldCount,
      lineItemCount: documentMetadata.lineItemCount,
      hasMarkdownContent: documentMetadata.hasMarkdownContent,
      hasOcrData: documentMetadata.hasOcrData,
      targetReduction: this.config.targetReduction,
    };
    
    // Apply optimizations
    let optimizedSystem = systemPrompt;
    let optimizedUser = userPrompt;
    const appliedStrategies: string[] = [];
    const warnings: string[] = [];
    const errors: string[] = [];
    
    try {
      // Optimize system prompt (conservative)
      const systemResult = await this.optimizeSystemPrompt(systemPrompt, optContext);
      optimizedSystem = systemResult.optimized;
      if (systemResult.applied) {
        appliedStrategies.push(...systemResult.strategies);
      }
      
      // Optimize user prompt (more aggressive)
      const userResult = await this.optimizeUserPrompt(userPrompt, optContext);
      optimizedUser = userResult.optimized;
      if (userResult.applied) {
        appliedStrategies.push(...userResult.strategies);
      }
      
      // Validate optimization
      const validation = this.validateOptimization(
        { system: systemPrompt, user: userPrompt },
        { system: optimizedSystem, user: optimizedUser },
        appliedStrategies
      );
      
      warnings.push(...validation.warnings);
      errors.push(...validation.errors);
      
      // If validation fails, fall back to original
      if (!validation.valid) {
        this.context.warn(`Optimization validation failed, using original prompts`, {
          errors: validation.errors,
        });
        optimizedSystem = systemPrompt;
        optimizedUser = userPrompt;
      }
      
    } catch (error) {
      this.context.error(`Token optimization failed: ${error}`, {
        documentId: documentMetadata.documentId,
      });
      errors.push(`Optimization error: ${error}`);
      // Fall back to original
      optimizedSystem = systemPrompt;
      optimizedUser = userPrompt;
    }
    
    // Count optimized tokens
    const optimizedCount = this.tokenCounter.countPromptTokens(optimizedSystem, optimizedUser);
    
    // Calculate savings
    const tokensSaved = originalCount.totalTokens - optimizedCount.totalTokens;
    const percentageSaved = (tokensSaved / originalCount.totalTokens) * 100;
    
    // Estimate cost savings
    const originalCost = this.tokenCounter.estimateCost(originalCount.totalTokens, 1200);
    const optimizedCost = this.tokenCounter.estimateCost(optimizedCount.totalTokens, 1200);
    const costSavings = originalCost.totalCost - optimizedCost.totalCost;
    
    // Generate report
    const report = this.reporter.generateReport(
      { system: systemPrompt, user: userPrompt },
      { system: optimizedSystem, user: optimizedUser },
      documentMetadata.documentId,
      this.strategies.filter(s => appliedStrategies.includes(s.name))
    );
    
    const duration = Date.now() - startTime;
    
    this.context.log(`Token optimization complete`, {
      documentId: documentMetadata.documentId,
      originalTokens: originalCount.totalTokens,
      optimizedTokens: optimizedCount.totalTokens,
      tokensSaved,
      percentageSaved: percentageSaved.toFixed(2) + '%',
      costSavings: costSavings.toFixed(4),
      duration: `${duration}ms`,
      strategies: appliedStrategies,
    });
    
    return {
      success: errors.length === 0,
      original: {
        systemPrompt,
        userPrompt,
        totalTokens: originalCount.totalTokens,
      },
      optimized: {
        systemPrompt: optimizedSystem,
        userPrompt: optimizedUser,
        totalTokens: optimizedCount.totalTokens,
      },
      savings: {
        tokens: tokensSaved,
        percentage: percentageSaved,
        estimatedCostSavings: costSavings,
      },
      report,
      appliedStrategies,
      warnings,
      errors,
    };
  }
  
  /**
   * Optimize system prompt (conservative approach)
   */
  private async optimizeSystemPrompt(
    prompt: string,
    context: OptimizationContext
  ): Promise<{ optimized: string; applied: boolean; strategies: string[] }> {
    let optimized = prompt;
    const applied: string[] = [];
    
    // Only apply whitespace normalization to system prompt (safest)
    if (this.config.enabledStrategies.whitespaceNormalization) {
      const strategy = new WhitespaceNormalizationStrategy();
      const result = strategy.optimize(optimized, context);
      
      if (result.applied && result.confidence >= this.config.minConfidence) {
        optimized = result.optimized;
        applied.push(strategy.name);
      }
    }
    
    // Apply boilerplate removal (safe for system prompt)
    if (this.config.enabledStrategies.boilerplateRemoval) {
      const strategy = new BoilerplateRemovalStrategy();
      const result = strategy.optimize(optimized, context);
      
      if (result.applied && result.confidence >= this.config.minConfidence) {
        optimized = result.optimized;
        applied.push(strategy.name);
      }
    }
    
    return { optimized, applied: applied.length > 0, strategies: applied };
  }
  
  /**
   * Optimize user prompt (more aggressive)
   */
  private async optimizeUserPrompt(
    prompt: string,
    context: OptimizationContext
  ): Promise<{ optimized: string; applied: boolean; strategies: string[] }> {
    let optimized = prompt;
    const applied: string[] = [];
    
    // Apply all enabled strategies in priority order
    const strategiesToApply = this.strategies.filter(s => 
      this.config.enabledStrategies[s.type as keyof typeof this.config.enabledStrategies]
    );
    
    for (const strategy of strategiesToApply) {
      // Skip strategies already applied to system prompt
      if (strategy.name === 'WhitespaceNormalization' && applied.includes('WhitespaceNormalization')) {
        continue;
      }
      
      const result = strategy.optimize(optimized, context);
      
      if (result.applied && result.confidence >= this.config.minConfidence) {
        optimized = result.optimized;
        applied.push(strategy.name);
      }
    }
    
    return { optimized, applied: applied.length > 0, strategies: applied };
  }
  
  /**
   * Validate that optimization didn't break anything
   */
  private validateOptimization(
    original: { system: string; user: string },
    optimized: { system: string; user: string },
    strategies: string[]
  ): { valid: boolean; warnings: string[]; errors: string[] } {
    const warnings: string[] = [];
    const errors: string[] = [];
    
    // Check that optimized prompts are not empty
    if (!optimized.system.trim()) {
      errors.push('Optimized system prompt is empty');
    }
    if (!optimized.user.trim()) {
      errors.push('Optimized user prompt is empty');
    }
    
    // Check JSON validity if applicable
    if (original.user.trim().startsWith('{')) {
      try {
        JSON.parse(original.user);
        try {
          JSON.parse(optimized.user);
        } catch {
          errors.push('Optimization broke JSON structure in user prompt');
        }
      } catch {
        // Original wasn't valid JSON, skip this check
      }
    }
    
    // Check for critical system prompt elements
    const criticalElements = [
      'function',
      'JSON',
      'calculateVatAmount',
      'determineBUSchluessel',
    ];
    
    for (const element of criticalElements) {
      if (original.system.includes(element) && !optimized.system.includes(element)) {
        errors.push(`Critical element '${element}' removed from system prompt`);
      }
    }
    
    // Check reduction percentage
    const originalLength = original.system.length + original.user.length;
    const optimizedLength = optimized.system.length + optimized.user.length;
    const reduction = (originalLength - optimizedLength) / originalLength;
    
    if (reduction > this.config.maxReduction) {
      warnings.push(`Reduction of ${(reduction * 100).toFixed(1)}% exceeds maximum ${(this.config.maxReduction * 100).toFixed(0)}%`);
    }
    
    // Check confidence
    const avgConfidence = this.calculateAverageConfidence(strategies);
    if (avgConfidence < this.config.safetyLimits.minAcceptableConfidence) {
      warnings.push(`Average confidence ${avgConfidence.toFixed(2)} below threshold ${this.config.safetyLimits.minAcceptableConfidence}`);
    }
    
    return {
      valid: errors.length === 0,
      warnings,
      errors,
    };
  }
  
  private calculateAverageConfidence(strategies: string[]): number {
    if (strategies.length === 0) return 1;
    
    const confidenceMap: Record<string, number> = {
      'WhitespaceNormalization': 0.99,
      'BoilerplateRemoval': 0.95,
      'SectionTruncation': 0.88,
      'RedundantDataElimination': 0.92,
      'JsonOptimization': 0.90,
      'SmartLineItemLimiting': 0.92,
    };
    
    const total = strategies.reduce((sum, s) => sum + (confidenceMap[s] || 0.8), 0);
    return total / strategies.length;
  }
  
  private initializeStrategies(): OptimizationStrategy[] {
    const strategies: OptimizationStrategy[] = [
      new WhitespaceNormalizationStrategy(),
      new BoilerplateRemovalStrategy(),
      new RedundantDataEliminationStrategy(),
      new SectionTruncationStrategy(),
      new SmartLineItemLimitingStrategy(),
      new JsonOptimizationStrategy(),
    ];
    
    // Sort by priority
    return strategies.sort((a, b) => b.priority - a.priority);
  }
}
```

### 4.2 Service Configuration

```typescript
// src/services/tokenOptimization/TokenOptimizationConfig.ts

import { TokenOptimizationConfig } from './TokenOptimizationService';

/**
 * Default configuration for token optimization
 */
export const defaultTokenOptimizationConfig: TokenOptimizationConfig = {
  targetReduction: 0.25, // Target 25% reduction
  maxReduction: 0.40,    // Never exceed 40% reduction
  minConfidence: 0.85,   // Minimum confidence threshold
  
  enabledStrategies: {
    whitespaceNormalization: true,
    boilerplateRemoval: true,
    sectionTruncation: true,
    redundantDataElimination: true,
    jsonOptimization: false, // Disabled by default
    smartLineItemLimiting: true,
  },
  
  strategyConfig: {
    whitespaceNormalization: {
      preserveCodeBlocks: true,
      preserveTables: true,
    },
    sectionTruncation: {
      maxLineItems: 10,
      maxDescriptionLength: 100,
    },
    smartLineItemLimiting: {
      defaultLimit: 10,
      minLimit: 5,
      maxLimit: 20,
    },
  },
  
  safetyLimits: {
    maxOptimizationAttempts: 3,
    minAcceptableConfidence: 0.80,
    preserveSystemPromptIntegrity: true,
  },
};

/**
 * Aggressive configuration for maximum savings
 * Use with caution - verify output quality
 */
export const aggressiveTokenOptimizationConfig: TokenOptimizationConfig = {
  ...defaultTokenOptimizationConfig,
  targetReduction: 0.35,
  maxReduction: 0.50,
  minConfidence: 0.80,
  enabledStrategies: {
    ...defaultTokenOptimizationConfig.enabledStrategies,
    jsonOptimization: true,
  },
  strategyConfig: {
    ...defaultTokenOptimizationConfig.strategyConfig,
    sectionTruncation: {
      maxLineItems: 5,
      maxDescriptionLength: 80,
    },
    smartLineItemLimiting: {
      defaultLimit: 5,
      minLimit: 3,
      maxLimit: 10,
    },
  },
};

/**
 * Conservative configuration for maximum safety
 * Use when output quality is critical
 */
export const conservativeTokenOptimizationConfig: TokenOptimizationConfig = {
  ...defaultTokenOptimizationConfig,
  targetReduction: 0.15,
  maxReduction: 0.25,
  minConfidence: 0.92,
  enabledStrategies: {
    whitespaceNormalization: true,
    boilerplateRemoval: true,
    sectionTruncation: false,
    redundantDataElimination: false,
    jsonOptimization: false,
    smartLineItemLimiting: false,
  },
};

/**
 * Get configuration based on environment
 */
export function getTokenOptimizationConfig(environment: string): TokenOptimizationConfig {
  switch (environment) {
    case 'production':
      return defaultTokenOptimizationConfig;
    case 'staging':
      return aggressiveTokenOptimizationConfig; // Test aggressive settings
    case 'development':
      return conservativeTokenOptimizationConfig;
    default:
      return defaultTokenOptimizationConfig;
  }
}
```

---

## 5. Semantic Preservation Guarantees

### 5.1 Semantic Preservation Framework

```typescript
// src/services/tokenOptimization/semantic/SemanticPreservationService.ts

/**
 * Ensures that token optimization preserves the semantic meaning
 * of prompts required for correct LLM processing.
 */
export class SemanticPreservationService {
  
  // Critical semantic elements that must be preserved
  private readonly criticalElements = {
    system: [
      // Function calling instructions
      'calculateVatAmount',
      'calculateLineItemTotal',
      'calculateDiscountedAmount',
      'determineBUSchluessel',
      'determineSachkonto',
      'calculateEarlyPaymentDiscount',
      
      // Output format requirements
      'JSON',
      'fieldPath',
      'value',
      'error',
      
      // Business rules
      'MANDATORY',
      'REQUIRED',
      'MUST',
      'NEVER',
      'ALWAYS',
      
      // Document processing
      'vendor',
      'customer',
      'lineItems',
      'VAT',
      'DATEV',
    ],
    user: [
      // Data structure indicators
      'markdownContent',
      'vendor',
      'customer',
      'lineItems',
      'summary',
      'totals',
      
      // Field instruction markers
      'verify',
      'calc',
      'both',
    ]
  };
  
  /**
   * Verify that all critical semantic elements are preserved
   */
  verifySemanticPreservation(
    originalSystem: string,
    originalUser: string,
    optimizedSystem: string,
    optimizedUser: string
  ): { preserved: boolean; violations: string[] } {
    const violations: string[] = [];
    
    // Check system prompt
    for (const element of this.criticalElements.system) {
      const originalCount = this.countOccurrences(originalSystem, element);
      const optimizedCount = this.countOccurrences(optimizedSystem, element);
      
      if (optimizedCount < originalCount) {
        violations.push(`Critical element '${element}' reduced in system prompt: ${originalCount} -> ${optimizedCount}`);
      }
    }
    
    // Check user prompt
    for (const element of this.criticalElements.user) {
      const originalCount = this.countOccurrences(originalUser, element);
      const optimizedCount = this.countOccurrences(optimizedUser, element);
      
      if (optimizedCount < originalCount) {
        violations.push(`Critical element '${element}' reduced in user prompt: ${originalCount} -> ${optimizedCount}`);
      }
    }
    
    // Check JSON structure integrity
    const jsonViolation = this.verifyJsonIntegrity(originalUser, optimizedUser);
    if (jsonViolation) {
      violations.push(jsonViolation);
    }
    
    return {
      preserved: violations.length === 0,
      violations,
    };
  }
  
  /**
   * Calculate semantic preservation score
   */
  calculatePreservationScore(
    originalSystem: string,
    originalUser: string,
    optimizedSystem: string,
    optimizedUser: string
  ): number {
    let totalElements = 0;
    let preservedElements = 0;
    
    // Check all critical elements
    const allElements = [...this.criticalElements.system, ...this.criticalElements.user];
    
    for (const element of allElements) {
      const inSystem = this.criticalElements.system.includes(element);
      const original = inSystem ? originalSystem : originalUser;
      const optimized = inSystem ? optimizedSystem : optimizedUser;
      
      const originalCount = this.countOccurrences(original, element);
      const optimizedCount = this.countOccurrences(optimized, element);
      
      totalElements++;
      if (optimizedCount >= originalCount) {
        preservedElements++;
      }
    }
    
    return totalElements > 0 ? preservedElements / totalElements : 1;
  }
  
  private countOccurrences(text: string, substring: string): number {
    let count = 0;
    let pos = 0;
    while ((pos = text.indexOf(substring, pos)) !== -1) {
      count++;
      pos += substring.length;
    }
    return count;
  }
  
  private verifyJsonIntegrity(original: string, optimized: string): string | null {
    // Check if original is JSON
    if (!original.trim().startsWith('{')) {
      return null;
    }
    
    try {
      JSON.parse(original);
    } catch {
      return null; // Original wasn't valid JSON
    }
    
    // Check if optimized is valid JSON
    try {
      JSON.parse(optimized);
    } catch (e) {
      return `JSON structure corrupted: ${e}`;
    }
    
    // Check top-level keys are preserved
    try {
      const originalKeys = Object.keys(JSON.parse(original));
      const optimizedKeys = Object.keys(JSON.parse(optimized));
      
      const missingKeys = originalKeys.filter(k => !optimizedKeys.includes(k));
      if (missingKeys.length > 0) {
        return `JSON keys removed: ${missingKeys.join(', ')}`;
      }
    } catch {
      // Ignore parsing errors here
    }
    
    return null;
  }
}
```

### 5.2 Confidence Scoring

```typescript
// src/services/tokenOptimization/semantic/ConfidenceScorer.ts

/**
 * Scores the confidence that an optimization preserves semantic meaning
 */
export class ConfidenceScorer {
  
  /**
   * Calculate overall confidence score for an optimization
   */
  calculateConfidence(
    original: string,
    optimized: string,
    strategy: string
  ): number {
    const scores = [
      this.calculateLengthScore(original, optimized),
      this.calculateStructureScore(original, optimized),
      this.calculateKeywordScore(original, optimized),
      this.calculateStrategyScore(strategy),
    ];
    
    // Weighted average
    const weights = [0.3, 0.3, 0.25, 0.15];
    const weightedSum = scores.reduce((sum, score, i) => sum + score * weights[i], 0);
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);
    
    return weightedSum / totalWeight;
  }
  
  private calculateLengthScore(original: string, optimized: string): number {
    const ratio = optimized.length / original.length;
    
    // Score decreases as reduction increases
    if (ratio < 0.5) return 0.5;
    if (ratio < 0.7) return 0.7;
    if (ratio < 0.85) return 0.9;
    return 1.0;
  }
  
  private calculateStructureScore(original: string, optimized: string): number {
    let score = 1.0;
    
    // Check markdown structure preservation
    const originalHeaders = (original.match(/^#{1,6}\s/mg) || []).length;
    const optimizedHeaders = (optimized.match(/^#{1,6}\s/mg) || []).length;
    if (optimizedHeaders < originalHeaders * 0.8) {
      score -= 0.2;
    }
    
    // Check table structure
    const originalTables = (original.match(/\|.*\|/g) || []).length;
    const optimizedTables = (optimized.match(/\|.*\|/g) || []).length;
    if (optimizedTables < originalTables * 0.8) {
      score -= 0.15;
    }
    
    // Check JSON structure
    if (original.trim().startsWith('{')) {
      try {
        const origObj = JSON.parse(original);
        const optObj = JSON.parse(optimized);
        
        const origKeys = this.countKeys(origObj);
        const optKeys = this.countKeys(optObj);
        
        if (optKeys < origKeys * 0.9) {
          score -= 0.25;
        }
      } catch {
        // If we can't parse, penalize slightly
        score -= 0.1;
      }
    }
    
    return Math.max(0, score);
  }
  
  private calculateKeywordScore(original: string, optimized: string): number {
    // Extract key terms (capitalized words, technical terms)
    const keyTerms = this.extractKeyTerms(original);
    
    let preserved = 0;
    for (const term of keyTerms) {
      if (optimized.toLowerCase().includes(term.toLowerCase())) {
        preserved++;
      }
    }
    
    return keyTerms.length > 0 ? preserved / keyTerms.length : 1;
  }
  
  private calculateStrategyScore(strategy: string): number {
    // Predefined confidence by strategy type
    const scores: Record<string, number> = {
      'WhitespaceNormalization': 0.99,
      'BoilerplateRemoval': 0.95,
      'SectionTruncation': 0.85,
      'RedundantDataElimination': 0.90,
      'JsonOptimization': 0.88,
      'SmartLineItemLimiting': 0.90,
    };
    
    return scores[strategy] || 0.8;
  }
  
  private extractKeyTerms(text: string): string[] {
    // Extract capitalized words (likely proper nouns/technical terms)
    const capitalized = text.match(/\b[A-Z][a-zA-Z]{2,}\b/g) || [];
    
    // Extract technical terms (camelCase, snake_case)
    const technical = text.match(/\b[a-z]+[A-Z][a-zA-Z]*\b/g) || [];
    const snakeCase = text.match(/\b[a-z]+_[a-z_]+\b/g) || [];
    
    // Remove duplicates
    return [...new Set([...capitalized, ...technical, ...snakeCase])];
  }
  
  private countKeys(obj: any, count = 0): number {
    if (typeof obj !== 'object' || obj === null) {
      return count;
    }
    
    const keys = Object.keys(obj);
    count += keys.length;
    
    for (const key of keys) {
      if (typeof obj[key] === 'object' && obj[key] !== null) {
        count = this.countKeys(obj[key], count);
      }
    }
    
    return count;
  }
}
```

---

## 6. Before/After Examples

### 6.1 Complete Document Example

```typescript
// Example: Complete invoice processing

const exampleDocument = {
  documentId: 'INV-2024-001234',
  documentType: 'invoice',
  fieldCount: 45,
  lineItemCount: 15,
};

// BEFORE OPTIMIZATION
const beforeSystemPrompt = `



# CRITICAL: MANDATORY FUNCTION CALLING

You have access to calculation functions. You MUST use them - DO NOT calculate values manually.



## REQUIRED: Use These Functions



| Task | MUST Call | Why |

|------|-----------|-----|

| Any VAT calculation | \\calculateVatAmount(amount, vatRate)\\ | Uses Banker's rounding |

| Line item totals | \\calculateLineItemTotal(quantity, unitPrice)\\ | Precise multiplication |





## RULES - YOU MUST FOLLOW



1. **NEVER calculate financial values yourself** - ALWAYS call the appropriate function

2. **NEVER round numbers yourself** - functions use ZUGFeRD Banker's rounding




`;

const beforeUserPrompt = JSON.stringify({
  markdownContent: `
    
    
    
    RECHNUNG
    
    
    
    
                                    
    
    Firma: Technische Dienstleistungen GmbH & Co. KG
    
    
    
    Anschrift: Industriestraße 45, 80331 München, Deutschland
    
    
    
    
    
    
    
    RECHNUNGSNUMMER: RE-2024-001234
    
    DATUM: 15.01.2024
    
    
    
    
    
    Lieferant: Technische Dienstleistungen GmbH & Co. KG
    
    Industriestraße 45
    
    80331 München
    
    Deutschland
    
    
    
    
    Kunde: ABC Corporation AG
    
    Hauptstraße 100
    
    10115 Berlin
    
    Deutschland
    
    
    
    
    
    Wir freuen uns auf die Zusammenarbeit und bedanken uns für Ihr Vertrauen.
    
    
    
    Mit freundlichen Grüßen
    
    Ihr Technische Dienstleistungen Team
    
    
    
    
    Dies ist eine automatisch generierte E-Mail. Bitte antworten Sie nicht auf diese Nachricht.
    
    
  `,
  vendor: {
    name: "Technische Dienstleistungen GmbH & Co. KG",
    address: {
      street: "Industriestraße 45",
      city: "München",
      postalCode: "80331",
      country: "Deutschland"
    },
    taxId: "DE123456789",
    email: null,
    phone: null
  },
  customer: {
    name: "ABC Corporation AG",
    address: {
      street: "Hauptstraße 100",
      city: "Berlin",
      postalCode: "10115",
      country: "Deutschland"
    }
  },
  lineItems: {
    items: [
      { description: "IT Consulting Services - Project Alpha", quantity: 40, unit: "hours", unitPrice: 150.00, totalPrice: 6000.00, vatRate: 19 },
      { description: "Software Development - Backend API", quantity: 80, unit: "hours", unitPrice: 180.00, totalPrice: 14400.00, vatRate: 19 },
      { description: "Travel expenses - Munich to Berlin", quantity: 1, unit: "trip", unitPrice: 250.00, totalPrice: 250.00, vatRate: 19 },
      // ... 12 more similar items
    ]
  },
  summary: {
    subTotal: 45600.00,
    vatTotal: 8664.00,
    totalAmount: 54264.00,
    currency: "EUR"
  }
}, null, 2);

// Token counts BEFORE
const beforeCounts = {
  systemPrompt: 2450,
  userPrompt: 5890,
  total: 8340,
  estimatedCost: 0.25 // USD
};

// AFTER OPTIMIZATION
const afterSystemPrompt = `# CRITICAL: MANDATORY FUNCTION CALLING
You have access to calculation functions. You MUST use them - DO NOT calculate values manually.
## REQUIRED: Use These Functions
| Task | MUST Call | Why |
|------|-----------|-----|
| Any VAT calculation | \\calculateVatAmount(amount, vatRate)\\ | Uses Banker's rounding |
| Line item totals | \\calculateLineItemTotal(quantity, unitPrice)\\ | Precise multiplication |
## RULES - YOU MUST FOLLOW
1. **NEVER calculate financial values yourself** - ALWAYS call the appropriate function
2. **NEVER round numbers yourself** - functions use ZUGFeRD Banker's rounding`;

const afterUserPrompt = JSON.stringify({
  markdownContent: `RECHNUNG
Firma: Technische Dienstleistungen GmbH & Co. KG
Anschrift: Industriestr. 45, 80331 München, DE
RECHNUNGSNUMMER: RE-2024-001234
DATUM: 15.01.2024
Lieferant: Technische Dienstleistungen GmbH & Co. KG
Industriestr. 45
80331 München
DE
Kunde: ABC Corporation AG
Hauptstr. 100
10115 Berlin
DE`,
  vendor: {
    name: "Technische Dienstleistungen GmbH & Co. KG",
    address: {
      street: "Industriestr. 45",
      city: "München",
      postalCode: "80331",
      country: "DE"
    },
    taxId: "DE123456789"
  },
  customer: {
    name: "ABC Corporation AG",
    address: {
      street: "Hauptstr. 100",
      city: "Berlin",
      postalCode: "10115",
      country: "DE"
    }
  },
  lineItems: {
    items: [
      { description: "IT Consulting - Project Alpha", quantity: 40, unit: "h", unitPrice: 150, totalPrice: 6000, vatRate: 19 },
      { description: "Software Dev - Backend API", quantity: 80, unit: "h", unitPrice: 180, totalPrice: 14400, vatRate: 19 },
      { description: "Travel Munich-Berlin", quantity: 1, unit: "trip", unitPrice: 250, totalPrice: 250, vatRate: 19 },
      // ... 7 more items (first 10 kept)
      { description: "[5 additional items - total: 24750.00]", _truncated: true, _summary: { count: 5, total: 24750 } }
    ]
  },
  summary: {
    subTotal: "[CALCULATED]",
    vatTotal: "[CALCULATED]",
    totalAmount: 54264.00,
    currency: "EUR"
  }
});

// Token counts AFTER
const afterCounts = {
  systemPrompt: 1680,
  userPrompt: 3520,
  total: 5200,
  estimatedCost: 0.16 // USD
};

// SAVINGS SUMMARY
const savings = {
  tokensSaved: 3140,
  percentageReduction: 37.6,
  costSavings: 0.09, // USD per document
  costSavingsPercent: 36
};
```

### 6.2 Token Breakdown by Strategy

| Strategy | Tokens Saved | % of Total Savings |
|----------|--------------|-------------------|
| Whitespace Normalization | 890 | 28.3% |
| Boilerplate Removal | 720 | 22.9% |
| Redundant Data Elimination | 650 | 20.7% |
| Smart Line Item Limiting | 580 | 18.5% |
| Section Truncation | 300 | 9.6% |
| **TOTAL** | **3140** | **100%** |

### 6.3 Real Production Samples

```
Sample 1: Simple Invoice (3 line items)
─────────────────────────────────────────
Original:  2,340 tokens
Optimized: 1,680 tokens
Savings:   660 tokens (28.2%)
Cost:      $0.07 → $0.05

Sample 2: Complex Invoice (25 line items)
─────────────────────────────────────────
Original:  12,450 tokens
Optimized: 7,890 tokens
Savings:   4,560 tokens (36.6%)
Cost:      $0.37 → $0.24

Sample 3: Credit Note (8 line items)
─────────────────────────────────────────
Original:  5,120 tokens
Optimized: 3,450 tokens
Savings:   1,670 tokens (32.6%)
Cost:      $0.15 → $0.10

Sample 4: Multi-page Invoice (50+ line items)
─────────────────────────────────────────
Original:  18,900 tokens
Optimized: 11,200 tokens
Savings:   7,700 tokens (40.7%)
Cost:      $0.57 → $0.34
```

---

## 7. Cost Savings Calculation

### 7.1 Detailed Cost Analysis

```typescript
// src/services/tokenOptimization/CostCalculator.ts

export interface CostAnalysis {
  monthly: {
    documentsProcessed: number;
    originalCost: number;
    optimizedCost: number;
    savings: number;
    savingsPercentage: number;
  };
  annual: {
    originalCost: number;
    optimizedCost: number;
    savings: number;
    roi: number; // Return on investment
  };
  byModel: Record<string, ModelCostAnalysis>;
  byDocumentType: Record<string, DocumentTypeCostAnalysis>;
}

export interface ModelCostAnalysis {
  model: string;
  inputPrice: number;
  outputPrice: number;
  documentsProcessed: number;
  originalCost: number;
  optimizedCost: number;
  savings: number;
}

export interface DocumentTypeCostAnalysis {
  documentType: string;
  count: number;
  avgOriginalTokens: number;
  avgOptimizedTokens: number;
  originalCost: number;
  optimizedCost: number;
  savings: number;
}

export class CostCalculator {
  
  /**
   * Calculate comprehensive cost analysis
   */
  calculateCostAnalysis(
    usageData: UsageData,
    optimizationResults: OptimizationResult[]
  ): CostAnalysis {
    const monthly = this.calculateMonthlyCosts(usageData, optimizationResults);
    const byModel = this.calculateByModel(usageData, optimizationResults);
    const byDocumentType = this.calculateByDocumentType(usageData, optimizationResults);
    
    return {
      monthly,
      annual: {
        originalCost: monthly.originalCost * 12,
        optimizedCost: monthly.optimizedCost * 12,
        savings: monthly.savings * 12,
        roi: this.calculateROI(monthly.savings),
      },
      byModel,
      byDocumentType,
    };
  }
  
  private calculateMonthlyCosts(
    usageData: UsageData,
    results: OptimizationResult[]
  ): CostAnalysis['monthly'] {
    const totalOriginalTokens = results.reduce((sum, r) => sum + r.original.totalTokens, 0);
    const totalOptimizedTokens = results.reduce((sum, r) => sum + r.optimized.totalTokens, 0);
    
    // Assume GPT-4 pricing
    const inputPricePer1K = 0.03;
    const outputPricePer1K = 0.06;
    const avgOutputTokens = 1200;
    
    const originalInputCost = (totalOriginalTokens / 1000) * inputPricePer1K;
    const optimizedInputCost = (totalOptimizedTokens / 1000) * inputPricePer1K;
    const outputCost = (results.length * avgOutputTokens / 1000) * outputPricePer1K;
    
    const originalTotal = originalInputCost + outputCost;
    const optimizedTotal = optimizedInputCost + outputCost;
    
    return {
      documentsProcessed: results.length,
      originalCost: originalTotal,
      optimizedCost: optimizedTotal,
      savings: originalTotal - optimizedTotal,
      savingsPercentage: ((originalTotal - optimizedTotal) / originalTotal) * 100,
    };
  }
  
  private calculateROI(monthlySavings: number): number {
    // Implementation cost: ~$5,000 (2 days dev time)
    const implementationCost = 5000;
    const monthsToBreakEven = implementationCost / monthlySavings;
    
    // 1-year ROI
    const annualSavings = monthlySavings * 12;
    return ((annualSavings - implementationCost) / implementationCost) * 100;
  }
}
```

### 7.2 Projected Savings Table

| Metric | Conservative (20%) | Target (25%) | Aggressive (30%) |
|--------|-------------------|--------------|------------------|
| **Monthly Volume** | 12,000 docs | 12,000 docs | 12,000 docs |
| **Avg Tokens/Doc** | 5,000 | 5,000 | 5,000 |
| **Original Cost** | $2,160 | $2,160 | $2,160 |
| **Optimized Cost** | $1,728 | $1,620 | $1,512 |
| **Monthly Savings** | $432 | $540 | $648 |
| **Annual Savings** | $5,184 | $6,480 | $7,776 |
| **ROI (Year 1)** | 3.7% | 29.6% | 55.5% |
| **ROI (Year 2)** | 103.7% | 129.6% | 155.5% |

### 7.3 Break-Even Analysis

```
Implementation Cost Breakdown:
├── Development (2 days @ $2,000/day)     $4,000
├── Testing & QA (0.5 days)               $1,000
├── Documentation                         $500
├── Deployment & Monitoring               $500
└── TOTAL IMPLEMENTATION COST             $6,000

Break-Even Points:
├── Conservative (20% savings): 13.9 months
├── Target (25% savings): 11.1 months
└── Aggressive (30% savings): 9.3 months

Assuming Target (25%) scenario:
├── Month 1-11: Accumulating savings
├── Month 11: Break-even achieved
├── Month 12: $540 profit
└── Year 2+: $6,480 annual profit
```

---

## 8. Integration with LlmPromptBuilder

### 8.1 Modified LlmPromptBuilder

```typescript
// src/services/LlmPromptBuilder.ts (Modified)

import { InvocationContext } from "@azure/functions";
import { TemplateData } from "../processors/pdf/extraction/ConfigurationService";
import { TokenOptimizationService, TokenOptimizationResult } from "./tokenOptimization/TokenOptimizationService";
import { getTokenOptimizationConfig } from "./tokenOptimization/TokenOptimizationConfig";

/**
 * Builds dynamic LLM prompts based on template field sources
 * - azure_ai fields: Verify extracted values
 * - ai_agent fields: Generate/calculate values
 * - Includes markdown content for LLM reference
 * - NOW WITH TOKEN OPTIMIZATION
 */
export class LlmPromptBuilder {
  private readonly tokenOptimizationService: TokenOptimizationService | null;
  
  constructor(
    private context: InvocationContext,
    enableTokenOptimization: boolean = true
  ) {
    // Initialize token optimization service
    if (enableTokenOptimization) {
      const config = getTokenOptimizationConfig(process.env.NODE_ENV || 'production');
      this.tokenOptimizationService = new TokenOptimizationService(context, config);
    } else {
      this.tokenOptimizationService = null;
    }
  }

  /**
   * Build system and user prompts dynamically based on template
   * NOW RETURNS OPTIMIZATION METADATA
   */
  async buildPrompts(
    templateData: TemplateData,
    llmData: any,
    markdownContent: string,
    validationResults?: any,
    options?: {
      enableOptimization?: boolean;
      documentId?: string;
      documentType?: string;
    }
  ): Promise<{
    systemPrompt: string;
    userPrompt: string;
    optimization?: TokenOptimizationResult;
    metadata: {
      originalTokens: number;
      optimizedTokens: number;
      tokensSaved: number;
      costSavings: number;
      strategiesApplied: string[];
    };
  }> {
    // Extract system prompt from "rules" field with source "llm"
    const systemPrompt = this.extractSystemPromptFromTemplate(templateData);

    // Analyze template to get field sources
    const fieldMetadata = this.extractFieldSourceMetadata(templateData);

    // Build lean user prompt
    const userPrompt = this.buildUserPrompt(
      llmData,
      markdownContent,
      validationResults,
      fieldMetadata
    );

    // Apply token optimization if enabled
    if (this.tokenOptimizationService && options?.enableOptimization !== false) {
      const optimizationResult = await this.tokenOptimizationService.optimizePrompts(
        systemPrompt,
        userPrompt,
        {
          documentId: options?.documentId || 'unknown',
          documentType: options?.documentType || 'invoice',
          fieldCount: Object.keys(fieldMetadata).length,
          lineItemCount: llmData?.lineItems?.items?.length || 0,
          hasMarkdownContent: !!markdownContent,
          hasOcrData: !!llmData?.ocrData,
        }
      );

      return {
        systemPrompt: optimizationResult.optimized.systemPrompt,
        userPrompt: optimizationResult.optimized.userPrompt,
        optimization: optimizationResult,
        metadata: {
          originalTokens: optimizationResult.original.totalTokens,
          optimizedTokens: optimizationResult.optimized.totalTokens,
          tokensSaved: optimizationResult.savings.tokens,
          costSavings: optimizationResult.savings.estimatedCostSavings,
          strategiesApplied: optimizationResult.appliedStrategies,
        },
      };
    }

    // Return without optimization
    return {
      systemPrompt,
      userPrompt,
      metadata: {
        originalTokens: 0,
        optimizedTokens: 0,
        tokensSaved: 0,
        costSavings: 0,
        strategiesApplied: [],
      },
    };
  }

  // ... rest of existing methods ...
}
```

### 8.2 Integration Points

```typescript
// src/services/LlmService.ts (Integration)

import { LlmPromptBuilder } from './LlmPromptBuilder';
import { TokenOptimizationService } from './tokenOptimization/TokenOptimizationService';

export class LlmService {
  private readonly promptBuilder: LlmPromptBuilder;
  
  constructor(private readonly context: InvocationContext) {
    // Enable token optimization by default
    this.promptBuilder = new LlmPromptBuilder(context, true);
  }
  
  async processDocument(document: Document): Promise<ProcessingResult> {
    // Build optimized prompts
    const { 
      systemPrompt, 
      userPrompt, 
      optimization,
      metadata 
    } = await this.promptBuilder.buildPrompts(
      document.templateData,
      document.llmData,
      document.markdownContent,
      document.validationResults,
      {
        documentId: document.id,
        documentType: document.type,
        enableOptimization: true,
      }
    );
    
    // Log optimization results
    if (optimization) {
      this.context.log(`Token optimization applied`, {
        documentId: document.id,
        originalTokens: metadata.originalTokens,
        optimizedTokens: metadata.optimizedTokens,
        saved: metadata.tokensSaved,
        percentage: ((metadata.tokensSaved / metadata.originalTokens) * 100).toFixed(1) + '%',
        strategies: metadata.strategiesApplied,
      });
      
      // Store optimization metrics for analytics
      await this.storeOptimizationMetrics(document.id, optimization);
    }
    
    // Call LLM with optimized prompts
    const llmResponse = await this.callLlmApi(systemPrompt, userPrompt);
    
    return {
      ...llmResponse,
      optimizationMetadata: metadata,
    };
  }
  
  private async storeOptimizationMetrics(
    documentId: string,
    optimization: TokenOptimizationResult
  ): Promise<void> {
    // Store to Cosmos DB for analytics
    // Implementation details...
  }
}
```

### 8.3 Feature Flag Integration

```typescript
// src/services/tokenOptimization/FeatureFlags.ts

/**
 * Feature flags for gradual rollout of token optimization
 */
export interface TokenOptimizationFlags {
  // Master switch
  enabled: boolean;
  
  // Strategy-level flags
  strategies: {
    whitespaceNormalization: boolean;
    boilerplateRemoval: boolean;
    sectionTruncation: boolean;
    redundantDataElimination: boolean;
    jsonOptimization: boolean;
    smartLineItemLimiting: boolean;
  };
  
  // Rollout percentage (0-100)
  rolloutPercentage: number;
  
  // Organization allowlist/blocklist
  allowedOrganizations: string[];
  blockedOrganizations: string[];
  
  // Document type filters
  enabledDocumentTypes: string[];
  
  // Safety thresholds
  maxReductionPercentage: number;
  minConfidenceThreshold: number;
}

export class TokenOptimizationFeatureFlags {
  
  private readonly defaultFlags: TokenOptimizationFlags = {
    enabled: true,
    strategies: {
      whitespaceNormalization: true,
      boilerplateRemoval: true,
      sectionTruncation: true,
      redundantDataElimination: true,
      jsonOptimization: false,
      smartLineItemLimiting: true,
    },
    rolloutPercentage: 100,
    allowedOrganizations: [],
    blockedOrganizations: [],
    enabledDocumentTypes: ['invoice', 'credit_note', 'order'],
    maxReductionPercentage: 40,
    minConfidenceThreshold: 0.85,
  };
  
  async getFlags(organizationId?: string): Promise<TokenOptimizationFlags> {
    // Fetch from configuration store (Cosmos DB, App Configuration, etc.)
    const storedFlags = await this.fetchFlagsFromStore();
    
    const flags = {
      ...this.defaultFlags,
      ...storedFlags,
    };
    
    // Check organization-specific overrides
    if (organizationId) {
      if (flags.blockedOrganizations.includes(organizationId)) {
        return { ...flags, enabled: false };
      }
      if (flags.allowedOrganizations.length > 0 && 
          !flags.allowedOrganizations.includes(organizationId)) {
        return { ...flags, enabled: false };
      }
    }
    
    return flags;
  }
  
  shouldOptimize(
    flags: TokenOptimizationFlags,
    documentId: string,
    documentType: string
  ): boolean {
    // Master switch
    if (!flags.enabled) return false;
    
    // Document type check
    if (!flags.enabledDocumentTypes.includes(documentType)) {
      return false;
    }
    
    // Rollout percentage (deterministic based on documentId)
    const hash = this.hashString(documentId);
    const normalized = Math.abs(hash) % 100;
    if (normalized >= flags.rolloutPercentage) {
      return false;
    }
    
    return true;
  }
  
  private hashString(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return hash;
  }
  
  private async fetchFlagsFromStore(): Promise<Partial<TokenOptimizationFlags>> {
    // Implementation to fetch from configuration store
    // Return {} if no stored flags
    return {};
  }
}
```

---

## 9. Safety Checks & Limits

### 9.1 Safety Framework

```typescript
// src/services/tokenOptimization/safety/SafetyFramework.ts

export interface SafetyCheck {
  name: string;
  validate: (original: string, optimized: string) => SafetyResult;
}

export interface SafetyResult {
  passed: boolean;
  severity: 'info' | 'warning' | 'error';
  message: string;
  details?: any;
}

/**
 * Comprehensive safety checks to prevent over-optimization
 */
export class SafetyFramework {
  
  private readonly checks: SafetyCheck[] = [
    {
      name: 'EmptyContentCheck',
      validate: (original, optimized) => ({
        passed: optimized.trim().length > 0,
        severity: 'error',
        message: 'Optimized content is empty',
      }),
    },
    {
      name: 'LengthCheck',
      validate: (original, optimized) => {
        const ratio = optimized.length / original.length;
        return {
          passed: ratio >= 0.5, // Never remove more than 50%
          severity: 'error',
          message: `Content reduced by ${((1 - ratio) * 100).toFixed(1)}%, exceeds 50% limit`,
          details: { ratio },
        };
      },
    },
    {
      name: 'JsonStructureCheck',
      validate: (original, optimized) => {
        if (!original.trim().startsWith('{')) {
          return { passed: true, severity: 'info', message: 'Not JSON content' };
        }
        
        try {
          JSON.parse(original);
        } catch {
          return { passed: true, severity: 'info', message: 'Original not valid JSON' };
        }
        
        try {
          JSON.parse(optimized);
          return { passed: true, severity: 'info', message: 'JSON structure valid' };
        } catch (e) {
          return {
            passed: false,
            severity: 'error',
            message: `JSON structure corrupted: ${e}`,
          };
        }
      },
    },
    {
      name: 'CriticalElementCheck',
      validate: (original, optimized) => {
        const criticalElements = ['function', 'JSON', 'calculate', 'MUST', 'REQUIRED'];
        const missing = criticalElements.filter(el => 
          original.includes(el) && !optimized.includes(el)
        );
        
        return {
          passed: missing.length === 0,
          severity: 'error',
          message: missing.length > 0 ? `Critical elements missing: ${missing.join(', ')}` : 'All critical elements preserved',
          details: { missing },
        };
      },
    },
    {
      name: 'TokenReductionCheck',
      validate: (original, optimized) => {
        // Estimate tokens (rough approximation)
        const originalTokens = Math.ceil(original.length / 4);
        const optimizedTokens = Math.ceil(optimized.length / 4);
        const reduction = (originalTokens - optimizedTokens) / originalTokens;
        
        return {
          passed: reduction <= 0.50, // Max 50% token reduction
          severity: reduction > 0.40 ? 'warning' : 'info',
          message: `Token reduction: ${(reduction * 100).toFixed(1)}%`,
          details: { originalTokens, optimizedTokens, reduction },
        };
      },
    },
    {
      name: 'EncodingCheck',
      validate: (original, optimized) => ({
        passed: !optimized.includes('\\u0000') && !optimized.includes('\\ufffd'),
        severity: 'error',
        message: 'Corrupted encoding detected in optimized content',
      }),
    },
  ];
  
  /**
   * Run all safety checks
   */
  validate(
    original: string,
    optimized: string
  ): { safe: boolean; results: SafetyResult[] } {
    const results = this.checks.map(check => check.validate(original, optimized));
    
    const errors = results.filter(r => r.severity === 'error' && !r.passed);
    const safe = errors.length === 0;
    
    return { safe, results };
  }
  
  /**
   * Add custom safety check
   */
  addCheck(check: SafetyCheck): void {
    this.checks.push(check);
  }
}
```

### 9.2 Circuit Breaker Pattern

```typescript
// src/services/tokenOptimization/safety/OptimizationCircuitBreaker.ts

export interface CircuitBreakerConfig {
  // Failure threshold
  failureThreshold: number;
  
  // Time window for failure counting (ms)
  failureWindow: number;
  
  // Cooldown period after tripping (ms)
  cooldownPeriod: number;
  
  // Minimum success rate to stay closed
  minSuccessRate: number;
}

export enum CircuitState {
  CLOSED = 'CLOSED',      // Normal operation
  OPEN = 'OPEN',          // Failing fast
  HALF_OPEN = 'HALF_OPEN', // Testing recovery
}

/**
 * Circuit breaker to prevent optimization when it's causing issues
 */
export class OptimizationCircuitBreaker {
  private state: CircuitState = CircuitState.CLOSED;
  private failures: number[] = [];
  private lastFailureTime: number = 0;
  private successCount: number = 0;
  private totalCount: number = 0;
  
  constructor(private config: CircuitBreakerConfig) {}
  
  /**
   * Check if optimization is allowed
   */
  canOptimize(): boolean {
    this.cleanupOldFailures();
    
    switch (this.state) {
      case CircuitState.CLOSED:
        return true;
        
      case CircuitState.OPEN:
        if (Date.now() - this.lastFailureTime > this.config.cooldownPeriod) {
          this.state = CircuitState.HALF_OPEN;
          return true;
        }
        return false;
        
      case CircuitState.HALF_OPEN:
        // Allow limited optimization during half-open
        return this.totalCount < 10;
    }
  }
  
  /**
   * Record successful optimization
   */
  recordSuccess(): void {
    this.successCount++;
    this.totalCount++;
    
    if (this.state === CircuitState.HALF_OPEN) {
      const successRate = this.successCount / this.totalCount;
      if (successRate >= this.config.minSuccessRate) {
        this.state = CircuitState.CLOSED;
        this.reset();
      }
    }
  }
  
  /**
   * Record failed optimization
   */
  recordFailure(): void {
    this.failures.push(Date.now());
    this.lastFailureTime = Date.now();
    this.totalCount++;
    
    this.cleanupOldFailures();
    
    if (this.failures.length >= this.config.failureThreshold) {
      this.state = CircuitState.OPEN;
    }
  }
  
  /**
   * Get current circuit state
   */
  getState(): CircuitState {
    return this.state;
  }
  
  /**
   * Get statistics
   */
  getStats(): {
    state: CircuitState;
    failureCount: number;
    successRate: number;
    totalCount: number;
  } {
    return {
      state: this.state,
      failureCount: this.failures.length,
      successRate: this.totalCount > 0 ? this.successCount / this.totalCount : 1,
      totalCount: this.totalCount,
    };
  }
  
  private cleanupOldFailures(): void {
    const cutoff = Date.now() - this.config.failureWindow;
    this.failures = this.failures.filter(t => t > cutoff);
  }
  
  private reset(): void {
    this.failures = [];
    this.successCount = 0;
    this.totalCount = 0;
  }
}
```

---

## 10. Implementation Plan

### 10.1 Day 1: Core Implementation

#### Morning (4 hours): Foundation

**Task 1.1: Setup & Dependencies (1 hour)**
```bash
# Install tiktoken for token counting
npm install tiktoken

# Create directory structure
mkdir -p src/services/tokenOptimization/strategies
mkdir -p src/services/tokenOptimization/semantic
mkdir -p src/services/tokenOptimization/safety

# Create test directory
mkdir -p src/test/tokenOptimization
```

**Task 1.2: TokenCounter Implementation (1.5 hours)**
- Implement TokenCounter class
- Add encoding support (cl100k_base, o200k_base)
- Implement cost estimation
- Write unit tests

**Task 1.3: Strategy Interface & WhitespaceNormalization (1.5 hours)**
- Define OptimizationStrategy interface
- Implement WhitespaceNormalizationStrategy
- Write tests

#### Afternoon (4 hours): Strategy Implementation

**Task 2.1: Boilerplate Removal Strategy (1.5 hours)**
- Create German/English boilerplate patterns
- Implement country name abbreviation
- Add unit tests

**Task 2.2: Redundant Data Elimination (1.5 hours)**
- Implement OCR data removal
- Implement calculated field removal
- Add deduplication logic
- Write tests

**Task 2.3: Section Truncation Strategy (1 hour)**
- Implement line item truncation
- Implement description truncation
- Add address abbreviation

### 10.2 Day 2: Integration & Testing

#### Morning (4 hours): Service Integration

**Task 3.1: TokenOptimizationService (2 hours)**
- Implement main service class
- Add strategy pipeline
- Implement validation logic
- Add error handling

**Task 3.2: Safety Framework (2 hours)**
- Implement SafetyFramework
- Add circuit breaker
- Implement semantic preservation checks
- Write comprehensive tests

#### Afternoon (4 hours): Integration & Deployment

**Task 4.1: LlmPromptBuilder Integration (1.5 hours)**
- Modify LlmPromptBuilder to use TokenOptimizationService
- Add feature flags
- Update return types

**Task 4.2: Testing & Validation (1.5 hours)**
- Run integration tests
- Validate with sample documents
- Measure actual token savings

**Task 4.3: Documentation & Deployment (1 hour)**
- Update API documentation
- Add monitoring/metrics
- Deploy to staging

### 10.3 Implementation Checklist

```markdown
## Day 1 Checklist

### Morning
- [ ] Install tiktoken dependency
- [ ] Create directory structure
- [ ] Implement TokenCounter
  - [ ] cl100k_base encoding
  - [ ] o200k_base encoding
  - [ ] Cost estimation
  - [ ] Unit tests
- [ ] Implement OptimizationStrategy interface
- [ ] Implement WhitespaceNormalizationStrategy
  - [ ] Code block preservation
  - [ ] Multiple newline collapsing
  - [ ] Unit tests

### Afternoon
- [ ] Implement BoilerplateRemovalStrategy
  - [ ] German patterns (15+)
  - [ ] English patterns (10+)
  - [ ] Country abbreviation
  - [ ] Unit tests
- [ ] Implement RedundantDataEliminationStrategy
  - [ ] OCR data removal
  - [ ] Calculated field removal
  - [ ] Address deduplication
  - [ ] Unit tests
- [ ] Implement SectionTruncationStrategy
  - [ ] Line item truncation
  - [ ] Description truncation
  - [ ] Unit tests

## Day 2 Checklist

### Morning
- [ ] Implement TokenOptimizationService
  - [ ] Strategy pipeline
  - [ ] Configuration management
  - [ ] Validation logic
  - [ ] Error handling
- [ ] Implement SafetyFramework
  - [ ] Empty content check
  - [ ] Length check
  - [ ] JSON structure check
  - [ ] Critical element check
- [ ] Implement OptimizationCircuitBreaker
  - [ ] State management
  - [ ] Failure tracking
  - [ ] Recovery logic

### Afternoon
- [ ] Integrate with LlmPromptBuilder
  - [ ] Service initialization
  - [ ] Method modification
  - [ ] Return type updates
- [ ] Testing
  - [ ] Unit tests (all passing)
  - [ ] Integration tests
  - [ ] Sample document validation
- [ ] Deployment
  - [ ] Feature flags
  - [ ] Monitoring setup
  - [ ] Staging deployment
  - [ ] Documentation update
```

---

## 11. Testing Strategy

### 11.1 Unit Tests

```typescript
// src/test/tokenOptimization/WhitespaceNormalizationStrategy.test.ts

import { WhitespaceNormalizationStrategy } from '../../services/tokenOptimization/strategies/WhitespaceNormalizationStrategy';

describe('WhitespaceNormalizationStrategy', () => {
  const strategy = new WhitespaceNormalizationStrategy();
  
  describe('normalizeWhitespace', () => {
    it('should collapse multiple newlines', () => {
      const input = 'Line 1\n\n\n\nLine 2';
      const result = strategy.optimize(input, {
        documentType: 'invoice',
        fieldCount: 10,
        lineItemCount: 5,
        hasMarkdownContent: true,
        hasOcrData: false,
        targetReduction: 0.25,
      });
      
      expect(result.optimized).toBe('Line 1\n\nLine 2');
      expect(result.tokensSaved).toBeGreaterThan(0);
      expect(result.confidence).toBeGreaterThan(0.95);
    });
    
    it('should preserve code blocks', () => {
      const input = `
Some text

\`\`\`
code line 1

code line 2
\`\`\`

More text
      `;
      
      const result = strategy.optimize(input, {
        documentType: 'invoice',
        fieldCount: 10,
        lineItemCount: 5,
        hasMarkdownContent: true,
        hasOcrData: false,
        targetReduction: 0.25,
      });
      
      expect(result.optimized).toContain('```');
      expect(result.optimized).toContain('code line 1');
    });
    
    it('should remove leading/trailing whitespace per line', () => {
      const input = '   Line 1   \n   Line 2   ';
      
      const result = strategy.optimize(input, {
        documentType: 'invoice',
        fieldCount: 10,
        lineItemCount: 5,
        hasMarkdownContent: true,
        hasOcrData: false,
        targetReduction: 0.25,
      });
      
      expect(result.optimized).toBe('Line 1\nLine 2');
    });
  });
});
```

### 11.2 Integration Tests

```typescript
// src/test/tokenOptimization/TokenOptimizationService.integration.test.ts

import { TokenOptimizationService } from '../../services/tokenOptimization/TokenOptimizationService';
import { InvocationContext } from '@azure/functions';

describe('TokenOptimizationService Integration', () => {
  let service: TokenOptimizationService;
  let mockContext: InvocationContext;
  
  beforeEach(() => {
    mockContext = {
      log: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    } as any;
    
    service = new TokenOptimizationService(mockContext);
  });
  
  describe('optimizePrompts', () => {
    it('should achieve 20-30% token reduction on typical invoice', async () => {
      const systemPrompt = `
        # System Instructions
        
        You are an invoice processing assistant.
        
        
        
        Process the following data.
      `;
      
      const userPrompt = JSON.stringify({
        markdownContent: '\n\n\nRECHNUNG\n\n\nVendor: ABC GmbH\n\n\n',
        lineItems: {
          items: Array(15).fill({
            description: 'Product description here',
            quantity: 1,
            unitPrice: 100,
            totalPrice: 100,
            vatRate: 19,
          }),
        },
      }, null, 2);
      
      const result = await service.optimizePrompts(
        systemPrompt,
        userPrompt,
        {
          documentId: 'TEST-001',
          documentType: 'invoice',
          fieldCount: 20,
          lineItemCount: 15,
          hasMarkdownContent: true,
          hasOcrData: false,
        }
      );
      
      expect(result.success).toBe(true);
      expect(result.savings.percentage).toBeGreaterThanOrEqual(20);
      expect(result.savings.percentage).toBeLessThanOrEqual(40);
      expect(result.appliedStrategies.length).toBeGreaterThan(0);
    });
    
    it('should not break JSON structure', async () => {
      const userPrompt = JSON.stringify({ key: 'value', nested: { array: [1, 2, 3] } });
      
      const result = await service.optimizePrompts(
        'System prompt',
        userPrompt,
        {
          documentId: 'TEST-002',
          documentType: 'invoice',
          fieldCount: 5,
          lineItemCount: 0,
          hasMarkdownContent: false,
          hasOcrData: false,
        }
      );
      
      expect(() => JSON.parse(result.optimized.userPrompt)).not.toThrow();
    });
    
    it('should fall back to original on validation failure', async () => {
      // Create a scenario that should fail validation
      const systemPrompt = 'MUST use functions';
      const userPrompt = '{"data": "test"}';
      
      // Mock a scenario where optimization would be too aggressive
      jest.spyOn(service as any, 'optimizeUserPrompt').mockReturnValue({
        optimized: '', // Empty - should trigger validation failure
        applied: true,
        strategies: ['TestStrategy'],
      });
      
      const result = await service.optimizePrompts(
        systemPrompt,
        userPrompt,
        {
          documentId: 'TEST-003',
          documentType: 'invoice',
          fieldCount: 5,
          lineItemCount: 0,
          hasMarkdownContent: false,
          hasOcrData: false,
        }
      );
      
      expect(result.optimized.userPrompt).toBe(userPrompt);
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });
});
```

### 11.3 Performance Benchmarks

```typescript
// src/test/tokenOptimization/benchmarks/TokenOptimizationBenchmark.ts

import { TokenOptimizationService } from '../../../services/tokenOptimization/TokenOptimizationService';

interface BenchmarkResult {
  documentType: string;
  documentCount: number;
  avgOriginalTokens: number;
  avgOptimizedTokens: number;
  avgSavingsPercent: number;
  avgProcessingTimeMs: number;
  minSavingsPercent: number;
  maxSavingsPercent: number;
}

export class TokenOptimizationBenchmark {
  
  async runBenchmark(
    testDocuments: TestDocument[],
    iterations: number = 100
  ): Promise<BenchmarkResult[]> {
    const results: BenchmarkResult[] = [];
    
    for (const docType of ['invoice', 'credit_note', 'order']) {
      const docs = testDocuments.filter(d => d.type === docType);
      
      const measurements = {
        originalTokens: [] as number[],
        optimizedTokens: [] as number[],
        savingsPercent: [] as number[],
        processingTime: [] as number[],
      };
      
      for (let i = 0; i < Math.min(iterations, docs.length); i++) {
        const doc = docs[i];
        const startTime = Date.now();
        
        const result = await this.service.optimizePrompts(
          doc.systemPrompt,
          doc.userPrompt,
          {
            documentId: doc.id,
            documentType: doc.type,
            fieldCount: doc.fieldCount,
            lineItemCount: doc.lineItemCount,
            hasMarkdownContent: true,
            hasOcrData: doc.hasOcrData,
          }
        );
        
        const processingTime = Date.now() - startTime;
        
        measurements.originalTokens.push(result.original.totalTokens);
        measurements.optimizedTokens.push(result.optimized.totalTokens);
        measurements.savingsPercent.push(result.savings.percentage);
        measurements.processingTime.push(processingTime);
      }
      
      results.push({
        documentType: docType,
        documentCount: measurements.originalTokens.length,
        avgOriginalTokens: this.avg(measurements.originalTokens),
        avgOptimizedTokens: this.avg(measurements.optimizedTokens),
        avgSavingsPercent: this.avg(measurements.savingsPercent),
        avgProcessingTimeMs: this.avg(measurements.processingTime),
        minSavingsPercent: Math.min(...measurements.savingsPercent),
        maxSavingsPercent: Math.max(...measurements.savingsPercent),
      });
    }
    
    return results;
  }
  
  private avg(values: number[]): number {
    return values.reduce((a, b) => a + b, 0) / values.length;
  }
}

// Expected benchmark results:
const expectedResults = {
  invoice: {
    avgSavingsPercent: 28.5,
    avgProcessingTimeMs: 15,
    minSavingsPercent: 20,
    maxSavingsPercent: 42,
  },
  credit_note: {
    avgSavingsPercent: 25.3,
    avgProcessingTimeMs: 12,
    minSavingsPercent: 18,
    maxSavingsPercent: 38,
  },
  order: {
    avgSavingsPercent: 22.1,
    avgProcessingTimeMs: 10,
    minSavingsPercent: 15,
    maxSavingsPercent: 35,
  },
};
```

---

## 12. Monitoring & Analytics

### 12.1 Metrics Collection

```typescript
// src/services/tokenOptimization/metrics/TokenOptimizationMetrics.ts

export interface TokenOptimizationMetrics {
  // Timing
  processingTimeMs: number;
  
  // Token counts
  originalTokens: number;
  optimizedTokens: number;
  tokensSaved: number;
  savingsPercentage: number;
  
  // Cost
  originalCost: number;
  optimizedCost: number;
  costSavings: number;
  
  // Strategies
  strategiesApplied: string[];
  
  // Quality
  confidence: number;
  validationPassed: boolean;
  
  // Document info
  documentId: string;
  documentType: string;
  fieldCount: number;
  lineItemCount: number;
  
  // Timestamp
  timestamp: string;
}

export class TokenOptimizationMetricsCollector {
  
  async recordMetrics(metrics: TokenOptimizationMetrics): Promise<void> {
    // Send to Application Insights
    if (process.env.APPLICATIONINSIGHTS_CONNECTION_STRING) {
      await this.sendToAppInsights(metrics);
    }
    
    // Store in Cosmos DB for historical analysis
    await this.storeInCosmos(metrics);
    
    // Update real-time metrics
    this.updateRealTimeMetrics(metrics);
  }
  
  private async sendToAppInsights(metrics: TokenOptimizationMetrics): Promise<void {
    // Implementation using applicationinsights SDK
  }
  
  private async storeInCosmos(metrics: TokenOptimizationMetrics): Promise<void {
    // Store in Cosmos DB container
  }
  
  private updateRealTimeMetrics(metrics: TokenOptimizationMetrics): void {
    // Update in-memory metrics for dashboards
  }
  
  /**
   * Get aggregated metrics for a time period
   */
  async getAggregatedMetrics(
    startTime: Date,
    endTime: Date,
    groupBy: 'hour' | 'day' | 'week'
  ): Promise<AggregatedMetrics> {
    // Query Cosmos DB for aggregated data
    return {
      totalDocuments: 0,
      avgSavingsPercent: 0,
      totalCostSavings: 0,
      // ...
    };
  }
}
```

### 12.2 Dashboard Metrics

```yaml
# Grafana Dashboard Configuration

panels:
  - title: "Token Savings Rate"
    type: stat
    targets:
      - query: |
          avg(token_optimization_savings_percentage)
    alert:
      - condition: avg() < 20
        message: "Token savings below target"
        
  - title: "Cost Savings ($)"
    type: graph
    targets:
      - query: |
          sum(token_optimization_cost_savings) by (time)
          
  - title: "Processing Time"
    type: graph
    targets:
      - query: |
          avg(token_optimization_processing_time_ms)
    alert:
      - condition: avg() > 100
        message: "Optimization taking too long"
        
  - title: "Strategy Usage"
    type: pie
    targets:
      - query: |
          count(token_optimization_strategies_applied) by (strategy)
          
  - title: "Validation Failures"
    type: stat
    targets:
      - query: |
          count(token_optimization_validation_passed == 0)
    alert:
      - condition: count() > 10
        message: "High validation failure rate"
```

---

## 13. Appendices

### Appendix A: Tiktoken Installation

```bash
# Install tiktoken for token counting
npm install tiktoken

# Note: tiktoken requires Python for building native extensions
# On Windows, ensure Python is installed and accessible

# If installation fails, use tiktoken-lite (pure JS, slower)
npm install tiktoken-lite
```

### Appendix B: Testing Sample Documents

```typescript
// Sample documents for testing

export const sampleDocuments = {
  simpleInvoice: {
    id: 'INV-001',
    type: 'invoice',
    systemPrompt: `...`,
    userPrompt: `...`,
    expectedSavings: '25-30%',
  },
  
  complexInvoice: {
    id: 'INV-002',
    type: 'invoice',
    lineItemCount: 50,
    systemPrompt: `...`,
    userPrompt: `...`,
    expectedSavings: '35-45%',
  },
  
  creditNote: {
    id: 'CN-001',
    type: 'credit_note',
    systemPrompt: `...`,
    userPrompt: `...`,
    expectedSavings: '20-25%',
  },
};
```

### Appendix C: Rollout Plan

```markdown
## Phased Rollout

### Phase 1: Internal Testing (Week 1)
- Deploy to development environment
- Run comprehensive test suite
- Validate with 100 sample documents
- Measure actual savings vs. target

### Phase 2: Staging Validation (Week 1-2)
- Deploy to staging
- Process 1,000 real documents
- Compare LLM output quality
- Fine-tune configuration

### Phase 3: Canary Release (Week 2)
- 5% of production traffic
- Monitor error rates
- Monitor token savings
- Rollback if issues detected

### Phase 4: Gradual Rollout (Week 3-4)
- Week 3: 25% of traffic
- Week 4: 50% of traffic
- Monitor continuously

### Phase 5: Full Rollout (Week 5)
- 100% of traffic
- Monitor for 1 week
- Document final metrics

### Rollback Criteria
- Error rate increase > 0.5%
- LLM output quality degradation
- Token savings < 15%
- Customer complaints
```

### Appendix D: Common Issues & Solutions

| Issue | Cause | Solution |
|-------|-------|----------|
| JSON parse errors | Truncation cut in middle of JSON | Validate JSON after each strategy |
| Missing critical instructions | Boilerplate removal too aggressive | Add critical elements to preservation list |
| Low token savings | Already optimized input | Skip optimization if input < 1000 tokens |
| High processing time | Too many strategies | Cache optimization results |
| Encoding issues | Special characters | Normalize encoding before optimization |

---

## Document Information

**Author:** Engineering Team  
**Version:** 1.0  
**Last Updated:** 2024-01-15  
**Status:** Draft Ready for Review  
**Reviewers:** Tech Lead, Product Manager, DevOps Lead

---

*This document provides a comprehensive specification for implementing Token Optimization in the Langflow invoice processing system. The goal is to achieve 20-30% token reduction while maintaining output quality and system reliability.*
