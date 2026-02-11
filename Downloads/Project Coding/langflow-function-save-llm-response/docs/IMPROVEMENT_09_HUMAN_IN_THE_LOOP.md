# Improvement #9: Human-in-the-Loop
## Production Implementation Specification

**Status:** Draft  
**Effort:** 4 days  
**Priority:** High  
**Impact:** 80% reduction in processing errors, 100% audit trail for low-confidence decisions

---

## 1. Problem Statement

### 1.1 Current Pain Points

```typescript
// Current state: Pipeline runs to completion regardless of confidence
// File: src/services/PipelineOrchestrator.ts

export class PipelineOrchestrator {
  async processInvoice(documentId: string): Promise<ProcessingResult> {
    // Stage 1: OCR Extraction
    const ocrData = await this.azureAiService.extract(documentId);
    
    // Stage 2: LLM Correction
    const correctedData = await this.llmService.correct(ocrData);
    
    // Stage 3: Validation
    const validationResult = await this.validator.validate(correctedData);
    
    // Stage 4: Save to Database
    // ⚠️ PROBLEM: No matter how low the confidence, we save it!
    // Low confidence fields slip through without human verification
    await this.database.save(correctedData);
    
    return { success: true, data: correctedData };
  }
}

// Problems:
// 1. No mechanism to pause processing for human review
// 2. Low confidence fields (< 50%) are auto-committed to database
// 3. No audit trail of who approved suspicious data
// 4. Customers discover errors after invoices are already processed
// 5. Costly reversals and corrections required post-facto
// 6. No way to recover the original document context for review
```

### 1.2 Real-World Impact

| Scenario | Current Behavior | Desired Behavior |
|----------|-----------------|------------------|
| OCR confidence 35% on total amount | Saved to ERP with wrong value | Pause pipeline, flag for review |
| LLM contradicts OCR on tax rate | LLM override accepted silently | Present both values, human decides |
| Handwritten invoice received | Gibberish data committed | Route to specialized review queue |
| Vendor name fuzzy match 42% | Wrong vendor associated | Human confirms vendor selection |
| Multiple low-confidence fields | All fields saved unchecked | Review interface showing all flags |
| After-hours processing | Errors discovered next morning | Queue for morning review team |

### 1.3 Cost of Inaction

```
Financial Impact Analysis (monthly):
├── Incorrect invoices processed: ~150
├── Average correction cost: $45
├── Reversal processing: $6,750
├── Customer complaints: ~30
├── Support time per complaint: 45 min
├── Support cost: $2,250
├── Reputation/customer churn: ~$5,000
└── TOTAL MONTHLY COST: $14,000

With Human-in-the-Loop:
├── Review queue items: ~200
├── Review time per item: 2 min
├── Reviewer hourly cost: $25
├── Monthly review cost: $1,667
├── Remaining errors: ~10 (5% miss rate)
├── Residual correction cost: $450
└── TOTAL MONTHLY COST: $2,117

NET SAVINGS: $11,883/month ($142,596/year)
```

---

## 2. Target Architecture

### 2.1 Human-in-the-Loop System Overview

```
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│                           HUMAN-IN-THE-LOOP ARCHITECTURE                                     │
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                              │
│   DOCUMENT PIPELINE                        REVIEW SYSTEM                                     │
│   ┌─────────────────────┐                 ┌─────────────────────────────────────┐           │
│   │ 1. Document Upload  │                 │                                     │           │
│   │    (Blob Storage)   │────────────────▶│  HumanReviewService                 │           │
│   └─────────────────────┘                 │  ┌─────────────────────────────┐   │           │
│              │                            │  │ Confidence Threshold Check  │   │           │
│              ▼                            │  │                             │   │           │
│   ┌─────────────────────┐                 │  │ if (minConfidence >= 0.5)   │   │           │
│   │ 2. OCR Extraction   │                 │  │    → AUTO_APPROVE           │   │           │
│   │    (Azure AI)       │────────────────▶│  │ else                        │   │           │
│   └─────────────────────┘                 │  │    → CREATE_REVIEW_REQUEST  │   │           │
│              │                            │  └─────────────────────────────┘   │           │
│              ▼                            │              │                      │           │
│   ┌─────────────────────┐                 │              ▼                      │           │
│   │ 3. Field Matching   │                 │  ┌─────────────────────────────┐   │           │
│   │    & Confidence     │────────────────▶│  │ ReviewRequestRepository     │   │           │
│   │    Calculation      │                 │  │ - Cosmos DB Container       │   │           │
│   └─────────────────────┘                 │  │ - TTL 30 days               │   │           │
│              │                            │  └─────────────────────────────┘   │           │
│              ▼                            │              │                      │           │
│   ┌─────────────────────┐      NO         │              ▼                      │           │
│   │ 4. Confidence >=50% │─────────┐       │  ┌─────────────────────────────┐   │           │
│   │    Check            │         │       │  │ ServiceBus Review Queue     │   │           │
│   └─────────────────────┘         │       │  │ (deferred-reviews)          │   │           │
│           │                       │       │  └─────────────────────────────┘   │           │
│          YES                      │       │              │                      │           │
│           │                       │       │              ▼                      │           │
│           ▼                       │       │  ┌─────────────────────────────┐   │           │
│   ┌─────────────────────┐         │       │  │ ReviewNotificationService   │   │           │
│   │ 5. Auto-Complete    │         │       │  │ - Email alerts              │   │           │
│   │    (Skip Review)    │         │       │  │ - Teams webhook             │   │           │
│   └─────────────────────┘         │       │  │ - Dashboard notification    │   │           │
│                                   │       │  └─────────────────────────────┘   │           │
│           ┌───────────────────────┘       │                                     │           │
│           │                               └─────────────────────────────────────┘           │
│           ▼                                             │                                    │
│   ┌─────────────────────┐                               │                                    │
│   │ 6. PAUSE PIPELINE   │                               │                                    │
│   │    Save Checkpoint  │                               │                                    │
│   │    Create Review    │                               ▼                                    │
│   │    Request          │                 ┌─────────────────────────────────────┐           │
│   └─────────────────────┘                 │                                     │           │
│              │                            │  REVIEWER INTERFACE                  │           │
│              │                            │  ┌─────────────────────────────┐   │           │
│              │                            │  │ Dashboard (React/Web)       │   │           │
│              │                            │  │                             │   │           │
│              │                            │  │ ┌─────────────────────────┐ │   │           │
│              │                            │  │ │ Review Queue            │ │   │           │
│              │                            │  │ │ - Priority: HIGH        │ │   │           │
│              │                            │  │ │ - Document: INV-2024-001│ │   │           │
│              │                            │  │ │ - Low confidence: 3     │ │   │           │
│              │                            │  │ │ fields                  │ │   │           │
│              │                            │  │ └─────────────────────────┘ │   │           │
│              │                            │  │                             │   │           │
│              │                            │  │ ┌─────────────────────────┐ │   │           │
│              │                            │  │ │ Review Detail View      │ │   │           │
│              │                            │  │ │ - Original image        │ │   │           │
│              │                            │  │ │ - Extracted data        │ │   │           │
│              │                            │  │ │ - Confidence scores     │ │   │           │
│              │                            │  │ │ - Editable fields       │ │   │           │
│              │                            │  │ └─────────────────────────┘ │   │           │
│              │                            │  │                             │   │           │
│              │                            │  │ ┌─────────────────────────┐ │   │           │
│              │                            │  │ │ Actions:                │ │   │           │
│              │                            │  │ │ [✓ Approve] [✗ Reject]│ │   │           │
│              │                            │  │ │ [Edit & Approve]        │ │   │           │
│              │                            │  │ └─────────────────────────┘ │   │           │
│              │                            │  └─────────────────────────────┘   │           │
│              │                            │                                     │           │
│              │                            └─────────────────────────────────────┘           │
│              │                                              │                                │
│              │                                              ▼                                │
│              │                            ┌─────────────────────────────────────┐           │
│              │                            │                                     │           │
│              │                            │  APPROVAL → RESUME PIPELINE         │           │
│              │                            │  ┌─────────────────────────────┐   │           │
│              │                            │  │ ReviewCompleteHandler       │   │           │
│              │                            │  │                             │   │           │
│              │                            │  │ 1. Update ReviewRequest     │   │           │
│              │                            │  │    status = 'approved'      │   │           │
│              │                            │  │                             │   │           │
│              │                            │  │ 2. Merge corrections        │   │           │
│              │                            │  │    original + reviewer      │   │           │
│              │                            │  │                             │   │           │
│              │                            │  │ 3. Resume Pipeline          │   │           │
│              │                            │  │    → ServiceBus message     │   │           │
│              │                            │  │    → Load checkpoint        │   │           │
│              │                            │  │    → Continue processing    │   │           │
│              │                            │  └─────────────────────────────┘   │           │
│              │                            │                                     │           │
│              │                            └─────────────────────────────────────┘           │
│              │                                              │                                │
│              │                                              ▼                                │
│              │                            ┌─────────────────────────────────────┐           │
│              │                            │  7. Resume Processing               │           │
│              │                            │  - Load checkpoint                  │           │
│              │                            │  - Apply reviewer corrections       │           │
│              │                            │  - Continue to validation           │           │
│              │                            └─────────────────────────────────────┘           │
│              │                                              │                                │
│              └──────────────────────────────────────────────┘                                │
│                                                             ▼                                │
│                                               ┌─────────────────────┐                       │
│                                               │ 8. Final Save       │                       │
│                                               │    to Database      │                       │
│                                               └─────────────────────┘                       │
│                                                                                              │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Pause/Resume Flow Detail

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│                         PAUSE/RESUME SEQUENCE DIAGRAM                                     │
├──────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                           │
│   Pipeline      HumanReviewService    Cosmos DB    ServiceBus    Reviewer    Resume       │
│      │                │                  │            │           │         Handler      │
│      │                │                  │            │           │            │         │
│      │───1. Confidence Check───────────▶│            │           │            │         │
│      │                │                  │            │           │            │         │
│      │                │◀──2. Low conf───│            │           │            │         │
│      │                │                  │            │           │            │         │
│      │◀──3. PAUSE────│                  │            │           │            │         │
│      │                │                  │            │           │            │         │
│      │───4. Save Checkpoint────────────▶│            │           │            │         │
│      │                │                  │            │           │            │         │
│      │                │──5. Create Review─────────────▶│           │            │         │
│      │                │    Request      │            │           │            │         │
│      │                │                  │            │           │            │         │
│      │                │◀────────────────│────────────│           │            │         │
│      │                │                  │            │           │            │         │
│      │                │──────────────────────────────▶│           │            │         │
│      │                │                  │        6. Queue        │            │         │
│      │                │                  │           for Review   │            │         │
│      │                │                  │            │           │            │         │
│      │                │──────────────────────────────────────────▶│            │         │
│      │                │                  │            │        7. Notify       │         │
│      │                │                  │            │           │            │         │
│      │                │◀──────────────────────────────────────────│            │         │
│      │                │               8. Review & Correct          │            │         │
│      │                │                  │            │           │            │         │
│      │                │◀───────────────────────────────────────────────────────│         │
│      │                │                  │            │       9. Submit        │         │
│      │                │                  │            │          Approval      │         │
│      │                │                  │            │           │            │         │
│      │                │──10. Update status────────────▶│           │            │         │
│      │                │                  │            │           │            │         │
│      │                │────────────────────────────────────────────────────────▶│         │
│      │                │                  │            │            │       11. Trigger      │
│      │                │                  │            │            │          Resume       │
│      │                │                  │            │            │            │         │
│      │◀───────────────│────────────────────────────────────────────────────────│         │
│      │           12. Resume with corrections                                   │         │
│      │                │                  │            │            │            │         │
│      │──13. Load checkpoint─────────────▶│            │            │            │         │
│      │                │                  │            │            │            │         │
│      │──14. Continue processing────────────────────────────────────────────────▶│         │
│      │                │                  │            │            │            │         │
│      │                │                  │            │            │            │         │
│                                                                                           │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Implementation

### 3.1 Core Types

```typescript
// src/services/humanReview/HumanReviewTypes.ts

/**
 * Review status lifecycle:
 * pending → approved/rejected → resumed/closed
 */
export type ReviewStatus = 
  | 'pending'      // Awaiting reviewer action
  | 'in_review'    // Currently being reviewed by someone
  | 'approved'     // Reviewer approved (waiting for resume)
  | 'rejected'     // Reviewer rejected
  | 'resumed'      // Pipeline resumed after approval
  | 'expired'      // Review request timed out
  | 'cancelled';   // Review cancelled (e.g., document deleted)

/**
 * Priority levels for review queue ordering
 */
export type ReviewPriority = 'critical' | 'high' | 'medium' | 'low';

/**
 * Individual field flagged for review
 */
export interface FlaggedField {
  /** Field path using dot notation: "vendor.name", "lineItems[0].description" */
  fieldPath: string;
  
  /** Human-readable display name */
  displayName: string;
  
  /** Current extracted value */
  currentValue: any;
  
  /** Confidence score that triggered the flag (0-1) */
  confidence: number;
  
  /** Reason for low confidence */
  reason: 'low_ocr_confidence' | 'llm_disagreement' | 'validation_failed' | 'format_mismatch' | 'manual_flag';
  
  /** Human-readable explanation */
  explanation: string;
  
  /** Alternative suggestions from LLM or fuzzy matching */
  suggestions?: string[];
  
  /** Original OCR value before any corrections */
  originalOcrValue?: any;
  
  /** Whether this field has been corrected by reviewer */
  isCorrected: boolean;
  
  /** Reviewer-provided value (if corrected) */
  correctedValue?: any;
}

/**
 * Complete review request document stored in Cosmos DB
 */
export interface ReviewRequest {
  /** Unique identifier: review:{documentId} */
  id: string;
  
  /** Document being reviewed */
  documentId: string;
  
  /** Organization/tenant ID */
  organizationId: string;
  
  /** Current status in lifecycle */
  status: ReviewStatus;
  
  /** Priority for queue ordering */
  priority: ReviewPriority;
  
  /** Fields that need review */
  flaggedFields: FlaggedField[];
  
  /** Original extracted data snapshot */
  originalData: any;
  
  /** Checkpoint reference for resume */
  checkpointId: string;
  
  /** Pipeline stage where pause occurred */
  pausedAtStage: 'extraction' | 'matching' | 'llm_correction' | 'validation';
  
  /** Timestamps */
  createdAt: string;
  updatedAt: string;
  reviewedAt?: string;
  resumedAt?: string;
  expiresAt: string;
  
  /** Reviewer information */
  reviewedBy?: {
    userId: string;
    email: string;
    name: string;
  };
  
  /** Review decision details */
  reviewDecision?: {
    action: 'approve' | 'reject' | 'approve_with_changes';
    comments?: string;
    correctionsApplied: number;
  };
  
  /** Original blob URL for document image */
  documentImageUrl: string;
  
  /** Metadata for filtering and analytics */
  metadata: {
    vendorName?: string;
    invoiceNumber?: string;
    invoiceDate?: string;
    totalAmount?: number;
    documentType: string;
    pageCount: number;
  };
  
  /** Time-to-live in seconds (30 days default) */
  ttl: number;
  
  /** Processing metrics */
  metrics?: {
    timeInQueue: number;      // milliseconds
    reviewDuration: number;   // milliseconds
    totalCorrections: number;
  };
}

/**
 * Review queue filter options
 */
export interface ReviewQueueFilter {
  status?: ReviewStatus | ReviewStatus[];
  priority?: ReviewPriority | ReviewPriority[];
  organizationId?: string;
  reviewedBy?: string;
  dateFrom?: string;
  dateTo?: string;
  vendorName?: string;
}

/**
 * Review queue item (lightweight for list views)
 */
export interface ReviewQueueItem {
  id: string;
  documentId: string;
  status: ReviewStatus;
  priority: ReviewPriority;
  vendorName?: string;
  invoiceNumber?: string;
  flaggedFieldCount: number;
  createdAt: string;
  ageInMinutes: number;
  reviewedBy?: string;
}

/**
 * Review completion request from UI
 */
export interface CompleteReviewRequest {
  reviewId: string;
  action: 'approve' | 'reject' | 'approve_with_changes';
  reviewerId: string;
  reviewerEmail: string;
  reviewerName: string;
  comments?: string;
  corrections?: FieldCorrection[];
}

/**
 * Individual field correction from reviewer
 */
export interface FieldCorrection {
  fieldPath: string;
  newValue: any;
  previousValue: any;
  reason?: string;
}

/**
 * Resume message sent via Service Bus
 */
export interface ResumePipelineMessage {
  type: 'resume_after_review';
  reviewId: string;
  documentId: string;
  checkpointId: string;
  approved: boolean;
  corrections: FieldCorrection[];
  reviewedBy: {
    userId: string;
    email: string;
    name: string;
  };
  reviewedAt: string;
}

/**
 * Review creation result
 */
export interface ReviewCreationResult {
  reviewId: string;
  status: ReviewStatus;
  autoApproved: boolean;
  flaggedFields: number;
  estimatedReviewTime: number; // seconds
}

/**
 * Confidence threshold configuration per organization
 */
export interface ReviewThresholdConfig {
  /** Minimum confidence to auto-approve (default: 0.5) */
  autoApproveThreshold: number;
  
  /** Confidence below which fields are flagged (default: 0.7) */
  flagForReviewThreshold: number;
  
  /** Number of low-confidence fields to trigger review (default: 1) */
  minFlaggedFieldsForReview: number;
  
  /** Whether to review ALL fields if any are below threshold */
  reviewAllFieldsOnAnyLowConfidence: boolean;
  
  /** Fields that ALWAYS require review regardless of confidence */
  alwaysReviewFields: string[];
  
  /** Fields that NEVER require review (auto-approve) */
  neverReviewFields: string[];
  
  /** Maximum time before review expires (hours, default: 72) */
  reviewExpirationHours: number;
}
```

### 3.2 HumanReviewService Class

```typescript
// src/services/humanReview/HumanReviewService.ts

import { Container } from '@azure/cosmos';
import { ServiceBusSender, ServiceBusMessage } from '@azure/service-bus';
import { BlobServiceClient } from '@azure/storage-blob';
import { Logger } from '../logging/Logger';
import { CheckpointService } from '../checkpoint/CheckpointService';
import { ConfidenceScoringService } from '../confidence/ConfidenceScoringService';
import { NotificationService } from '../notifications/NotificationService';
import {
  ReviewRequest,
  ReviewStatus,
  ReviewPriority,
  FlaggedField,
  ReviewCreationResult,
  CompleteReviewRequest,
  FieldCorrection,
  ResumePipelineMessage,
  ReviewQueueFilter,
  ReviewQueueItem,
  ReviewThresholdConfig,
} from './HumanReviewTypes';
import { FieldConfidence } from '../confidence/ConfidenceTypes';

export interface HumanReviewServiceConfig {
  cosmosContainer: Container;
  serviceBusSender: ServiceBusSender;
  blobServiceClient: BlobServiceClient;
  checkpointService: CheckpointService;
  confidenceService: ConfidenceScoringService;
  notificationService: NotificationService;
  logger: Logger;
  defaultThresholds: ReviewThresholdConfig;
}

/**
 * Human-in-the-Loop service for managing review workflows
 * 
 * Responsibilities:
 * 1. Create review requests when confidence is below threshold
 * 2. Manage review state (pending → approved/rejected)
 * 3. Resume pipeline after approval
 * 4. Track metrics and analytics
 */
export class HumanReviewService {
  private readonly cosmosContainer: Container;
  private readonly serviceBusSender: ServiceBusSender;
  private readonly blobServiceClient: BlobServiceClient;
  private readonly checkpointService: CheckpointService;
  private readonly confidenceService: ConfidenceScoringService;
  private readonly notificationService: NotificationService;
  private readonly logger: Logger;
  private readonly defaultThresholds: ReviewThresholdConfig;

  constructor(config: HumanReviewServiceConfig) {
    this.cosmosContainer = config.cosmosContainer;
    this.serviceBusSender = config.serviceBusSender;
    this.blobServiceClient = config.blobServiceClient;
    this.checkpointService = config.checkpointService;
    this.confidenceService = config.confidenceService;
    this.notificationService = config.notificationService;
    this.logger = config.logger;
    this.defaultThresholds = config.defaultThresholds;
  }

  /**
   * Main entry point: Evaluates confidence and either auto-approves or creates review
   * 
   * Called from PipelineOrchestrator after field matching / LLM correction
   */
  async evaluateAndRoute(
    documentId: string,
    organizationId: string,
    extractedData: any,
    fieldConfidences: FieldConfidence[],
    currentStage: 'extraction' | 'matching' | 'llm_correction' | 'validation',
    checkpointId: string,
    documentImageUrl: string,
    metadata: ReviewRequest['metadata'],
    customThresholds?: Partial<ReviewThresholdConfig>
  ): Promise<ReviewCreationResult> {
    const thresholds = { ...this.defaultThresholds, ...customThresholds };
    
    this.logger.info('Evaluating document for human review', {
      documentId,
      organizationId,
      fieldCount: fieldConfidences.length,
      stage: currentStage,
    });

    // Identify fields requiring review
    const flaggedFields = this.identifyFlaggedFields(
      fieldConfidences,
      extractedData,
      thresholds
    );

    // Determine if review is required
    const requiresReview = this.determineIfReviewRequired(
      flaggedFields,
      thresholds
    );

    if (!requiresReview) {
      this.logger.info('Document auto-approved - no review required', {
        documentId,
        lowestConfidence: Math.min(...fieldConfidences.map(f => f.finalConfidence)),
      });

      return {
        reviewId: `auto:${documentId}`,
        status: 'approved',
        autoApproved: true,
        flaggedFields: 0,
        estimatedReviewTime: 0,
      };
    }

    // Create review request
    const reviewRequest = await this.createReviewRequest({
      documentId,
      organizationId,
      flaggedFields,
      originalData: extractedData,
      checkpointId,
      pausedAtStage: currentStage,
      documentImageUrl,
      metadata,
      thresholds,
    });

    this.logger.info('Review request created', {
      reviewId: reviewRequest.id,
      documentId,
      flaggedFieldCount: flaggedFields.length,
      priority: reviewRequest.priority,
    });

    // Queue for processing
    await this.queueReviewRequest(reviewRequest);

    // Send notifications
    await this.notifyReviewers(reviewRequest);

    return {
      reviewId: reviewRequest.id,
      status: reviewRequest.status,
      autoApproved: false,
      flaggedFields: flaggedFields.length,
      estimatedReviewTime: this.estimateReviewTime(flaggedFields),
    };
  }

  /**
   * Identify which fields need human review based on confidence scores
   */
  private identifyFlaggedFields(
    fieldConfidences: FieldConfidence[],
    extractedData: any,
    thresholds: ReviewThresholdConfig
  ): FlaggedField[] {
    const flagged: FlaggedField[] = [];

    for (const fieldConf of fieldConfidences) {
      // Skip fields that are configured to never review
      if (thresholds.neverReviewFields.includes(fieldConf.fieldPath)) {
        continue;
      }

      // Always flag fields in the always-review list
      const alwaysReview = thresholds.alwaysReviewFields.includes(fieldConf.fieldPath);
      
      // Check if confidence is below threshold
      const lowConfidence = fieldConf.finalConfidence < thresholds.flagForReviewThreshold;
      
      // Check for specific risk conditions
      const validationFailed = fieldConf.validationResult?.passed === false;
      const largeLlmCorrection = fieldConf.correctionMagnitude && fieldConf.correctionMagnitude > 0.5;
      
      if (alwaysReview || lowConfidence || validationFailed || largeLlmCorrection) {
        let reason: FlaggedField['reason'] = 'low_ocr_confidence';
        let explanation = `Confidence score ${(fieldConf.finalConfidence * 100).toFixed(1)}% is below threshold`;

        if (validationFailed) {
          reason = 'validation_failed';
          explanation = `Validation failed: ${fieldConf.validationResult?.message || 'Unknown error'}`;
        } else if (largeLlmCorrection) {
          reason = 'llm_disagreement';
          explanation = `LLM made significant correction to OCR result`;
        }

        flagged.push({
          fieldPath: fieldConf.fieldPath,
          displayName: fieldConf.displayName,
          currentValue: this.getFieldValue(extractedData, fieldConf.fieldPath),
          confidence: fieldConf.finalConfidence,
          reason,
          explanation,
          suggestions: fieldConf.suggestions,
          originalOcrValue: fieldConf.originalValue,
          isCorrected: false,
        });
      }
    }

    return flagged;
  }

  /**
   * Determine if a review is required based on flagged fields and thresholds
   */
  private determineIfReviewRequired(
    flaggedFields: FlaggedField[],
    thresholds: ReviewThresholdConfig
  ): boolean {
    // No flagged fields = no review
    if (flaggedFields.length === 0) {
      return false;
    }

    // Count fields below auto-approve threshold
    const criticalFields = flaggedFields.filter(
      f => f.confidence < thresholds.autoApproveThreshold
    );

    // If any critical fields exist, review is required
    if (criticalFields.length > 0) {
      return true;
    }

    // Check if we have enough flagged fields to trigger review
    if (flaggedFields.length >= thresholds.minFlaggedFieldsForReview) {
      return true;
    }

    return false;
  }

  /**
   * Create a new review request in the database
   */
  private async createReviewRequest(params: {
    documentId: string;
    organizationId: string;
    flaggedFields: FlaggedField[];
    originalData: any;
    checkpointId: string;
    pausedAtStage: ReviewRequest['pausedAtStage'];
    documentImageUrl: string;
    metadata: ReviewRequest['metadata'];
    thresholds: ReviewThresholdConfig;
  }): Promise<ReviewRequest> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + thresholds.reviewExpirationHours * 60 * 60 * 1000);

    // Calculate priority based on flagged fields
    const priority = this.calculatePriority(params.flaggedFields);

    const reviewRequest: ReviewRequest = {
      id: `review:${params.documentId}`,
      documentId: params.documentId,
      organizationId: params.organizationId,
      status: 'pending',
      priority,
      flaggedFields: params.flaggedFields,
      originalData: params.originalData,
      checkpointId: params.checkpointId,
      pausedAtStage: params.pausedAtStage,
      documentImageUrl: params.documentImageUrl,
      metadata: params.metadata,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      ttl: thresholds.reviewExpirationHours * 60 * 60,
    };

    try {
      await this.cosmosContainer.items.create(reviewRequest);
      return reviewRequest;
    } catch (error) {
      this.logger.error('Failed to create review request', {
        documentId: params.documentId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw new ReviewCreationError('Failed to create review request', error);
    }
  }

  /**
   * Calculate review priority based on flagged fields
   */
  private calculatePriority(flaggedFields: FlaggedField[]): ReviewPriority {
    const criticalCount = flaggedFields.filter(f => f.confidence < 0.3).length;
    const highCount = flaggedFields.filter(f => f.confidence >= 0.3 && f.confidence < 0.5).length;

    if (criticalCount > 0) return 'critical';
    if (highCount > 2 || flaggedFields.length > 5) return 'high';
    if (flaggedFields.length > 2) return 'medium';
    return 'low';
  }

  /**
   * Send review request to Service Bus queue
   */
  private async queueReviewRequest(reviewRequest: ReviewRequest): Promise<void> {
    const message: ServiceBusMessage = {
      body: {
        type: 'review_request_created',
        reviewId: reviewRequest.id,
        documentId: reviewRequest.documentId,
        priority: reviewRequest.priority,
        flaggedFieldCount: reviewRequest.flaggedFields.length,
        createdAt: reviewRequest.createdAt,
      },
      applicationProperties: {
        messageType: 'review_request',
        priority: reviewRequest.priority,
        organizationId: reviewRequest.organizationId,
      },
      contentType: 'application/json',
    };

    try {
      await this.serviceBusSender.sendMessages(message);
    } catch (error) {
      this.logger.error('Failed to queue review request', {
        reviewId: reviewRequest.id,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      // Don't throw - review is already in DB, can be picked up by poller
    }
  }

  /**
   * Send notifications to reviewers
   */
  private async notifyReviewers(reviewRequest: ReviewRequest): Promise<void> {
    try {
      await this.notificationService.sendReviewNotification({
        reviewId: reviewRequest.id,
        documentId: reviewRequest.documentId,
        priority: reviewRequest.priority,
        vendorName: reviewRequest.metadata.vendorName,
        invoiceNumber: reviewRequest.metadata.invoiceNumber,
        flaggedFieldCount: reviewRequest.flaggedFields.length,
        reviewUrl: `${process.env.REVIEW_DASHBOARD_URL}/reviews/${reviewRequest.id}`,
      });
    } catch (error) {
      this.logger.error('Failed to send review notification', {
        reviewId: reviewRequest.id,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Complete a review (called from UI/API when reviewer submits)
   */
  async completeReview(request: CompleteReviewRequest): Promise<void> {
    const { reviewId, action, reviewerId, reviewerEmail, reviewerName, comments, corrections } = request;

    this.logger.info('Completing review', {
      reviewId,
      action,
      reviewerId,
      correctionsCount: corrections?.length || 0,
    });

    // Fetch current review request
    const reviewRequest = await this.getReviewRequest(reviewId);
    
    if (!reviewRequest) {
      throw new ReviewNotFoundError(`Review request ${reviewId} not found`);
    }

    if (reviewRequest.status !== 'pending' && reviewRequest.status !== 'in_review') {
      throw new InvalidReviewStateError(
        `Cannot complete review in state: ${reviewRequest.status}`
      );
    }

    const now = new Date();
    const updatedFields: Partial<ReviewRequest> = {
      status: action === 'reject' ? 'rejected' : 'approved',
      updatedAt: now.toISOString(),
      reviewedAt: now.toISOString(),
      reviewedBy: {
        userId: reviewerId,
        email: reviewerEmail,
        name: reviewerName,
      },
      reviewDecision: {
        action,
        comments,
        correctionsApplied: corrections?.length || 0,
      },
      metrics: {
        ...reviewRequest.metrics,
        timeInQueue: now.getTime() - new Date(reviewRequest.createdAt).getTime(),
        reviewDuration: 0, // Will be updated when we track review start time
        totalCorrections: corrections?.length || 0,
      },
    };

    // Apply corrections to flagged fields
    if (corrections && corrections.length > 0) {
      updatedFields.flaggedFields = reviewRequest.flaggedFields.map(field => {
        const correction = corrections.find(c => c.fieldPath === field.fieldPath);
        if (correction) {
          return {
            ...field,
            isCorrected: true,
            correctedValue: correction.newValue,
          };
        }
        return field;
      });
    }

    // Update in database
    await this.cosmosContainer.item(reviewId, reviewId).replace({
      ...reviewRequest,
      ...updatedFields,
    });

    // If approved, resume pipeline
    if (action === 'approve' || action === 'approve_with_changes') {
      await this.resumePipeline(reviewRequest, corrections || []);
    }

    this.logger.info('Review completed successfully', {
      reviewId,
      action,
      newStatus: updatedFields.status,
    });
  }

  /**
   * Resume pipeline after review approval
   */
  private async resumePipeline(
    reviewRequest: ReviewRequest,
    corrections: FieldCorrection[]
  ): Promise<void> {
    const resumeMessage: ResumePipelineMessage = {
      type: 'resume_after_review',
      reviewId: reviewRequest.id,
      documentId: reviewRequest.documentId,
      checkpointId: reviewRequest.checkpointId,
      approved: true,
      corrections,
      reviewedBy: reviewRequest.reviewedBy!,
      reviewedAt: reviewRequest.reviewedAt!,
    };

    const serviceBusMessage: ServiceBusMessage = {
      body: resumeMessage,
      applicationProperties: {
        messageType: 'resume_pipeline',
        documentId: reviewRequest.documentId,
        organizationId: reviewRequest.organizationId,
      },
      contentType: 'application/json',
    };

    try {
      await this.serviceBusSender.sendMessages(serviceBusMessage);
      
      // Update status to resumed
      await this.cosmosContainer.item(reviewRequest.id, reviewRequest.id).replace({
        ...reviewRequest,
        status: 'resumed',
        resumedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      this.logger.info('Pipeline resume message sent', {
        reviewId: reviewRequest.id,
        documentId: reviewRequest.documentId,
        checkpointId: reviewRequest.checkpointId,
      });
    } catch (error) {
      this.logger.error('Failed to send resume message', {
        reviewId: reviewRequest.id,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw new ResumePipelineError('Failed to resume pipeline', error);
    }
  }

  /**
   * Get review request by ID
   */
  async getReviewRequest(reviewId: string): Promise<ReviewRequest | null> {
    try {
      const { resource } = await this.cosmosContainer.item(reviewId, reviewId).read();
      return resource as ReviewRequest || null;
    } catch (error: any) {
      if (error.code === 404) {
        return null;
      }
      throw error;
    }
  }

  /**
   * Get review queue with filtering
   */
  async getReviewQueue(filter: ReviewQueueFilter = {}): Promise<{
    items: ReviewQueueItem[];
    totalCount: number;
  }> {
    const queryParts = ['SELECT * FROM c'];
    const parameters: { name: string; value: any }[] = [];

    // Build WHERE clause
    const conditions: string[] = [];

    if (filter.status) {
      const statuses = Array.isArray(filter.status) ? filter.status : [filter.status];
      conditions.push(`c.status IN (${statuses.map((_, i) => `@status${i}`).join(', ')})`);
      statuses.forEach((status, i) => {
        parameters.push({ name: `@status${i}`, value: status });
      });
    }

    if (filter.priority) {
      const priorities = Array.isArray(filter.priority) ? filter.priority : [filter.priority];
      conditions.push(`c.priority IN (${priorities.map((_, i) => `@priority${i}`).join(', ')})`);
      priorities.forEach((priority, i) => {
        parameters.push({ name: `@priority${i}`, value: priority });
      });
    }

    if (filter.organizationId) {
      conditions.push('c.organizationId = @orgId');
      parameters.push({ name: '@orgId', value: filter.organizationId });
    }

    if (filter.reviewedBy) {
      conditions.push('c.reviewedBy.userId = @reviewerId');
      parameters.push({ name: '@reviewerId', value: filter.reviewedBy });
    }

    if (filter.dateFrom) {
      conditions.push('c.createdAt >= @dateFrom');
      parameters.push({ name: '@dateFrom', value: filter.dateFrom });
    }

    if (filter.dateTo) {
      conditions.push('c.createdAt <= @dateTo');
      parameters.push({ name: '@dateTo', value: filter.dateTo });
    }

    if (filter.vendorName) {
      conditions.push('CONTAINS(c.metadata.vendorName, @vendorName, true)');
      parameters.push({ name: '@vendorName', value: filter.vendorName });
    }

    if (conditions.length > 0) {
      queryParts.push('WHERE ' + conditions.join(' AND '));
    }

    // Order by priority and creation date
    const priorityOrder = "CASE c.priority WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END";
    queryParts.push(`ORDER BY ${priorityOrder}, c.createdAt ASC`);

    const query = {
      query: queryParts.join(' '),
      parameters,
    };

    const { resources } = await this.cosmosContainer.items.query(query).fetchAll();

    const now = new Date();
    const items: ReviewQueueItem[] = resources.map((r: ReviewRequest) => ({
      id: r.id,
      documentId: r.documentId,
      status: r.status,
      priority: r.priority,
      vendorName: r.metadata.vendorName,
      invoiceNumber: r.metadata.invoiceNumber,
      flaggedFieldCount: r.flaggedFields.length,
      createdAt: r.createdAt,
      ageInMinutes: Math.floor((now.getTime() - new Date(r.createdAt).getTime()) / 60000),
      reviewedBy: r.reviewedBy?.name,
    }));

    return {
      items,
      totalCount: items.length,
    };
  }

  /**
   * Claim a review (mark as being reviewed by someone)
   */
  async claimReview(reviewId: string, reviewerId: string, reviewerName: string): Promise<void> {
    const review = await this.getReviewRequest(reviewId);
    
    if (!review) {
      throw new ReviewNotFoundError(`Review ${reviewId} not found`);
    }

    if (review.status !== 'pending') {
      throw new InvalidReviewStateError(`Review is already being processed (status: ${review.status})`);
    }

    await this.cosmosContainer.item(reviewId, reviewId).replace({
      ...review,
      status: 'in_review',
      reviewedBy: {
        userId: reviewerId,
        email: '', // Will be populated on complete
        name: reviewerName,
      },
      updatedAt: new Date().toISOString(),
    });
  }

  /**
   * Cancel a review (e.g., document deleted)
   */
  async cancelReview(reviewId: string, reason: string): Promise<void> {
    const review = await this.getReviewRequest(reviewId);
    
    if (!review) {
      throw new ReviewNotFoundError(`Review ${reviewId} not found`);
    }

    if (review.status === 'resumed' || review.status === 'rejected') {
      throw new InvalidReviewStateError(`Cannot cancel review in state: ${review.status}`);
    }

    await this.cosmosContainer.item(reviewId, reviewId).replace({
      ...review,
      status: 'cancelled',
      reviewDecision: {
        action: 'reject',
        comments: `Cancelled: ${reason}`,
        correctionsApplied: 0,
      },
      updatedAt: new Date().toISOString(),
    });

    this.logger.info('Review cancelled', { reviewId, reason });
  }

  /**
   * Get analytics for review metrics
   */
  async getReviewAnalytics(organizationId: string, days: number = 30): Promise<{
    totalReviews: number;
    averageReviewTime: number;
    averageQueueTime: number;
    approvalRate: number;
    correctionRate: number;
    byPriority: Record<ReviewPriority, number>;
  }> {
    const since = new Date();
    since.setDate(since.getDate() - days);

    const query = {
      query: `
        SELECT 
          COUNT(1) as total,
          AVG(c.metrics.timeInQueue) as avgQueueTime,
          AVG(c.metrics.reviewDuration) as avgReviewTime,
          SUM(CASE WHEN c.status = 'approved' OR c.status = 'resumed' THEN 1 ELSE 0 END) as approved,
          SUM(CASE WHEN c.reviewDecision.correctionsApplied > 0 THEN 1 ELSE 0 END) as withCorrections
        FROM c 
        WHERE c.organizationId = @orgId 
        AND c.createdAt >= @since
      `,
      parameters: [
        { name: '@orgId', value: organizationId },
        { name: '@since', value: since.toISOString() },
      ],
    };

    const { resources } = await this.cosmosContainer.items.query(query).fetchAll();
    const stats = resources[0];

    // Get counts by priority
    const priorityQuery = {
      query: `
        SELECT c.priority, COUNT(1) as count
        FROM c 
        WHERE c.organizationId = @orgId 
        AND c.createdAt >= @since
        GROUP BY c.priority
      `,
      parameters: [
        { name: '@orgId', value: organizationId },
        { name: '@since', value: since.toISOString() },
      },
    };

    const { resources: priorityResources } = await this.cosmosContainer.items.query(priorityQuery).fetchAll();
    const byPriority = priorityResources.reduce((acc, r) => {
      acc[r.priority] = r.count;
      return acc;
    }, {} as Record<ReviewPriority, number>);

    return {
      totalReviews: stats.total,
      averageReviewTime: stats.avgReviewTime || 0,
      averageQueueTime: stats.avgQueueTime || 0,
      approvalRate: stats.total > 0 ? (stats.approved / stats.total) : 0,
      correctionRate: stats.total > 0 ? (stats.withCorrections / stats.total) : 0,
      byPriority,
    };
  }

  /**
   * Helper: Get field value from object using dot notation path
   */
  private getFieldValue(obj: any, path: string): any {
    return path.split('.').reduce((o, p) => o?.[p], obj);
  }

  /**
   * Helper: Estimate review time based on number and complexity of flagged fields
   */
  private estimateReviewTime(flaggedFields: FlaggedField[]): number {
    // Base time: 30 seconds per field + 30 seconds overhead
    const baseTime = 30;
    const perFieldTime = 30;
    return baseTime + flaggedFields.length * perFieldTime;
  }
}

// Custom error classes
export class ReviewCreationError extends Error {
  constructor(message: string, public readonly cause?: any) {
    super(message);
    this.name = 'ReviewCreationError';
  }
}

export class ReviewNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReviewNotFoundError';
  }
}

export class InvalidReviewStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidReviewStateError';
  }
}

export class ResumePipelineError extends Error {
  constructor(message: string, public readonly cause?: any) {
    super(message);
    this.name = 'ResumePipelineError';
  }
}
```

### 3.3 Checkpoint Service Integration

```typescript
// src/services/checkpoint/CheckpointService.ts

import { Container } from '@azure/cosmos';
import { BlobServiceClient } from '@azure/storage-blob';
import { Logger } from '../logging/Logger';

export interface Checkpoint {
  id: string;
  documentId: string;
  stage: string;
  data: any;
  context: CheckpointContext;
  createdAt: string;
  ttl: number;
}

export interface CheckpointContext {
  originalBlobUrl: string;
  ocrResults?: any;
  fieldMatches?: any;
  llmCorrections?: any;
  validationResults?: any;
}

export interface ResumeContext {
  checkpoint: Checkpoint;
  corrections?: any[];
  reviewedBy?: {
    userId: string;
    email: string;
    name: string;
  };
  reviewedAt?: string;
}

/**
 * Service for saving and loading pipeline checkpoints
 * Enables pause/resume functionality for human review
 */
export class CheckpointService {
  constructor(
    private readonly cosmosContainer: Container,
    private readonly blobServiceClient: BlobServiceClient,
    private readonly logger: Logger
  ) {}

  /**
   * Save current pipeline state as a checkpoint
   * Called when pausing for human review
   */
  async saveCheckpoint(
    documentId: string,
    stage: string,
    data: any,
    context: CheckpointContext
  ): Promise<string> {
    const checkpointId = `checkpoint:${documentId}:${Date.now()}`;
    
    const checkpoint: Checkpoint = {
      id: checkpointId,
      documentId,
      stage,
      data,
      context,
      createdAt: new Date().toISOString(),
      ttl: 7 * 24 * 60 * 60, // 7 days retention
    };

    try {
      await this.cosmosContainer.items.create(checkpoint);
      
      this.logger.info('Checkpoint saved', {
        checkpointId,
        documentId,
        stage,
      });

      return checkpointId;
    } catch (error) {
      this.logger.error('Failed to save checkpoint', {
        documentId,
        stage,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw new CheckpointError('Failed to save checkpoint', error);
    }
  }

  /**
   * Load checkpoint for pipeline resume
   */
  async loadCheckpoint(checkpointId: string): Promise<ResumeContext> {
    try {
      const { resource } = await this.cosmosContainer.item(checkpointId, checkpointId).read();
      
      if (!resource) {
        throw new CheckpointNotFoundError(`Checkpoint ${checkpointId} not found`);
      }

      this.logger.info('Checkpoint loaded', {
        checkpointId,
        documentId: resource.documentId,
        stage: resource.stage,
      });

      return {
        checkpoint: resource as Checkpoint,
      };
    } catch (error: any) {
      if (error.code === 404 || error instanceof CheckpointNotFoundError) {
        throw new CheckpointNotFoundError(`Checkpoint ${checkpointId} not found`);
      }
      throw error;
    }
  }

  /**
   * Update checkpoint with review results before resume
   */
  async updateCheckpointWithReviewResults(
    checkpointId: string,
    corrections: any[],
    reviewedBy: { userId: string; email: string; name: string },
    reviewedAt: string
  ): Promise<ResumeContext> {
    const context = await this.loadCheckpoint(checkpointId);
    
    return {
      ...context,
      corrections,
      reviewedBy,
      reviewedAt,
    };
  }

  /**
   * Delete checkpoint after successful resume
   */
  async deleteCheckpoint(checkpointId: string): Promise<void> {
    try {
      await this.cosmosContainer.item(checkpointId, checkpointId).delete();
      
      this.logger.info('Checkpoint deleted after resume', { checkpointId });
    } catch (error: any) {
      if (error.code !== 404) {
        this.logger.error('Failed to delete checkpoint', {
          checkpointId,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }
  }

  /**
   * Clean up expired checkpoints (called by scheduled function)
   */
  async cleanupExpiredCheckpoints(): Promise<number> {
    // Cosmos DB TTL handles expiration automatically
    // This method can be used for additional cleanup if needed
    this.logger.info('Checkpoint cleanup completed (TTL handles automatic cleanup)');
    return 0;
  }
}

export class CheckpointError extends Error {
  constructor(message: string, public readonly cause?: any) {
    super(message);
    this.name = 'CheckpointError';
  }
}

export class CheckpointNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CheckpointNotFoundError';
  }
}
```

### 3.4 Pipeline Resume Handler

```typescript
// src/functions/ResumePipelineAfterReview.ts

import { AzureFunction, Context } from '@azure/functions';
import { ServiceBusQueueTrigger } from '@azure/functions';
import { CheckpointService } from '../services/checkpoint/CheckpointService';
import { HumanReviewService } from '../services/humanReview/HumanReviewService';
import { ValidationService } from '../services/validation/ValidationService';
import { DatabaseService } from '../services/database/DatabaseService';
import { Logger } from '../services/logging/Logger';
import { ResumePipelineMessage } from '../services/humanReview/HumanReviewTypes';

/**
 * Azure Function triggered by Service Bus when review is approved
 * Resumes pipeline processing from checkpoint with reviewer corrections
 */
const ResumePipelineAfterReview: AzureFunction = async (
  context: Context,
  message: ResumePipelineMessage
): Promise<void> => {
  const logger = new Logger(context);
  
  logger.info('Resuming pipeline after review', {
    reviewId: message.reviewId,
    documentId: message.documentId,
    checkpointId: message.checkpointId,
    correctionsCount: message.corrections.length,
  });

  try {
    // Initialize services
    const checkpointService = new CheckpointService(
      context.bindings.cosmosContainer,
      context.bindings.blobServiceClient,
      logger
    );
    
    const validationService = new ValidationService();
    const databaseService = new DatabaseService(context.bindings.cosmosContainer);

    // Load checkpoint with review results
    const resumeContext = await checkpointService.updateCheckpointWithReviewResults(
      message.checkpointId,
      message.corrections,
      message.reviewedBy,
      message.reviewedAt
    );

    const { checkpoint, corrections } = resumeContext;

    // Apply reviewer corrections to checkpoint data
    let resumedData = { ...checkpoint.data };
    
    for (const correction of corrections) {
      applyFieldCorrection(resumedData, correction.fieldPath, correction.newValue);
      logger.info('Applied reviewer correction', {
        field: correction.fieldPath,
        from: correction.previousValue,
        to: correction.newValue,
      });
    }

    // Continue from where we left off
    switch (checkpoint.stage) {
      case 'matching':
        // Continue to LLM correction
        resumedData = await continueToLlmCorrection(resumedData, logger);
        // Fall through to validation
        
      case 'llm_correction':
        // Continue to validation
        resumedData = await continueToValidation(resumedData, validationService, logger);
        // Fall through to save
        
      case 'validation':
        // Final validation with corrected data
        const validationResult = await validationService.validate(resumedData);
        
        if (!validationResult.valid) {
          logger.warn('Validation failed after review corrections', {
            documentId: message.documentId,
            errors: validationResult.errors,
          });
          // Still save but flag for follow-up
          resumedData._validationWarnings = validationResult.errors;
        }
        break;
        
      default:
        logger.warn('Unknown checkpoint stage', {
          stage: checkpoint.stage,
          checkpointId: message.checkpointId,
        });
    }

    // Add audit trail
    resumedData._auditTrail = {
      ...resumedData._auditTrail,
      humanReview: {
        reviewId: message.reviewId,
        reviewedBy: message.reviewedBy,
        reviewedAt: message.reviewedAt,
        correctionsApplied: corrections.map(c => ({
          field: c.fieldPath,
          previousValue: c.previousValue,
          newValue: c.newValue,
          reason: c.reason,
        })),
      },
    };

    // Save final result
    await databaseService.saveInvoice(resumedData);

    // Clean up checkpoint
    await checkpointService.deleteCheckpoint(message.checkpointId);

    logger.info('Pipeline resumed and completed successfully', {
      reviewId: message.reviewId,
      documentId: message.documentId,
      correctionsApplied: corrections.length,
    });

  } catch (error) {
    logger.error('Failed to resume pipeline', {
      reviewId: message.reviewId,
      documentId: message.documentId,
      error: error instanceof Error ? error.message : 'Unknown error',
      stack: error instanceof Error ? error.stack : undefined,
    });
    
    // Dead letter handling is automatic with Service Bus
    throw error;
  }
};

/**
 * Apply a field correction using dot notation path
 */
function applyFieldCorrection(obj: any, path: string, value: any): void {
  const parts = path.split('.');
  let current = obj;
  
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    
    // Handle array indices like "lineItems[0]"
    const arrayMatch = part.match(/^(.+)\[(\d+)\]$/);
    if (arrayMatch) {
      const arrayName = arrayMatch[1];
      const index = parseInt(arrayMatch[2], 10);
      current = current[arrayName][index];
    } else {
      current = current[part];
    }
  }
  
  const lastPart = parts[parts.length - 1];
  const arrayMatch = lastPart.match(/^(.+)\[(\d+)\]$/);
  
  if (arrayMatch) {
    const arrayName = arrayMatch[1];
    const index = parseInt(arrayMatch[2], 10);
    current[arrayName][index] = value;
  } else {
    current[lastPart] = value;
  }
}

/**
 * Continue processing to LLM correction stage
 */
async function continueToLlmCorrection(data: any, logger: Logger): Promise<any> {
  // LLM correction would be called here
  // For now, return data as-is (corrections already applied by human)
  logger.info('Skipping LLM correction - human corrections applied');
  return data;
}

/**
 * Continue processing to validation stage
 */
async function continueToValidation(
  data: any,
  validationService: ValidationService,
  logger: Logger
): Promise<any> {
  logger.info('Continuing to validation stage');
  return data;
}

export default ResumePipelineAfterReview;
```

### 3.5 Pipeline Orchestrator Integration

```typescript
// src/services/PipelineOrchestrator.ts (Modified for Human-in-the-Loop)

import { HumanReviewService } from './humanReview/HumanReviewService';
import { CheckpointService } from './checkpoint/CheckpointService';
import { ConfidenceScoringService } from './confidence/ConfidenceScoringService';
import { ReviewCreationResult } from './humanReview/HumanReviewTypes';

export interface ProcessingResult {
  success: boolean;
  documentId: string;
  status: 'completed' | 'paused_for_review' | 'failed';
  reviewId?: string;
  data?: any;
  error?: string;
}

/**
 * Enhanced Pipeline Orchestrator with Human-in-the-Loop support
 */
export class PipelineOrchestrator {
  constructor(
    private readonly azureAiService: AzureAiService,
    private readonly fieldMatcher: FieldMatcher,
    private readonly llmService: LlmService,
    private readonly validator: ValidationService,
    private readonly database: DatabaseService,
    private readonly humanReviewService: HumanReviewService,
    private readonly checkpointService: CheckpointService,
    private readonly confidenceService: ConfidenceScoringService,
    private readonly logger: Logger
  ) {}

  /**
   * Main processing entry point
   */
  async processInvoice(documentId: string): Promise<ProcessingResult> {
    this.logger.info('Starting invoice processing', { documentId });

    try {
      // Stage 1: OCR Extraction
      const ocrData = await this.azureAiService.extract(documentId);
      
      // Stage 2: Field Matching with Confidence
      const matchResult = await this.fieldMatcher.matchFields(ocrData);
      
      // Calculate confidence scores
      const fieldConfidences = this.confidenceService.calculateConfidences(
        matchResult,
        null, // No LLM yet
        null  // No validation yet
      );

      // Check if we need human review BEFORE LLM
      const minConfidence = Math.min(...fieldConfidences.map(f => f.finalConfidence));
      
      if (minConfidence < 0.3) {
        // Very low confidence - pause before expensive LLM call
        return await this.pauseForReview({
          documentId,
          extractedData: matchResult,
          fieldConfidences,
          currentStage: 'matching',
          checkpointContext: {
            originalBlobUrl: ocrData.blobUrl,
            ocrResults: ocrData,
            fieldMatches: matchResult,
          },
        });
      }

      // Stage 3: LLM Correction
      const llmResult = await this.llmService.correct(matchResult);
      
      // Recalculate confidences with LLM results
      const updatedConfidences = this.confidenceService.calculateConfidences(
        matchResult,
        llmResult,
        null
      );

      // Check if we need human review AFTER LLM
      const reviewResult = await this.humanReviewService.evaluateAndRoute(
        documentId,
        'default-org', // Get from document context
        llmResult.correctedData,
        updatedConfidences,
        'llm_correction',
        '', // Will be set after checkpoint
        ocrData.blobUrl,
        {
          vendorName: llmResult.correctedData.vendor?.name,
          invoiceNumber: llmResult.correctedData.invoice?.invoiceId,
          invoiceDate: llmResult.correctedData.invoice?.invoiceDate,
          totalAmount: llmResult.correctedData.payment?.total,
          documentType: 'invoice',
          pageCount: ocrData.pageCount,
        }
      );

      if (!reviewResult.autoApproved) {
        // Pipeline is now paused - save checkpoint
        const checkpointId = await this.checkpointService.saveCheckpoint(
          documentId,
          'llm_correction',
          llmResult.correctedData,
          {
            originalBlobUrl: ocrData.blobUrl,
            ocrResults: ocrData,
            fieldMatches: matchResult,
            llmCorrections: llmResult,
          }
        );

        // Update review request with checkpoint ID
        // (In real implementation, we'd do this atomically)

        return {
          success: true,
          documentId,
          status: 'paused_for_review',
          reviewId: reviewResult.reviewId,
        };
      }

      // Stage 4: Validation (only if auto-approved)
      const validationResult = await this.validator.validate(llmResult.correctedData);
      
      if (!validationResult.valid) {
        // Even validation failures can trigger review
        const validationReview = await this.humanReviewService.evaluateAndRoute(
          documentId,
          'default-org',
          llmResult.correctedData,
          updatedConfidences.map(c => ({
            ...c,
            finalConfidence: validationResult.fieldErrors.includes(c.fieldPath) ? 0.3 : c.finalConfidence,
          })),
          'validation',
          '',
          ocrData.blobUrl,
          {
            vendorName: llmResult.correctedData.vendor?.name,
            invoiceNumber: llmResult.correctedData.invoice?.invoiceId,
            invoiceDate: llmResult.correctedData.invoice?.invoiceDate,
            totalAmount: llmResult.correctedData.payment?.total,
            documentType: 'invoice',
            pageCount: ocrData.pageCount,
          }
        );

        if (!validationReview.autoApproved) {
          return {
            success: true,
            documentId,
            status: 'paused_for_review',
            reviewId: validationReview.reviewId,
          };
        }
      }

      // Stage 5: Save to Database
      await this.database.saveInvoice(llmResult.correctedData);

      this.logger.info('Invoice processing completed', { documentId });

      return {
        success: true,
        documentId,
        status: 'completed',
        data: llmResult.correctedData,
      };

    } catch (error) {
      this.logger.error('Invoice processing failed', {
        documentId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });

      return {
        success: false,
        documentId,
        status: 'failed',
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Pause pipeline and create review request
   */
  private async pauseForReview(params: {
    documentId: string;
    extractedData: any;
    fieldConfidences: any[];
    currentStage: 'matching' | 'llm_correction' | 'validation';
    checkpointContext: any;
  }): Promise<ProcessingResult> {
    this.logger.info('Pausing pipeline for human review', {
      documentId: params.documentId,
      stage: params.currentStage,
    });

    // Save checkpoint first
    const checkpointId = await this.checkpointService.saveCheckpoint(
      params.documentId,
      params.currentStage,
      params.extractedData,
      params.checkpointContext
    );

    // Create review request
    const reviewResult = await this.humanReviewService.evaluateAndRoute(
      params.documentId,
      'default-org',
      params.extractedData,
      params.fieldConfidences,
      params.currentStage,
      checkpointId,
      params.checkpointContext.originalBlobUrl,
      {
        documentType: 'invoice',
        pageCount: params.checkpointContext.ocrResults?.pageCount || 1,
      }
    );

    return {
      success: true,
      documentId: params.documentId,
      status: 'paused_for_review',
      reviewId: reviewResult.reviewId,
    };
  }
}
```

4. Database Schema

### 4.1 Cosmos DB Container: ReviewRequests

```json
{
  "id": "review:doc-123-456",
  "documentId": "doc-123-456",
  "organizationId": "org-flowbit-001",
  "status": "pending",
  "priority": "high",
  "flaggedFields": [
    {
      "fieldPath": "vendor.name",
      "displayName": "Vendor Name",
      "currentValue": "Acme Corp Ltd",
      "confidence": 0.42,
      "reason": "low_ocr_confidence",
      "explanation": "Confidence score 42.0% is below threshold",
      "suggestions": ["Acme Corporation", "ACME Corp"],
      "originalOcrValue": "Acme Corp Ltd",
      "isCorrected": false
    },
    {
      "fieldPath": "payment.taxAmount",
      "displayName": "Tax Amount",
      "currentValue": 152.50,
      "confidence": 0.35,
      "reason": "validation_failed",
      "explanation": "Tax amount doesn't match calculated 19% of subtotal",
      "suggestions": [145.25],
      "originalOcrValue": 152.50,
      "isCorrected": false
    }
  ],
  "originalData": {
    "vendor": {
      "name": "Acme Corp Ltd",
      "taxId": "DE123456789"
    },
    "payment": {
      "subtotal": 764.50,
      "taxAmount": 152.50,
      "total": 917.00
    }
  },
  "checkpointId": "checkpoint:doc-123-456:1704067200000",
  "pausedAtStage": "llm_correction",
  "documentImageUrl": "https://blob.core.windows.net/invoices/doc-123-456.pdf",
  "createdAt": "2024-01-01T00:00:00.000Z",
  "updatedAt": "2024-01-01T00:00:00.000Z",
  "reviewedAt": null,
  "resumedAt": null,
  "expiresAt": "2024-01-04T00:00:00.000Z",
  "reviewedBy": null,
  "reviewDecision": null,
  "metadata": {
    "vendorName": "Acme Corp Ltd",
    "invoiceNumber": "INV-2024-001",
    "invoiceDate": "2024-01-01",
    "totalAmount": 917.00,
    "documentType": "invoice",
    "pageCount": 1
  },
  "ttl": 259200,
  "metrics": null
}
```

### 4.2 Container Configuration

```typescript
// infrastructure/cosmosdb/ReviewRequestsContainer.ts

export const reviewRequestsContainerConfig = {
  id: 'ReviewRequests',
  partitionKey: {
    paths: ['/organizationId'],
    kind: 'Hash',
    version: 2,
  },
  indexingPolicy: {
    indexingMode: 'consistent',
    automatic: true,
    includedPaths: [
      { path: '/*' },
      { path: '/status/?' },
      { path: '/priority/?' },
      { path: '/createdAt/?' },
      { path: '/expiresAt/?' },
      { path: '/metadata/vendorName/?' },
      { path: '/metadata/invoiceNumber/?' },
    ],
    excludedPaths: [
      { path: '/originalData/*' }, // Large nested object, not indexed
      { path: '/flaggedFields/*' }, // Array, selective indexing below
    ],
    compositeIndexes: [
      // For queue queries: order by priority, then creation date
      [
        { path: '/priority', order: 'ascending' },
        { path: '/createdAt', order: 'ascending' },
      ],
      // For analytics: organization + created date
      [
        { path: '/organizationId', order: 'ascending' },
        { path: '/createdAt', order: 'descending' },
      ],
    ],
  },
  defaultTtl: 2592000, // 30 days default
  uniqueKeyPolicy: {
    uniqueKeys: [
      { paths: ['/documentId'] }, // One review per document
    ],
  },
};
```

### 4.3 Container: Checkpoints

```json
{
  "id": "checkpoint:doc-123-456:1704067200000",
  "documentId": "doc-123-456",
  "stage": "llm_correction",
  "data": {
    // Full extracted data snapshot
  },
  "context": {
    "originalBlobUrl": "https://blob.core.windows.net/invoices/doc-123-456.pdf",
    "ocrResults": { /* Full OCR output */ },
    "fieldMatches": { /* Field matching results */ },
    "llmCorrections": { /* LLM output */ }
  },
  "createdAt": "2024-01-01T00:00:00.000Z",
  "ttl": 604800 // 7 days
}
```

```typescript
export const checkpointsContainerConfig = {
  id: 'Checkpoints',
  partitionKey: {
    paths: ['/documentId'],
    kind: 'Hash',
  },
  indexingPolicy: {
    indexingMode: 'lazy', // Less critical, can be lazy
    automatic: true,
    includedPaths: [
      { path: '/id/?' },
      { path: '/documentId/?' },
      { path: '/createdAt/?' },
    ],
    excludedPaths: [
      { path: '/data/*' },
      { path: '/context/*' },
    ],
  },
  defaultTtl: 604800, // 7 days
};
```

### 4.4 Container: ReviewAuditLog

```typescript
export const reviewAuditLogContainerConfig = {
  id: 'ReviewAuditLog',
  partitionKey: {
    paths: ['/reviewId'],
    kind: 'Hash',
  },
  indexingPolicy: {
    indexingMode: 'consistent',
    automatic: true,
    includedPaths: [
      { path: '/*' },
    ],
  },
  defaultTtl: -1, // Never expire - keep for compliance
};
```

---

## 5. State Machine

### 5.1 Review Request Lifecycle

```
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│                              REVIEW STATE MACHINE                                        │
├─────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                          │
│                                                                                          │
│     ┌──────────┐                                                                         │
│     │  START   │                                                                         │
│     └────┬─────┘                                                                         │
│          │                                                                               │
│          │ Pipeline evaluates confidence                                                 │
│          ▼                                                                               │
│   ┌──────────────┐                                                                       │
│   │   EVALUATE   │◀─────────────────────────────────────────────────────────┐            │
│   └──────┬───────┘                                                          │            │
│          │                                                                  │            │
│          ├──────────────────┬──────────────────┐                            │            │
│          │                  │                  │                            │            │
│          │ confidence>=0.5  │ confidence<0.5   │ confidence<0.3             │            │
│          │ & no issues      │ & minor issues   │ or validation failed       │            │
│          ▼                  ▼                  ▼                            │            │
│   ┌──────────────┐   ┌──────────────┐   ┌──────────────┐                    │            │
│   │ AUTO_APPROVED│   │ AUTO_APPROVED│   │   PENDING    │                    │            │
│   │   (skip)     │   │  (flag only) │   │  (awaiting   │                    │            │
│   └──────┬───────┘   └──────┬───────┘   │   review)    │                    │            │
│          │                  │           └──────┬───────┘                    │            │
│          │                  │                  │                            │            │
│          │                  │                  │ Reviewer claims            │            │
│          │                  │                  ▼                            │            │
│          │                  │           ┌──────────────┐                    │            │
│          │                  │           │  IN_REVIEW   │                    │            │
│          │                  │           │  (locked to  │                    │            │
│          │                  │           │   reviewer)  │                    │            │
│          │                  │           └──────┬───────┘                    │            │
│          │                  │                  │                            │            │
│          │                  │         ┌────────┴────────┐                     │            │
│          │                  │         │                 │                     │            │
│          │                  │         ▼                 ▼                     │            │
│          │                  │  ┌──────────────┐  ┌──────────────┐              │            │
│          │                  │  │   APPROVED   │  │   REJECTED   │              │            │
│          │                  │  │              │  │              │              │            │
│          │                  │  └──────┬───────┘  └──────┬───────┘              │            │
│          │                  │         │                 │                      │            │
│          │                  │         │                 │                      │            │
│          │                  │         ▼                 ▼                      │            │
│          │                  │  ┌──────────────┐  ┌──────────────┐              │            │
│          │                  │  │   RESUMED    │  │    CLOSED    │              │            │
│          │                  │  │  (pipeline   │  │ (no action)  │              │            │
│          │                  │  │  continues)  │  │              │              │            │
│          │                  │  └──────┬───────┘  └──────────────┘              │            │
│          │                  │         │                                        │            │
│          │                  │         │ Resume message sent                    │            │
│          │                  │         ▼                                        │            │
│          │                  │  ┌──────────────┐                                 │            │
│          │                  │  │  COMPLETED   │                                 │            │
│          │                  │  └──────────────┘                                 │            │
│          │                  │                                                   │            │
│          │                  └───────────────────────────────────────────────────┘            │
│          │                              (auto-approve path continues)                       │
│          │                                                                                  │
│          └──────────────────────────────────────────────────────────────────────────────────┘
│                                                                                             │
│   TIMEOUT PATH:                                                                             │
│   ┌──────────┐                                                                              │
│   │  PENDING │──(after 72h)──▶┌──────────┐                                                  │
│   └──────────┘                │ EXPIRED  │──▶ Notify + Cleanup                               │
│                               └──────────┘                                                  │
│                                                                                             │
│   CANCEL PATH:                                                                              │
│   ┌──────────┐     ┌──────────┐                                                             │
│   │  PENDING │──▶  │ CANCELLED│──▶ Cleanup checkpoint                                        │
│   └──────────┘     └──────────┘                                                             │
│                                                                                             │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 5.2 State Transitions Table

| Current State | Event | Next State | Action | Authorized Roles |
|---------------|-------|------------|--------|------------------|
| `pending` | Reviewer claims | `in_review` | Lock to reviewer | reviewer, admin |
| `pending` | Timeout (72h) | `expired` | Notify, cleanup | system |
| `pending` | Document deleted | `cancelled` | Cleanup | system, admin |
| `in_review` | Approve | `approved` | Queue resume | assigned reviewer, admin |
| `in_review` | Reject | `rejected` | Close, notify | assigned reviewer, admin |
| `in_review` | Approve with changes | `approved` | Queue resume | assigned reviewer, admin |
| `approved` | Resume processed | `resumed` | Delete checkpoint | system |
| `rejected` | Archive | `closed` | Finalize | system |
| `expired` | Manual retry | `pending` | Reset timer | admin |
| *any* | Admin override | *any* | Audit log | admin |

### 5.3 State Transition Implementation

```typescript
// src/services/humanReview/StateMachine.ts

export class ReviewStateMachine {
  private readonly transitions: Record<ReviewStatus, ReviewStatus[]> = {
    pending: ['in_review', 'expired', 'cancelled'],
    in_review: ['approved', 'rejected'],
    approved: ['resumed'],
    rejected: ['closed'],
    resumed: [], // Terminal state
    expired: ['pending', 'cancelled'], // Admin can reactivate
    cancelled: [], // Terminal state
  };

  canTransition(from: ReviewStatus, to: ReviewStatus): boolean {
    return this.transitions[from]?.includes(to) ?? false;
  }

  validateTransition(
    from: ReviewStatus,
    to: ReviewStatus,
    userRole: 'reviewer' | 'admin' | 'system'
  ): void {
    if (!this.canTransition(from, to)) {
      throw new InvalidStateTransitionError(
        `Cannot transition from ${from} to ${to}`
      );
    }

    // Check role permissions
    if (userRole === 'reviewer' && ['expired', 'cancelled'].includes(to)) {
      throw new UnauthorizedTransitionError(
        'Reviewers cannot perform this transition'
      );
    }
  }
}

export class InvalidStateTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidStateTransitionError';
  }
}

export class UnauthorizedTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnauthorizedTransitionError';
  }
}
```

---

## 6. API Endpoints

### 6.1 REST API Specification

```yaml
openapi: 3.0.0
info:
  title: Human-in-the-Loop API
  version: 1.0.0
  description: API for managing human review workflows

servers:
  - url: https://api.flowbit.io/v1

paths:
  /reviews/queue:
    get:
      summary: Get review queue
      description: Retrieve list of review requests with filtering
      parameters:
        - name: status
          in: query
          schema:
            type: string
            enum: [pending, in_review, approved, rejected]
        - name: priority
          in: query
          schema:
            type: string
            enum: [critical, high, medium, low]
        - name: organizationId
          in: query
          required: true
          schema:
            type: string
        - name: page
          in: query
          schema:
            type: integer
            default: 1
        - name: pageSize
          in: query
          schema:
            type: integer
            default: 20
            maximum: 100
      responses:
        200:
          description: List of review queue items
          content:
            application/json:
              schema:
                type: object
                properties:
                  items:
                    type: array
                    items:
                      $ref: '#/components/schemas/ReviewQueueItem'
                  totalCount:
                    type: integer
                  page:
                    type: integer
                  pageSize:
                    type: integer

  /reviews/{reviewId}:
    get:
      summary: Get review details
      description: Retrieve full review request including flagged fields
      parameters:
        - name: reviewId
          in: path
          required: true
          schema:
            type: string
      responses:
        200:
          description: Review request details
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ReviewRequest'
        404:
          description: Review not found

  /reviews/{reviewId}/claim:
    post:
      summary: Claim review
      description: Lock review to current reviewer
      parameters:
        - name: reviewId
          in: path
          required: true
          schema:
            type: string
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                reviewerId:
                  type: string
                reviewerName:
                  type: string
      responses:
        200:
          description: Review claimed successfully
        409:
          description: Review already claimed by another user

  /reviews/{reviewId}/complete:
    post:
      summary: Complete review
      description: Submit review decision (approve/reject/with changes)
      parameters:
        - name: reviewId
          in: path
          required: true
          schema:
            type: string
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                action:
                  type: string
                  enum: [approve, reject, approve_with_changes]
                reviewerId:
                  type: string
                reviewerEmail:
                  type: string
                reviewerName:
                  type: string
                comments:
                  type: string
                corrections:
                  type: array
                  items:
                    $ref: '#/components/schemas/FieldCorrection'
      responses:
        200:
          description: Review completed successfully
        400:
          description: Invalid request or state
        404:
          description: Review not found

  /reviews/{reviewId}/cancel:
    post:
      summary: Cancel review
      description: Cancel pending review (admin only)
      parameters:
        - name: reviewId
          in: path
          required: true
          schema:
            type: string
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                reason:
                  type: string
      responses:
        200:
          description: Review cancelled

  /reviews/analytics:
    get:
      summary: Get review analytics
      description: Retrieve review metrics for organization
      parameters:
        - name: organizationId
          in: query
          required: true
          schema:
            type: string
        - name: days
          in: query
          schema:
            type: integer
            default: 30
      responses:
        200:
          description: Analytics data
          content:
            application/json:
              schema:
                type: object
                properties:
                  totalReviews:
                    type: integer
                  averageReviewTime:
                    type: number
                  averageQueueTime:
                    type: number
                  approvalRate:
                    type: number
                  correctionRate:
                    type: number
                  byPriority:
                    type: object
                    additionalProperties:
                      type: integer

  /reviews/thresholds:
    get:
      summary: Get review thresholds
      description: Get organization's confidence thresholds
      parameters:
        - name: organizationId
          in: query
          required: true
          schema:
            type: string
      responses:
        200:
          description: Threshold configuration
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ReviewThresholdConfig'

    put:
      summary: Update review thresholds
      description: Update organization's confidence thresholds
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/ReviewThresholdConfig'
      responses:
        200:
          description: Thresholds updated

components:
  schemas:
    ReviewQueueItem:
      type: object
      properties:
        id:
          type: string
        documentId:
          type: string
        status:
          type: string
        priority:
          type: string
        vendorName:
          type: string
        invoiceNumber:
          type: string
        flaggedFieldCount:
          type: integer
        createdAt:
          type: string
          format: date-time
        ageInMinutes:
          type: integer

    ReviewRequest:
      type: object
      properties:
        id:
          type: string
        documentId:
          type: string
        status:
          type: string
        priority:
          type: string
        flaggedFields:
          type: array
          items:
            $ref: '#/components/schemas/FlaggedField'
        originalData:
          type: object
        metadata:
          type: object
        createdAt:
          type: string
          format: date-time

    FlaggedField:
      type: object
      properties:
        fieldPath:
          type: string
        displayName:
          type: string
        currentValue:
          type: any
        confidence:
          type: number
        reason:
          type: string
        explanation:
          type: string
        suggestions:
          type: array
          items:
            type: string
        isCorrected:
          type: boolean
        correctedValue:
          type: any

    FieldCorrection:
      type: object
      properties:
        fieldPath:
          type: string
        newValue:
          type: any
        previousValue:
          type: any
        reason:
          type: string

    ReviewThresholdConfig:
      type: object
      properties:
        autoApproveThreshold:
          type: number
        flagForReviewThreshold:
          type: number
        minFlaggedFieldsForReview:
          type: integer
        reviewExpirationHours:
          type: integer
        alwaysReviewFields:
          type: array
          items:
            type: string
        neverReviewFields:
          type: array
          items:
            type: string
```

### 6.2 API Implementation (Azure Functions)

```typescript
// src/functions/reviews/GetReviewQueue.ts

import { AzureFunction, Context, HttpRequest } from '@azure/functions';
import { Container } from '@azure/cosmos';
import { HumanReviewService } from '../../services/humanReview/HumanReviewService';
import { Logger } from '../../services/logging/Logger';

const GetReviewQueue: AzureFunction = async (
  context: Context,
  req: HttpRequest
): Promise<any> => {
  const logger = new Logger(context);
  
  try {
    const organizationId = req.query.organizationId;
    if (!organizationId) {
      return {
        status: 400,
        body: { error: 'organizationId is required' },
      };
    }

    const cosmosContainer: Container = context.bindings.cosmosContainer;
    const humanReviewService = new HumanReviewService({
      cosmosContainer,
      // ... other dependencies
    } as any);

    const filter = {
      status: req.query.status?.split(','),
      priority: req.query.priority?.split(','),
      organizationId,
    };

    const result = await humanReviewService.getReviewQueue(filter);

    return {
      status: 200,
      body: result,
    };
  } catch (error) {
    logger.error('Failed to get review queue', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    
    return {
      status: 500,
      body: { error: 'Internal server error' },
    };
  }
};

export default GetReviewQueue;
```

```typescript
// src/functions/reviews/CompleteReview.ts

import { AzureFunction, Context, HttpRequest } from '@azure/functions';
import { HumanReviewService } from '../../services/humanReview/HumanReviewService';
import { Logger } from '../../services/logging/Logger';

const CompleteReview: AzureFunction = async (
  context: Context,
  req: HttpRequest
): Promise<any> => {
  const logger = new Logger(context);
  
  try {
    const reviewId = context.bindingData.reviewId;
    const body = req.body;

    // Validate request
    if (!body.action || !body.reviewerId) {
      return {
        status: 400,
        body: { error: 'action and reviewerId are required' },
      };
    }

    const validActions = ['approve', 'reject', 'approve_with_changes'];
    if (!validActions.includes(body.action)) {
      return {
        status: 400,
        body: { error: `action must be one of: ${validActions.join(', ')}` },
      };
    }

    const cosmosContainer = context.bindings.cosmosContainer;
    const humanReviewService = new HumanReviewService({
      cosmosContainer,
      // ... other dependencies
    } as any);

    await humanReviewService.completeReview({
      reviewId,
      action: body.action,
      reviewerId: body.reviewerId,
      reviewerEmail: body.reviewerEmail,
      reviewerName: body.reviewerName,
      comments: body.comments,
      corrections: body.corrections,
    });

    return {
      status: 200,
      body: { 
        success: true, 
        message: `Review ${body.action}d successfully`,
        reviewId,
      },
    };
  } catch (error) {
    logger.error('Failed to complete review', {
      reviewId: context.bindingData.reviewId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    if (error.name === 'ReviewNotFoundError') {
      return {
        status: 404,
        body: { error: 'Review not found' },
      };
    }

    if (error.name === 'InvalidReviewStateError') {
      return {
        status: 409,
        body: { error: error.message },
      };
    }

    return {
      status: 500,
      body: { error: 'Internal server error' },
    };
  }
};

export default CompleteReview;
```

---

## 7. UI Mockup for Review Interface

### 7.1 Review Dashboard

```
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│  FlowBit Invoice Processing                                     John Doe ▼    🔔    ⚙️      │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                               │
│  REVIEW QUEUE                                                          🔄 Refresh (30s ago)  │
│  ┌───────────────────────────────────────────────────────────────────────────────────────┐  │
│  │  Filters: [All Statuses ▼] [All Priorities ▼] [All Vendors ▼]    🔍 Search...        │  │
│  └───────────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                               │
│  ┌───────────────────────────────────────────────────────────────────────────────────────┐  │
│  │ Summary:  23 Pending  |  5 Critical  |  12 High  |  6 Medium  |  0 Low               │  │
│  │                                                                                       │  │
│  │ Average Queue Time: 12 minutes  |  Your Reviews Today: 8                              │  │
│  └───────────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                               │
│  ┌───────────────────────────────────────────────────────────────────────────────────────┐  │
│  │ PRIORITY  │ VENDOR              │ INVOICE #     │ FIELDS │ AGE      │ ACTION           │  │
│  ├───────────┼─────────────────────┼───────────────┼────────┼──────────┼──────────────────┤  │
│  │ 🔴 CRIT   │ Acme Corporation    │ INV-2024-1567 │ 5      │ 2 min    │ [Review Now →]   │  │
│  │ 🔴 CRIT   │ Tech Solutions GmbH │ 45231-A       │ 3      │ 5 min    │ [Review Now →]   │  │
│  │ 🟠 HIGH   │ Office Depot        │ OD-998877     │ 2      │ 8 min    │ [Review Now →]   │  │
│  │ 🟠 HIGH   │ Microsoft           │ MS-BILL-445   │ 4      │ 12 min   │ [Review Now →]   │  │
│  │ 🟠 HIGH   │ Staples Inc         │ ST-2024-001   │ 1      │ 15 min   │ [Review Now →]   │  │
│  │ 🟡 MED    │ DHL Express         │ 7734-9912     │ 2      │ 23 min   │ [Review Now →]   │  │
│  │ 🟡 MED    │ Amazon Business     │ AB-2024-5543  │ 3      │ 31 min   │ [Review Now →]   │  │
│  │ ... (15 more items)                                                                   │  │
│  └───────────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                               │
│  Showing 1-10 of 23 items                          [← Prev]  1  2  3  [Next →]              │
│                                                                                               │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 7.2 Review Detail View

```
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│  ← Back to Queue                                        Invoice Review #review:doc-123-456  │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                               │
│  ┌─────────────────────────────────────┐  ┌─────────────────────────────────────────────────┐ │
│  │  DOCUMENT PREVIEW                   │  │  EXTRACTED DATA                                 │ │
│  │                                     │  │  ─────────────────────────────────────────────  │ │
│  │  ┌───────────────────────────────┐  │  │                                                 │ │
│  │  │                               │  │  │  ⚠️ FLAGGED FIELDS (3)                          │ │
│  │  │    [PDF Preview]              │  │  │  ─────────────────────────────────────────────  │ │
│  │  │                               │  │  │                                                 │ │
│  │  │    Page 1 of 2                │  │  │  ┌─────────────────────────────────────────┐    │ │
│  │  │                               │  │  │  │ 🔴 VENDOR NAME                    42%   │    │ │
│  │  │    [================] 50%     │  │  │  │                                         │    │ │
│  │  │    Zoom: Fit to width         │  │  │  │  Current:  [Acme Corp Ltd       ] ✏️    │    │ │
│  │  │                               │  │  │  │  OCR:      "Acme Corp Ltd"              │    │ │
│  │  │  [←] [→]  [🔍+] [🔍-] [⛶]   │  │  │  │  Suggestions:                           │    │ │
│  │  │                               │  │  │  │    ○ Acme Corporation                   │    │ │
│  │  │  Pages: 1  2                  │  │  │  │    ○ ACME Corp                          │    │ │
│  │  └───────────────────────────────┘  │  │  │  Why: Confidence 42% is below threshold │    │ │
│  │                                     │  │  │                                         │    │ │
│  │  [📥 Download PDF]                  │  │  └─────────────────────────────────────────┘    │ │
│  │                                     │  │                                                 │ │
│  └─────────────────────────────────────┘  │  ┌─────────────────────────────────────────┐    │ │
│                                           │  │ 🔴 TAX AMOUNT                     35%   │    │ │
│                                           │  │                                         │    │ │
│                                           │  │  Current:  [€152.50             ] ✏️    │    │ │
│                                           │  │  OCR:      "152.50"                     │    │ │
│                                           │  │  Calculated: €145.25 (19% of €764.50)   │    │ │
│                                           │  │  Why: Validation failed - doesn't match │    │ │
│                                           │  │                                         │    │ │
│                                           │  └─────────────────────────────────────────┘    │ │
│                                           │                                                 │ │
│                                           │  ┌─────────────────────────────────────────┐    │ │
│                                           │  │ 🟡 INVOICE DATE                   65%   │    │ │
│                                           │  │                                         │    │ │
│                                           │  │  Current:  [2024-01-15          ] ✏️    │    │ │
│                                           │  │  OCR:      "15.01.2024"                 │    │ │
│                                           │  │  Why: Low OCR confidence                │    │ │
│                                           │  │                                         │    │ │
│                                           │  └─────────────────────────────────────────┘    │ │
│                                           │                                                 │ │
│                                           │  ─────────────────────────────────────────────  │ │
│                                           │  ✅ OTHER FIELDS (auto-approved)                 │ │
│                                           │  ─────────────────────────────────────────────  │ │
│                                           │                                                 │ │
│                                           │  Invoice Number: INV-2024-1567            95%   │ │
│                                           │  Total Amount:   €917.00                  88%   │ │
│                                           │  Vendor Tax ID:  DE123456789              92%   │ │
│                                           │                                                 │ │
│                                           └─────────────────────────────────────────────────┘ │
│                                                                                               │
│  ┌───────────────────────────────────────────────────────────────────────────────────────┐  │
│  │ REVIEWER NOTES                                                                          │  │
│  │ ┌───────────────────────────────────────────────────────────────────────────────────┐ │  │
│  │ │                                                                                   │ │  │
│  │ │                                                                                   │ │  │
│  │ └───────────────────────────────────────────────────────────────────────────────────┘ │  │
│  └───────────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                               │
│  ┌───────────────────────────────────────────────────────────────────────────────────────┐  │
│  │                              ACTIONS                                                  │  │
│  │                                                                                       │  │
│  │  [✓ APPROVE AS-IS]    [✓ APPROVE WITH CHANGES]    [✗ REJECT]                        │  │
│  │                                                                                       │  │
│  │  ☐ Notify submitter of rejection reason                                               │  │
│  └───────────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                               │
│  Time in queue: 12 minutes  |  Time reviewing: 3 minutes                                      │
│                                                                                               │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 7.3 React Component Implementation

```typescript
// ui/src/components/reviews/ReviewDetail.tsx

import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ReviewRequest, FlaggedField, FieldCorrection } from '../../types/review';
import { ReviewService } from '../../services/ReviewService';
import { DocumentViewer } from './DocumentViewer';
import { FlaggedFieldEditor } from './FlaggedFieldEditor';
import { ReviewActions } from './ReviewActions';

export const ReviewDetail: React.FC = () => {
  const { reviewId } = useParams<{ reviewId: string }>();
  const navigate = useNavigate();
  
  const [review, setReview] = useState<ReviewRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [corrections, setCorrections] = useState<Record<string, any>>({});
  const [reviewerNotes, setReviewerNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    loadReview();
  }, [reviewId]);

  const loadReview = async () => {
    try {
      setLoading(true);
      const data = await ReviewService.getReview(reviewId!);
      setReview(data);
      
      // Initialize corrections with current values
      const initialCorrections: Record<string, any> = {};
      data.flaggedFields.forEach(field => {
        initialCorrections[field.fieldPath] = field.currentValue;
      });
      setCorrections(initialCorrections);
      
      // Claim the review
      await ReviewService.claimReview(reviewId!, {
        reviewerId: 'current-user-id', // Get from auth context
        reviewerName: 'John Doe',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load review');
    } finally {
      setLoading(false);
    }
  };

  const handleFieldChange = (fieldPath: string, newValue: any) => {
    setCorrections(prev => ({
      ...prev,
      [fieldPath]: newValue,
    }));
  };

  const getFieldCorrections = (): FieldCorrection[] => {
    if (!review) return [];
    
    return review.flaggedFields
      .filter(field => corrections[field.fieldPath] !== field.currentValue)
      .map(field => ({
        fieldPath: field.fieldPath,
        newValue: corrections[field.fieldPath],
        previousValue: field.currentValue,
        reason: 'Reviewer correction',
      }));
  };

  const handleApprove = async () => {
    await submitReview('approve');
  };

  const handleApproveWithChanges = async () => {
    await submitReview('approve_with_changes');
  };

  const handleReject = async () => {
    await submitReview('reject');
  };

  const submitReview = async (action: 'approve' | 'approve_with_changes' | 'reject') => {
    try {
      setSubmitting(true);
      
      await ReviewService.completeReview(reviewId!, {
        action,
        reviewerId: 'current-user-id',
        reviewerEmail: 'john.doe@example.com',
        reviewerName: 'John Doe',
        comments: reviewerNotes,
        corrections: action === 'approve_with_changes' ? getFieldCorrections() : [],
      });
      
      navigate('/reviews');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit review');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div className="loading">Loading review...</div>;
  if (error) return <div className="error">Error: {error}</div>;
  if (!review) return <div className="not-found">Review not found</div>;

  const hasChanges = getFieldCorrections().length > 0;

  return (
    <div className="review-detail">
      <header className="review-header">
        <button onClick={() => navigate('/reviews')} className="back-btn">
          ← Back to Queue
        </button>
        <h1>Invoice Review {review.id}</h1>
        <div className={`priority-badge ${review.priority}`}>
          {review.priority.toUpperCase()}
        </div>
      </header>

      <div className="review-content">
        <div className="document-section">
          <DocumentViewer 
            url={review.documentImageUrl} 
            pageCount={review.metadata.pageCount}
          />
        </div>

        <div className="data-section">
          <section className="flagged-fields">
            <h2>⚠️ Flagged Fields ({review.flaggedFields.length})</h2>
            {review.flaggedFields.map(field => (
              <FlaggedFieldEditor
                key={field.fieldPath}
                field={field}
                value={corrections[field.fieldPath]}
                onChange={(value) => handleFieldChange(field.fieldPath, value)}
              />
            ))}
          </section>

          <section className="reviewer-notes">
            <h3>Reviewer Notes</h3>
            <textarea
              value={reviewerNotes}
              onChange={(e) => setReviewerNotes(e.target.value)}
              placeholder="Add notes about your review decision..."
              rows={4}
            />
          </section>

          <ReviewActions
            onApprove={handleApprove}
            onApproveWithChanges={handleApproveWithChanges}
            onReject={handleReject}
            hasChanges={hasChanges}
            disabled={submitting}
          />
        </div>
      </div>

      <footer className="review-footer">
        <span>Time in queue: {formatDuration(review.createdAt)}</span>
      </footer>
    </div>
  );
};

function formatDuration(dateString: string): string {
  const minutes = Math.floor(
    (Date.now() - new Date(dateString).getTime()) / 60000
  );
  return `${minutes} minutes`;
}
```

---

## 8. Benefits and Metrics

### 8.1 Expected Benefits

| Metric | Before | After | Improvement |
|--------|--------|-------|-------------|
| Incorrect invoices processed | ~150/month | ~10/month | **93% reduction** |
| Customer complaints | ~30/month | ~2/month | **93% reduction** |
| Average correction cost | $45 | $45 | - |
| Correction costs | $6,750/month | $450/month | **$6,300/month saved** |
| Support time per complaint | 45 min | 45 min | - |
| Support costs | $2,250/month | $150/month | **$2,100/month saved** |
| Audit trail coverage | 0% | 100% | **Full compliance** |
| Review queue items | N/A | ~200/month | - |
| Review time per item | N/A | 2 minutes | - |
| Reviewer costs | $0 | $1,667/month | - |
| **Net monthly savings** | - | - | **$11,883** |
| **Annual savings** | - | - | **$142,596** |

### 8.2 Key Performance Indicators

```typescript
// src/services/analytics/ReviewAnalytics.ts

export interface ReviewKPIs {
  // Volume metrics
  totalReviewsCreated: number;
  totalReviewsCompleted: number;
  reviewsPending: number;
  reviewsExpired: number;

  // Time metrics
  averageQueueTimeMinutes: number;
  averageReviewTimeMinutes: number;
  p95QueueTimeMinutes: number;
  p99QueueTimeMinutes: number;

  // Quality metrics
  approvalRate: number;
  rejectionRate: number;
  correctionRate: number;
  autoApproveRate: number;

  // Efficiency metrics
  reviewsPerReviewerPerDay: Record<string, number>;
  accuracyImprovementPercent: number;
}

export class ReviewAnalyticsService {
  async calculateKPIs(
    organizationId: string,
    startDate: Date,
    endDate: Date
  ): Promise<ReviewKPIs> {
    // Implementation to aggregate metrics
    // Query Cosmos DB for review data
    // Calculate derived metrics
    return {} as ReviewKPIs;
  }
}
```

### 8.3 Business Value

```
ROI Analysis:

Year 1:
├── Development cost: $8,000 (4 days × $2,000/day)
├── Infrastructure cost: $1,200/year (Cosmos DB, Service Bus)
├── Reviewer time cost: $20,000/year
├── Savings from error reduction: $142,596/year
├── NET BENEFIT YEAR 1: $113,396
└── ROI: 1,418%

Year 2+ (no development cost):
├── Infrastructure cost: $1,200/year
├── Reviewer time cost: $20,000/year  
├── Savings from error reduction: $142,596/year
├── NET BENEFIT YEAR 2+: $121,396/year
└── ROI: 579%
```

---

## 9. Implementation Plan

### 9.1 Day 1: Core Infrastructure

**Morning (4 hours):**
- [ ] Set up Cosmos DB containers (ReviewRequests, Checkpoints, ReviewAuditLog)
- [ ] Create TypeScript types and interfaces
- [ ] Implement CheckpointService
- [ ] Write unit tests for CheckpointService

**Afternoon (4 hours):**
- [ ] Implement HumanReviewService core methods
- [ ] Implement state machine logic
- [ ] Create Service Bus integration
- [ ] Write unit tests for HumanReviewService

**Deliverables:**
- Database schema deployed
- Checkpoint service tested
- HumanReview service with create/complete methods

### 9.2 Day 2: Pipeline Integration & API

**Morning (4 hours):**
- [ ] Modify PipelineOrchestrator to call HumanReviewService
- [ ] Implement confidence threshold evaluation
- [ ] Create pause/resume logic
- [ ] Implement ResumePipelineAfterReview function

**Afternoon (4 hours):**
- [ ] Create REST API endpoints
- [ ] Implement GetReviewQueue function
- [ ] Implement CompleteReview function
- [ ] Add authentication and authorization

**Deliverables:**
- Pipeline integration complete
- Resume handler working
- API endpoints functional

### 9.3 Day 3: UI & Notifications

**Morning (4 hours):**
- [ ] Build Review Dashboard component
- [ ] Build Review Detail view
- [ ] Implement field editor components
- [ ] Add document viewer integration

**Afternoon (4 hours):**
- [ ] Implement NotificationService
- [ ] Add email notifications
- [ ] Add Teams/webhook notifications
- [ ] Create notification templates

**Deliverables:**
- UI components functional
- Notifications sending
- End-to-end flow working

### 9.4 Day 4: Testing & Optimization

**Morning (4 hours):**
- [ ] Write integration tests
- [ ] Test full pause/resume flow
- [ ] Test edge cases (timeout, cancellation)
- [ ] Performance testing

**Afternoon (4 hours):**
- [ ] Add analytics and metrics
- [ ] Write documentation
- [ ] Create runbook
- [ ] Deploy to staging environment

**Deliverables:**
- All tests passing
- Documentation complete
- Production-ready code

### 9.5 Risk Mitigation

| Risk | Impact | Mitigation |
|------|--------|------------|
| Reviewers overwhelmed | High | Start with 70% threshold, gradually lower |
| Pipeline resume failures | Critical | Extensive checkpoint testing, automatic retry |
| Cosmos DB throttling | Medium | Provisioned throughput, retry policies |
| UI performance with large docs | Medium | Lazy loading, pagination |
| Reviewer availability | Medium | Escalation workflow, auto-approve after timeout |

---

## 10. Configuration

### 10.1 Environment Variables

```bash
# Human-in-the-Loop Configuration
HITL_AUTO_APPROVE_THRESHOLD=0.5
HITL_FLAG_THRESHOLD=0.7
HITL_MIN_FLAGGED_FIELDS=1
HITL_REVIEW_EXPIRATION_HOURS=72
HITL_MAX_RETRIES=3

# Cosmos DB
COSMOS_DB_ENDPOINT=https://flowbit.documents.azure.com:443/
COSMOS_DB_DATABASE=invoice-processing
COSMOS_DB_REVIEW_CONTAINER=ReviewRequests
COSMOS_DB_CHECKPOINT_CONTAINER=Checkpoints

# Service Bus
SERVICE_BUS_CONNECTION_STRING=Endpoint=sb://...
SERVICE_BUS_REVIEW_QUEUE=deferred-reviews
SERVICE_BUS_RESUME_QUEUE=pipeline-resume

# Notifications
SMTP_HOST=smtp.office365.com
SMTP_PORT=587
REVIEW_DASHBOARD_URL=https://review.flowbit.io
TEAMS_WEBHOOK_URL=https://outlook.office.com/webhook/...

# UI
REVIEW_UI_BASE_URL=https://review.flowbit.io
REVIEW_UI_SESSION_TIMEOUT=3600
```

### 10.2 Organization-Specific Configuration

```typescript
// Configuration per organization can override defaults
const orgConfig: Record<string, Partial<ReviewThresholdConfig>> = {
  'org-conservative': {
    autoApproveThreshold: 0.7,
    flagForReviewThreshold: 0.85,
    alwaysReviewFields: ['payment.total', 'vendor.taxId'],
  },
  'org-fast-track': {
    autoApproveThreshold: 0.3,
    flagForReviewThreshold: 0.5,
    minFlaggedFieldsForReview: 3,
  },
  'org-healthcare': {
    autoApproveThreshold: 0.8,
    alwaysReviewFields: ['patient.id', 'medical.code'],
    neverReviewFields: ['metadata.pageCount'],
  },
};
```

---

## 11. Appendix

### 11.1 Error Codes

| Code | Description | HTTP Status |
|------|-------------|-------------|
| REVIEW_001 | Review not found | 404 |
| REVIEW_002 | Invalid review state | 409 |
| REVIEW_003 | Review already claimed | 409 |
| REVIEW_004 | Review expired | 410 |
| REVIEW_005 | Checkpoint not found | 404 |
| REVIEW_006 | Resume failed | 500 |
| REVIEW_007 | Unauthorized transition | 403 |

### 11.2 Related Improvements

- **Improvement #26**: Field-Level Confidence Scoring (dependency)
- **Improvement #2**: Message Deferral (uses same Service Bus pattern)
- **Improvement #14**: Automatic TTL (used for cleanup)

### 11.3 Testing Strategy

```typescript
// Example integration test
describe('Human-in-the-Loop Integration', () => {
  it('should pause pipeline when confidence is below threshold', async () => {
    // Arrange
    const documentId = 'test-doc-001';
    const lowConfidenceData = createLowConfidenceInvoice();
    
    // Act
    const result = await pipelineOrchestrator.processInvoice(documentId);
    
    // Assert
    expect(result.status).toBe('paused_for_review');
    expect(result.reviewId).toBeDefined();
    
    // Verify review request created
    const review = await humanReviewService.getReviewRequest(result.reviewId!);
    expect(review).toBeDefined();
    expect(review!.status).toBe('pending');
    
    // Verify checkpoint exists
    const checkpoint = await checkpointService.loadCheckpoint(review!.checkpointId);
    expect(checkpoint).toBeDefined();
  });
  
  it('should resume pipeline after approval', async () => {
    // ... test implementation
  });
});
```

---

## Document History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2024-01-01 | Engineering Team | Initial specification |

---

*End of Document*
