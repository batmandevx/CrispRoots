import { InvocationContext } from "@azure/functions";
import { PDFDocument, PDFName, PDFDict } from "pdf-lib";

export type DocumentType = 'pdf' | 'zugferd' | 'xml';

export interface DocumentInfo {
  type: DocumentType;
  xmlContent?: string;
  pdfBuffer?: Buffer;
}

export class DocumentRouter {
  private context: InvocationContext;

  constructor(context: InvocationContext) {
    this.context = context;
  }

  /**
   * Detects the document type based on file extension only (no content inspection)
   */
  detectDocumentTypeFromFilename(fileName: string): DocumentType {
    const extension = fileName.toLowerCase().split('.').pop();

    if (extension === 'xml') {
      this.context.log(`📄 Detected XML file from extension: ${fileName}`);
      return 'xml';
    }

    if (extension === 'pdf') {
      this.context.log(`📄 Detected PDF file from extension: ${fileName}`);
      // Note: We can't distinguish ZUGFeRD without downloading, so treat as regular PDF
      return 'pdf';
    }

    // Default to PDF if extension is not recognized
    this.context.log(`⚠️ Unknown file extension '${extension}', treating as PDF`);
    return 'pdf';
  }

  /**
   * Detects the document type based on file extension and content (legacy method with download)
   */
  async detectDocumentType(fileName: string, fileBuffer: Buffer): Promise<DocumentInfo> {
    const extension = fileName.toLowerCase().split('.').pop();

    if (extension === 'xml') {
      this.context.log(`📄 Detected XML file: ${fileName}`);
      return {
        type: 'xml',
        xmlContent: fileBuffer.toString('utf-8')
      };
    }

    if (extension === 'pdf') {
      try {
        // Check if it's a ZUGFeRD PDF with embedded XML
        const xmlContent = await this.extractXmlFromZugferd(fileBuffer);
        if (xmlContent) {
          this.context.log(`📄 Detected PDF/A-3 ZUGFeRD with embedded XML: ${fileName}`);
          return {
            type: 'zugferd',
            xmlContent: xmlContent,
            pdfBuffer: fileBuffer
          };
        }
      } catch (error) {
        const err = error as Error;
        this.context.log(`⚠️ Error checking for ZUGFeRD XML: ${err.message}`);
      }

      this.context.log(`📄 Detected regular PDF file: ${fileName}`);
      return {
        type: 'pdf',
        pdfBuffer: fileBuffer
      };
    }

    // Default to PDF if extension is not recognized
    this.context.log(`⚠️ Unknown file extension '${extension}', treating as PDF`);
    return {
      type: 'pdf',
      pdfBuffer: fileBuffer
    };
  }

  /**
   * Extracts embedded XML from PDF/A-3 ZUGFeRD documents
   */
  private async extractXmlFromZugferd(pdfBuffer: Buffer): Promise<string | null> {
    try {
      const pdfDoc = await PDFDocument.load(pdfBuffer);
      
      // Check for embedded files in PDF/A-3 structure
      const catalog = pdfDoc.catalog;
      const catalogDict = catalog as unknown as PDFDict;
      
      // Look for /Names dictionary
      const namesDict = catalogDict.lookup(PDFName.of('Names'));
      if (!namesDict || !(namesDict instanceof PDFDict)) {
        return null;
      }
      
      // Look for /EmbeddedFiles
      const embeddedFilesTree = namesDict.lookup(PDFName.of('EmbeddedFiles'));
      if (!embeddedFilesTree || !(embeddedFilesTree instanceof PDFDict)) {
        return null;
      }
      
      // Get the /Names array from the embedded files tree
      const namesArray = embeddedFilesTree.lookup(PDFName.of('Names'));
      if (!namesArray || !Array.isArray(namesArray)) {
        return null;
      }
      
      // Search for XML files in the embedded files
      for (let i = 0; i < namesArray.length; i += 2) {
        const fileName = namesArray[i];
        const fileSpec = namesArray[i + 1];
        
        if (!fileSpec || !(fileSpec instanceof PDFDict)) continue;
        
        // Check if this is an XML file (typically named like "ZUGFeRD-invoice.xml" or similar)
        const fileNameStr = fileName.toString().toLowerCase();
        if (fileNameStr.includes('.xml') || fileNameStr.includes('zugferd') || fileNameStr.includes('factur')) {
          // Get the embedded file stream
          const efDict = fileSpec.lookup(PDFName.of('EF'));
          if (!efDict || !(efDict instanceof PDFDict)) continue;
          
          const fileStream = efDict.lookup(PDFName.of('F'));
          if (!fileStream) continue;
          
          // Extract the embedded file content
          const embeddedFileRef = fileStream as any;
          if (embeddedFileRef && embeddedFileRef.tag === 'Ref') {
            const embeddedObject = pdfDoc.context.lookup(embeddedFileRef) as any;
            if (embeddedObject && embeddedObject.dict) {
              const stream = embeddedObject.dict.lookup(PDFName.of('Stream'));
              if (stream && stream.contents) {
                const xmlContent = Buffer.from(stream.contents).toString('utf-8');
                this.context.log(`✅ Found embedded XML file: ${fileNameStr}`);
                return xmlContent;
              }
            }
          }
        }
      }
      
      // Alternative approach: Check for AF (Associated Files) array
      const afArray = catalogDict.lookup(PDFName.of('AF'));
      if (afArray && Array.isArray(afArray)) {
        for (const fileRef of afArray) {
          if (fileRef && fileRef.tag === 'Ref') {
            const fileSpec = pdfDoc.context.lookup(fileRef);
            if (fileSpec && fileSpec instanceof PDFDict) {
              const fileName = fileSpec.lookup(PDFName.of('F'));
              if (fileName && fileName.toString().toLowerCase().includes('.xml')) {
                const efDict = fileSpec.lookup(PDFName.of('EF'));
                if (efDict && efDict instanceof PDFDict) {
                  const fileStream = efDict.lookup(PDFName.of('F'));
                  if (fileStream) {
                    const embeddedFileRef = fileStream as any;
                    if (embeddedFileRef && embeddedFileRef.tag === 'Ref') {
                      const embeddedObject = pdfDoc.context.lookup(embeddedFileRef) as any;
                      if (embeddedObject && embeddedObject.dict) {
                        const stream = embeddedObject.dict.lookup(PDFName.of('Stream'));
                        if (stream && stream.contents) {
                          const xmlContent = Buffer.from(stream.contents).toString('utf-8');
                          this.context.log(`✅ Found associated XML file: ${fileName.toString()}`);
                          return xmlContent;
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
      
      return null;
    } catch (error) {
      const err = error as Error;
      this.context.log(`❌ Error extracting XML from PDF: ${err.message}`);
      return null;
    }
  }

  /**
   * Validates if the content is valid XML
   */
  validateXml(xmlContent: string): boolean {
    try {
      // Basic XML validation - check for XML declaration and root element
      const trimmed = xmlContent.trim();
      if (!trimmed.startsWith('<?xml') && !trimmed.startsWith('<')) {
        return false;
      }
      
      // Check for balanced tags (basic check)
      const openTags = (trimmed.match(/<[^/][^>]*>/g) || []).length;
      const closeTags = (trimmed.match(/<\/[^>]+>/g) || []).length;
      
      // Allow for self-closing tags
      const selfClosing = (trimmed.match(/<[^>]*\/>/g) || []).length;
      
      return openTags > 0 && (openTags - selfClosing) <= closeTags;
    } catch (error) {
      const err = error as Error;
      this.context.log(`❌ XML validation error: ${err.message}`);
      return false;
    }
  }
}