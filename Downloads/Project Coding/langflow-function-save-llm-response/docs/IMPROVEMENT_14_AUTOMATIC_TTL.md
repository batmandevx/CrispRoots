# Improvement #14: Automatic TTL
## Production Implementation Specification

**Status:** Draft  
**Effort:** 2 days  
**Priority:** Medium  
**Impact:** Zero cleanup jobs, automatic compliance, 20-30% storage cost reduction

---

## 1. Problem Statement

### 1.1 Current Pain Points

```typescript
// Current state: Data accumulates forever
// File: src/services/CheckpointService.ts

export class CheckpointService {
  async saveCheckpoint(docId: string, data: any): Promise<void> {
    await this.container.items.upsert({
      id: docId,
      ...data,
      createdAt: new Date().toISOString()
      // NO EXPIRATION - lives forever!
    });
  }
}

// Problems:
// 1. Storage costs grow linearly with invoice volume
// 2. Manual cleanup scripts needed
// 3. Risk of deleting active data
// 4. Compliance issues (GDPR data retention)
// 5. Query performance degrades over time
```

### 1.2 Storage Growth Projection

| Month | Invoices | Checkpoints | Storage (GB) | Monthly Cost |
|-------|----------|-------------|--------------|--------------|
| 1 | 5,000 | 15,000 | 3.2 | $0.64 |
| 6 | 30,000 | 90,000 | 19.2 | $3.84 |
| 12 | 60,000 | 180,000 | 38.4 | $7.68 |
| 24 | 120,000 | 360,000 | 76.8 | $15.36 |
| 36 | 180,000 | 540,000 | 115.2 | $23.04 |

**With TTL (24h for checkpoints, 90d for results):**
| Month | Active Checkpoints | Storage (GB) | Monthly Cost |
|-------|-------------------|--------------|--------------|
| 12 | ~1,500 (2 days) | 0.32 | $0.06 |
| 24 | ~1,500 | 0.32 | $0.06 |
| 36 | ~1,500 | 0.32 | $0.06 |

**Savings: $20+/month after year 2**

---

## 2. Solution Architecture

### 2.1 Cosmos DB TTL Mechanism

```
┌─────────────────────────────────────────────────────────────────┐
│                    AUTOMATIC TTL ARCHITECTURE                    │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│   CONTAINER CONFIGURATION                                        │
│   ┌─────────────────────────────────────────────────────────┐   │
│   │  Container: Checkpoints                                 │   │
│   │  ─────────────────────────────────────────────────────  │   │
│   │  DefaultTTL: 86400  (24 hours)                         │   │
│   │                                                         │   │
│   │  Container: FinalResults                                │   │
│   │  ─────────────────────────────────────────────────────  │   │
│   │  DefaultTTL: 7776000  (90 days)                        │   │
│   │                                                         │   │
│   │  Container: ReviewHistory                               │   │
│   │  ─────────────────────────────────────────────────────  │   │
│   │  DefaultTTL: -1  (never expire)                        │   │
│   └─────────────────────────────────────────────────────────┘   │
│                                                                 │
│   DOCUMENT-LEVEL OVERRIDES                                       │
│   ┌─────────────────────────────────────────────────────────┐   │
│   │  {                                                      │   │
│   │    id: "doc-123",                                       │   │
│   │    data: {...},                                         │   │
│   │    ttl: 3600  // Override: expire in 1 hour            │   │
│   │  }                                                      │   │
│   │                                                         │   │
│   │  {                                                      │   │
│   │    id: "doc-456",                                       │   │
│   │    data: {...},                                         │   │
│   │    ttl: null  // Override: never expire                │   │
│   │  }                                                      │   │
│   └─────────────────────────────────────────────────────────┘   │
│                                                                 │
│   TTL BEHAVIOR                                                   │
│   ┌─────────────────────────────────────────────────────────┐   │
│   │  Created ──► 24 hours ──► Expired ──► Deleted          │   │
│   │                                                         │   │
│   │  • No application code needed                           │   │
│   │  • No cleanup jobs to maintain                          │   │
│   │  • Automatic background deletion                        │   │
│   │  • No charge for deleted data                           │   │
│   └─────────────────────────────────────────────────────────┘   │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

### 2.2 Document Type TTL Strategy

```typescript
// TTL configuration by document type

const TTL_STRATEGY = {
  // Temporary processing data - short TTL
  checkpoint: {
    ttl: 86400,           // 24 hours
    reason: 'Retry window'
  },
  
  // OCR results - medium TTL (for reprocessing)
  ocrResults: {
    ttl: 259200,          // 72 hours
    reason: 'Reprocessing window'
  },
  
  // Final extraction results - longer TTL
  finalResults: {
    ttl: 7776000,         // 90 days
    reason: 'Audit/compliance'
  },
  
  // Review history - keep for analytics
  reviewHistory: {
    ttl: 31536000,        // 365 days
    reason: 'Annual reporting'
  },
  
  // Permanent records - no TTL
  invoiceMetadata: {
    ttl: null,            // Never expire
    reason: 'Legal requirement'
  }
};
```

---

## 3. Implementation

### 3.1 Core Types

```typescript
// src/services/ttl/TtlTypes.ts

/**
 * TTL configuration for a container
 */
export interface TtlConfig {
  containerName: string;
  defaultTtl: number | null;  // seconds or null for no expiration
  description: string;
}

/**
 * Document with TTL
 */
export interface TtlDocument {
  id: string;
  ttl?: number | null;  // Override default TTL
  _ts?: number;         // Cosmos DB timestamp (auto-generated)
  [key: string]: any;
}

/**
 * TTL strategy for different document types
 */
export interface TtlStrategy {
  documentType: string;
  ttl: number | null;
  extendOnAccess?: boolean;  // Refresh TTL on read
  reason: string;
}
```

### 3.2 TTL Service

```typescript
// src/services/ttl/TtlService.ts

import { Container, Database } from "@azure/cosmos";
import { InvocationContext } from "@azure/functions";
import { TtlConfig, TtlDocument, TtlStrategy } from "./TtlTypes";

/**
 * Service for managing Time-To-Live on Cosmos DB documents
 */
export class TtlService {
  private strategies: Map<string, TtlStrategy> = new Map();
  
  constructor(
    private context: InvocationContext,
    private database: Database
  ) {
    this.initializeStrategies();
  }

  /**
   * Initialize default TTL strategies
   */
  private initializeStrategies(): void {
    const strategies: TtlStrategy[] = [
      {
        documentType: 'checkpoint',
        ttl: 86400,  // 24 hours
        extendOnAccess: false,
        reason: 'Processing retry window'
      },
      {
        documentType: 'azureAiResults',
        ttl: 259200,  // 72 hours
        extendOnAccess: true,
        reason: 'Reprocessing capability'
      },
      {
        documentType: 'ocrData',
        ttl: 259200,  // 72 hours
        extendOnAccess: true,
        reason: 'Reprocessing capability'
      },
      {
        documentType: 'extractionResult',
        ttl: 7776000,  // 90 days
        extendOnAccess: false,
        reason: 'Audit trail and debugging'
      },
      {
        documentType: 'reviewRequest',
        ttl: 2592000,  // 30 days
        extendOnAccess: false,
        reason: 'Review history'
      },
      {
        documentType: 'invoiceMetadata',
        ttl: null,  // Never expire
        extendOnAccess: false,
        reason: 'Legal compliance - permanent record'
      }
    ];
    
    for (const strategy of strategies) {
      this.strategies.set(strategy.documentType, strategy);
    }
  }

  /**
   * Configure TTL on a container
   */
  async configureContainerTtl(config: TtlConfig): Promise<void> {
    try {
      const container = this.database.container(config.containerName);
      
      // Read current container definition
      const { resource: currentDef } = await container.read();
      
      if (!currentDef) {
        throw new Error(`Container ${config.containerName} not found`);
      }
      
      // Update default TTL
      const newDef = {
        ...currentDef,
        defaultTtl: config.defaultTtl
      };
      
      await container.replace(newDef);
      
      this.context.log(`✅ TTL configured for ${config.containerName}: ${config.defaultTtl ?? 'no expiration'} seconds`);
      this.context.log(`   Description: ${config.description}`);
      
    } catch (error) {
      this.context.error(`❌ Failed to configure TTL for ${config.containerName}: ${error.message}`);
      throw error;
    }
  }

  /**
   * Create document with appropriate TTL
   */
  createDocument<T extends TtlDocument>(
    documentType: string,
    data: Omit<T, 'ttl'>,
    ttlOverride?: number | null
  ): T {
    const strategy = this.strategies.get(documentType);
    
    if (!strategy) {
      this.context.warn(`⚠️ No TTL strategy for ${documentType}, using default`);
    }
    
    const ttl = ttlOverride !== undefined ? ttlOverride : strategy?.ttl;
    
    return {
      ...data,
      ttl
    } as T;
  }

  /**
   * Save document with TTL to Cosmos DB
   */
  async saveDocument<T extends TtlDocument>(
    container: Container,
    documentType: string,
    data: Omit<T, 'ttl'>,
    ttlOverride?: number | null
  ): Promise<T> {
    const document = this.createDocument<T>(documentType, data, ttlOverride);
    
    const { resource } = await container.items.upsert(document);
    
    const ttl = document.ttl;
    this.context.log(`💾 Saved ${documentType} with TTL: ${ttl ? this.formatDuration(ttl) : 'never'}`);
    
    return resource as T;
  }

  /**
   * Extend TTL on document access (if configured)
   */
  async extendTtlOnAccess(
    container: Container,
    documentId: string,
    documentType: string
  ): Promise<void> {
    const strategy = this.strategies.get(documentType);
    
    if (!strategy?.extendOnAccess || !strategy.ttl) {
      return; // No extension configured
    }
    
    try {
      const { resource: doc } = await container.item(documentId, documentId).read();
      
      if (!doc) return;
      
      // Update TTL to refresh expiration
      doc.ttl = strategy.ttl;
      
      await container.items.upsert(doc);
      
      this.context.log(`🔄 Extended TTL for ${documentId} (${documentType})`);
      
    } catch (error) {
      // Non-critical - log but don't fail
      this.context.warn(`⚠️ Failed to extend TTL for ${documentId}: ${error.message}`);
    }
  }

  /**
   * Get TTL statistics for a container
   */
  async getTtlStatistics(containerName: string): Promise<{
    totalDocuments: number;
    withTtl: number;
    withoutTtl: number;
    expiringWithin24h: number;
    expiredButNotDeleted: number;
  }> {
    const container = this.database.container(containerName);
    
    // Query for TTL statistics
    const query = `
      SELECT 
        COUNT(1) as total,
        COUNT(c.ttl) as withTtl,
        COUNT(1) - COUNT(c.ttl) as withoutTtl,
        COUNT(CASE WHEN c.ttl > 0 AND c.ttl <= 86400 THEN 1 END) as expiring24h
      FROM c
    `;
    
    const { resources } = await container.items.query(query).fetchAll();
    const stats = resources[0];
    
    return {
      totalDocuments: stats.total,
      withTtl: stats.withTtl,
      withoutTtl: stats.withoutTtl,
      expiringWithin24h: stats.expiring24h,
      expiredButNotDeleted: 0 // Cosmos DB deletes automatically
    };
  }

  /**
   * Format seconds to human-readable duration
   */
  private formatDuration(seconds: number): string {
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
    return `${Math.floor(seconds / 86400)}d`;
  }
}
```

### 3.3 Updated Checkpoint Service

```typescript
// src/services/CheckpointService.ts (modified)

import { Container } from "@azure/cosmos";
import { InvocationContext } from "@azure/functions";
import { TtlService } from "./ttl/TtlService";

/**
 * Interface for checkpoint documents
 */
export interface CheckpointDocument {
  id: string;
  docId: string;
  organizationId: string;
  stage: string;
  data: any;
  createdAt: string;
  ttl?: number;  // TTL field
}

/**
 * Checkpoint service with TTL support
 */
export class CheckpointService {
  private ttlService: TtlService;
  
  constructor(
    private context: InvocationContext,
    private checkpointContainer: Container,
    ttlService: TtlService
  ) {
    this.ttlService = ttlService;
  }

  /**
   * Save checkpoint with automatic TTL
   */
  async saveCheckpoint(
    docId: string,
    organizationId: string,
    stage: string,
    data: any,
    ttlOverride?: number
  ): Promise<CheckpointDocument> {
    const checkpoint = await this.ttlService.saveDocument<CheckpointDocument>(
      this.checkpointContainer,
      'checkpoint',
      {
        id: `checkpoint:${docId}:${stage}`,
        docId,
        organizationId,
        stage,
        data,
        createdAt: new Date().toISOString()
      },
      ttlOverride
    );
    
    this.context.log(`💾 Checkpoint saved: ${docId}/${stage}`);
    
    return checkpoint;
  }

  /**
   * Get checkpoint and optionally extend TTL
   */
  async getCheckpoint(
    docId: string,
    stage: string,
    extendTtl: boolean = false
  ): Promise<CheckpointDocument | null> {
    const id = `checkpoint:${docId}:${stage}`;
    
    try {
      const { resource } = await this.checkpointContainer.item(id, id).read();
      
      if (!resource) {
        return null;
      }
      
      // Extend TTL if requested and configured
      if (extendTtl) {
        await this.ttlService.extendTtlOnAccess(
          this.checkpointContainer,
          id,
          'checkpoint'
        );
      }
      
      this.context.log(`📂 Checkpoint loaded: ${docId}/${stage}`);
      
      return resource as CheckpointDocument;
      
    } catch (error) {
      this.context.warn(`⚠️ Failed to load checkpoint ${id}: ${error.message}`);
      return null;
    }
  }

  /**
   * Delete checkpoint manually (if needed)
   */
  async deleteCheckpoint(docId: string, stage: string): Promise<void> {
    const id = `checkpoint:${docId}:${stage}`;
    
    try {
      await this.checkpointContainer.item(id, id).delete();
      this.context.log(`🗑️ Checkpoint deleted: ${docId}/${stage}`);
    } catch (error) {
      // Already deleted or doesn't exist - ok to ignore
      this.context.log(`ℹ️ Checkpoint already deleted or not found: ${id}`);
    }
  }
}
```

### 3.4 Container Setup Script

```typescript
// scripts/setupTtl.ts

import { CosmosClient } from "@azure/cosmos";
import { TtlService } from "../src/services/ttl/TtlService";

/**
 * Script to configure TTL on all containers
 * Run once during deployment
 */
async function setupTtl(): Promise<void> {
  const client = new CosmosClient({
    endpoint: process.env.COSMOS_ENDPOINT!,
    key: process.env.COSMOS_KEY!
  });
  
  const database = client.database(process.env.COSMOS_DATABASE || "flowbit");
  
  // Mock context for logging
  const context = {
    log: console.log,
    error: console.error,
    warn: console.warn
  } as any;
  
  const ttlService = new TtlService(context, database);
  
  // Configure TTL for each container
  const containerConfigs = [
    {
      containerName: "Checkpoints",
      defaultTtl: 86400,  // 24 hours
      description: "Processing checkpoints - 24h retry window"
    },
    {
      containerName: "AzureAiResults",
      defaultTtl: 259200,  // 72 hours
      description: "Azure AI OCR results - 72h reprocessing window"
    },
    {
      containerName: "ExtractionResults",
      defaultTtl: 7776000,  // 90 days
      description: "Final extraction results - 90d audit retention"
    },
    {
      containerName: "ReviewRequests",
      defaultTtl: 2592000,  // 30 days
      description: "Human review history - 30d retention"
    },
    {
      containerName: "InvoiceMetadata",
      defaultTtl: null,  // Never expire
      description: "Permanent invoice metadata - no expiration"
    }
  ];
  
  console.log("🔧 Configuring TTL on Cosmos DB containers...\n");
  
  for (const config of containerConfigs) {
    try {
      await ttlService.configureContainerTtl(config);
    } catch (error) {
      console.error(`❌ Failed to configure ${config.containerName}: ${error.message}`);
    }
  }
  
  console.log("\n✅ TTL configuration complete");
}

// Run if called directly
if (require.main === module) {
  setupTtl().catch(console.error);
}

export { setupTtl };
```

---

## 4. Benefits

### 4.1 Operational Benefits

| Benefit | Description | Impact |
|---------|-------------|--------|
| **No Cleanup Jobs** | Cosmos DB handles deletion automatically | Zero maintenance |
| **Cost Reduction** | Old data auto-deleted | 20-30% storage savings |
| **Compliance** | Automatic data retention | GDPR/privacy ready |
| **Performance** | Smaller datasets query faster | Improved latency |
| **Reliability** | No batch deletion scripts | No accidental data loss |

### 4.2 Financial Impact

```
Year 2 Projection (without TTL):
- Storage: 77 GB
- Monthly cost: $15.36

Year 2 Projection (with TTL):
- Storage: 2 GB (active + 90-day retention)
- Monthly cost: $0.40

Annual Savings: $179.52
```

---

## 5. Implementation Plan

### Day 1: Infrastructure
- [ ] Create `TtlService` class
- [ ] Update `CheckpointService` to use TTL
- [ ] Create container setup script
- [ ] Test TTL configuration in dev environment

### Day 2: Integration & Deployment
- [ ] Run setup script on staging
- [ ] Verify documents expire correctly
- [ ] Monitor deletion behavior
- [ ] Deploy to production
- [ ] Document TTL policies

---

## 6. Monitoring

```typescript
// TTL monitoring metrics

interface TtlMetrics {
  // Container-level
  'cosmos.ttl.documents_by_container': number;
  'cosmos.ttl.expiring_24h': number;
  'cosmos.ttl.expiring_7d': number;
  
  // Cost metrics
  'cosmos.storage.saved_by_ttl_gb': number;
  'cosmos.cost.saved_monthly': number;
}
```

---

**End of Specification**
