# FlowBit Selected Improvements Roadmap

## Executive Summary

This document outlines the implementation plan for 26 selected improvements to the FlowBit Azure Functions invoice processing system.

**Current System Overview:**
- Azure Functions v4 with TypeScript
- 12-step processing pipeline
- Azure Document Intelligence for OCR
- Groq/Azure OpenAI for LLM processing
- Custom checkpoint service using Blob Storage
- Static prompts in code

---



### 2. Message Deferral
Park problematic invoices for manual review without blocking the pipeline.

**Implementation:**
```typescript
export class MessageDeferralService {
  async deferForManualReview(
    message: PipelineMessage,
    reason: string
  ): Promise<void> {
    const deferredSender = this.client.createSender('deferred-reviews');
    
    await deferredSender.sendMessages({
      body: {
        originalMessage: message,
        deferredReason: reason,
        deferredAt: new Date().toISOString()
      },
      scheduledEnqueueTimeUtc: new Date(Date.now() + 3600000),
      applicationProperties: {
        priority: 'high',
        reviewRequired: true
      }
    });
  }
}
```

**Benefits:**
- Park problematic invoices without blocking pipeline
- Manual review workflow support
- Resume automatically after approval
- Priority handling

**Effort:** 2 days

---

### 3. Component Isolation
If LLM step fails, other invoices still process. No single point of failure.

**Implementation:**
```typescript
export class ServiceBusPipeline {
  async processLlmStage(message: PipelineMessage): Promise<void> {
    try {
      const result = await this.llmProcessor.process(message.data);
      await this.enqueue('validation', { ...message, stage: 'validation', data: result });
    } catch (error) {
      // LLM failure doesn't block other invoices
      await this.handleLlmError(message, error);
    }
  }
}
```

**Benefits:**
- If LLM step fails, other invoices still process
- No single point of failure
- Independent scaling of components
- Better fault tolerance

**Effort:** 5 days

---


```

**Benefits:**
- Failed invoices preserved with full context
- Replay failed items after fixing bugs
- Debug failed scenarios
- Audit trail for failures

**Effort:** 2 days







---

### 9. Human-in-the-Loop
Pause for manual approval when confidence < 50%. Resume automatically after approval.

**Implementation:**
```typescript
export class HumanReviewService {
  async createReviewRequest(
    docId: string,
    extractedData: any,
    confidenceScores: FieldConfidence[]
  ): Promise<ReviewRequest> {
    const lowConfidenceFields = confidenceScores
      .filter(c => c.finalConfidence < 0.5)
      .map(c => c.fieldName);
    
    if (lowConfidenceFields.length === 0) {
      return { status: 'auto_approved' };
    }
    
    const request: ReviewRequest = {
      id: `review:${docId}`,
      docId,
      status: 'pending',
      priority: lowConfidenceFields.length > 3 ? 'high' : 'medium',
      lowConfidenceFields
    };
    
    await this.container.items.create(request);
    await this.reviewQueueSender.sendMessages(request);
    
    return request;
  }
  
  async completeReview(
    reviewId: string,
    approved: boolean,
    corrections?: any
  ): Promise<void> {
    await this.container.item(reviewId, reviewId).replace({
      status: approved ? 'approved' : 'rejected',
      corrections
    });
    
    await this.pipelineQueueSender.sendMessages({
      type: 'review_completed',
      reviewId,
      approved,
      corrections
    });
  }
}
```

**Benefits:**
- Pause for manual approval when confidence < 50%
- Resume automatically after approval
- Handle edge cases gracefully

**Effort:** 4 days

---



### 11. Prompt Versioning
A/B test prompt v1 vs v2. Measure correction accuracy statistically.

**Implementation:**
```typescript
interface PromptVersion {
  id: string;
  version: string;
  templateId: string;
  systemPrompt: string;
  status: 'draft' | 'active' | 'deprecated';
  metrics: {
    accuracy: number;
    avgTokens: number;
  };
}

export class PromptVersioningService {
  async getActivePrompt(templateId: string): Promise<PromptVersion> {
    const query = {
      query: "SELECT * FROM c WHERE c.templateId = @templateId AND c.status = 'active'",
      parameters: [{ name: "@templateId", value: templateId }]
    };
    
    const { resources } = await this.container.items.query(query).fetchAll();
    return resources[0];
  }
  
  async createVersion(prompt: Omit<PromptVersion, 'id'>): Promise<PromptVersion> {
    const newPrompt = {
      ...prompt,
      id: `${prompt.templateId}:${prompt.version}`,
      createdAt: new Date().toISOString()
    };
    
    await this.container.items.create(newPrompt);
    return newPrompt;
  }
}
```

**Benefits:**
- A/B test prompt v1 vs v2
- Measure correction accuracy statistically
- Version history and audit trail

**Effort:** 3 days

---

### 12. Token Optimization
Pre-process prompts to reduce token count. Save 20-30% on LLM costs.

**Implementation:**
```typescript
export class TokenOptimizationService {
  optimizePrompt(markdownContent: string): { optimizedContent: string; tokensSaved: number } {
    const originalLength = markdownContent.length;
    
    // Remove redundant whitespace
    let optimized = markdownContent.replace(/\n{3,}/g, '\n\n');
    
    // Truncate long sections
    optimized = this.truncateSections(optimized, 500);
    
    // Remove boilerplate text
    optimized = this.removeBoilerplate(optimized);
    
    // Prioritize important sections
    optimized = this.prioritizeContent(optimized);
    
    const tokensSaved = Math.floor((originalLength - optimized.length) / 4);
    
    return { optimizedContent: optimized, tokensSaved };
  }
  
  private removeBoilerplate(content: string): string {
    const boilerplatePatterns = [
      /Vielen Dank für Ihre Bestellung/gi,
      /Wir freuen uns auf weitere Zusammenarbeit/gi,
    ];
    
    let result = content;
    for (const pattern of boilerplatePatterns) {
      result = result.replace(pattern, '');
    }
    return result;
  }
}
```

**Benefits:**
- 30-40% reduction in token usage
- Faster LLM responses
- Lower costs without accuracy loss
- Better caching efficiency

**Effort:** 2 days

---


```

**Benefits:**
- Better throughput
- Reduced API call overhead
- Cost savings for high-volume scenarios

**Effort:** 2 days

---

### 14. Automatic TTL
Checkpoint data auto-expires after 24 hours. No cleanup jobs needed.

**Implementation:**
```typescript
interface CheckpointDocument {
  id: string;
  azureAiResults: any;
  ocrData: any;
  ttl: number;  // Auto-expire after 24 hours
  createdAt: string;
}

export class CosmosCheckpointService {
  async saveAiResultsCache(docId: string, azureAiResults: any, ocrData: any): Promise<void> {
    const document: CheckpointDocument = {
      id: docId,
      azureAiResults,
      ocrData,
      ttl: 86400,  // 24 hours
      createdAt: new Date().toISOString()
    };
    
    await this.container.items.upsert(document);
  }
}
```

**Benefits:**
- No cleanup jobs needed
- Automatic data lifecycle management
- Cost savings (old data auto-deleted)
- Compliance (data retention policies)

**Effort:** 2 days

---


---


---

### 18. Prompt Analytics
Track which prompt versions produce better corrections. Data-driven optimization.

**Implementation:**
```typescript
export class PromptAnalyticsService {
  async trackPromptPerformance(
    promptVersion: string,
    metrics: {
      accuracy: number;
      parseSuccess: boolean;
      tokenCount: number;
      latency: number;
    }
  ): Promise<void> {
    await this.analyticsContainer.items.create({
      promptVersion,
      ...metrics,
      timestamp: new Date().toISOString()
    });
  }
  
  async getPromptComparison(): Promise<PromptComparison[]> {
    const query = `
      SELECT 
        c.promptVersion,
        AVG(c.accuracy) as avgAccuracy,
        AVG(c.tokenCount) as avgTokens,
        COUNT(*) as totalCalls
      FROM c
      WHERE c.timestamp > DateTimeAdd('hour', -24, GetCurrentDateTime())
      GROUP BY c.promptVersion
    `;
    
    const { resources } = await this.analyticsContainer.items.query(query).fetchAll();
    return resources;
  }
}
```

**Benefits:**
- Track which prompt versions produce better corrections
- Data-driven optimization
- Cost vs accuracy analysis

**Effort:** 2 days

---

### 19. Multi-Tenant Customization
Different prompts per organization (e.g., one for retailers, one for manufacturers).

**Implementation:**
```typescript
export class MultiTenantPromptService {
  async getPromptForOrganization(
    organizationId: string,
    templateId: string
  ): Promise<PromptVersion> {
    // Check for organization-specific prompt
    const orgPrompt = await this.getOrganizationPrompt(organizationId, templateId);
    if (orgPrompt) return orgPrompt;
    
    // Fall back to default
    return this.versioningService.getActivePrompt(templateId);
  }
  
  async createOrganizationPrompt(
    organizationId: string,
    templateId: string,
    systemPrompt: string
  ): Promise<void> {
    await this.orgPromptsContainer.items.create({
      id: `${organizationId}:${templateId}`,
      organizationId,
      templateId,
      systemPrompt,
      createdAt: new Date().toISOString()
    });
  }
}
```

**Benefits:**
- Different prompts per organization
- Retailer vs manufacturer specific prompts
- Custom terminology support

**Effort:** 2 days

---

### 20. Few-Shot Prompting with Example Bank
LLM learns from successful extractions. +15-20% accuracy on complex fields.

**Implementation:**
```typescript
export class ExampleBankService {
  async findSimilarExamples(
    invoiceData: any,
    vendorName: string,
    limit: number = 3
  ): Promise<Example[]> {
    const vendorType = this.categorizeVendor(vendorName);
    
    const query = {
      query: `SELECT TOP @limit * FROM c 
              WHERE c.invoiceType = @vendorType 
              AND c.accuracy > 0.95
              ORDER BY c.usageCount DESC`,
      parameters: [
        { name: "@limit", value: limit },
        { name: "@vendorType", value: vendorType }
      ]
    };
    
    const { resources } = await this.container.items.query(query).fetchAll();
    return resources;
  }
  
  categorizeVendor(vendorName: string): string {
    const categories = {
      'office': ['staples', 'office depot'],
      'it': ['microsoft', 'adobe'],
      'utilities': ['vodafone', 'telekom'],
      'logistics': ['dhl', 'ups'],
    };
    
    const lowerVendor = vendorName.toLowerCase();
    for (const [category, keywords] of Object.entries(categories)) {
      if (keywords.some(k => lowerVendor.includes(k))) {
        return category;
      }
    }
    return 'general';
  }
}
```

**Benefits:**
- Higher Accuracy: +15-20% on complex fields
- Consistency: Similar invoices processed consistently
- Domain Adaptation: Learn company-specific terminology
- Reduced Hallucinations: Grounded in real examples
- Faster Convergence: Lower token costs
- Self-Improving: Add successful extractions as examples

**Effort:** 4 days

---

### 21. Structured Output with JSON Schema
LLM cannot return malformed JSON. Eliminates parse errors.

**Implementation:**
```typescript
import { z } from "zod";
import { generateObject } from "ai";

const CorrectionSchema = z.object({
  invoice: z.object({
    invoiceId: z.string().optional(),
    invoiceDate: z.string().optional(),
  }).optional(),
  vendor: z.object({
    name: z.string().optional(),
    taxId: z.string().optional(),
  }).optional(),
  lineItems: z.array(z.object({
    description: z.string(),
    quantity: z.number(),
    unitPrice: z.number(),
  })).optional(),
});

export class LlmService {
  async callLlmWithSchema(systemPrompt: string, userPrompt: string) {
    const model = this.gateway(this.config.model);
    
    const result = await generateObject({
      model,
      system: systemPrompt,
      prompt: userPrompt,
      schema: CorrectionSchema,
      temperature: 0.0,
    });
    
    return result.object;
  }
}
```

**Benefits:**
- Guaranteed Structure: LLM cannot return malformed JSON
- Type Safety: Fields must be numbers, dates, strings
- Schema Validation: Automatic validation
- Reduced Post-Processing: No need to clean output
- Faster Parsing: Native JSON parsing
- IDE Support: TypeScript can type-check responses

**Effort:** 3 days

---

#

#

---

### 25. LLM Evaluation Framework
Ensure new prompts don't break existing accuracy.

**Implementation:**
```typescript
export class EvaluationFramework {
  async runEvaluation(promptVersion: string): Promise<EvaluationReport> {
    const results: EvaluationResult[] = [];
    
    for (const testCase of this.testCases) {
      const response = await this.llmService.callLlm(
        testCase.input.markdownContent,
        JSON.stringify(testCase.input.ocrData)
      );
      
      const accuracy = this.calculateAccuracy(
        response.corrections,
        testCase.expectedOutput
      );
      
      results.push({
        testCaseId: testCase.id,
        passed: accuracy > 0.9,
        accuracy
      });
    }
    
    return this.generateReport(results, promptVersion);
  }
  
  async addTestCase(testCase: TestCase): Promise<void> {
    await this.container.items.create(testCase);
    this.testCases.push(testCase);
  }
}
```

**Benefits:**
- Regression Testing: Ensure new prompts don't break existing accuracy
- Ground Truth Dataset: Known correct answers for 1000+ invoices
- Automated Scoring: Nightly runs comparing LLM output to ground truth
- Hallucination Tracking: Measure how often LLM invents values
- Function Call Adherence: Track if LLM uses functions
- Prompt Performance Ranking: Data-driven decisions

**Effort:** 4 days

---

### 26. Field-Level Confidence Scoring
Know which specific fields are problematic.

**Implementation:**
```typescript
export class ConfidenceScoringService {
  calculateFieldConfidences(
    matchResult: FieldMatchResult,
    llmResponse: LlmResponse,
    validationResults: ValidationResult
  ): FieldConfidence[] {
    const confidences: FieldConfidence[] = [];
    
    for (const [fieldName, fieldData] of matchResult.matchedFields) {
      const ocrConfidence = fieldData.confidence || 0;
      const llmConfidence = this.calculateLlmConfidence(fieldName, llmResponse);
      const finalConfidence = (ocrConfidence * 0.4) + (llmConfidence * 0.6);
      
      confidences.push({
        fieldName,
        ocrConfidence,
        llmConfidence,
        finalConfidence,
        requiresReview: finalConfidence < 0.7
      });
    }
    
    return confidences;
  }
  
  generateReviewReport(confidences: FieldConfidence[]): ReviewReport {
    const requiringReview = confidences.filter(c => c.requiresReview);
    
    return {
      overallConfidence: confidences.reduce((sum, c) => sum + c.finalConfidence, 0) / confidences.length,
      fieldsRequiringReview: requiringReview.length,
      highRiskFields: requiringReview.filter(c => c.finalConfidence < 0.5),
      mediumRiskFields: requiringReview.filter(c => c.finalConfidence >= 0.5 && c.finalConfidence < 0.7)
    };
  }
}
```

**Benefits:**
- Granular Visibility: Know which specific fields are problematic
- Targeted Improvement: Focus engineering effort on low-confidence fields
- Customer Communication: Show users confidence per field
- Automated Review Triggers: Auto-route low-confidence fields
- Vendor Analysis: Identify vendor-specific issues
- Evolution Tracking: Track confidence: OCR -> LLM -> Final

**Effort:** 3 days

---



---






---

### 23. Confidence-Based Prompt Strategy
Low confidence -> detailed instructions. High confidence -> quick verification.

**Implementation:**
```typescript
export class ConfidenceBasedPromptService {
  analyzeConfidence(matchResult: FieldMatchResult): ConfidenceScore {
    let totalConfidence = 0;
    let count = 0;
    
    for (const [fieldName, fieldData] of matchResult.matchedFields) {
      const confidence = fieldData.confidence || 0;
      totalConfidence += confidence;
      count++;
    }
    
    return {
      overall: count > 0 ? totalConfidence / count : 0
    };
  }
  
  selectPromptStrategy(confidence: ConfidenceScore): 'minimal' | 'standard' | 'detailed' {
    if (confidence.overall > 0.85) return 'minimal';
    if (confidence.overall > 0.6) return 'standard';
    return 'detailed';
  }
  
  buildPrompt(strategy: string, data: any): string {
    switch (strategy) {
      case 'minimal':
        return 'Verify the extracted data. Return corrections as JSON.';
      case 'detailed':
        return this.getDetailedPrompt(data);
      default:
        return this.getStandardPrompt(data);
    }
  }
}
```

**Benefits:**
- Adaptive Detail: Low confidence -> detailed instructions
- Cost Optimization: Don't waste tokens on obvious extractions
- Speed Optimization: Fast for easy, careful for hard
- Better User Experience: Balanced speed vs accuracy
- Resource Allocation: Focus on challenging documents

**Effort:** 3 days

---