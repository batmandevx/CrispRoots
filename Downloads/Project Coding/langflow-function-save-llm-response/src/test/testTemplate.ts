/**
 * Test Template Exists and Structure
 *
 * Verifies that template cmgf076nz0061udik12k6wigl exists and has expected structure
 */

import { InvocationContext } from "@azure/functions";
import { ConfigurationService } from "../processors/pdf/extraction/ConfigurationService";
import { TemplateParser } from "../processors/pdf/extraction/TemplateParser";
import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";
dotenv.config();

// Mock InvocationContext for testing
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

async function testTemplate() {
  console.log("🧪 Testing Template Structure");
  console.log("=".repeat(50));
  console.log("");

  const context = new MockInvocationContext() as InvocationContext;

  // Load environment variables
  const apiKey = process.env.FLOWBIT_API_KEY;
  const templateId = "cmgf076nz0061udik12k6wigl";

  if (!apiKey) {
    console.error("❌ Missing FLOWBIT_API_KEY environment variable");
    process.exit(1);
  }

  try {
    // Fetch template
    console.log("📄 Fetching Template Data...");
    console.log(`   Template ID: ${templateId}`);
    console.log("");

    const configService = new ConfigurationService(apiKey, context);
    const templateData = await configService.getTemplateData(templateId);

    console.log("✅ Template fetched successfully!");
    console.log("");

    // Parse template
    console.log("📋 Parsing Template Structure...");
    const templateParser = new TemplateParser(context);
    const parsedTemplate = templateParser.parseTemplate(templateData);

    console.log("✅ Template parsed successfully!");
    console.log("");

    // Display summary
    console.log("=".repeat(50));
    console.log("📊 Template Summary:");
    console.log("=".repeat(50));
    console.log(`   Total fields: ${parsedTemplate.allFields.length}`);
    console.log(`   Required fields: ${parsedTemplate.requiredFields.length}`);
    console.log(`   Extractable fields (leaf nodes): ${parsedTemplate.extractableFields.length}`);
    console.log("");

    // Display sections
    console.log("📁 Sections:");
    parsedTemplate.sections.forEach((fields, section) => {
      console.log(`   ${section}: ${fields.length} fields`);
    });
    console.log("");

    // Show sample fields
    console.log("📋 Sample Fields (first 10):");
    parsedTemplate.allFields.slice(0, 10).forEach((field, index) => {
      const required = field.required ? "✓" : "✗";
      console.log(`   ${index + 1}. ${field.path} [${field.type}] Required: ${required}`);
    });
    console.log("");

    // Show required fields
    console.log("⚠️  Required Fields:");
    parsedTemplate.requiredFields.forEach((field, index) => {
      console.log(`   ${index + 1}. ${field.path} [${field.type}]`);
    });
    console.log("");

    // Check for expected invoice fields
    console.log("🔍 Checking for Expected Invoice Fields...");
    const expectedFields = [
      "invoice.invoiceNumber",
      "invoice.invoiceDate",
      "invoice.dueDate",
      "vendor.name",
      "vendor.vatId",
      "customer.name",
      "lineItems.items",
      "summary.totalAmount",
      "summary.vatAmount",
    ];

    let foundCount = 0;
    expectedFields.forEach((expectedPath) => {
      const found = parsedTemplate.allFields.some(f => f.path === expectedPath);
      const status = found ? "✅" : "❌";
      console.log(`   ${status} ${expectedPath}`);
      if (found) foundCount++;
    });
    console.log("");

    // Save to file for inspection
    const debugDir = path.join(process.cwd(), "debug");
    if (!fs.existsSync(debugDir)) {
      fs.mkdirSync(debugDir, { recursive: true });
    }

    const outputPath = path.join(debugDir, `template-${templateId}.json`);
    fs.writeFileSync(
      outputPath,
      JSON.stringify({
        templateId,
        rawTemplate: templateData,
        parsed: {
          totalFields: parsedTemplate.allFields.length,
          requiredFields: parsedTemplate.requiredFields.length,
          extractableFields: parsedTemplate.extractableFields.length,
          sections: Object.fromEntries(parsedTemplate.sections),
          allFieldsPaths: parsedTemplate.allFields.map(f => ({
            path: f.path,
            type: f.type,
            required: f.required || false,
            displayName: f.displayName,
          })),
        },
      }, null, 2),
      "utf-8"
    );

    console.log(`💾 Full template details saved to: ${outputPath}`);
    console.log("");

    // Final verdict
    console.log("=".repeat(50));
    if (foundCount === expectedFields.length) {
      console.log("✅ SUCCESS! Template has all expected invoice fields!");
    } else if (foundCount > 0) {
      console.log(`⚠️  PARTIAL: Template has ${foundCount}/${expectedFields.length} expected fields`);
      console.log("   Review the saved JSON file for complete field list");
    } else {
      console.log("❌ WARNING: Template structure is different than expected");
      console.log("   Review the saved JSON file to see actual structure");
    }
    console.log("=".repeat(50));

  } catch (error: any) {
    console.error("");
    console.error("=".repeat(50));
    console.error("❌ Test Failed");
    console.error("=".repeat(50));
    console.error(`Error: ${error.message}`);
    console.error("");
    if (error.stack) {
      console.error("Stack trace:");
      console.error(error.stack);
    }
    process.exit(1);
  }
}

// Run the test
testTemplate();
