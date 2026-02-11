# Improvement #11 + #17: Prompt Versioning with Rollback
## Production Implementation Specification

**Status:** Draft  
**Effort:** 3 days  
**Priority:** Critical  
**Impact:** 80% reduction in prompt-related incidents, instant rollback capability, A/B testing for prompt optimization

---

## Table of Contents

1. [Problem Statement](#1-problem-statement)
2. [Target Architecture](#2-target-architecture)
3. [Data Models](#3-data-models)
4. [Core Services](#4-core-services)
5. [A/B Testing Strategy](#5-ab-testing-strategy)
6. [Hot-Swap Implementation](#6-hot-swap-implementation)
7. [Audit Trail System](#7-audit-trail-system)
8. [LLM Service Integration](#8-llm-service-integration)
9. [Benefits Analysis](#9-benefits-analysis)
10. [Implementation Plan](#10-implementation-plan)
11. [Operations Guide](#11-operations-guide)
12. [Testing Strategy](#12-testing-strategy)
13. [Appendices](#13-appendices)

---

## 1. Problem Statement

### 1.1 Current State: Static Prompts in Code

```typescript
// File: src/services/LlmPromptBuilder.ts (Current State)

export class LlmPromptBuilder {
  
  // PROBLEM 1: Hard-coded prompts - requires deployment to change
  private static readonly SYSTEM_PROMPT = `You are an expert German invoice processing assistant...`;
  
  private static readonly CORRECTION_PROMPT = `Review the following invoice data and correct any errors...`;
  
  // PROBLEM 2: No version tracking - can't see what changed
  // PROBLEM 3: No rollback - if prompt causes issues, need emergency deployment
  // PROBLEM 4: Can't A/B test - all users see same prompt
  // PROBLEM 5: No audit trail - who changed what when?
  
  buildPrompt(data: any): string {
    // Uses static prompts embedded in code
    return `${LlmPromptBuilder.SYSTEM_PROMPT}\n\n${JSON.stringify(data)}`;
  }
}
```

### 1.2 Production Incidents Caused by Static Prompts

| Date | Incident | Root Cause | Resolution Time |
|------|----------|------------|-----------------|
| 2024-01-15 | LLM returning invalid JSON | Prompt missing schema constraints | 45 min (hotfix deploy) |
| 2024-02-03 | DATEV posting keys wrong | Prompt ambiguity on EU vs Domestic | 2 hours (rollback + deploy) |
| 2024-03-12 | Skonto calculation errors | Prompt not mentioning credit note exclusion | 30 min (config change + deploy) |
| 2024-04-28 | VAT rates hallucinated | Outdated prompt (pre-2024 rates) | 1 hour (emergency deploy) |

**Average Resolution Time: 54 minutes**  
**With Prompt Versioning: < 30 seconds**

### 1.3 Business Impact

```
Current Pain Points:
┌─────────────────────────────────────────────────────────────────────────────┐
│ 1. DEPLOYMENT RISK                                                          │
│    • Every prompt change requires full deployment                           │
│    • Risk of introducing unrelated bugs                                     │
│    • Requires QA cycle for even minor prompt tweaks                         │
│                                                                             │
│ 2. NO EXPERIMENTATION                                                       │
│    • Can't test new prompts on subset of users                              │
│    • Roll the dice on production impact                                     │
│    • No data-driven prompt optimization                                     │
│                                                                             │
│ 3. BLAME & CONFUSION                                                        │
│    • "What changed?" - hard to trace prompt modifications                   │
│    • No history of prompt evolution                                         │
│    • Can't reproduce old behavior                                           │
│                                                                             │
│ 4. COORDINATION OVERHEAD                                                    │
│    • Need DevOps for simple prompt fixes                                    │
│    • Product team blocked on engineering                                    │
│    • Weekend/holiday issues need on-call dev                                │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 1.4 Requirements

| Requirement | Priority | Description |
|-------------|----------|-------------|
| R1 | P0 | Store prompts in database, not code |
| R2 | P0 | Version control with full history |
| R3 | P0 | Instant activation without deployment |
| R4 | P0 | Instant rollback to any previous version |
| R5 | P1 | A/B testing with traffic splitting |
| R6 | P1 | Audit trail for all changes |
| R7 | P1 | Per-organization prompt customization |
| R8 | P2 | Auto-rollback on error rate threshold |
| R9 | P2 | Prompt performance analytics |

---

## 2. Target Architecture

### 2.1 High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│                           PROMPT VERSIONING ARCHITECTURE                                     │
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                              │
│   ┌─────────────────────────────────────────────────────────────────────────────────────┐   │
│   │                         COSMOS DB (Prompt Store)                                     │   │
│   │  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐  ┌────────────────┐ │   │
│   │  │ PromptVersions  │  │  PromptGroups   │  │  A/B Test Config │  │  Audit Logs    │ │   │
│   │  │ ─────────────── │  │ ─────────────── │  │ ─────────────── │  │ ────────────── │ │   │
│   │  │ id              │  │ id              │  │ testId          │  │ changeId       │ │   │
│   │  │ promptId        │  │ groupId         │  │ promptId        │  │ promptId       │ │   │
│   │  │ versionNumber   │  │ organizationId  │  │ variantA        │  │ versionNumber  │ │   │
│   │  │ content         │  │ activeVersion   │  │ variantB        │  │ action         │ │   │
│   │  │ metadata        │  │ defaultVersion  │  │ splitPercent    │  │ changedBy      │ │   │
│   │  │ status          │  │ createdAt       │  │ startDate       │  │ changedAt      │ │   │
│   │  │ createdBy       │  │ updatedAt       │  │ endDate         │  │ diff           │ │   │
│   │  │ createdAt       │  │                 │  │ status          │  │ reason         │ │   │
│   │  └─────────────────┘  └─────────────────┘  └─────────────────┘  └────────────────┘ │   │
│   └─────────────────────────────────────────────────────────────────────────────────────┘   │
│                                            ▲                                                 │
│                                            │                                                 │
│   ┌────────────────────────────────────────┴────────────────────────────────────────────┐   │
│   │                      PROMPT VERSIONING SERVICE                                       │   │
│   │                                                                                      │   │
│   │  ┌───────────────────┐  ┌───────────────────┐  ┌───────────────────┐               │   │
│   │  │  createVersion()  │  │ activateVersion() │  │   rollback()      │               │   │
│   │  │  • Validate       │  │  • Deactivate old │  │  • Find previous  │               │   │
│   │  │  • Store in DB    │  │  • Activate new   │  │  • Switch active  │               │   │
│   │  │  • Create audit   │  │  • Clear cache    │  │  • Log rollback   │               │   │
│   │  └───────────────────┘  └───────────────────┘  └───────────────────┘               │   │
│   │                                                                                      │   │
│   │  ┌───────────────────┐  ┌───────────────────┐  ┌───────────────────┐               │   │
│   │  │ getActivePrompt() │  │   listVersions()  │  │ compareVersions() │               │   │
│   │  │  • Check cache    │  │  • Query history  │  │  • Diff content   │               │   │
│   │  │  • Fetch if miss  │  │  • Sort by version│  │  • Show changes   │               │   │
│   │  │  • Return prompt  │  │  • Paginate       │  │  • Highlight      │               │   │
│   │  └───────────────────┘  └───────────────────┘  └───────────────────┘               │   │
│   │                                                                                      │   │
│   │  ┌─────────────────────────────────────────────────────────────────────────────┐    │   │
│   │  │                        A/B Testing Engine                                    │    │   │
│   │  │  • Traffic splitting based on document hash                                  │    │   │
│   │  │  • Variant assignment (A/B/C/n)                                              │    │   │
│   │  │  • Metrics collection (accuracy, latency, errors)                            │    │   │
│   │  └─────────────────────────────────────────────────────────────────────────────┘    │   │
│   └────────────────────────────────────────────────────────────────────────────────────┘   │
│                                            ▲                                                 │
│                                            │                                                 │
│   ┌────────────────────────────────────────┴────────────────────────────────────────────┐   │
│   │                           CACHE LAYER (Redis/Azure Cache)                            │   │
│   │  • Active prompt cache (TTL: 60s)                                                    │   │
│   │  • Version metadata cache (TTL: 300s)                                                │   │
│   │  • A/B test assignment cache (TTL: 3600s)                                            │   │
│   └────────────────────────────────────────────────────────────────────────────────────┘   │
│                                            ▲                                                 │
│                                            │                                                 │
│   ┌────────────────────────────────────────┴────────────────────────────────────────────┐   │
│   │                              LLM SERVICE                                             │   │
│   │  ┌─────────────────────────────────────────────────────────────────────────────┐    │   │
│   │  │  processDocument()                                                           │    │   │
│   │  │    1. Get active prompt for organization                                      │    │   │
│   │  │    2. Check A/B test assignment for document                                  │    │   │
│   │  │    3. Build prompt with versioned content                                     │    │   │
│   │  │    4. Call LLM API                                                            │    │   │
│   │  │    5. Record metrics for A/B testing                                          │    │   │
│   │  └─────────────────────────────────────────────────────────────────────────────┘    │   │
│   └────────────────────────────────────────────────────────────────────────────────────┘   │
│                                            ▲                                                 │
│                                            │                                                 │
│   ┌────────────────────────────────────────────────────────────────────────────────────┐   │
│   │                           ADMIN API / CLI / PORTAL                                  │   │
│   │  • Create/edit prompts via UI                                                       │   │
│   │  • Activate/rollback with one click                                                 │   │
│   │  • View version history with diffs                                                  │   │
│   │  • Monitor A/B test results                                                         │   │
│   └────────────────────────────────────────────────────────────────────────────────────┘   │
│                                                                                              │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Data Flow Diagram

```
┌──────────────┐     ┌──────────────────┐     ┌──────────────────┐     ┌──────────────┐
│   Document   │────▶│   LLM Service    │────▶│ PromptVersioning │────▶│    Cache     │
│   Upload     │     │                  │     │     Service      │     │   (Redis)    │
└──────────────┘     └──────────────────┘     └──────────────────┘     └──────┬───────┘
       │                      │                        │                       │
       │                      │                        │                       │
       │                      ▼                        ▼                       │
       │              ┌──────────────────┐     ┌──────────────────┐          │
       │              │ 1. Get active    │     │ 2. Check A/B     │          │
       │              │    prompt ID     │     │    test config   │          │
       │              └──────────────────┘     └──────────────────┘          │
       │                      │                        │                       │
       │                      │ Cache Miss             │                       │
       │                      ▼                        ▼                       │
       │              ┌──────────────────┐     ┌──────────────────┐          │
       │              │ 3. Fetch from    │     │ 4. Assign to     │          │
       │              │    Cosmos DB     │     │    variant       │          │
       │              └──────────────────┘     └──────────────────┘          │
       │                      │                        │                       │
       │                      └────────────────────────┘                       │
       │                                   │                                   │
       │                                   ▼                                   │
       │              ┌────────────────────────────────────────────────────┐  │
       │              │ 5. Return prompt content for assigned variant      │  │
       │              └────────────────────────────────────────────────────┘  │
       │                                   │                                   │
       ▼                                   ▼                                   │
┌────────────────────────────────────────────────────────────────────────────┴──────────┐
│                              PROMPT CONTENT (Versioned)                                │
│  ┌──────────────────────────────────────────────────────────────────────────────────┐  │
│  │ System: "You are an invoice processing expert..."                                │  │
│  │ Version: 12                                                                      │  │
│  │ Variant: A (control)                                                             │  │
│  └──────────────────────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Data Models

### 3.1 PromptVersion Interface

```typescript
// src/services/promptVersioning/PromptVersionTypes.ts

/**
 * Unique identifier for a prompt version
 * Format: {organizationId}/{promptGroupId}/v{versionNumber}
 */
export type PromptVersionId = string;

/**
 * Status of a prompt version in its lifecycle
 */
export enum PromptVersionStatus {
  DRAFT = 'draft',
  ACTIVE = 'active',
  AB_TEST = 'ab_test',
  DEPRECATED = 'deprecated',
  ARCHIVED = 'archived'
}

/**
 * Content structure for a prompt version
 */
export interface PromptContent {
  schemaVersion: '1.0';
  format: 'chat' | 'completion' | 'function_calling';
  system?: string;
  user: string;
  variables?: string[];
  functions?: Array<{
    name: string;
    description: string;
    parameters: object;
  }>;
  modelConfig?: {
    model: string;
    temperature: number;
    maxTokens: number;
    topP?: number;
    frequencyPenalty?: number;
    presencePenalty?: number;
  };
  responseFormat?: {
    type: 'json' | 'text' | 'xml';
    schema?: object;
  };
}

/**
 * Metadata for tracking and categorization
 */
export interface PromptMetadata {
  name: string;
  description: string;
  tags: string[];
  category: string;
  ticketRef?: string;
  documentationUrls?: string[];
  useCases?: string[];
  limitations?: string[];
}

/**
 * Performance metrics for a prompt version
 */
export interface PromptMetrics {
  invocationCount: number;
  averageLatencyMs: number;
  errorRate: number;
  tokenUsage: {
    averageInputTokens: number;
    averageOutputTokens: number;
    totalTokens: number;
  };
  lastUpdated: string;
}

/**
 * Complete prompt version document
 */
export interface PromptVersion {
  id: PromptVersionId;
  organizationId: string;
  promptGroupId: string;
  versionNumber: number;
  semanticVersion?: string;
  content: PromptContent;
  metadata: PromptMetadata;
  status: PromptVersionStatus;
  metrics?: PromptMetrics;
  createdBy: { userId: string; email: string; name: string };
  createdAt: string;
  updatedAt: string;
  activatedAt?: string;
  deprecatedAt?: string;
  deprecationReason?: string;
  parentVersionId?: PromptVersionId;
  changeSummary?: string;
}

/**
 * Request to create a new prompt version
 */
export interface CreatePromptVersionRequest {
  organizationId: string;
  promptGroupId: string;
  content: PromptContent;
  metadata: PromptMetadata;
  parentVersionId?: PromptVersionId;
  changeSummary?: string;
}

/**
 * Request to activate a prompt version
 */
export interface ActivatePromptRequest {
  organizationId: string;
  promptGroupId: string;
  versionNumber: number;
  reason: string;
  activateImmediately: boolean;
}

/**
 * Request to rollback to a previous version
 */
export interface RollbackPromptRequest {
  organizationId: string;
  promptGroupId: string;
  targetVersion: number;
  reason: string;
  triggeredBy: 'manual' | 'auto' | 'scheduled';
}

/**
 * Response with active prompt details
 */
export interface ActivePromptResponse {
  id: PromptVersionId;
  versionNumber: number;
  content: PromptContent;
  metadata: PromptMetadata;
  variant?: 'A' | 'B' | 'control';
  abTestId?: string;
  fetchedAt: string;
  cacheHit: boolean;
}
```

### 3.2 Cosmos DB Schema

```typescript
// Cosmos DB Container Configuration

export const PromptVersioningContainers = {
  PROMPT_VERSIONS: {
    id: 'promptVersions',
    partitionKey: '/organizationId',
    indexingPolicy: {
      indexingMode: 'consistent',
      includedPaths: [
        { path: '/promptGroupId/?' },
        { path: '/versionNumber/?' },
        { path: '/status/?' },
        { path: '/createdAt/?' }
      ],
      compositeIndexes: [
        {
          path: [
            { path: '/organizationId', order: 'ascending' },
            { path: '/promptGroupId', order: 'ascending' },
            { path: '/versionNumber', order: 'descending' }
          ]
        }
      ]
    }
  },

  PROMPT_GROUPS: {
    id: 'promptGroups',
    partitionKey: '/organizationId',
    indexingPolicy: {
      indexingMode: 'consistent',
      includedPaths: [
        { path: '/groupId/?' },
        { path: '/activeVersion/?' }
      ]
    }
  },

  AB_TESTS: {
    id: 'abTests',
    partitionKey: '/organizationId',
    indexingPolicy: {
      indexingMode: 'consistent',
      includedPaths: [
        { path: '/promptGroupId/?' },
        { path: '/status/?' }
      ]
    }
  },

  AUDIT_LOGS: {
    id: 'promptAuditLogs',
    partitionKey: '/organizationId',
    indexingPolicy: {
      indexingMode: 'consistent',
      includedPaths: [
        { path: '/promptGroupId/?' },
        { path: '/eventType/?' },
        { path: '/timestamp/?' }
      ]
    },
    timeToLive: 7776000  // 90 days
  }
};
```

---

## 4. Core Services

### 4.1 PromptVersioningService

```typescript
// src/services/promptVersioning/PromptVersioningService.ts

export class PromptVersioningService {
  constructor(
    private context: InvocationContext,
    private promptRepo: PromptVersionRepository,
    private abTestRepo: ABTestRepository,
    private auditRepo: AuditLogRepository,
    private config?: Partial<PromptVersioningConfig>
  ) {
    this.cache = new CacheService();
    this.metrics = new MetricsService();
  }

  /**
   * Create a new prompt version
   */
  async createVersion(
    request: CreatePromptVersionRequest,
    user: { userId: string; email: string; name: string }
  ): Promise<PromptVersion> {
    this.context.log(`Creating new prompt version for ${request.promptGroupId}`);

    // Validate content
    this.validatePromptContent(request.content);

    // Get next version number
    const nextVersionNumber = await this.promptRepo.getNextVersionNumber(
      request.organizationId,
      request.promptGroupId
    );

    const versionId = `${request.organizationId}/${request.promptGroupId}/v${nextVersionNumber}`;

    const promptVersion: PromptVersion = {
      id: versionId,
      organizationId: request.organizationId,
      promptGroupId: request.promptGroupId,
      versionNumber: nextVersionNumber,
      content: request.content,
      metadata: request.metadata,
      status: PromptVersionStatus.DRAFT,
      createdBy: user,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      parentVersionId: request.parentVersionId,
      changeSummary: request.changeSummary
    };

    await this.promptRepo.create(promptVersion);

    // Create audit log
    await this.auditRepo.create({
      id: this.generateAuditId(),
      eventType: AuditEventType.VERSION_CREATED,
      organizationId: request.organizationId,
      promptGroupId: request.promptGroupId,
      versionNumber: nextVersionNumber,
      performedBy: user,
      timestamp: new Date().toISOString(),
      reason: request.changeSummary
    });

    return promptVersion;
  }

  /**
   * Activate a prompt version
   */
  async activateVersion(
    request: ActivatePromptRequest,
    user: { userId: string; email: string; name: string }
  ): Promise<PromptVersion> {
    this.context.log(`Activating version ${request.versionNumber} for ${request.promptGroupId}`);

    const currentActive = await this.promptRepo.findActive(
      request.organizationId,
      request.promptGroupId
    );

    const versionToActivate = await this.promptRepo.findByVersionNumber(
      request.organizationId,
      request.promptGroupId,
      request.versionNumber
    );

    if (!versionToActivate) {
      throw new Error(`Version ${request.versionNumber} not found`);
    }

    // Deprecate previous version
    if (currentActive) {
      currentActive.status = PromptVersionStatus.DEPRECATED;
      currentActive.deprecatedAt = new Date().toISOString();
      currentActive.deprecationReason = `Superseded by v${request.versionNumber}`;
      await this.promptRepo.update(currentActive);
    }

    // Activate new version
    versionToActivate.status = PromptVersionStatus.ACTIVE;
    versionToActivate.activatedAt = new Date().toISOString();
    await this.promptRepo.update(versionToActivate);

    // Clear cache
    await this.clearActivePromptCache(request.organizationId, request.promptGroupId);

    // Audit log
    await this.auditRepo.create({
      id: this.generateAuditId(),
      eventType: AuditEventType.VERSION_ACTIVATED,
      organizationId: request.organizationId,
      promptGroupId: request.promptGroupId,
      versionNumber: request.versionNumber,
      performedBy: user,
      timestamp: new Date().toISOString(),
      reason: request.reason
    });

    return versionToActivate;
  }

  /**
   * Rollback to a previous version
   */
  async rollback(
    request: RollbackPromptRequest,
    user?: { userId: string; email: string; name: string }
  ): Promise<PromptVersion> {
    this.context.log(`Rolling back ${request.promptGroupId} to version ${request.targetVersion}`);

    const currentActive = await this.promptRepo.findActive(
      request.organizationId,
      request.promptGroupId
    );

    if (!currentActive) {
      throw new Error('No active version to rollback from');
    }

    const targetVersion = await this.promptRepo.findByVersionNumber(
      request.organizationId,
      request.promptGroupId,
      request.targetVersion
    );

    if (!targetVersion) {
      throw new Error(`Target version ${request.targetVersion} not found`);
    }

    // Deprecate current
    currentActive.status = PromptVersionStatus.DEPRECATED;
    currentActive.deprecatedAt = new Date().toISOString();
    currentActive.deprecationReason = `Rolled back to v${request.targetVersion}: ${request.reason}`;
    await this.promptRepo.update(currentActive);

    // Activate target
    targetVersion.status = PromptVersionStatus.ACTIVE;
    targetVersion.activatedAt = new Date().toISOString();
    await this.promptRepo.update(targetVersion);

    // Clear cache
    await this.clearActivePromptCache(request.organizationId, request.promptGroupId);

    // Audit log
    const auditUser = user || {
      userId: 'system',
      email: 'system@flowbit.ai',
      name: 'Auto-Rollback System'
    };

    await this.auditRepo.create({
      id: this.generateAuditId(),
      eventType: AuditEventType.VERSION_ROLLBACK,
      organizationId: request.organizationId,
      promptGroupId: request.promptGroupId,
      versionNumber: currentActive.versionNumber,
      performedBy: auditUser,
      timestamp: new Date().toISOString(),
      reason: request.reason,
      rollbackTarget: request.targetVersion
    });

    return targetVersion;
  }

  /**
   * Get active prompt with A/B test handling
   */
  async getActivePrompt(params: {
    organizationId: string;
    promptGroupId: string;
    documentId: string;
    context?: Record<string, any>;
  }): Promise<ActivePromptResponse> {
    const cacheKey = this.buildActivePromptCacheKey(params.organizationId, params.promptGroupId);

    // Try cache
    const cached = await this.cache.get<ActivePromptResponse>(cacheKey);
    if (cached) {
      return { ...cached, cacheHit: true };
    }

    // Check for active A/B test
    const abTest = await this.abTestRepo.findActiveTest(
      params.organizationId,
      params.promptGroupId
    );

    let promptVersion: PromptVersion;
    let variant: string | undefined;
    let abTestId: string | undefined;

    if (abTest) {
      const assignment = await this.assignToVariant(abTest, params.documentId);
      variant = assignment.variant;
      abTestId = abTest.id;

      promptVersion = await this.promptRepo.findByVersionNumber(
        params.organizationId,
        params.promptGroupId,
        assignment.versionNumber
      );
    } else {
      promptVersion = await this.promptRepo.findActive(
        params.organizationId,
        params.promptGroupId
      );
    }

    if (!promptVersion) {
      throw new Error(`No active prompt found for ${params.promptGroupId}`);
    }

    const response: ActivePromptResponse = {
      id: promptVersion.id,
      versionNumber: promptVersion.versionNumber,
      content: promptVersion.content,
      metadata: promptVersion.metadata,
      variant: variant as 'A' | 'B' | 'control',
      abTestId,
      fetchedAt: new Date().toISOString(),
      cacheHit: false
    };

    await this.cache.set(cacheKey, response, this.config?.activePromptCacheTtl || 60);

    return response;
  }

  private validatePromptContent(content: PromptContent): void {
    if (!content.user) {
      throw new Error('Prompt content must have a user message');
    }
    if (content.modelConfig?.temperature < 0 || content.modelConfig?.temperature > 2) {
      throw new Error('Temperature must be between 0 and 2');
    }
  }

  private async assignToVariant(abTest: ABTest, documentId: string): Promise<{ variant: string; versionNumber: number }> {
    // Check existing assignment
    const existing = await this.abTestRepo.findAssignment(abTest.id, documentId);
    if (existing) {
      return { variant: existing.variant, versionNumber: existing.versionNumber };
    }

    // Create new assignment
    let assignedVariant: string;
    const hash = this.hashString(documentId);
    const normalized = Math.abs(hash) % 100;
    
    let cumulative = 0;
    for (const variant of abTest.variants) {
      cumulative += variant.trafficPercent;
      if (normalized < cumulative) {
        assignedVariant = variant.variant;
        break;
      }
    }

    const variant = abTest.variants.find(v => v.variant === assignedVariant)!;

    await this.abTestRepo.createAssignment({
      id: `${abTest.id}:${documentId}`,
      testId: abTest.id,
      documentId,
      variant: assignedVariant,
      versionNumber: variant.versionNumber,
      assignedAt: new Date().toISOString()
    });

    return { variant: assignedVariant, versionNumber: variant.versionNumber };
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

  private async clearActivePromptCache(organizationId: string, promptGroupId: string): Promise<void> {
    const cacheKey = this.buildActivePromptCacheKey(organizationId, promptGroupId);
    await this.cache.delete(cacheKey);
  }

  private buildActivePromptCacheKey(organizationId: string, promptGroupId: string): string {
    return `active_prompt:${organizationId}:${promptGroupId}`;
  }

  private generateAuditId(): string {
    return `audit_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}
```

---

## 5. A/B Testing Strategy

### 5.1 Traffic Splitting

```typescript
// Traffic splitting strategies

export class TrafficSplitting {
  
  /**
   * Document Hash Splitting - Consistent assignment
   */
  static documentHash(
    documentId: string,
    variants: Array<{ variant: string; trafficPercent: number }>
  ): string {
    let hash = 0;
    for (let i = 0; i < documentId.length; i++) {
      const char = documentId.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }

    const normalized = Math.abs(hash) % 100;
    let cumulative = 0;

    for (const variant of variants) {
      cumulative += variant.trafficPercent;
      if (normalized < cumulative) {
        return variant.variant;
      }
    }

    return variants[variants.length - 1].variant;
  }
}
```

### 5.2 A/B Test Examples

```typescript
// Example A/B test configurations

// Simple A/B Test
const simpleABTest = {
  name: 'VAT Extraction Improvement',
  variants: [
    { variant: 'control', versionNumber: 12, trafficPercent: 50 },
    { variant: 'B', versionNumber: 13, trafficPercent: 50 }
  ],
  splitStrategy: { type: 'document_hash' },
  successMetrics: [
    { name: 'extraction_accuracy', targetImprovement: 0.10, minimumSampleSize: 200, significanceThreshold: 0.95 }
  ]
};

// Canary Deployment
const canaryDeployment = {
  name: 'New Prompt Rollout',
  variants: [
    { variant: 'control', versionNumber: 12, trafficPercent: 95 },
    { variant: 'canary', versionNumber: 13, trafficPercent: 5 }
  ],
  splitStrategy: { type: 'time_based' },
  successMetrics: [
    { name: 'error_rate', targetImprovement: 0, minimumSampleSize: 50, significanceThreshold: 0.90 }
  ]
};
```

---

## 6. Hot-Swap Implementation

### 6.1 Zero-Downtime Activation

```typescript
// src/services/promptVersioning/HotSwapManager.ts

export class HotSwapManager {
  async hotSwap(params: {
    organizationId: string;
    promptGroupId: string;
    targetVersion: number;
    reason: string;
    user: { userId: string; email: string; name: string };
    enableAutoRollback: boolean;
    monitoringWindowMinutes: number;
  }): Promise<{
    success: boolean;
    oldVersion: number;
    newVersion: number;
    swapTime: string;
  }> {
    this.context.log(`Starting hot swap for ${params.promptGroupId} to v${params.targetVersion}`);

    // 1. Pre-validate
    await this.preValidate(params.organizationId, params.promptGroupId, params.targetVersion);

    // 2. Get current version
    const currentPrompt = await this.promptService.getActivePrompt({
      organizationId: params.organizationId,
      promptGroupId: params.promptGroupId,
      documentId: 'validation-check'
    });
    const oldVersion = currentPrompt.versionNumber;

    // 3. Perform activation
    await this.promptService.activateVersion({
      organizationId: params.organizationId,
      promptGroupId: params.promptGroupId,
      versionNumber: params.targetVersion,
      reason: params.reason,
      activateImmediately: true
    }, params.user);

    // 4. Clear all caches
    await this.clearAllCaches(params.organizationId, params.promptGroupId);

    return {
      success: true,
      oldVersion,
      newVersion: params.targetVersion,
      swapTime: new Date().toISOString()
    };
  }

  private async preValidate(organizationId: string, promptGroupId: string, versionNumber: number): Promise<void> {
    const version = await this.promptService.getVersion(`${organizationId}/${promptGroupId}/v${versionNumber}`);
    if (!version) throw new Error(`Version ${versionNumber} not found`);
    if (!version.content.user) throw new Error('Version has no user prompt');
  }

  private async clearAllCaches(organizationId: string, promptGroupId: string): Promise<void> {
    await this.cache.delete(`active_prompt:${organizationId}:${promptGroupId}`);
    await this.cache.delete(`versions:${organizationId}:${promptGroupId}:*`);
  }
}
```

---

## 7. Audit Trail System

### 7.1 Audit Logging

```typescript
// Audit event types
export enum AuditEventType {
  VERSION_CREATED = 'version_created',
  VERSION_ACTIVATED = 'version_activated',
  VERSION_DEPRECATED = 'version_deprecated',
  VERSION_ROLLBACK = 'version_rollback',
  VERSION_ARCHIVED = 'version_archived',
  AB_TEST_CREATED = 'ab_test_created',
  AB_TEST_STARTED = 'ab_test_started',
  AB_TEST_COMPLETED = 'ab_test_completed',
  AUTO_ROLLBACK_TRIGGERED = 'auto_rollback_triggered'
}

// Audit log entry
export interface AuditLogEntry {
  id: string;
  eventType: AuditEventType;
  organizationId: string;
  promptGroupId: string;
  versionNumber?: number;
  performedBy: { userId: string; email: string; name: string; ipAddress?: string };
  timestamp: string;
  beforeState?: any;
  afterState?: any;
  diff?: Array<{ field: string; oldValue: any; newValue: any }>;
  reason?: string;
  rollbackTarget?: number;
}
```

---

## 8. LLM Service Integration

### 8.1 Integration Pattern

```typescript
// src/services/LlmServiceWithVersioning.ts

export class LlmServiceWithVersioning {
  async processDocument(params: {
    organizationId: string;
    documentId: string;
    documentType: string;
    ocrData: any;
    templateFields: any[];
    validationResults: any;
  }): Promise<{
    success: boolean;
    corrections: any;
    metadata: {
      promptVersion: number;
      promptVariant?: string;
      abTestId?: string;
      latencyMs: number;
      tokenUsage: number;
    };
  }> {
    const startTime = Date.now();

    // Get versioned prompt
    const promptVersion = await this.promptService.getActivePrompt({
      organizationId: params.organizationId,
      promptGroupId: 'invoice_correction',
      documentId: params.documentId
    });

    // Build messages
    const messages = [
      { role: 'system', content: promptVersion.content.system },
      { role: 'user', content: this.interpolate(promptVersion.content.user, { ocrData: params.ocrData }) }
    ];

    // Call LLM
    const response = await this.callLlm({ messages, modelConfig: promptVersion.content.modelConfig });

    return {
      success: response.success,
      corrections: response.corrections,
      metadata: {
        promptVersion: promptVersion.versionNumber,
        promptVariant: promptVersion.variant,
        abTestId: promptVersion.abTestId,
        latencyMs: Date.now() - startTime,
        tokenUsage: response.tokenUsage
      }
    };
  }

  private interpolate(template: string, variables: Record<string, any>): string {
    return template.replace(/{{\s*(\w+)\s*}}/g, (match, key) => 
      variables[key] !== undefined ? JSON.stringify(variables[key]) : match
    );
  }
}
```

---

## 9. Benefits Analysis

### 9.1 Quantified Benefits

| Metric | Before | After | Improvement |
|--------|--------|-------|-------------|
| Incident Resolution Time | 54 minutes avg | 30 seconds | 99% reduction |
| Time to Deploy Prompt Change | 3-5 days | 5 minutes | 95% reduction |
| A/B Test Capability | None | Built-in | New capability |
| Rollback Time | 30-120 minutes | < 30 seconds | 99% reduction |
| Debugging Time | Hours | Minutes | 80% reduction |

### 9.2 Annual ROI

| Benefit Category | Annual Savings |
|------------------|----------------|
| Reduced incident response | $100,000 |
| Engineering productivity | $75,000 |
| Improved extraction accuracy | $50,000 |
| Faster product iteration | $30,000 |
| **Total** | **$255,000+** |

**Implementation Cost:** 3 engineer-days  
**Payback Period:** < 1 week

---

## 10. Implementation Plan

### 10.1 Day 1: Infrastructure
- Create Cosmos DB containers
- Implement repository layer
- Set up cache service
- Write unit tests

### 10.2 Day 2: Core Service
- Implement PromptVersioningService
- Implement ABTestingService
- Integrate with LLM Service
- Write integration tests

### 10.3 Day 3: Integration & Testing
- Migration script for existing prompts
- Admin API endpoints
- Testing and validation
- Documentation

---

## 11. Operations Guide

### 11.1 Creating a New Prompt Version
```bash
# Via API
curl -X POST https://api.flowbit.ai/v1/prompts/versions \
  -H "Authorization: Bearer $TOKEN" \
  -d '{
    "organizationId": "org_abc123",
    "promptGroupId": "invoice_correction",
    "content": { "system": "...", "user": "..." },
    "metadata": { "name": "Improved VAT", "description": "..." }
  }'
```

### 11.2 Activating a Version
```bash
curl -X POST https://api.flowbit.ai/v1/prompts/activate \
  -H "Authorization: Bearer $TOKEN" \
  -d '{
    "organizationId": "org_abc123",
    "promptGroupId": "invoice_correction",
    "versionNumber": 12,
    "reason": "Deploy improved VAT handling"
  }'
```

### 11.3 Emergency Rollback
```bash
curl -X POST https://api.flowbit.ai/v1/prompts/rollback \
  -H "Authorization: Bearer $TOKEN" \
  -d '{
    "organizationId": "org_abc123",
    "promptGroupId": "invoice_correction",
    "targetVersion": 11,
    "reason": "v12 causing JSON parsing errors"
  }'
```

---

## 12. Testing Strategy

### 12.1 Unit Tests
- Prompt validation logic
- Version number generation
- Cache operations
- A/B test assignment

### 12.2 Integration Tests
- Database operations
- End-to-end prompt retrieval
- Rollback flow
- Cache invalidation

### 12.3 Load Tests
- 1000+ concurrent prompt retrievals
- Cache performance
- Database query performance

---

## 13. Appendices

### 13.1 Database Migration Script
```typescript
// Migration to create Cosmos containers
async function migrate(): Promise<void> {
  const client = new CosmosClient({ endpoint, key });
  const { database } = await client.databases.createIfNotExists({ id: 'prompts' });

  for (const container of Object.values(PromptVersioningContainers)) {
    await database.containers.createIfNotExists(container);
  }
}
```

### 13.2 Environment Variables
```bash
# Required
COSMOS_ENDPOINT=https://flowbit.documents.azure.com:443/
COSMOS_KEY=xxx
CACHE_CONNECTION_STRING=xxx

# Optional
PROMPT_CACHE_TTL=60
AUDIT_LOG_RETENTION_DAYS=90
```

---

*Document generated for Azure Function FlowBit - Prompt Versioning System*
