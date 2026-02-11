import { InvocationContext } from "@azure/functions";
import { BlobMetadata } from "../../services/BlobHandler";
import { ConfigurationService, OrganizationConfig, TemplateData } from "./extraction/ConfigurationService";
import { DecryptionService } from "./security/DecryptionService";
import { DocumentIntelligenceService } from "./extraction/DocumentIntelligenceService";
import { TemplateParser } from "./extraction/TemplateParser";
import { FieldMatcher, FieldMatchResult } from "./extraction/FieldMatcher";
import { PdfDataProcessor } from "./PdfDataProcessor";
import { EnhancedDataFormatter } from "./formatting/EnhancedDataFormatter";
import { EnhancedBusinessRulesValidator } from "./validation/EnhancedBusinessRulesValidator";
import { PromptDataExtractor } from "./formatting/PromptDataExtractor";
import { DataMerger } from "./formatting/DataMerger";
import { Parser, ParserMode } from "./formatting/Parser";
import { ErrorFieldAdder } from "./formatting/ErrorFieldAdder";
import { DataCombiner } from "./formatting/DataCombiner";
import { LlmService } from "../../services/LlmService";
import { LlmPromptBuilder } from "../../services/LlmPromptBuilder";
import * as fs from "fs";
import * as path from "path";
import { FlowbitApiService } from "../../services/FlowbitApiService";
import { OcrExtractor } from "../../services/extraction/OcrExtractor";

export interface PdfPipelineInput {
  sasUrl: string;
  metadata: BlobMetadata;
  blobName: string;
  contentLength: number;
}

export interface PdfPipelineResult {
  success: boolean;
  data?: any;
  error?: string;
}

export class PdfPipeline {
  private context: InvocationContext;
  private apiKey: string;

  constructor(context: InvocationContext) {
    this.context = context;
    this.apiKey = process.env.FLOWBIT_API_KEY || "";

    if (!this.apiKey) {
      throw new Error("FLOWBIT_API_KEY environment variable is required");
    }
  }

  async execute(input: PdfPipelineInput): Promise<PdfPipelineResult> {
    try {
      this.context.log("🔄 Starting PDF Pipeline...");
      this.context.log("=" + "=".repeat(49));

      // Step 1: Fetch configurations
      const configService = new ConfigurationService(this.apiKey, this.context);

      const [orgConfig, templateData] = await Promise.all([
        configService.getOrganizationConfig(input.metadata.organizationId),
        configService.getTemplateData(input.metadata.templateId)
      ]);

      this.context.log(`📋 Organization: ${input.metadata.organizationId}`);
      this.context.log(`📄 Template: ${input.metadata.templateId}`);
      this.context.log(`🔑 OCR Endpoint: ${orgConfig.ocrEndpoint}`);

      // Step 2: Decrypt API keys if they are encrypted
      const decryptionService = new DecryptionService(this.context);

      let ocrApiKey = orgConfig.ocrApiKey;
      let llmApiKey = process.env.VERCEL_AI_SDK_API_KEY || orgConfig.llmApiKey;

      // Check if keys are encrypted (contain colons indicating iv:encrypted:authTag format)
      if (ocrApiKey && ocrApiKey.includes(':')) {
        ocrApiKey = decryptionService.decryptOcrApiKey(ocrApiKey);
      }

      if (llmApiKey && llmApiKey.includes(':')) {
        llmApiKey = decryptionService.decryptLlmApiKey(llmApiKey);
      }

      // Step 3: Document Intelligence Extraction
      const documentIntelligenceService = new DocumentIntelligenceService(
        orgConfig.ocrEndpoint,
        ocrApiKey,
        this.context
      );

      const analysisResult = await documentIntelligenceService.analyzeDocument(input.sasUrl);

      if (!analysisResult.success) {
        throw new Error(analysisResult.error || "Document analysis failed");
      }

      this.context.log("📊 Document analysis data extracted successfully");

      // Step 3b: Extract OCR data in compact format
      this.context.log("\n📄 Step 3b: OCR Data Extraction...");
      const ocrExtractor = new OcrExtractor(this.context, {
        defaultWidth: 8.2639,
        defaultHeight: 11.6944,
        defaultPage: 1,
      });
      const ocrResult = ocrExtractor.extract(analysisResult.data);
      this.context.log(`✅ OCR extracted: ${ocrResult.pageCount} pages, ${ocrResult.wordCount} words`);

      // Step 4: Parse template and match fields (KVP Extraction)
      this.context.log("\n🔍 Step 4: Field Matching (KVP Extraction)...");
      const templateParser = new TemplateParser(this.context);
      const parsedTemplate = templateParser.parseTemplate(templateData);
      this.context.log(`📋 Template parsed: ${parsedTemplate.allFields.length} fields, ${parsedTemplate.requiredFields.length} required`);

      const fieldMatcher = new FieldMatcher(this.context, parsedTemplate);
      const matchResult = await fieldMatcher.matchFields(analysisResult.data);
      this.context.log(`✅ Field matching completed: ${matchResult.matchedFields.size} fields matched`);

      // Step 5: Process data (Calculations - line items, VAT, totals)
      this.context.log("\n💰 Step 5: Calculations (Line items, VAT, Totals)...");
      const pdfDataProcessor = new PdfDataProcessor(this.context);
      const processedData = await pdfDataProcessor.process(matchResult);
      this.context.log(`✅ Calculations completed: ${processedData.lineItems.length} line items, ${processedData.vatRatesUsed.length} VAT rates`);

      // Step 6: Enhanced validation (included in PdfDataProcessor, but run separately for clarity)
      this.context.log("\n✔️ Step 6: Enhanced Validation (Business Rules)...");
      // Extract document type for credit note support (380=invoice, 381=credit note)
      const documentType = processedData.formattedData?.summary?.documentType ||
        this.extractDocumentType(matchResult) ||
        "380";
      const validator = new EnhancedBusinessRulesValidator(this.context, false);
      const enhancedValidation = validator.validate(processedData, matchResult, undefined, documentType);
      const complianceRate = enhancedValidation.summary.complianceRate;
      this.context.log(`✅ Enhanced validation: ${complianceRate}% compliance (${enhancedValidation.summary.passed}/${enhancedValidation.summary.totalRulesChecked} rules)`);

      // Step 7: Enhanced formatting with template UUIDs and rounding
      this.context.log("\n📝 Step 7: Enhanced Formatting with Rounding...");
      const enhancedFormatter = new EnhancedDataFormatter(this.context, parsedTemplate.allFields);
      const enhancedFormattedData = enhancedFormatter.format(
        matchResult,
        processedData
      );
      this.context.log(`✅ Enhanced formatting completed with ${enhancedFormattedData.combinedFields ? Object.keys(enhancedFormattedData.combinedFields).length : 0} combined fields`);

      // Step 8: Prepare data for LLM prompt
      this.context.log("\n🔄 Step 8: Prepare LLM Prompt Data...");

      // 8a. Extract and organize all data
      const promptExtractor = new PromptDataExtractor(
        this.context,
        `${input.metadata.organizationId}_${input.metadata.templateId}_${Date.now()}`,
        true,  // includeRawText
        false  // simplifyOutput
      );
      const organizedData = promptExtractor.extractAndOrganize(
        analysisResult.data,
        {
          llmData: enhancedFormattedData.llmData,
          combinedFields: enhancedFormattedData.combinedFields,
          validationResults: enhancedValidation,
          roundingResults: processedData.roundingResults,
        }
      );
      this.context.log(`✅ Data organized: ${organizedData.sessionInfo.fieldsPreserved.length} fields preserved`);

      // 8b. Merge OCR + processed data
      const dataMerger = new DataMerger(this.context);
      const mergedData = dataMerger.mergePreserving(
        ocrResult.ocrData,  // Use extracted OCR data instead of raw Azure output
        organizedData
      );
      this.context.log(`✅ Data merged: ${Object.keys(mergedData).length} sections`);

      // 8d. Build dynamic prompts using LlmPromptBuilder
      const promptBuilder = new LlmPromptBuilder(this.context);
      const mdAny: any = mergedData;
      const odAny: any = organizedData;
      const llmSection = mdAny?.llmData || odAny?.llmData || enhancedFormattedData?.llmData || {};

      // Extract markdown content from Azure OCR
      const markdownContent = analysisResult.data?.result?.contents?.[0]?.markdown || "";
      this.context.log(`📄 Markdown content extracted: ${markdownContent.length} characters`);

      const { 
        systemPrompt, 
        userPrompt, 
        metadata: promptMetadata 
      } = await promptBuilder.buildPrompts(
        templateData,
        llmSection,
        markdownContent,
        enhancedValidation,  // Pass BR validation results
        {
          enableOptimization: true,
          documentId: input.metadata.docId,
          documentType: llmSection?.summary?.documentType || 'invoice',
        }
      );

      this.context.log(`✅ System prompt generated: ${systemPrompt.length} characters`);
      this.context.log(`✅ User prompt generated: ${userPrompt.length} characters`);
      
      // Log token optimization results if applied
      if (promptMetadata.tokensSaved > 0) {
        this.context.log(`💰 Token optimization saved ${promptMetadata.tokensSaved} tokens (${(promptMetadata.tokensSaved / promptMetadata.originalTokens * 100).toFixed(1)}%), cost savings: $${promptMetadata.costSavings.toFixed(4)}`);
        this.context.log(`🎯 Strategies applied: ${promptMetadata.strategiesApplied.join(', ')}`);
      }

      try {
        const debugDir = path.join(process.cwd(), "debug");
        if (!fs.existsSync(debugDir)) fs.mkdirSync(debugDir, { recursive: true });
        const promptsPath = path.join(debugDir, "llm-prompts.json");
        fs.writeFileSync(
          promptsPath,
          JSON.stringify({
            timestamp: new Date().toISOString(),
            systemPrompt,
            userPrompt: JSON.parse(userPrompt),
          }, null, 2),
          "utf-8"
        );
        this.context.log(`💾 LLM prompts saved to ${promptsPath}`);
      } catch (e) {
        this.context.warn(`Failed to save LLM prompt: ${e}`);
      }

      // Step 9: Call LLM for error correction
      this.context.log("\n🤖 Step 9: LLM Error Correction...");
      const llmService = new LlmService(this.context, {
        endpoint: orgConfig.llmEndpoint,
        apiKey: llmApiKey,
        model: process.env.LLM_MODEL || orgConfig.llmModel || "llama-3.3-70b-versatile",
        temperature: 1,
        maxTokens: 1024,
        topP: 1,
        stream: true,
      });
      const llmResponse = await llmService.callLlm(systemPrompt, userPrompt, true); // Enable function calling

      this.context.log("Pre AI LLM call completed");

      if (!llmResponse.success) {
        this.context.warn(`⚠️ LLM call failed: ${llmResponse.error}. Proceeding without corrections.`);
      } else {
        this.context.log(`✅ LLM corrections received: ${Object.keys(llmResponse.corrections).length} fields`);
        if (llmResponse.toolCalls && llmResponse.toolCalls.length > 0) {
          this.context.log(`🔧 Tool calls executed: ${llmResponse.toolCalls.length}`);
        }

        // Explicitly handle parse failures - distinguish from "no corrections needed"
        if (llmResponse.parseStatus === "failed") {
          this.context.error(`❌ LLM response parsing FAILED: ${llmResponse.parseError}`);
          this.context.warn(`⚠️ This is NOT "no corrections needed" - LLM returned unparseable data.`);
        } else if (llmResponse.parseStatus === "empty") {
          this.context.log(`✓ LLM found no corrections needed (parseStatus: empty)`);
        } else {
          this.context.log(`✅ LLM corrections parsed successfully (parseStatus: success)`);
        }

        this.context.log("LLM Corrections Content:", JSON.stringify(llmResponse.corrections, null, 2));
      }

      // Step 10: Add error field placeholders to llmData
      this.context.log("\n📝 Step 10: Add Error Field Placeholders...");
      const errorFieldAdder = new ErrorFieldAdder(this.context, true, null);
      const dataWithErrors = errorFieldAdder.addErrorFieldsLlmOnly(mergedData);
      this.context.log(`✅ Error field placeholders added`);

      // Step 11: Combine data with LLM corrections
      this.context.log("\n🔗 Step 11: Combine Data with LLM Corrections...");
      const docId = input.metadata.docId;
      const validationPassed = enhancedValidation.summary.failed === 0;
      const dataCombiner = new DataCombiner(this.context, docId, false, templateData, llmResponse.llmStatus);
      const combinedResult = dataCombiner.combineData(llmResponse.corrections, dataWithErrors, validationPassed);
      this.context.log(
        `✅ Data combined: ${combinedResult.correctionsApplied} corrections applied, ` +
        `${Object.keys(combinedResult.unappliedCorrections).length} unapplied`
      );

      // Step 11.5: Auto-Approval Rule Evaluation
      this.context.log("\n🔐 Step 11.5: Auto-Approval Rule Evaluation...");
      let autoApprovalResult = null;

      // Get complete Flowbit API endpoint from blob metadata
      // The aiResponseBaseUrl already contains the full URL including /api/encrypt/ai_response
      // Example: http://localhost:3000/api/encrypt/ai_response
      // Validate aiResponseBaseUrl - skip if malformed (missing protocol or containing localhost without proper format)
      const metadataUrl = input.metadata.aiResponseBaseUrl;
      const isValidUrl = metadataUrl && metadataUrl.startsWith('http') && !metadataUrl.includes('localhost:3000api');

      try {
        const { AutoApprovalOrchestrator, normalizeForApproval } = await import('../../services/approval');

        // Get API base URL for approval endpoints
        const approvalApiBaseUrl =
          (isValidUrl && metadataUrl ? new URL(metadataUrl).origin : null) ||
          process.env.SERVER_BASE_URL ||
          "https://flowbit-idp-p3xv.vercel.app";

        const orchestrator = new AutoApprovalOrchestrator(this.context, {
          baseUrl: approvalApiBaseUrl,
          apiKey: this.apiKey,
          debug: false,
        });

        // Get llmData and normalize it (flatten nested value structures)
        const rawLlmData = combinedResult.schemaData?.llmData || enhancedFormattedData?.llmData || {};
        const normalizedLlmData = normalizeForApproval(rawLlmData as Record<string, unknown>);

        // Prepare context for rule evaluation - use extractedData format
        const approvalContext = {
          documentId: docId,
          organizationId: input.metadata.organizationId,
          templateId: input.metadata.templateId,
          extractedData: {
            llmData: normalizedLlmData,
            validationResults: enhancedValidation,
            processedData: processedData,
          },
        };

        autoApprovalResult = await orchestrator.process(approvalContext);

        if (autoApprovalResult.triggered) {
          this.context.log(`✅ Auto-approval triggered: Rule "${autoApprovalResult.ruleName}" (${autoApprovalResult.ruleId})`);
          this.context.log(`   - Approval Request ID: ${autoApprovalResult.approvalRequestId || 'N/A'}`);
          this.context.log(`   - Departments: ${autoApprovalResult.departmentIds?.join(' → ') || 'Auto'}`);
          this.context.log(`   - Type: ${autoApprovalResult.approvalType}`);
          this.context.log(`   - Total Approvals: ${autoApprovalResult.totalApprovals}`);
        } else {
          if (autoApprovalResult.error) {
            this.context.warn(`⚠️ Auto-approval check failed: ${autoApprovalResult.error}`);
          } else {
            this.context.log(`ℹ️ No approval rules matched - manual approval may be required`);
          }
        }
      } catch (approvalError) {
        const approvalErr = approvalError as Error;
        this.context.warn(`⚠️ Auto-approval step failed (non-blocking): ${approvalErr.message}`);
        // Non-blocking - continue with pipeline even if approval fails
      }

      // Step 12: Send to Flowbit API
      this.context.log("\n📤 Step 12: Send to Flowbit API...");

      const flowbitEndpoint =
        (isValidUrl ? metadataUrl : null) ||
        (process.env.SERVER_BASE_URL ? `${process.env.SERVER_BASE_URL}/api/encrypt/ai_response` : null) ||
        "https://flowbit-idp-p3xv.vercel.app/api/encrypt/ai_response";

      this.context.log(`Using Flowbit endpoint: ${flowbitEndpoint}`);

      const flowbitService = new FlowbitApiService(this.context, this.apiKey, flowbitEndpoint);
      const sendResult = await flowbitService.sendToFlowbit(combinedResult.schemaData);

      if (!sendResult.success) {
        // Throw to trigger Azure retry - checkpoint ensures AI results aren't lost
        throw new Error(`FLOWBIT_SEND_FAILED: ${sendResult.error}`);
      }

      this.context.log(`✅ Data successfully sent to Flowbit`);

      this.context.log("\n" + "=".repeat(50));
      this.context.log("🎉 PDF Pipeline completed successfully!");
      this.context.log(`📊 Final Summary:`);
      this.context.log(`   - Fields matched: ${matchResult.matchedFields.size}`);
      this.context.log(`   - Line items: ${processedData.lineItems.length}`);
      this.context.log(`   - Compliance: ${complianceRate}%`);
      this.context.log(`   - LLM corrections: ${Object.keys(llmResponse.corrections).length}`);
      this.context.log(`   - Corrections applied: ${combinedResult.correctionsApplied}`);
      this.context.log(`   - Flowbit send: ✅ SUCCESS`);

      return {
        success: true,
        data: {
          orgConfig: {
            ...orgConfig,
            ocrApiKey, // decrypted
            llmApiKey  // decrypted
          },
          templateData,
          metadata: input.metadata,
          analysisResult: analysisResult.data,
          matchResult,
          processedData,
          enhancedValidation,
          enhancedFormattedData,
          organizedData,
          mergedData,
          llmResponse,
          combinedResult,
          flowbitSendResult: sendResult,
        }
      };

    } catch (error) {
      const err = error as Error;
      this.context.error(`❌ PDF Pipeline failed: ${err.message}`);
      return {
        success: false,
        error: err.message
      };
    }
  }

  /**
   * Helper: Decrypt API key if encrypted
   */
  private async decryptApiKey(apiKey: string): Promise<string> {
    if (!apiKey) return apiKey;

    // Check if key is encrypted (contains colons indicating iv:encrypted:authTag format)
    if (apiKey.includes(':')) {
      const decryptionService = new DecryptionService(this.context);
      return decryptionService.decryptOcrApiKey(apiKey);
    }

    return apiKey;
  }

  /**
   * Execute ONLY Azure AI step (expensive, run once)
   * Stage 1 of checkpoint-based retry architecture
   */
  async executeAzureAi(input: PdfPipelineInput): Promise<any> {
    this.context.log("\n🔧 Fetching configuration...");
    const configService = new ConfigurationService(this.apiKey, this.context);
    const [orgConfig, templateData] = await Promise.all([
      configService.getOrganizationConfig(input.metadata.organizationId),
      configService.getTemplateData(input.metadata.templateId)
    ]);

    this.context.log(`📋 Organization: ${input.metadata.organizationId}`);
    this.context.log(`📄 Template: ${input.metadata.templateId}`);
    this.context.log(`🔑 OCR Endpoint: ${orgConfig.ocrEndpoint}`);

    // Decrypt API keys
    const ocrApiKey = await this.decryptApiKey(orgConfig.ocrApiKey);

    this.context.log("\n📄 Step: Azure Document Intelligence...");
    const docIntelligence = new DocumentIntelligenceService(
      orgConfig.ocrEndpoint,
      ocrApiKey,
      this.context
    );

    const analysisResult = await docIntelligence.analyzeDocument(input.sasUrl);

    if (!analysisResult.success) {
      throw new Error(analysisResult.error || "Document analysis failed");
    }

    this.context.log("📊 Document analysis data extracted successfully");
    return analysisResult.data;
  }

  /**
   * Extract OCR data from Azure AI results
   * Stage 2 of checkpoint-based retry architecture
   */
  async extractOcrData(azureAiResults: any): Promise<any> {
    this.context.log("\n📄 Extracting OCR data...");
    const ocrExtractor = new OcrExtractor(this.context, {
      defaultWidth: 8.2639,
      defaultHeight: 11.6944,
      defaultPage: 1,
    });
    const ocrResult = ocrExtractor.extract(azureAiResults);
    this.context.log(`✅ OCR extracted: ${ocrResult.pageCount} pages, ${ocrResult.wordCount} words`);
    return ocrResult.ocrData;
  }

  /**
   * Execute post-AI processing (uses cached/fresh AI results)
   * Stage 3 of checkpoint-based retry architecture
   */
  async executePostAi(input: {
    sasUrl: string;
    metadata: BlobMetadata;
    blobName: string;
    contentLength: number;
    azureAiResults: any;
    ocrData: any;
  }): Promise<PdfPipelineResult> {
    try {
      this.context.log("🔄 Continuing PDF Pipeline (Post-AI)...");

      // Re-fetch configurations (cheap operation)
      const configService = new ConfigurationService(this.apiKey, this.context);
      const [orgConfig, templateData] = await Promise.all([
        configService.getOrganizationConfig(input.metadata.organizationId),
        configService.getTemplateData(input.metadata.templateId)
      ]);

      // Decrypt LLM API key
      const decryptionService = new DecryptionService(this.context);
      let llmApiKey = process.env.VERCEL_AI_SDK_API_KEY || orgConfig.llmApiKey;
      if (llmApiKey && llmApiKey.includes(':')) {
        llmApiKey = decryptionService.decryptLlmApiKey(llmApiKey);
      }

      // Step 4: Parse template and match fields (KVP Extraction)
      this.context.log("\n🔍 Step 4: Field Matching (KVP Extraction)...");
      const templateParser = new TemplateParser(this.context);
      const parsedTemplate = templateParser.parseTemplate(templateData);
      this.context.log(`📋 Template parsed: ${parsedTemplate.allFields.length} fields, ${parsedTemplate.requiredFields.length} required`);

      const fieldMatcher = new FieldMatcher(this.context, parsedTemplate);
      const matchResult = await fieldMatcher.matchFields(input.azureAiResults);
      this.context.log(`✅ Field matching completed: ${matchResult.matchedFields.size} fields matched`);

      // Step 5: Process data (Calculations - line items, VAT, totals)
      this.context.log("\n💰 Step 5: Calculations (Line items, VAT, Totals)...");
      const pdfDataProcessor = new PdfDataProcessor(this.context);
      const processedData = await pdfDataProcessor.process(matchResult);
      this.context.log(`✅ Calculations completed: ${processedData.lineItems.length} line items, ${processedData.vatRatesUsed.length} VAT rates`);

      // Step 6: Enhanced validation (included in PdfDataProcessor, but run separately for clarity)
      this.context.log("\n✔️ Step 6: Enhanced Validation (Business Rules)...");
      // Extract document type for credit note support (380=invoice, 381=credit note)
      const documentType = processedData.formattedData?.summary?.documentType ||
        this.extractDocumentType(matchResult) ||
        "380";
      const validator = new EnhancedBusinessRulesValidator(this.context, false);
      const enhancedValidation = validator.validate(processedData, matchResult, undefined, documentType);
      const complianceRate = enhancedValidation.summary.complianceRate;
      this.context.log(`✅ Enhanced validation: ${complianceRate}% compliance (${enhancedValidation.summary.passed}/${enhancedValidation.summary.totalRulesChecked} rules)`);

      // Step 7: Enhanced formatting with template UUIDs and rounding
      this.context.log("\n📝 Step 7: Enhanced Formatting with Rounding...");
      const enhancedFormatter = new EnhancedDataFormatter(this.context, parsedTemplate.allFields);
      const enhancedFormattedData = enhancedFormatter.format(
        matchResult,
        processedData
      );
      this.context.log(`✅ Enhanced formatting completed with ${enhancedFormattedData.combinedFields ? Object.keys(enhancedFormattedData.combinedFields).length : 0} combined fields`);

      // Step 8: Prepare data for LLM prompt
      this.context.log("\n🔄 Step 8: Prepare LLM Prompt Data...");

      // 8a. Extract and organize all data
      const promptExtractor = new PromptDataExtractor(
        this.context,
        `${input.metadata.organizationId}_${input.metadata.templateId}_${Date.now()}`,
        true,  // includeRawText
        false  // simplifyOutput
      );
      const organizedData = promptExtractor.extractAndOrganize(
        input.azureAiResults,
        {
          llmData: enhancedFormattedData.llmData,
          combinedFields: enhancedFormattedData.combinedFields,
          validationResults: enhancedValidation,
          roundingResults: processedData.roundingResults,
        }
      );
      this.context.log(`✅ Data organized: ${organizedData.sessionInfo.fieldsPreserved.length} fields preserved`);

      // 8b. Merge OCR + processed data
      const dataMerger = new DataMerger(this.context);
      const mergedData = dataMerger.mergePreserving(
        input.ocrData,  // Use extracted OCR data
        organizedData
      );
      this.context.log(`✅ Data merged: ${Object.keys(mergedData).length} sections`);

      // 8d. Build dynamic prompts using LlmPromptBuilder
      const promptBuilder = new LlmPromptBuilder(this.context);
      const mdAny: any = mergedData;
      const odAny: any = organizedData;
      const llmSection = mdAny?.llmData || odAny?.llmData || enhancedFormattedData?.llmData || {};

      // Extract markdown content from Azure OCR
      const markdownContent = input.azureAiResults.result?.contents?.[0]?.markdown || "";
      this.context.log(`📄 Markdown content extracted: ${markdownContent.length} characters`);

      const { 
        systemPrompt, 
        userPrompt, 
        metadata: promptMetadata 
      } = await promptBuilder.buildPrompts(
        templateData,
        llmSection,
        markdownContent,
        enhancedValidation,  // Pass BR validation results
        {
          enableOptimization: true,
          documentId: input.metadata.docId,
          documentType: llmSection?.summary?.documentType || 'invoice',
        }
      );

      this.context.log(`✅ System prompt generated: ${systemPrompt.length} characters`);
      this.context.log(`✅ User prompt generated: ${userPrompt.length} characters`);
      
      // Log token optimization results if applied
      if (promptMetadata.tokensSaved > 0) {
        this.context.log(`💰 Token optimization saved ${promptMetadata.tokensSaved} tokens (${(promptMetadata.tokensSaved / promptMetadata.originalTokens * 100).toFixed(1)}%), cost savings: $${promptMetadata.costSavings.toFixed(4)}`);
        this.context.log(`🎯 Strategies applied: ${promptMetadata.strategiesApplied.join(', ')}`);
      }

      try {
        const debugDir = path.join(process.cwd(), "debug");
        if (!fs.existsSync(debugDir)) fs.mkdirSync(debugDir, { recursive: true });
        const promptsPath = path.join(debugDir, "llm-prompts.json");
        fs.writeFileSync(
          promptsPath,
          JSON.stringify({
            timestamp: new Date().toISOString(),
            systemPrompt,
            userPrompt: JSON.parse(userPrompt),
          }, null, 2),
          "utf-8"
        );
        this.context.log(`💾 LLM prompts saved to ${promptsPath}`);
      } catch (e) {
        this.context.warn(`Failed to save LLM prompt: ${e}`);
      }

      // Step 9: Call LLM for error correction
      this.context.log("\n🤖 Step 9: LLM Error Correction...");
      const llmService = new LlmService(this.context, {
        endpoint: orgConfig.llmEndpoint,
        apiKey: llmApiKey,
        model: process.env.LLM_MODEL || orgConfig.llmModel || "llama-3.3-70b-versatile",
        temperature: 1,
        maxTokens: 1024,
        topP: 1,
        stream: true,
      });
      const llmResponse = await llmService.callLlm(systemPrompt, userPrompt, true); // Enable function calling

      if (!llmResponse.success) {
        this.context.warn(`⚠️ LLM call failed: ${llmResponse.error}. Proceeding without corrections.`);
      } else {
        this.context.log(`✅ LLM corrections received: ${Object.keys(llmResponse.corrections).length} fields`);
        if (llmResponse.toolCalls && llmResponse.toolCalls.length > 0) {
          this.context.log(`🔧 Tool calls executed: ${llmResponse.toolCalls.length}`);
        }

        // Explicitly handle parse failures - distinguish from "no corrections needed"
        if (llmResponse.parseStatus === "failed") {
          this.context.error(`❌ LLM response parsing FAILED: ${llmResponse.parseError}`);
          this.context.warn(`⚠️ This is NOT "no corrections needed" - LLM returned unparseable data.`);
        } else if (llmResponse.parseStatus === "empty") {
          this.context.log(`✓ LLM found no corrections needed (parseStatus: empty)`);
        } else {
          this.context.log(`✅ LLM corrections parsed successfully (parseStatus: success)`);
        }

        this.context.log("LLM Corrections Content:", JSON.stringify(llmResponse.corrections, null, 2));
      }

      // Step 10: Add error field placeholders to llmData
      this.context.log("\n📝 Step 10: Add Error Field Placeholders...");
      const errorFieldAdder = new ErrorFieldAdder(this.context, true, null);
      const dataWithErrors = errorFieldAdder.addErrorFieldsLlmOnly(mergedData);
      this.context.log(`✅ Error field placeholders added`);

      // Step 11: Combine data with LLM corrections
      this.context.log("\n🔗 Step 11: Combine Data with LLM Corrections...");
      const docId = input.metadata.docId;
      const validationPassed = enhancedValidation.summary.failed === 0;
      const dataCombiner = new DataCombiner(this.context, docId, false, templateData, llmResponse.llmStatus);
      const combinedResult = dataCombiner.combineData(llmResponse.corrections, dataWithErrors, validationPassed);
      this.context.log(
        `✅ Data combined: ${combinedResult.correctionsApplied} corrections applied, ` +
        `${Object.keys(combinedResult.unappliedCorrections).length} unapplied`
      );

      // Step 12: Send to Flowbit API
      this.context.log("\n📤 Step 12: Send to Flowbit API...");

      // Get complete Flowbit API endpoint from blob metadata
      const metadataUrl = input.metadata.aiResponseBaseUrl;
      const isValidUrl = metadataUrl && metadataUrl.startsWith('http') && !metadataUrl.includes('localhost:3000api');

      const flowbitEndpoint =
        (isValidUrl ? metadataUrl : null) ||
        (process.env.SERVER_BASE_URL ? `${process.env.SERVER_BASE_URL}/api/encrypt/ai_response` : null) ||
        "https://flowbit-idp-p3xv.vercel.app/api/encrypt/ai_response";

      this.context.log(`Using Flowbit endpoint: ${flowbitEndpoint}`);

      const flowbitService = new FlowbitApiService(this.context, this.apiKey, flowbitEndpoint);
      const sendResult = await flowbitService.sendToFlowbit(combinedResult.schemaData);

      if (!sendResult.success) {
        // Throw to trigger Azure retry - checkpoint ensures AI results aren't lost
        throw new Error(`FLOWBIT_SEND_FAILED: ${sendResult.error}`);
      }

      this.context.log(`✅ Data successfully sent to Flowbit`);

      this.context.log("\n" + "=".repeat(50));
      this.context.log("🎉 PDF Pipeline completed successfully!");
      this.context.log(`📊 Final Summary:`);
      this.context.log(`   - Fields matched: ${matchResult.matchedFields.size}`);
      this.context.log(`   - Line items: ${processedData.lineItems.length}`);
      this.context.log(`   - Compliance: ${complianceRate}%`);
      this.context.log(`   - LLM corrections: ${Object.keys(llmResponse.corrections).length}`);
      this.context.log(`   - Corrections applied: ${combinedResult.correctionsApplied}`);
      this.context.log(`   - Flowbit send: ✅ SUCCESS`);

      return {
        success: true,
        data: {
          orgConfig: {
            ...orgConfig,
            llmApiKey  // decrypted
          },
          templateData,
          metadata: input.metadata,
          analysisResult: input.azureAiResults,
          matchResult,
          processedData,
          enhancedValidation,
          enhancedFormattedData,
          organizedData,
          mergedData,
          llmResponse,
          combinedResult,
          flowbitSendResult: sendResult,
        }
      };

    } catch (error) {
      const err = error as Error;
      this.context.error(`❌ PDF Pipeline (Post-AI) failed: ${err.message}`);
      return {
        success: false,
        error: err.message
      };
    }
  }

  /**
   * Extract document type from matched fields
   * Returns "380" for invoice, "381" for credit note, or null if not found
   */
  private extractDocumentType(matchResult: FieldMatchResult): string | null {
    // Try various field paths for document type
    const possiblePaths = [
      "summary.documentType",
      "documentType",
      "invoice.documentType",
      "InvoiceType",
    ];

    for (const path of possiblePaths) {
      const field = matchResult.matchedFields.get(path);
      if (field && field.matched && field.value) {
        const value = String(field.value).trim();
        // Return if it's a valid document type code
        if (value === "380" || value === "381") {
          return value;
        }
        // Handle text values
        if (value.toLowerCase().includes("credit") || value.toLowerCase().includes("gutschrift")) {
          return "381";
        }
      }
    }

    return null;
  }

}
