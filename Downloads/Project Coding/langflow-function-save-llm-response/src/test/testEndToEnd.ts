/**
 * End-to-End Pipeline Test
 * Tests the complete pipeline from Azure OCR JSON to Flowbit API
 *
 * USAGE:
 * npm run test:e2e
 *
 * REQUIRED INPUT FILES:
 * 1. debug/document-intelligence-2025-10-12T18-05-44-580Z.json - Azure OCR output
 * 2. Environment variables or use test data below
 *
 * WHAT THIS TESTS:
 * - Steps 1-3: Config fetch + decryption + OCR (skipped, using local JSON)
 * - Step 4: Field matching (KVP extraction)
 * - Step 5: Calculations (line items, VAT, totals, rounding)
 * - Step 6: Business rules validation
 * - Step 7: Enhanced formatting with UUIDs
 * - Step 8: Prompt preparation
 * - Step 9: LLM error correction (optional, requires API key)
 * - Step 10: Error field placeholders
 * - Step 11: Data combiner
 * - Step 12: Send to Flowbit (optional, set SEND_TO_FLOWBIT=true)
 */

import { InvocationContext } from "@azure/functions";
import * as dotenv from "dotenv";
import { TemplateParser } from "../processors/pdf/extraction/TemplateParser";
import { FieldMatcher } from "../processors/pdf/extraction/FieldMatcher";
import { PdfDataProcessor } from "../processors/pdf/PdfDataProcessor";
import { EnhancedBusinessRulesValidator } from "../processors/pdf/validation/EnhancedBusinessRulesValidator";
import { EnhancedDataFormatter } from "../processors/pdf/formatting/EnhancedDataFormatter";
import { PromptDataExtractor } from "../processors/pdf/formatting/PromptDataExtractor";
import { DataMerger } from "../processors/pdf/formatting/DataMerger";
import { Parser, ParserMode } from "../processors/pdf/formatting/Parser";
import { ErrorFieldAdder } from "../processors/pdf/formatting/ErrorFieldAdder";
import { DataCombiner } from "../processors/pdf/formatting/DataCombiner";
import { LlmService } from "../services/LlmService";
import { FlowbitApiService } from "../services/FlowbitApiService";
import { OcrExtractor } from "../services/extraction/OcrExtractor";
import { ConfigurationService } from "../processors/pdf/extraction/ConfigurationService";
import { LlmPromptBuilder } from "../services/LlmPromptBuilder";
import * as fs from "fs";
import * as path from "path";

// Mock InvocationContext
class MockInvocationContext implements Partial<InvocationContext> {
  log(...args: any[]): void {
    console.log(...args);
  }

  error(...args: any[]): void {
    console.error(...args);
  }

  warn(...args: any[]): void {
    console.warn(...args);
  }
}

// Load .env for local runs so GROQ_API_KEY and other settings are available
dotenv.config();


async function runEndToEndTest() {
  console.log("🚀 END-TO-END PIPELINE TEST");
  console.log("=".repeat(50));
  console.log("");

  const context = new MockInvocationContext() as InvocationContext;

  // Test configuration
  const config = {
    // Azure OCR JSON file (already downloaded)
    azureOcrJsonPath: "debug/document-intelligence-2025-10-12T18-05-44-580Z.json",

    // Template - fetch from API
    fetchTemplateFromApi: true,  // Set to false to use local cache

    // LLM configuration (set to enable LLM testing)
    enableLlm: true,  // Set to true to test LLM correction
    llmEndpoint: "https://api.groq.com",
    llmModel: "llama-3.3-70b-versatile",  // Recommended Groq model
    llmApiKey: process.env.GROQ_API_KEY || "",  // Set your API key

    // Flowbit API (set to enable final send)
    sendToFlowbit: false,  // Set to true to send to Flowbit
    flowbitApiKey: process.env.FLOWBIT_API_KEY || "8Zy1WgHe2K9bNX7VuP3dMco4LRqv5T0lCAJQi6ErsYfFtnxSDhwUmOGIBjzka38y",

    // Document metadata
    docId: "test_doc_" + Date.now(),
    organizationId: "cmeiu8m6q000ioeb459o69620",
    templateId: "cmek7a7o40001jo04o2punn5l",
  };

  try {
    // Load Azure OCR JSON
    console.log("📂 Step 0: Loading test data...");
    const azureOcrPath = path.join(process.cwd(), config.azureOcrJsonPath);
    const azureOcrData = JSON.parse(fs.readFileSync(azureOcrPath, "utf-8"));
    console.log(`✅ Azure OCR data loaded: ${azureOcrPath}`);

    // Load or fetch template
    let templateData: any;
    if (config.fetchTemplateFromApi) {
      console.log("🌐 Fetching latest template from API...");
      const configService = new ConfigurationService(config.flowbitApiKey, context);
      templateData = await configService.getTemplateData(config.templateId);
      console.log(`✅ Template fetched from API: ${config.templateId}`);

      // Save to local cache for future reference
      const debugDir = path.join(process.cwd(), "debug");
      if (!fs.existsSync(debugDir)) fs.mkdirSync(debugDir, { recursive: true });
      const templatePath = path.join(debugDir, "template-response.json");
      fs.writeFileSync(templatePath, JSON.stringify(templateData, null, 2), "utf-8");
      console.log(`💾 Template cached to: ${templatePath}`);
    } else {
      console.log("📂 Loading template from local cache...");
      const templatePath = path.join(process.cwd(), "debug/template-response.json");
      templateData = JSON.parse(fs.readFileSync(templatePath, "utf-8"));
      console.log(`✅ Template loaded from cache: ${templatePath}`);
    }
    console.log("");

    // Step 3b: Extract OCR data
    console.log("📄 Step 3b: OCR Data Extraction...");
    const ocrExtractor = new OcrExtractor(context, {
      defaultWidth: 8.2639,
      defaultHeight: 11.6944,
      defaultPage: 1,
    });
    const ocrResult = ocrExtractor.extract(azureOcrData);
    console.log(`✅ OCR extracted: ${ocrResult.pageCount} pages, ${ocrResult.wordCount} words`);
    console.log("");

    // Step 4: Parse template and match fields
    console.log("🔍 Step 4: Field Matching (KVP Extraction)...");
    const templateParser = new TemplateParser(context);
    const parsedTemplate = templateParser.parseTemplate(templateData);
    console.log(`✅ Template parsed: ${parsedTemplate.allFields.length} fields, ${parsedTemplate.requiredFields.length} required`);

    const fieldMatcher = new FieldMatcher(context, parsedTemplate);
    const matchResult = await fieldMatcher.matchFields(azureOcrData);
    console.log(`✅ Field matching completed: ${matchResult.matchedFields.size} fields matched`);
    console.log("");

    // Step 5: Calculations
    console.log("💰 Step 5: Calculations (Line items, VAT, Totals, Rounding)...");
    const pdfDataProcessor = new PdfDataProcessor(context);
    const processedData = await pdfDataProcessor.process(matchResult);
    console.log(`✅ Calculations completed:`);
    console.log(`   - Line items: ${processedData.lineItems.length}`);
    console.log(`   - VAT rates: ${processedData.vatRatesUsed.join(", ")}%`);
    console.log(`   - Grand total: ${processedData.documentTotals.currency} ${processedData.documentTotals.grandTotalAmount.toFixed(2)}`);
    console.log(`   - Totals match: ${processedData.totalsMatch ? "✅" : "⚠️"}`);
    if (processedData.roundingResults) {
      console.log(`   - Rounding: ${processedData.roundingResults.summary.fieldsProcessed} fields adjusted`);
    }
    console.log("");

    // Step 6: Business rules validation
    console.log("✔️ Step 6: Business Rules Validation...");
    const validator = new EnhancedBusinessRulesValidator(context, false);
    const validationResults = validator.validate(processedData, matchResult);
    console.log(`✅ Validation completed:`);
    console.log(`   - Compliance: ${validationResults.summary.complianceRate}%`);
    console.log(`   - Passed: ${validationResults.summary.passed}/${validationResults.summary.totalRulesChecked}`);
    console.log(`   - Failed: ${validationResults.summary.failed}`);
    console.log(`   - Warnings: ${validationResults.summary.warnings}`);
    console.log("");

    // Step 7: Enhanced formatting
    console.log("📝 Step 7: Enhanced Formatting with UUIDs...");
    const enhancedFormatter = new EnhancedDataFormatter(context, parsedTemplate.allFields);
    const enhancedFormattedData = enhancedFormatter.format(matchResult, processedData);
    console.log(`✅ Enhanced formatting completed`);
    console.log(`   - Combined fields: ${Object.keys(enhancedFormattedData.combinedFields || {}).length}`);
    console.log("");

    // Step 8: Prepare LLM prompt
    console.log("🔄 Step 8: Prepare LLM Prompt Data...");

    const promptExtractor = new PromptDataExtractor(
      context,
      `${config.organizationId}_${config.templateId}_${Date.now()}`,
      true,
      false
    );
    const organizedData = promptExtractor.extractAndOrganize(
      azureOcrData,
      {
        llmData: enhancedFormattedData.llmData,
        combinedFields: enhancedFormattedData.combinedFields,
        validationResults: validationResults,
        roundingResults: processedData.roundingResults,
      }
    );
    console.log(`✅ Data organized: ${organizedData.sessionInfo.fieldsPreserved.length} fields`);

    const dataMerger = new DataMerger(context);
    const mergedData = dataMerger.mergePreserving(ocrResult.ocrData, organizedData);
    console.log(`✅ Data merged: ${Object.keys(mergedData).length} sections`);

    // Build dynamic prompts using LlmPromptBuilder
    const promptBuilder = new LlmPromptBuilder(context);
    const llmSection = mergedData?.llmData || organizedData?.llmData || enhancedFormattedData?.llmData || {};

    // Extract markdown content from Azure OCR
    const markdownContent = azureOcrData.result?.contents?.[0]?.markdown || "";
    console.log(`📄 Markdown content extracted: ${markdownContent.length} chars`);

    const { 
      systemPrompt, 
      userPrompt,
      metadata: promptMetadata 
    } = await promptBuilder.buildPrompts(
      templateData,
      llmSection,
      markdownContent,
      validationResults,  // Pass BR validation results
      {
        enableOptimization: true,
        documentId: config.docId,
        documentType: llmSection?.summary?.documentType || 'invoice',
      }
    );

    console.log(`✅ System prompt generated: ${systemPrompt.length} chars`);
    console.log(`✅ User prompt generated: ${userPrompt.length} chars`);
    
    // Log token optimization results
    if (promptMetadata.tokensSaved > 0) {
      console.log(`💰 Token optimization saved ${promptMetadata.tokensSaved} tokens (${(promptMetadata.tokensSaved / promptMetadata.originalTokens * 100).toFixed(1)}%), cost savings: $${promptMetadata.costSavings.toFixed(4)}`);
      console.log(`🎯 Strategies applied: ${promptMetadata.strategiesApplied.join(', ')}`);
    }
    console.log("");

    // Save prompts for debugging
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
      console.log(`💾 LLM prompts saved to ${promptsPath}`);
    } catch (e) {
      console.warn(`Failed to save LLM prompts: ${e}`);
    }

    // Step 9: LLM error correction
    let llmCorrections: Record<string, { value: any; error: string }> = {};

    if (config.enableLlm && config.llmApiKey) {
      console.log("🤖 Step 9: LLM Error Correction...");

      const llmService = new LlmService(context, {
        endpoint: config.llmEndpoint,
        apiKey: config.llmApiKey,
        model: config.llmModel,
        temperature: 0.1,
        maxTokens: 4024,
        topP: 1,
        stream: false,
      });

      const llmResponse = await llmService.callLlm(systemPrompt, userPrompt);

      // Save complete LLM response to file
      try {
        const debugDir = path.join(process.cwd(), "debug");
        if (!fs.existsSync(debugDir)) fs.mkdirSync(debugDir, { recursive: true });

        const llmResponsePath = path.join(debugDir, "llm-response.json");
        fs.writeFileSync(
          llmResponsePath,
          JSON.stringify({
            timestamp: new Date().toISOString(),
            success: llmResponse.success,
            corrections: llmResponse.corrections,
            rawResponse: llmResponse.rawResponse,
            rawResponseObject: llmResponse.rawResponseObject,
            error: llmResponse.error
          }, null, 2),
          "utf-8"
        );
        console.log(`📝 Complete LLM response saved to: ${llmResponsePath}`);
      } catch (e) {
        console.warn(`Could not save LLM response: ${e}`);
      }

      if (llmResponse && llmResponse.success) {
        llmCorrections = llmResponse.corrections;
        console.log(`✅ LLM corrections received: ${Object.keys(llmCorrections).length} corrections`);
        console.log("LLM Corrections Content:", JSON.stringify(llmCorrections, null, 2));
      } else if (llmResponse && llmResponse.error) {
        console.log(`⚠️ LLM call failed: ${llmResponse.error}`);
      } else {
        console.log("⏭️ LLM Error Correction returned no corrections");
      }

      console.log("");
    } else {
      console.log("⏭️ Step 9: LLM Error Correction SKIPPED (enableLlm=false or no API key)");
      console.log("");
    }

    // Step 10: Add error field placeholders
    console.log("📝 Step 10: Add Error Field Placeholders...");
    const errorFieldAdder = new ErrorFieldAdder(context, true, null);
    const dataWithErrors = errorFieldAdder.addErrorFieldsLlmOnly(mergedData);
    console.log(`✅ Error field placeholders added`);
    console.log("");

    // Step 11: Combine data with LLM corrections
    console.log("🔗 Step 11: Combine Data with LLM Corrections...");
    const dataCombiner = new DataCombiner(context, config.docId, false, templateData);
    const combinedResult = dataCombiner.combineData(llmCorrections, dataWithErrors);
    console.log(`✅ Data combined:`);
    console.log(`   - Corrections applied: ${combinedResult.correctionsApplied}`);
    console.log(`   - Fields added: ${combinedResult.fieldsAdded}`);
    console.log(`   - Fields updated: ${combinedResult.fieldsUpdated}`);
    console.log(`   - Unapplied: ${Object.keys(combinedResult.unappliedCorrections).length}`);
    console.log("");

    // Save outputs
    const debugDir = path.join(process.cwd(), "debug");

    // Save enhanced formatted data (enriched structure with IDs, confidence, etc.)
    const enhancedOutputPath = path.join(debugDir, "e2e-enhanced-formatted-data.json");
    fs.writeFileSync(enhancedOutputPath, JSON.stringify(enhancedFormattedData, null, 2), "utf-8");
    console.log(`💾 Enhanced formatted data saved: ${enhancedOutputPath}`);

    // Save final combined output
    const finalOutputPath = path.join(debugDir, "e2e-final-output.json");
    fs.writeFileSync(finalOutputPath, JSON.stringify(combinedResult.schemaData, null, 2), "utf-8");
    console.log(`💾 Final combined output saved: ${finalOutputPath}`);
    console.log("");

    // Step 12: Send to Flowbit API (optional)
    if (config.sendToFlowbit && config.flowbitApiKey) {
      console.log("📤 Step 12: Send to Flowbit API...");
      const flowbitEndpoint = process.env.SERVER_BASE_URL
        ? `${process.env.SERVER_BASE_URL}/api/encrypt/ai_response`
        : "https://flowbit-idp-p3xv.vercel.app/api/encrypt/ai_response";
      const flowbitService = new FlowbitApiService(context, config.flowbitApiKey, flowbitEndpoint);
      const sendResult = await flowbitService.sendToFlowbit(combinedResult.schemaData);

      if (sendResult.success) {
        console.log(`✅ Data successfully sent to Flowbit`);
      } else {
        console.log(`❌ Failed to send to Flowbit: ${sendResult.error}`);
      }
      console.log("");
    } else {
      console.log("⏭️ Step 12: Send to Flowbit SKIPPED (set sendToFlowbit=true to test)");
      console.log("");
    }

    // Final summary
    console.log("=".repeat(50));
    console.log("🎉 END-TO-END TEST COMPLETED SUCCESSFULLY!");
    console.log("=".repeat(50));
    console.log("");
    console.log("📊 Final Summary:");
    console.log(`   ✅ Fields matched: ${matchResult.matchedFields.size}`);
    console.log(`   ✅ Line items: ${processedData.lineItems.length}`);
    console.log(`   ✅ Compliance: ${validationResults.summary.complianceRate}%`);
    console.log(`   ✅ LLM corrections: ${Object.keys(llmCorrections).length}`);
    console.log(`   ✅ Final data: ${finalOutputPath}`);
    console.log("");

  } catch (error: any) {
    console.error("");
    console.error("❌ END-TO-END TEST FAILED");
    console.error("=".repeat(50));
    console.error(`Error: ${error.message}`);
    console.error("");
    console.error("Stack trace:");
    console.error(error.stack);
    process.exit(1);
  }
}


// Run test
runEndToEndTest();
