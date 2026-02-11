import { InvocationContext } from "@azure/functions";

/**
 * Represents a parsed field from the template
 */
export interface TemplateField {
  id: string;
  name: string;
  displayName: string;
  type: string;
  path: string;
  required: boolean;
  sensitive: boolean;
  visible: boolean;
  showInTable: boolean;
  default: any;
  extraction?: {
    sources: Array<{
      id: string;
      type: string;
      params: any;
      fallback: string;
      confidence: number;
    }>;
  };
  validation?: any[];
  children?: TemplateField[];
}

/**
 * Dynamic Template Parser - All Fields
 * Extracts ALL fields from template structure with their extraction sources and metadata
 */
export class TemplateParser {
  constructor(private context: InvocationContext) {}

  /**
   * Parse template JSON and extract all fields recursively
   * @param templateData The template JSON from API
   * @returns Array of all fields with metadata
   */
  parse(templateData: any): TemplateField[] {
    this.context.log("Parsing template structure...");

    if (!templateData || !templateData.template) {
      throw new Error("Invalid template data structure");
    }

    const template = templateData.template;
    const fields = template.fields || [];

    this.context.log(`Template: ${template.name} (${template.version})`);
    this.context.log(`Status: ${template.status}`);

    const allFields = this.extractAllFields(fields);

    this.context.log(`Extracted ${allFields.length} total fields from template`);

    return allFields;
  }

  /**
   * Recursively extract all fields including nested children
   * @param fields Array of field definitions
   * @param parentPath Parent path for nested fields
   * @returns Flattened array of all fields
   */
  private extractAllFields(
    fields: any[],
    parentPath: string = ""
  ): TemplateField[] {
    const allFields: TemplateField[] = [];

    for (const field of fields) {
      const templateField: TemplateField = {
        id: field.id,
        name: field.name,
        displayName: field.displayName || field.name,
        type: field.type,
        path: field.path,
        required: field.required || false,
        sensitive: field.sensitive || false,
        visible: field.visible !== false,
        showInTable: field.showInTable || false,
        default: field.default,
        extraction: field.extraction,
        validation: field.validation,
      };

      // Add the current field
      allFields.push(templateField);

      // Recursively process children if they exist
      if (field.children && Array.isArray(field.children)) {
        const childFields = this.extractAllFields(
          field.children,
          field.path
        );
        allFields.push(...childFields);
      }
    }

    return allFields;
  }

  /**
   * Get only fields that need to be extracted (not object containers)
   * @param templateData The template JSON
   * @returns Array of extractable fields (leaf nodes only)
   */
  getExtractableFields(templateData: any): TemplateField[] {
    const allFields = this.parse(templateData);

    // Filter out object types that are just containers
    const extractableFields = allFields.filter(
      (field) => field.type !== "object" && field.type !== "array"
    );

    this.context.log(
      `Found ${extractableFields.length} extractable fields (non-container types)`
    );

    return extractableFields;
  }

  /**
   * Get fields grouped by their parent path
   * @param templateData The template JSON
   * @returns Map of parent path to fields
   */
  getFieldsBySection(templateData: any): Map<string, TemplateField[]> {
    const allFields = this.parse(templateData);
    const sections = new Map<string, TemplateField[]>();

    for (const field of allFields) {
      const pathParts = field.path.split(".");
      const section = pathParts[0]; // Top-level section (e.g., "invoice", "vendor")

      if (!sections.has(section)) {
        sections.set(section, []);
      }

      sections.get(section)!.push(field);
    }

    this.context.log(`Organized fields into ${sections.size} sections`);

    return sections;
  }

  /**
   * Get required fields only
   * @param templateData The template JSON
   * @returns Array of required fields
   */
  getRequiredFields(templateData: any): TemplateField[] {
    const allFields = this.parse(templateData);
    const requiredFields = allFields.filter((field) => field.required);

    this.context.log(`Found ${requiredFields.length} required fields`);

    return requiredFields;
  }

  /**
   * Parse template and return structured object with all parsed data
   * Used by PdfPipeline for comprehensive template information
   */
  parseTemplate(templateData: any): {
    allFields: TemplateField[];
    extractableFields: TemplateField[];
    requiredFields: TemplateField[];
    sections: Map<string, TemplateField[]>;
  } {
    const allFields = this.parse(templateData);
    const extractableFields = this.getExtractableFields(templateData);
    const requiredFields = this.getRequiredFields(templateData);
    const sections = this.getFieldsBySection(templateData);

    return {
      allFields,
      extractableFields,
      requiredFields,
      sections,
    };
  }

  /**
   * Get fields by extraction type
   * @param templateData The template JSON
   * @param extractionType Type of extraction (e.g., "azure_ai", "regex", "calculated")
   * @returns Array of fields using that extraction type
   */
  getFieldsByExtractionType(
    templateData: any,
    extractionType: string
  ): TemplateField[] {
    const allFields = this.parse(templateData);

    const filteredFields = allFields.filter((field) => {
      if (!field.extraction || !field.extraction.sources) return false;

      return field.extraction.sources.some(
        (source) => source.type === extractionType
      );
    });

    this.context.log(
      `Found ${filteredFields.length} fields using ${extractionType} extraction`
    );

    return filteredFields;
  }

  /**
   * Get field by path
   * @param templateData The template JSON
   * @param path Field path (e.g., "invoice.invoiceId")
   * @returns The field if found, undefined otherwise
   */
  getFieldByPath(templateData: any, path: string): TemplateField | undefined {
    const allFields = this.parse(templateData);
    return allFields.find((field) => field.path === path);
  }
}
