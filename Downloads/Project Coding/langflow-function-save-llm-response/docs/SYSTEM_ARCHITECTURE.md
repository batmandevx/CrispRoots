# Azure Function FlowBit - System Architecture Documentation

## Table of Contents

1. [Overview](#overview)
2. [System Flow Diagram](#system-flow-diagram)
3. [Trigger & Entry Point](#trigger--entry-point)
4. [Pipeline Architecture](#pipeline-architecture)
5. [API Calls & External Services](#api-calls--external-services)
6. [LLM Function Calling System](#llm-function-calling-system)
7. [Field Matching & Extraction](#field-matching--extraction)
8. [Validation Rules](#validation-rules)
9. [Data Flow Through Pipeline](#data-flow-through-pipeline)
10. [Error Handling & Retry Strategy](#error-handling--retry-strategy)
11. [DATEV Integration](#datev-integration)

---

## Overview

This document provides a comprehensive technical overview of the Azure Function FlowBit system - a German invoice processing pipeline designed for DATEV accounting integration. The system processes **incoming supplier invoices (Eingangsrechnungen)** using OCR, LLM-based correction, and validation to extract structured data compliant with EN 16931 and ZUGFeRD standards.

### Key Technologies

| Component | Technology |
|-----------|------------|
| Runtime | Azure Functions v4, TypeScript, Node.js 20+ |
| OCR | Azure Document Intelligence (Content Understanding API) |
| LLM | Groq SDK, OpenAI-compatible APIs, Azure OpenAI |
| Standards | ZUGFeRD, EN 16931, DATEV SKR03/SKR04 |
| Financial Math | Banker's Rounding (Round Half to Even) |

---

## System Flow Diagram

```
                                    AZURE FUNCTION FLOWBIT - COMPLETE FLOW
                                    ========================================

    +-----------------+     +------------------+     +-------------------+
    |   Blob Storage  | --> |   Event Grid     | --> |  Azure Function   |
    |  (PDF Upload)   |     |   (Trigger)      |     | LLMDocumentTrigger|
    +-----------------+     +------------------+     +-------------------+
                                                              |
                                                              v
    +-------------------------------------------------------------------------+
    |                        STAGE 1: PRE-AI PROCESSING                        |
    |  - Blob metadata validation                                              |
    |  - Blob download with retry (3 attempts)                                 |
    |  - SAS URL generation                                                    |
    |  - Document type detection (PDF only)                                    |
    +-------------------------------------------------------------------------+
                                                              |
                            +--------------------+            |
                            |  Checkpoint Check  | <----------+
                            |  (AI Results Cache)|
                            +--------------------+
                                     |
                   +-----------------+-----------------+
                   |                                   |
            [Cache MISS]                        [Cache HIT]
                   |                                   |
                   v                                   |
    +---------------------------+                     |
    |  STAGE 2: AZURE AI ($$)   |                     |
    |  - Fetch org config       |                     |
    |  - Decrypt API keys       |                     |
    |  - Document Intelligence  |                     |
    |  - Save to checkpoint     |                     |
    +---------------------------+                     |
                   |                                   |
                   +-----------------------------------+
                                     |
                                     v
    +-------------------------------------------------------------------------+
    |                      STAGE 3: POST-AI PROCESSING                         |
    +-------------------------------------------------------------------------+
                                     |
                                     v
    +------------------+    +------------------+    +------------------+
    | Step 4: Field    | -> | Step 5: Calcs    | -> | Step 6: Business |
    | Matching (KVP)   |    | (Line Items, VAT)|    | Rules Validation |
    +------------------+    +------------------+    +------------------+
                                     |
                                     v
    +------------------+    +------------------+    +------------------+
    | Step 7: Enhanced | -> | Step 8: LLM      | -> | Step 9: LLM Call |
    | Formatting       |    | Prompt Building  |    | + Function Calls |
    +------------------+    +------------------+    +------------------+
                                     |
                                     v
    +------------------+    +------------------+    +------------------+
    | Step 10: Error   | -> | Step 11: Combine | -> | Step 12: Send to |
    | Placeholders     |    | LLM Corrections  |    | Flowbit API      |
    +------------------+    +------------------+    +------------------+
                                     |
                                     v
                            +------------------+
                            |  Clean Checkpoint|
                            |      SUCCESS     |
                            +------------------+
```

---

## Trigger & Entry Point

### Event Grid Trigger

**File:** `src/functions/LLMDocumentTrigger.ts`

The system is triggered by Azure Event Grid when a PDF file is uploaded to Azure Blob Storage.

```typescript
// Event Grid subscription triggers this function
app.eventGrid("EventGridTriggerFunction", {
  handler: LLMDocumentTrigger,
});
```

### Input Parameters

| Parameter | Source | Description |
|-----------|--------|-------------|
| `event.data.url` | Event Grid | Full blob URL |
| `containerName` | Parsed from URL | Storage container |
| `blobName` | Parsed from URL | Document filename |

### Blob Metadata Required

The uploaded blob must contain these metadata fields:

| Field | Description | Example |
|-------|-------------|---------|
| `organizationId` | Organization UUID | `org_abc123` |
| `templateId` | Template UUID | `tmpl_xyz789` |
| `docId` | Document UUID | `doc_456def` |
| `aiResponseBaseUrl` | Callback URL | `https://flowbit.app/api/encrypt/ai_response` |

---

## Pipeline Architecture

### Checkpoint-Based Retry Architecture

The system uses a 3-stage architecture to optimize costly AI operations:

```
STAGE 1: Pre-AI Processing (Retry-Safe)
├── Metadata validation
├── Blob download (3 retries)
├── SAS URL generation (3 retries)
└── Document type detection

CHECKPOINT: AI Results Cache Check
├── Cache HIT → Skip Stage 2, use cached results
└── Cache MISS → Execute Stage 2

STAGE 2: Azure AI (Expensive - Run ONCE)
├── Fetch organization config
├── Decrypt API keys (AES-256-GCM)
├── Azure Document Intelligence call
├── Extract OCR data
└── SAVE to checkpoint cache

STAGE 3: Post-AI Processing (Retry-Safe)
├── Field matching
├── Calculations
├── Validation
├── LLM correction
└── Send to Flowbit API
```

### Pipeline Steps (12 Total)

| Step | Class | Description |
|------|-------|-------------|
| 1 | `ConfigurationService` | Fetch org config + template data |
| 2 | `DecryptionService` | Decrypt OCR and LLM API keys |
| 3 | `DocumentIntelligenceService` | Azure AI OCR extraction |
| 3b | `OcrExtractor` | Convert to compact format |
| 4 | `TemplateParser` + `FieldMatcher` | Match OCR fields to template |
| 5 | `PdfDataProcessor` | Line items, VAT, totals calculations |
| 6 | `EnhancedBusinessRulesValidator` | EN 16931 compliance validation |
| 7 | `EnhancedDataFormatter` | Template UUIDs + ZUGFeRD rounding |
| 8 | `LlmPromptBuilder` + `DataMerger` | Build LLM prompts |
| 9 | `LlmService` | LLM call with function calling |
| 10 | `ErrorFieldAdder` | Add error field templates |
| 11 | `DataCombiner` | Merge LLM corrections |
| 12 | `FlowbitApiService` | Send encrypted response |

---

## API Calls & External Services

### 1. Flowbit Configuration API

**Purpose:** Fetch organization settings and template structure

```
GET /api/organizations/{organizationId}
Headers: x-api-key: {FLOWBIT_API_KEY}

Response:
{
  "success": true,
  "data": {
    "ocrEndpoint": "https://xxx.cognitiveservices.azure.com",
    "ocrApiKey": "encrypted_key",
    "llmEndpoint": "https://api.groq.com",
    "llmApiKey": "encrypted_key",
    "llmModel": "llama-3.3-70b-versatile"
  }
}
```

```
GET /api/document-templates/public/{templateId}
Headers: x-api-key: {FLOWBIT_API_KEY}

Response:
{
  "success": true,
  "data": {
    "fields": [...],
    "rules": "...",
    "name": "German Invoice Template"
  }
}
```

### 2. Azure Document Intelligence API

**Purpose:** OCR extraction from PDF

```
POST {ocrEndpoint}/contentunderstanding/analyzers/german_invoices2:analyze
     ?api-version=2025-05-01-preview&stringEncoding=utf16
Headers:
  Ocp-Apim-Subscription-Key: {ocrApiKey}
  Content-Type: application/json

Body: { "url": "https://storage.blob.core.windows.net/...?sv=..." }

Response: 202 Accepted
Headers: Operation-Location: {polling_url}
```

**Polling (until status=succeeded):**
```
GET {operation_location}
Headers: Ocp-Apim-Subscription-Key: {ocrApiKey}

Response:
{
  "status": "succeeded",
  "result": {
    "contents": [{
      "markdown": "# Invoice...",
      "fields": {
        "InvoiceId": { "valueString": "INV-2024-001", "confidence": 0.95 },
        "InvoiceDate": { "valueDate": "2024-01-15", "confidence": 0.98 },
        "Items": { "valueArray": [...] },
        ...
      }
    }]
  }
}
```

### 3. LLM API (Groq/OpenAI/Azure OpenAI)

**Purpose:** Error correction and DATEV field calculation

**Providers Supported:**

| Provider | Detection | SDK/HTTP |
|----------|-----------|----------|
| Groq | `endpoint.includes("groq.com")` | Groq SDK |
| Azure OpenAI | `endpoint.includes("azure.com")` | HTTP (axios) |
| OpenAI-compatible | Default | HTTP (axios) |

**Request (with function calling):**
```json
POST https://api.groq.com/openai/v1/chat/completions
{
  "model": "llama-3.3-70b-versatile",
  "messages": [
    { "role": "system", "content": "..." },
    { "role": "user", "content": "..." }
  ],
  "tools": [...],
  "tool_choice": "auto",
  "temperature": 1,
  "max_completion_tokens": 1024
}
```

**Response with tool calls:**
```json
{
  "choices": [{
    "message": {
      "role": "assistant",
      "tool_calls": [{
        "id": "call_abc123",
        "type": "function",
        "function": {
          "name": "determineBUSchluessel",
          "arguments": "{\"transactionType\":\"DOMESTIC\",\"vatRate\":19}"
        }
      }]
    }
  }]
}
```

### 4. Flowbit Output API

**Purpose:** Send final processed data

```
POST {aiResponseBaseUrl}  // e.g., /api/encrypt/ai_response
Headers:
  x-api-key: {FLOWBIT_API_KEY}
  Content-Type: application/json

Body: {
  "docId": "doc_456def",
  "schemaData": {...},
  "validationResults": {...},
  "llmStatus": "success"
}
```

---

## LLM Function Calling System

### Architecture Overview

```
+---------------+     +------------------+     +----------------+
|   LlmService  | --> | LLM API Request  | --> | LLM Response   |
|               |     | (with tools)     |     | (tool_calls)   |
+---------------+     +------------------+     +----------------+
                                                       |
                                                       v
                                          +------------------+
                                          | Execute Function |
                                          | (LlmFunctions)   |
                                          +------------------+
                                                       |
                                                       v
                                          +------------------+
                                          | Add Tool Result  |
                                          | to Messages      |
                                          +------------------+
                                                       |
                                                       v
                                          +------------------+
                                          | Continue Loop    |
                                          | Until No Calls   |
                                          +------------------+
```

### Multi-Turn Tool Execution

The system supports multi-turn function calling where the LLM can request multiple tool calls in sequence:

```typescript
// Simplified multi-turn loop
while (response.choices[0].message.tool_calls?.length > 0) {
  const toolCalls = response.choices[0].message.tool_calls;

  // Add assistant message with tool calls
  messages.push(response.choices[0].message);

  // Execute each tool call
  for (const toolCall of toolCalls) {
    const result = LlmFunctions.executeFunction(
      toolCall.function.name,
      JSON.parse(toolCall.function.arguments)
    );

    // Add tool result to messages
    messages.push({
      role: "tool",
      tool_call_id: toolCall.id,
      content: JSON.stringify(result)
    });
  }

  // Continue conversation
  response = await apiCall(messages);
}
```

### Available Functions (7 Total)

**File:** `src/services/LlmFunctionSchemas.ts` (schemas) + `src/services/LlmFunctions.ts` (implementations)

#### 1. calculateVatAmount
Calculate VAT amount from net amount and VAT rate.

```typescript
Input: { amount: 100.00, vatRate: 19 }
Output: { vatAmount: 19.00, grossAmount: 119.00, netAmount: 100.00 }
```

#### 2. calculateLineItemTotal
Calculate line item total: quantity x unitPrice.

```typescript
Input: { quantity: 5, unitPrice: 10.50 }
Output: { total: 52.50 }
```

#### 3. calculateDiscountedAmount
Calculate amount after discount.

```typescript
Input: { amount: 100.00, discountPercentage: 3 }
Output: { discountAmount: 3.00, discountedAmount: 97.00, originalAmount: 100.00 }
```

#### 4. determineBUSchluessel
Determine DATEV posting key for incoming invoices.

**LLM-Driven Approach:** LLM analyzes vendor information and determines transaction type.

```typescript
Input: { transactionType: "DOMESTIC", vatRate: 19, documentType: "380" }
Output: { buSchluessel: 9, transactionType: "DOMESTIC", documentType: "380" }
```

**BU-Schluessel Mapping:**

| Transaction Type | VAT Rate | BU-Schluessel | Description |
|------------------|----------|---------------|-------------|
| DOMESTIC | 19% | 9 | Vorsteuer 19% |
| DOMESTIC | 7% | 2 | Vorsteuer 7% |
| DOMESTIC | 0% | 0 | Steuerfrei im Inland |
| EU | any | 20 | Innergemeinschaftlicher Erwerb |
| NON_EU | any | 21 | Import / Drittland |

#### 5. determineSachkonto
Determine DATEV expense GL account.

**LLM-Driven Approach:** LLM analyzes item description and determines category.

```typescript
Input: { category: "OFFICE", vatRate: 19 }
Output: { sachkonto: 4910, category: "OFFICE", vatRate: 19 }
```

**Sachkonto Mapping (SKR03):**

| Category | 19% | 7% | 0% |
|----------|-----|----|----|
| OFFICE | 4910 | 4920 | 4930 |
| GOODS | 3400 | 3425 | 3450 |
| SERVICES | 4400 | 4425 | 4450 |
| FREIGHT | 4200 | 4200 | 4200 |
| IT | 4964 | 4964 | 4964 |
| OTHER | 3400 | 3425 | 3450 |

#### 6. calculateSkontoAmount
Calculate German early payment discount (Skonto).

```typescript
Input: {
  invoiceTotal: 1000.00,
  skontoPercentage: 2,
  invoiceDate: "2024-01-15",
  skontoDays: 14,
  documentType: "380"
}
Output: {
  skontoAmount: 20.00,
  amountAfterSkonto: 980.00,
  originalAmount: 1000.00,
  skontoDeadline: "2024-01-29",
  skontoDays: 14,
  skontoPercentage: 2
}
```

**Note:** Credit notes (documentType='381') return an error - they are not eligible for Skonto.

#### 7. calculateEarlyPaymentDiscount
Template-friendly wrapper for Skonto (uses discount* field names instead of skonto*).

```typescript
Input: {
  invoiceTotal: 1000.00,
  discountPercentage: 2,
  invoiceDate: "2024-01-15",
  discountDays: 14,
  documentType: "380"
}
Output: {
  discountAmount: 20.00,
  discountedTotal: 980.00,
  discountDueDate: "2024-01-29",
  ...
}
```

### LLM Prompt Guidance

**File:** `src/services/LlmPromptBuilder.ts`

The system provides explicit guidance to the LLM in the system prompt:

```markdown
## Function Calling Guidelines

### Skonto / Early Payment Discount
When processing payment terms that mention early payment discounts (Skonto):
1. Extract discountPercentage and discountDays from paymentTerms text
2. Call `calculateEarlyPaymentDiscount()` to compute:
   - discountedTotal (with Banker's rounding for ZUGFeRD compliance)
   - discountDueDate (invoiceDate + discountDays)
3. Do NOT calculate discountedTotal manually - always use the function
4. Credit notes (documentType='381') are NOT eligible for skonto discounts

### BU-Schluessel (DATEV Posting Key)
For each unique VAT rate in the invoice:
1. Determine the transactionType based on vendor location:
   - DOMESTIC: Vendor is in Germany (DE VAT ID, German address)
   - EU: Vendor is in EU country but not Germany
   - NON_EU: Vendor is outside EU (US, CH, UK, CN, etc.)
2. Call `determineBUSchluessel(transactionType, vatRate, documentType)` for each unique VAT rate
3. For multi-VAT invoices: Call function once per unique rate

### Sachkonto (GL Account)
For each line item, categorize:
- OFFICE: Office supplies, stationery, printer consumables
- GOODS: Physical products, merchandise, raw materials
- SERVICES: Consulting, professional services, maintenance
- FREIGHT: Shipping, delivery, transport costs
- IT: Software, licenses, hosting, cloud services
- OTHER: Default fallback
Call `determineSachkonto(category, vatRate)` to get the correct GL account
```

---

## Field Matching & Extraction

### FieldMatcher Architecture

**File:** `src/processors/pdf/extraction/FieldMatcher.ts`

```
+-------------------+     +-------------------+     +------------------+
| Azure AI Output   | --> | Semantic Rules    | --> | Matched Fields   |
| (fields object)   |     | + Direct Matching |     | (Map<path, val>) |
+-------------------+     +-------------------+     +------------------+
```

### Matching Strategies

1. **Semantic Rules** (Priority 1)
   - Predefined mapping of template field names to Azure field names
   - Example: `invoiceid` → `["InvoiceId"]`

2. **Direct Matching** (Priority 2)
   - Case-insensitive field name comparison
   - Similarity score >= 0.85 required

3. **Line Item Handling** (Special)
   - Extracts array values from `Items.valueArray`
   - Maps fields like `Description`, `Quantity`, `UnitPrice`, `TotalPrice`

### Semantic Rules Map

```typescript
const semanticRules = new Map([
  // Invoice fields
  ["invoiceid", ["InvoiceId"]],
  ["invoicedate", ["InvoiceDate"]],
  ["deliverydate", ["DeliveryDate"]],

  // Vendor fields
  ["vendorname", ["VendorName"]],
  ["vendoraddress", ["VendorAddress"]],
  ["vendortaxid", ["VendorTaxId"]],

  // Payment fields
  ["duedate", ["DueDate"]],
  ["paymentterms", ["PaymentTerm", "PaymentTerms"]],

  // Skonto fields
  ["skontopercentage", ["SkontoPercentage", "EarlyPaymentDiscount", "CashDiscountPercent"]],
  ["skontodays", ["SkontoDays", "EarlyPaymentDays", "CashDiscountDays"]],

  // Summary fields
  ["invoicetotal", ["InvoiceTotal", "AmountDue"]],
  ["totaltax", ["TotalTax"]],

  // Line items
  ["description", ["Items.Description"]],
  ["quantity", ["Items.Quantity"]],
  ["unitprice", ["Items.UnitPrice"]],
  ["vatrate", ["Items.TaxRate"]],
]);
```

### Training Mode vs Production Mode

| Mode | Confidence Threshold | Behavior |
|------|---------------------|----------|
| Training (default) | Disabled | Accept ALL fields for retraining |
| Production | 0.5 (50%) | Only accept high-confidence values |

---

## Validation Rules

### Business Rules Validator

**File:** `src/processors/pdf/validation/EnhancedBusinessRulesValidator.ts`

### Rule Categories

| Prefix | Category | Description |
|--------|----------|-------------|
| BR-XX | EN 16931 Business Rules | European invoice standard compliance |
| REQ-XX | Required Field Validation | Mandatory field presence |
| DEC-XX | Decimal Precision | Max 2 decimal places for amounts |
| LINE-XX | Line Item Validation | Per-item consistency checks |
| DATA-XX | Data Consistency | Cross-validation between components |

### Validation Rules Summary

| Rule | Description | Status |
|------|-------------|--------|
| BR-01 | Invoice must have >= 1 line item | FAILED if 0 items |
| BR-02 | Seller != Buyer | FAILED if same entity |
| BR-03 | Zero VAT rate needs exemption reason | WARNING if 0% VAT |
| BR-04 | Due date >= Invoice date | FAILED if before |
| BR-05 | Credit note must reference original | WARNING if missing |
| BR-06 | Valid quantities/prices | FAILED if qty=0 or price<0 |
| BR-07 | Buyer must have name + address | FAILED if missing |
| BR-08 | All items need known VAT rate | FAILED if null vatRate |
| BR-09 | VAT ID format (2-letter prefix) | FAILED if invalid |
| LINE-TOTAL | netAmount = qty x unitPrice | WARNING if mismatch > 0.01 |
| LINE-VATRATE | German VAT rates (0%, 7%, 19%) | WARNING if non-standard |
| REQ-INVOICEID | Invoice ID required | FAILED if missing |
| REQ-INVOICEDATE | Invoice date required | FAILED if missing |
| REQ-VENDORNAME | Vendor name required | FAILED if missing |
| DEC-INVOICETOTAL | Max 2 decimal places | FAILED if > 2 decimals |

### Credit Note Support

Credit notes (documentType='381') have special handling:

- **BR-05:** Must reference original invoice
- **BR-06:** Negative quantities allowed (returns/refunds)
- **Skonto functions:** Return error (credit notes not eligible for discounts)

---

## Data Flow Through Pipeline

### Step-by-Step Data Transformation

```
1. RAW BLOB
   └── PDF binary data with metadata

2. AZURE AI OUTPUT
   └── { result: { contents: [{ markdown, fields }] } }

3. OCR DATA (Compact)
   └── { pageCount, wordCount, ocrData: {...} }

4. MATCHED FIELDS
   └── Map<fieldPath, { field, matched, value, confidence, source }>

5. PROCESSED DATA
   └── {
         lineItems: [{lineNumber, description, quantity, unitPrice, netAmount, vatRate, ...}],
         documentTotals: {grandTotalAmount, taxAmount, ...},
         vatBreakdown: [{vatRate, taxableAmount, vatAmount}],
         vatRatesUsed: [19, 7],
         totalsMatch: boolean
       }

6. VALIDATION RESULTS
   └── {
         timestamp, documentType, overallStatus,
         summary: {totalRulesChecked, passed, failed, warnings, complianceRate},
         rules: [{rule, status, message, field?, value}]
       }

7. FORMATTED DATA (llmData)
   └── {
         invoice: { invoiceId: {value, fieldId, confidence}, ... },
         vendor: { vendorName: {...}, ... },
         summary: { invoiceTotal: {...}, ... },
         lineItems: { items: [{...}] }
       }

8. MERGED DATA
   └── Combined OCR + formatted data for LLM prompt

9. LLM CORRECTIONS
   └── { fieldPath: { value, error } } OR { __fullDataStructure: {...} }

10. FINAL SCHEMA DATA
    └── Combined data with LLM corrections applied
```

---

## Error Handling & Retry Strategy

### Retry Policies

| Operation | Max Attempts | Delay | Strategy |
|-----------|-------------|-------|----------|
| Blob metadata check | 3 | 1000ms | Internal retry |
| Blob download | 3 | 1000ms | Internal retry |
| SAS URL generation | 3 | 500ms | Internal retry |
| Document type detection | 2 | 100ms | Internal retry |
| Azure AI (Stage 2) | 0 | N/A | Function retry via checkpoint |
| LLM API call | 3 | 2000ms | Internal retry |
| Flowbit API send | 3 | 2000ms | Internal retry |

### Checkpoint Service

**File:** `src/services/CheckpointService.ts`

The checkpoint service caches expensive Azure AI results to prevent re-processing on function retries:

```typescript
// Check for cached results
const cached = await checkpointService.getAiResultsCache(docId);

if (cached) {
  // Use cached results (function was retried)
  azureAiResults = cached.azureAiResults;
  ocrData = cached.ocrData;
} else {
  // Execute Azure AI (expensive)
  azureAiResults = await pipeline.executeAzureAi(input);
  ocrData = await pipeline.extractOcrData(azureAiResults);

  // Cache results immediately
  await checkpointService.saveAiResultsCache(docId, azureAiResults, ocrData);
}
```

### Function Call Error Handling

When LLM function calls fail, explicit error responses guide the LLM:

```json
{
  "success": false,
  "error": "Credit notes (documentType=381) are not eligible for skonto",
  "action_required": "DO NOT use this result. Either retry with corrected parameters or set the field value to null and add this error to validation warnings.",
  "failed_function": "calculateSkontoAmount",
  "failed_parameters": { "invoiceTotal": 100, "documentType": "381" }
}
```

---

## DATEV Integration

### Document Types

| Code | Type | Description |
|------|------|-------------|
| 380 | Invoice | Standard invoice (positive amounts) |
| 381 | Credit Note | Gutschrift (negative amounts for refunds) |

### BU-Schluessel (Posting Keys)

For **incoming** invoices (Eingangsrechnungen):

| Scenario | BU-Schluessel | Description |
|----------|---------------|-------------|
| DE → DE, 19% | 9 | Vorsteuer 19% (Input VAT) |
| DE → DE, 7% | 2 | Vorsteuer 7% (Reduced) |
| DE → DE, 0% | 0 | Steuerfrei im Inland |
| EU → DE | 20 | Innergemeinschaftlicher Erwerb |
| Non-EU → DE | 21 | Import / Drittland |

### Sachkonto (GL Accounts)

Expense accounts using SKR03 chart:

| Category | 19% VAT | 7% VAT | 0% VAT | Description |
|----------|---------|--------|--------|-------------|
| OFFICE | 4910 | 4920 | 4930 | Office supplies |
| GOODS | 3400 | 3425 | 3450 | Purchased goods |
| SERVICES | 4400 | 4425 | 4450 | External services |
| FREIGHT | 4200 | 4200 | 4200 | Freight/shipping |
| IT | 4964 | 4964 | 4964 | IT/Software |

### German VAT Rates

| Rate | Name | Examples |
|------|------|----------|
| 19% | Regelsteuersatz | Most goods and services |
| 7% | Ermassigter Steuersatz | Food, books, public transport |
| 0% | Steuerfrei | Medical services, exports |

### Financial Calculations

All monetary calculations use **Banker's Rounding** (Round Half to Even) for ZUGFeRD compliance:

```typescript
// Example: 2.5 rounds to 2, 3.5 rounds to 4
RoundingRulesComponent.round(value, {
  method: RoundingMethod.BANKERS,
  decimalPlaces: 2
});
```

### German Number Format

| Separator | Symbol | Example |
|-----------|--------|---------|
| Decimal | , (comma) | 1.234,56 |
| Thousands | . (period) | 1.234.567,89 |
| Currency | EUR / € | 1.234,56 EUR |

---

## Quick Reference

### Environment Variables

```env
# Required
FLOWBIT_API_KEY=xxx
AzureWebJobsStorage=xxx

# Optional (usually from org config)
SERVER_BASE_URL=https://flowbit-idp-p3xv.vercel.app
GROQ_USE_SDK=true/false
```

### Key File Locations

| File | Purpose |
|------|---------|
| `src/functions/LLMDocumentTrigger.ts` | Event Grid trigger |
| `src/processors/pdf/PdfPipeline.ts` | Main orchestrator |
| `src/services/LlmService.ts` | LLM API integration |
| `src/services/LlmFunctions.ts` | Function implementations |
| `src/services/LlmFunctionSchemas.ts` | OpenAI tool schemas |
| `src/services/LlmPromptBuilder.ts` | Prompt generation |
| `src/processors/pdf/validation/EnhancedBusinessRulesValidator.ts` | Validation rules |
| `src/processors/pdf/extraction/FieldMatcher.ts` | Field matching |

---

*Document generated for Azure Function FlowBit - German Invoice Processing System*
