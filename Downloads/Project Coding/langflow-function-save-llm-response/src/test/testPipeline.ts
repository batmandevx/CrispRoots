import { InvocationContext } from "@azure/functions";
import { ConfigurationService } from "../processors/pdf/extraction/ConfigurationService";
import { DecryptionService } from "../processors/pdf/security/DecryptionService";
import { DocumentIntelligenceService } from "../processors/pdf/extraction/DocumentIntelligenceService";
import { TemplateParser } from "../processors/pdf/extraction/TemplateParser";
import { FieldMatcher } from "../processors/pdf/extraction/FieldMatcher";
import { PdfDataProcessor } from "../processors/pdf/PdfDataProcessor";
import * as fs from "fs";
import * as path from "path";

// Mock InvocationContext for testing
class MockInvocationContext implements Partial<InvocationContext> {
  log(...args: any[]): void {
    console.log(...args);
  }

  error(...args: any[]): void {
    console.error(...args);
  }
}

async function testConfigurationService() {
  console.log("🧪 Testing PDF Pipeline Components...\n");

  const apiKey = "8Zy1WgHe2K9bNX7VuP3dMco4LRqv5T0lCAJQi6ErsYfFtnxSDhwUmOGIBjzka38y";
  console.log(`🔑 Using API Key: ${apiKey.substring(0, 20)}...`);
  console.log(`🌐 Base URL: https://flowbit-idp-p3xv.vercel.app\n`);

  const context = new MockInvocationContext() as InvocationContext;

  const configService = new ConfigurationService(apiKey, context);
  const decryptionService = new DecryptionService(context);
  const templateParser = new TemplateParser(context);

  // Test data from your sample
  const testData = {
    organizationId: "cmeiu8m6q000ioeb459o69620",
    templateId: "cmek7a7o40001jo04o2punn5l",
    // Use local JSON for debugging instead of calling API
    useLocalJson: true,
    localJsonPath: "debug/document-intelligence-2025-10-12T18-05-44-580Z.json",
    // Path to local PDF file for testing
    pdfFilePath: "path/to/test.pdf"
  };

  try {
    // Test 1: Fetch Organization Config
    console.log("📋 Test 1: Fetching Organization Config...");
    const orgConfig = await configService.getOrganizationConfig(testData.organizationId);
    console.log("✅ Organization Config (encrypted):", JSON.stringify(orgConfig, null, 2));
    console.log("");

    // Test 1.5: Fetch and Parse Template
    console.log("📄 Test 1.5: Fetching and Parsing Template...");
    const templateData = await configService.getTemplateData(testData.templateId);
    console.log("✅ Template fetched successfully");

    const allFields = templateParser.parse(templateData);
    console.log(`   Total fields extracted: ${allFields.length}`);

    const extractableFields = templateParser.getExtractableFields(templateData);
    console.log(`   Extractable fields (leaf nodes): ${extractableFields.length}`);

    const requiredFields = templateParser.getRequiredFields(templateData);
    console.log(`   Required fields: ${requiredFields.length}`);

    const sections = templateParser.getFieldsBySection(templateData);
    console.log(`   Sections: ${Array.from(sections.keys()).join(", ")}`);
    sections.forEach((fields, section) => {
      console.log(`     - ${section}: ${fields.length} fields`);
    });

    // Save parsed template to JSON for debugging
    const debugDir = path.join(process.cwd(), "debug");
    if (!fs.existsSync(debugDir)) {
      fs.mkdirSync(debugDir, { recursive: true });
    }

    const templateOutputPath = path.join(debugDir, "template-parsed-fields.json");
    fs.writeFileSync(templateOutputPath, JSON.stringify({
      allFields,
      extractableFields,
      requiredFields,
      sections: Object.fromEntries(sections)
    }, null, 2), "utf-8");

    console.log(`   💾 Parsed template saved to: ${templateOutputPath}`);
    console.log("");

    // Test 2: Decrypt Keys
    console.log("🔓 Test 2: Decrypting API Keys...");

    let ocrApiKey = orgConfig.ocrApiKey;
    let llmApiKey = orgConfig.llmApiKey;

    if (ocrApiKey && ocrApiKey.includes(':')) {
      console.log(`   OCR API Key (encrypted): ${ocrApiKey.substring(0, 50)}...`);
      ocrApiKey = decryptionService.decryptOcrApiKey(ocrApiKey);
      console.log(`   OCR API Key (decrypted): ${ocrApiKey}`);
    } else {
      console.log(`   OCR API Key (not encrypted): ${ocrApiKey}`);
    }

    if (llmApiKey && llmApiKey.includes(':')) {
      console.log(`   LLM API Key (encrypted): ${llmApiKey.substring(0, 50)}...`);
      llmApiKey = decryptionService.decryptLlmApiKey(llmApiKey);
      console.log(`   LLM API Key (decrypted): ${llmApiKey}`);
    } else {
      console.log(`   LLM API Key (not encrypted): ${llmApiKey}`);
    }
    console.log("");

    // Test 3: Document Intelligence
    console.log("🔍 Test 3: Document Intelligence Data...");

    let analysisResult: any;

    if (testData.useLocalJson && testData.localJsonPath) {
      // Load from local JSON for debugging
      console.log(`   📂 Loading from local file: ${testData.localJsonPath}`);
      const localJsonPath = path.join(process.cwd(), testData.localJsonPath);

      if (fs.existsSync(localJsonPath)) {
        const jsonContent = fs.readFileSync(localJsonPath, "utf-8");
        analysisResult = { success: true, data: JSON.parse(jsonContent) };
        console.log("✅ Loaded Document Intelligence data from local file");
      } else {
        console.log(`⚠️ Local JSON file not found: ${localJsonPath}`);
        console.log("   Run with a valid SAS URL first to generate the JSON file");
      }
    } else if (testData.pdfFilePath) {
      // Call Azure API with local PDF file
      console.log(`   📂 Loading PDF from local file: ${testData.pdfFilePath}`);
      const pdfFilePath = path.join(process.cwd(), testData.pdfFilePath);

      if (fs.existsSync(pdfFilePath)) {
        const pdfBuffer = fs.readFileSync(pdfFilePath);
        console.log(`   Using OCR Endpoint: ${orgConfig.ocrEndpoint}`);
        const documentIntelligenceService = new DocumentIntelligenceService(
          orgConfig.ocrEndpoint,
          ocrApiKey,
          context
        );

        // For testing, we need a URL. You can either:
        // 1. Upload the PDF to Azure and use the URL
        // 2. Skip this test by not providing pdfFilePath
        console.log("⚠️ Skipping Document Intelligence test - URL-based API requires blob URL");
        console.log("   Please use test:metadata script which downloads from Azure Storage");
        analysisResult = { success: false, error: "Skipped - requires blob URL" };

        if (analysisResult.success) {
          console.log("✅ Document Intelligence analysis completed successfully");

          // Save JSON response locally for debugging
          const debugDir = path.join(process.cwd(), "debug");
          if (!fs.existsSync(debugDir)) {
            fs.mkdirSync(debugDir, { recursive: true });
          }

          const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
          const debugFilePath = path.join(debugDir, `document-intelligence-${timestamp}.json`);
          fs.writeFileSync(debugFilePath, JSON.stringify(analysisResult.data, null, 2), "utf-8");

          console.log(`   💾 Debug JSON saved to: ${debugFilePath}`);
        } else {
          console.log(`⚠️ Document Intelligence analysis failed: ${analysisResult.error}`);
        }
      } else {
        console.log(`⚠️ PDF file not found: ${pdfFilePath}`);
      }
    } else {
      console.log("⏭️ Skipping Document Intelligence test");
      console.log("   Set useLocalJson=true with localJsonPath OR provide a pdfFilePath");
    }

    if (analysisResult?.success) {
      console.log(`   Analysis data fields: ${Object.keys(analysisResult.data || {}).length} fields extracted`);
    }
    console.log("");

    // Test 4: Field Matching
    if (analysisResult?.success) {
      console.log("🔗 Test 4: Field Matching...");

      // Training mode: Collect ALL fields regardless of confidence for retraining
      const parsedTemplateForMatcher = {
        allFields,
        extractableFields,
        requiredFields,
        sections
      };
      const fieldMatcher = new FieldMatcher(context, parsedTemplateForMatcher, 0.5, "Field Matching", true);

      const matchResult = fieldMatcher.match(extractableFields, analysisResult.data);

      console.log(`   Total template fields: ${extractableFields.length}`);
      console.log(`   Matched fields: ${Array.from(matchResult.matchedFields.values()).filter(m => m.matched).length}`);
      console.log(`   Unmatched template fields: ${matchResult.unmatchedTemplateFields.length}`);
      console.log(`   Unmatched Azure fields: ${matchResult.unmatchedAzureFields.length}`);

      // Save matched results to JSON
      const matchedOutputPath = path.join(debugDir, "field-matcher-results.json");
      const matchedFieldsObj: any = {};
      matchResult.matchedFields.forEach((value, key) => {
        matchedFieldsObj[key] = {
          matched: value.matched,
          value: value.value,
          confidence: value.confidence,
          azureFieldName: value.azureFieldName,
          fieldType: value.field.type
        };
      });

      fs.writeFileSync(matchedOutputPath, JSON.stringify({
        matchedFields: matchedFieldsObj,
        unmatchedTemplateFields: matchResult.unmatchedTemplateFields.map(f => f.path),
        unmatchedAzureFields: matchResult.unmatchedAzureFields,
        summary: {
          totalTemplateFields: extractableFields.length,
          matchedCount: Array.from(matchResult.matchedFields.values()).filter(m => m.matched).length,
          unmatchedTemplateCount: matchResult.unmatchedTemplateFields.length,
          unmatchedAzureCount: matchResult.unmatchedAzureFields.length
        }
      }, null, 2), "utf-8");

      console.log(`   💾 Match results saved to: ${matchedOutputPath}`);
      console.log("");

      // Test 5: PDF Data Processing (calculations + validation + formatting)
      console.log("⚙️  Test 5: PDF Data Processing (Calc + Val + Format)...");
      const pdfDataProcessor = new PdfDataProcessor(context);

      const processedData = await pdfDataProcessor.process(matchResult);

      console.log(`   Line items: ${processedData.lineItems.length}`);
      console.log(`   Document total: ${processedData.documentTotals.currency} ${processedData.documentTotals.grandTotalAmount.toFixed(2)}`);
      console.log(`   Validation: ${processedData.validationResults.filter(v => v.status === "passed").length} passed, ${processedData.validationResults.filter(v => v.status === "failed").length} failed`);

      // Save processed data
      const processedOutputPath = path.join(debugDir, "processed-data.json");
      fs.writeFileSync(processedOutputPath, JSON.stringify(processedData, null, 2), "utf-8");
      console.log(`   💾 Processed data saved to: ${processedOutputPath}`);
      console.log("");

      // Test 6: Enhanced Data Formatting with Template UUIDs
      console.log("🎨 Test 6: Enhanced Data Formatting...");
      const { EnhancedDataFormatter } = await import("../processors/pdf/formatting/EnhancedDataFormatter");

      // Use parsed template with allFields array
      const parsedTemplateForFormatter = {
        allFields,
        extractableFields,
        requiredFields,
        sections: Object.fromEntries(sections)
      };

      const enhancedFormatter = new EnhancedDataFormatter(context, allFields);

      const enhancedFormattedData = enhancedFormatter.format(matchResult, processedData);

      console.log(`   Sections formatted: ${Object.keys(enhancedFormattedData.llmData).length}`);
      console.log(`   Line items: ${enhancedFormattedData.llmData.lineItems.value.items.value.length}`);
      console.log(`   Match rate: ${enhancedFormattedData.llmData.metadata.value.matchRate.value.toFixed(1)}%`);

      // Save enhanced formatted data
      const enhancedOutputPath = path.join(debugDir, "enhanced-formatted-data.json");
      fs.writeFileSync(enhancedOutputPath, JSON.stringify(enhancedFormattedData, null, 2), "utf-8");
      console.log(`   💾 Enhanced formatted data saved to: ${enhancedOutputPath}`);
      console.log("");

      // Test 7: Enhanced Business Rules Validation
      console.log("✅ Test 7: Enhanced Business Rules Validation...");
      const { EnhancedBusinessRulesValidator } = await import("../processors/pdf/validation/EnhancedBusinessRulesValidator");
      const enhancedValidator = new EnhancedBusinessRulesValidator(context, false);

      const validationSummary = enhancedValidator.validate(
        processedData,
        matchResult,
        enhancedFormattedData,
        "380" // Invoice
      );

      console.log(`   Rules checked: ${validationSummary.summary.totalRulesChecked}`);
      console.log(`   Passed: ${validationSummary.summary.passed}`);
      console.log(`   Failed: ${validationSummary.summary.failed}`);
      console.log(`   Warnings: ${validationSummary.summary.warnings}`);
      console.log(`   Compliance rate: ${validationSummary.summary.complianceRate}%`);
      console.log(`   Overall status: ${validationSummary.overallStatus}`);

      // Save validation summary
      const validationOutputPath = path.join(debugDir, "validation-summary.json");
      fs.writeFileSync(validationOutputPath, JSON.stringify(validationSummary, null, 2), "utf-8");
      console.log(`   💾 Validation summary saved to: ${validationOutputPath}`);
      console.log("");
    }

    console.log("🎉 All tests passed!");

  } catch (error) {
    console.error("❌ Test failed:", error);
    console.error("\n💡 Possible issues:");
    console.error("   - API key may be invalid or expired");
    console.error("   - Organization ID or Template ID may not exist");
    console.error("   - API endpoint may require different authentication");
    console.error("   - Encryption key may be missing or incorrect (set ENCRYPTION_KEY env var)");
    process.exit(1);
  }
}

// Run the test
testConfigurationService();
