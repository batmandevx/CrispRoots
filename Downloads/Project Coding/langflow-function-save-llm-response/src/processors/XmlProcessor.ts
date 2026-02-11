import { InvocationContext } from "@azure/functions";
import { BlobMetadata } from "../services/BlobHandler";

export class XmlProcessor {
  private context: InvocationContext;

  constructor(context: InvocationContext) {
    this.context = context;
  }

  validateXmlContent(xmlContent: string): boolean {
    try {
      const trimmed = xmlContent.trim();
      if (!trimmed.startsWith('<?xml') && !trimmed.startsWith('<')) {
        return false;
      }
      const openTags = (trimmed.match(/<[^/][^>]*>/g) || []).length;
      const closeTags = (trimmed.match(/<\/[^>]+>/g) || []).length;
      const selfClosing = (trimmed.match(/<[^>]*\/>/g) || []).length;
      return openTags > 0 && (openTags - selfClosing) <= closeTags;
    } catch {
      return false;
    }
  }

  async process(xmlContent: string, metadata: BlobMetadata): Promise<any> {
    this.context.log("\n🔄 Routing to XML flow...");

    if (!xmlContent) {
      throw new Error("No XML content found in document");
    }

    if (!this.validateXmlContent(xmlContent)) {
      throw new Error("Invalid XML content detected");
    }

    this.context.log(`📝 XML Content Preview: ${xmlContent.substring(0, 200)}...`);

    // TODO: Add your XML processing logic here
    // This is where you'll call your processing APIs
    this.context.log("✅ XML flow execution completed successfully!");
    this.context.log("🎉 Processed pure XML document.");

    return { success: true };
  }
}
