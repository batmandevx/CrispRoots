import * as fs from "fs";
import * as path from "path";

const matchResultsPath = path.join(process.cwd(), "debug", "field-matcher-results.json");
const matchData = JSON.parse(fs.readFileSync(matchResultsPath, "utf-8"));

const azureDataPath = path.join(process.cwd(), "debug", "document-intelligence-2025-10-12T18-05-44-580Z.json");
const azureData = JSON.parse(fs.readFileSync(azureDataPath, "utf-8"));
const azureFields = azureData.result.contents[0].fields;

console.log("\n" + "=".repeat(100));
console.log("COMPLETE FIELD-BY-FIELD MATCHING REPORT");
console.log("=".repeat(100));

let index = 1;

Object.entries(matchData.matchedFields).forEach(([fieldPath, field]: [string, any]) => {
  console.log(`\n${index}. ${fieldPath}`);
  console.log("   " + "─".repeat(95));

  console.log(`   Template Field Type: ${field.fieldType}`);
  console.log(`   Match Status:        ${field.matched ? "✅ MATCHED" : "❌ NOT MATCHED"}`);

  if (field.matched) {
    console.log(`   Azure Field Name:    ${field.azureFieldName}`);
    console.log(`   Confidence:          ${(field.confidence * 100).toFixed(1)}%`);

    // Format value display
    let valueDisplay = "";
    if (Array.isArray(field.value)) {
      valueDisplay = `Array with ${field.value.length} items:`;
      field.value.forEach((item: any, idx: number) => {
        const itemValue = item.valueString || item.valueNumber || item.valueDate || "N/A";
        const itemConf = item.confidence ? `(${(item.confidence * 100).toFixed(1)}%)` : "";
        valueDisplay += `\n                         [${idx + 1}] ${itemValue} ${itemConf}`;
      });
    } else if (typeof field.value === 'string' && field.value.length > 60) {
      valueDisplay = field.value.substring(0, 60) + "...";
    } else {
      valueDisplay = field.value;
    }

    console.log(`   Extracted Value:     ${valueDisplay}`);
  } else {
    // Check if field exists in Azure but didn't match
    if (field.azureFieldName) {
      console.log(`   Reason:              Field exists but didn't meet criteria`);
    } else {
      // Check all Azure fields for potential matches
      let foundInAzure = false;
      const fieldName = fieldPath.split(".").pop()?.toLowerCase().replace(/[_-]/g, "") || "";

      for (const [azureName, azureField] of Object.entries(azureFields)) {
        const azureNameNorm = azureName.toLowerCase().replace(/[_-]/g, "");
        if (azureNameNorm === fieldName || azureNameNorm.includes(fieldName) || fieldName.includes(azureNameNorm)) {
          foundInAzure = true;
          const azureFieldData = azureField as any;
          const conf = azureFieldData.confidence ? `${(azureFieldData.confidence * 100).toFixed(1)}%` : "N/A";
          const hasValue = azureFieldData.valueString || azureFieldData.valueNumber || azureFieldData.valueDate || azureFieldData.valueArray;

          console.log(`   Found in Azure:      ${azureName}`);
          console.log(`   Azure Confidence:    ${conf}`);

          if (hasValue) {
            const value = azureFieldData.valueString || azureFieldData.valueNumber || azureFieldData.valueDate || "[array]";
            console.log(`   Azure Value:         ${value}`);

            if (azureFieldData.confidence && azureFieldData.confidence < 0.5) {
              console.log(`   Reason:              ⚠️  Confidence below 50% threshold`);
            } else {
              console.log(`   Reason:              ⚠️  Match criteria not met`);
            }
          } else {
            console.log(`   Azure Value:         ❌ NO VALUE (field detected but not extracted)`);
            console.log(`   Reason:              No value available despite high confidence`);
          }
          break;
        }
      }

      if (!foundInAzure) {
        console.log(`   Reason:              Field not found in Azure AI output`);
      }
    }
  }

  index++;
});

console.log("\n" + "=".repeat(100));
console.log("SUMMARY");
console.log("=".repeat(100));
console.log(`Total Fields:          ${matchData.summary.totalTemplateFields}`);
console.log(`✅ Matched:            ${matchData.summary.matchedCount} (${((matchData.summary.matchedCount / matchData.summary.totalTemplateFields) * 100).toFixed(1)}%)`);
console.log(`❌ Not Matched:        ${matchData.summary.unmatchedTemplateCount} (${((matchData.summary.unmatchedTemplateCount / matchData.summary.totalTemplateFields) * 100).toFixed(1)}%)`);

// Breakdown of unmatched reasons
let belowThreshold = 0;
let noValue = 0;
let notFound = 0;

Object.entries(matchData.matchedFields).forEach(([fieldPath, field]: [string, any]) => {
  if (!field.matched) {
    const fieldName = fieldPath.split(".").pop()?.toLowerCase().replace(/[_-]/g, "") || "";
    let found = false;

    for (const [azureName, azureField] of Object.entries(azureFields)) {
      const azureNameNorm = azureName.toLowerCase().replace(/[_-]/g, "");
      if (azureNameNorm === fieldName || azureNameNorm.includes(fieldName) || fieldName.includes(azureNameNorm)) {
        found = true;
        const azureFieldData = azureField as any;
        const hasValue = azureFieldData.valueString || azureFieldData.valueNumber || azureFieldData.valueDate || azureFieldData.valueArray;

        if (!hasValue) {
          noValue++;
        } else if (azureFieldData.confidence && azureFieldData.confidence < 0.5) {
          belowThreshold++;
        }
        break;
      }
    }

    if (!found) {
      notFound++;
    }
  }
});

console.log("\n" + "─".repeat(100));
console.log("Unmatched Field Breakdown:");
console.log(`   • Below confidence threshold: ${belowThreshold}`);
console.log(`   • Field detected, no value:   ${noValue}`);
console.log(`   • Not found in Azure:         ${notFound}`);
console.log("=".repeat(100) + "\n");
