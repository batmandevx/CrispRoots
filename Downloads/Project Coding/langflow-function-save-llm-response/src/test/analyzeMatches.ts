import * as fs from "fs";
import * as path from "path";

const matchResultsPath = path.join(process.cwd(), "debug", "field-matcher-results.json");
const matchData = JSON.parse(fs.readFileSync(matchResultsPath, "utf-8"));

console.log("\n=== FIELD MATCHING ANALYSIS ===\n");

// Group by section
const sections: Map<string, any[]> = new Map();

Object.entries(matchData.matchedFields).forEach(([fieldPath, field]: [string, any]) => {
  const section = fieldPath.split(".")[0];
  if (!sections.has(section)) {
    sections.set(section, []);
  }
  sections.get(section)!.push({ path: fieldPath, ...field });
});

// Print by section
sections.forEach((fields, section) => {
  const matched = fields.filter(f => f.matched).length;
  const total = fields.length;
  const percentage = ((matched / total) * 100).toFixed(1);

  console.log(`\n📁 ${section.toUpperCase()} - ${matched}/${total} matched (${percentage}%)`);
  console.log("─".repeat(80));

  fields.forEach(field => {
    const status = field.matched ? "✓" : "✗";
    const conf = field.confidence ? `${(field.confidence * 100).toFixed(1)}%` : "N/A";
    const azure = field.azureFieldName || "-";
    const value = field.value ?
      (Array.isArray(field.value) ? `[${field.value.length} items]` :
       typeof field.value === 'string' && field.value.length > 30 ?
       field.value.substring(0, 30) + "..." : field.value)
      : "-";

    console.log(`${status} ${field.path.padEnd(40)} ${conf.padStart(6)} ${azure.padEnd(20)} ${value}`);
  });
});

// Overall statistics
const summary = matchData.summary;
console.log("\n" + "=".repeat(80));
console.log("OVERALL STATISTICS");
console.log("=".repeat(80));
console.log(`Total Template Fields:     ${summary.totalTemplateFields}`);
console.log(`Matched Fields:            ${summary.matchedCount}`);
console.log(`Unmatched Template Fields: ${summary.unmatchedTemplateCount}`);
console.log(`Unmatched Azure Fields:    ${summary.unmatchedAzureCount}`);
console.log(`Match Rate:                ${((summary.matchedCount / summary.totalTemplateFields) * 100).toFixed(1)}%`);

// Show unmatched Azure fields that have values
console.log("\n" + "=".repeat(80));
console.log("UNMATCHED AZURE FIELDS (available but not in template)");
console.log("=".repeat(80));

const azureDataPath = path.join(process.cwd(), "debug", "document-intelligence-2025-10-12T18-05-44-580Z.json");
const azureData = JSON.parse(fs.readFileSync(azureDataPath, "utf-8"));
const azureFields = azureData.result.contents[0].fields;

matchData.unmatchedAzureFields.forEach((fieldName: string) => {
  const fieldData = azureFields[fieldName];
  if (!fieldData) return;

  const conf = fieldData.confidence ? `${(fieldData.confidence * 100).toFixed(1)}%` : "N/A";
  const hasValue = fieldData.valueString || fieldData.valueNumber || fieldData.valueDate || fieldData.valueArray;
  const value = hasValue ?
    (fieldData.valueString || fieldData.valueNumber || fieldData.valueDate || "[array]") :
    "NO VALUE";

  console.log(`• ${fieldName.padEnd(30)} ${conf.padStart(6)} ${value}`);
});

console.log("\n");
