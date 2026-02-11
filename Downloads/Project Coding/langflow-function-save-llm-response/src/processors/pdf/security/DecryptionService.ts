import { InvocationContext } from "@azure/functions";
import * as crypto from "crypto";

export class DecryptionService {
  private context: InvocationContext;
  private encryptionKey: string;

  constructor(context: InvocationContext) {
    this.context = context;

    // Fail-fast: require encryption key from environment
    const encryptionKey = process.env.ENCRYPTION_KEY;
    if (!encryptionKey) {
      throw new Error("ENCRYPTION_KEY environment variable is required");
    }

    const keyBytes = Buffer.from(encryptionKey, 'utf-8');
    if (keyBytes.length !== 32) {
      throw new Error(`ENCRYPTION_KEY must be exactly 32 bytes, got ${keyBytes.length}`);
    }

    this.encryptionKey = encryptionKey;
  }

  /**
   * Decrypt AES-256-GCM encrypted value
   * Format: iv:encrypted:authTag
   */
  decrypt(encryptedValue: string): string {
    try {
      // Validate encryption key length
      const keyBytes = Buffer.from(this.encryptionKey, 'utf-8');
      if (keyBytes.length !== 32) {
        throw new Error("Encryption key must be exactly 32 bytes long");
      }

      // Split the encrypted value
      const parts = encryptedValue.split(":");
      if (parts.length !== 3) {
        throw new Error("Encrypted value must be in format: iv:encrypted:authTag");
      }

      const [ivHex, encryptedHex, authTagHex] = parts;

      // Convert hex strings to bytes
      const iv = Buffer.from(ivHex, 'hex');
      const encrypted = Buffer.from(encryptedHex, 'hex');
      const authTag = Buffer.from(authTagHex, 'hex');

      // Create decipher
      const decipher = crypto.createDecipheriv('aes-256-gcm', keyBytes, iv);
      decipher.setAuthTag(authTag);

      // Decrypt
      let decrypted = decipher.update(encrypted);
      decrypted = Buffer.concat([decrypted, decipher.final()]);

      return decrypted.toString('utf-8');

    } catch (error) {
      const err = error as Error;
      this.context.error(`L Decryption failed: ${err.message}`);
      throw new Error(`Decryption failed: ${err.message}`);
    }
  }

  /**
   * Decrypt OCR API key
   */
  decryptOcrApiKey(encryptedOcrApiKey: string): string {
    this.context.log("= Decrypting OCR API key...");
    const decrypted = this.decrypt(encryptedOcrApiKey);
    this.context.log(" OCR API key decrypted");
    return decrypted;
  }

  /**
   * Decrypt LLM API key
   */
  decryptLlmApiKey(encryptedLlmApiKey: string): string {
    this.context.log("= Decrypting LLM API key...");
    const decrypted = this.decrypt(encryptedLlmApiKey);
    this.context.log(" LLM API key decrypted");
    return decrypted;
  }
}
