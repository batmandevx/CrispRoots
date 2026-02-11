import { OptimizationStrategy, OptimizationContext, OptimizationResult } from './OptimizationStrategy';

/**
 * Strategy: Boilerplate Removal
 *
 * Removes common German/English phrases that add no semantic value:
 * - Formal letter closings ("Mit freundlichen Grüßen")
 * - Legal disclaimers ("Dies ist eine automatisch generierte Email")
 * - Marketing fluff ("Wir freuen uns auf die Zusammenarbeit")
 * - Common invoice phrases ("Rechnung gemäß unseren AGB")
 * - Repeated headers/footers
 *
 * Expected savings: 50-70% of boilerplate tokens
 */
export class BoilerplateRemovalStrategy extends OptimizationStrategy {
  readonly name = 'BoilerplateRemoval';
  readonly type = 'boilerplate';
  readonly priority = 9;

  // German boilerplate patterns (case insensitive)
  private readonly germanPatterns: RegExp[] = [
    // Letter closings
    /Mit freundlichen Grüßen[^\n]*/gi,
    /Mit freundlichem Gruß[^\n]*/gi,
    /Viele Grüße[^\n]*/gi,
    /Herzliche Grüße[^\n]*/gi,
    /Hochachtungsvoll[^\n]*/gi,

    // Legal/Disclaimer
    /Dies ist eine automatisch generierte (?:E-?Mail|Nachricht)[^\n]*/gi,
    /Diese (?:E-?Mail|Nachricht) enthält vertrauliche Informationen[^\n]*/gi,
    /Die Verwendung der Daten zu Werbezwecken ist untersagt[^\n]*/gi,
    /Haftungsausschluss[^\n]*/gi,

    // Marketing fluff
    /Wir freuen uns auf (?:eine erfolgreiche |die )?Zusammenarbeit[^\n]*/gi,
    /Danke für Ihr Vertrauen[^\n]*/gi,
    /Bei Fragen stehen wir Ihnen gerne zur Verfügung[^\n]*/gi,
    /Wir freuen uns auf Ihre (?:Bestellung|Anfrage)[^\n]*/gi,

    // Common invoice phrases
    /Rechnung gemäß unseren (?:Allgemeinen Geschäftsbedingungen|AGB)[^\n]*/gi,
    /Zahlungsbedingungen: ?\d+ Tage netto/gi,
    /Bitte beachten Sie unsere Zahlungsbedingungen[^\n]*/gi,

    // Page headers/footers (repeated)
    /Seite \d+ von \d+/gi,
    /Page \d+ of \d+/gi,

    // Banking phrases
    /Die Bankverbindung für Überweisungen[^\n]*/gi,
    /Bitte überweisen Sie den Betrag auf folgendes Konto[^\n]*/gi,
  ];

  // English boilerplate patterns
  private readonly englishPatterns: RegExp[] = [
    // Letter closings
    /Best regards[^\n]*/gi,
    /Kind regards[^\n]*/gi,
    /Yours sincerely[^\n]*/gi,
    /Yours faithfully[^\n]*/gi,
    /Thank you for your business[^\n]*/gi,

    // Legal/Disclaimer
    /This email is confidential and may be privileged[^\n]*/gi,
    /If you received this email in error[^\n]*/gi,
    /This is an automatically generated email[^\n]*/gi,

    // Marketing
    /We look forward to working with you[^\n]*/gi,
    /Please do not hesitate to contact us[^\n]*/gi,
    /Thank you for choosing [^\n]+/gi,

    // Invoice
    /Payment terms: Net \d+ days/gi,
    /Please remit payment to[^\n]*/gi,
  ];

  // Country name to code mapping
  private readonly countryMapping: Record<string, string> = {
    'Deutschland': 'DE',
    'Germany': 'DE',
    'Österreich': 'AT',
    'Austria': 'AT',
    'Schweiz': 'CH',
    'Switzerland': 'CH',
    'Frankreich': 'FR',
    'France': 'FR',
    'Niederlande': 'NL',
    'Netherlands': 'NL',
    'Belgien': 'BE',
    'Belgium': 'BE',
    'Italien': 'IT',
    'Italy': 'IT',
    'Spanien': 'ES',
    'Spain': 'ES',
    'Vereinigtes Königreich': 'GB',
    'United Kingdom': 'GB',
    'USA': 'US',
    'Vereinigte Staaten': 'US',
    'United States': 'US',
  };

  optimize(content: string, context: OptimizationContext): OptimizationResult {
    let processed = content;
    let totalRemoved = 0;

    // Remove German boilerplate
    for (const pattern of this.germanPatterns) {
      const matches = processed.match(pattern);
      if (matches) {
        totalRemoved += matches.join('').length;
        processed = processed.replace(pattern, '');
      }
    }

    // Remove English boilerplate
    for (const pattern of this.englishPatterns) {
      const matches = processed.match(pattern);
      if (matches) {
        totalRemoved += matches.join('').length;
        processed = processed.replace(pattern, '');
      }
    }

    // Replace country names with codes
    for (const [fullName, code] of Object.entries(this.countryMapping)) {
      const regex = new RegExp(`\\b${fullName}\\b`, 'gi');
      const matches = processed.match(regex);
      if (matches) {
        totalRemoved += matches.length * (fullName.length - code.length);
        processed = processed.replace(regex, code);
      }
    }

    // Clean up any double newlines created
    processed = processed.replace(/\n{3,}/g, '\n\n').trim();

    const tokensSaved = this.estimateTokensSaved(content.length, content.length - totalRemoved);

    return {
      optimized: processed,
      tokensSaved,
      confidence: 0.95, // High confidence - boilerplate removal is safe
      applied: tokensSaved > 0,
      reason: tokensSaved > 0 ? `Removed ${totalRemoved} characters of boilerplate` : 'No boilerplate found'
    };
  }
}
