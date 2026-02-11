/**
 * OpenAI-compatible function schemas for LLM function calling
 * These define the tools available to the LLM
 */
export const LLM_FUNCTION_SCHEMAS = [
  {
    type: "function" as const,
    function: {
      name: "calculateVatAmount",
      description: "MUST BE CALLED for ANY VAT calculation. DO NOT calculate VAT manually. Computes VAT amount and gross from net amount using Banker's rounding (ZUGFeRD standard). Call when you need vatAmount, grossAmount, or netAmount. Returns: {vatAmount, grossAmount, netAmount}",
      parameters: {
        type: "object",
        properties: {
          amount: {
            type: "number",
            description: "Net amount before VAT (must be >= 0)"
          },
          vatRate: {
            type: "number",
            description: "VAT rate as percentage (0-100, e.g., 19 for 19%). MUST be percentage value (e.g., 19 for 19%) and NOT factor (e.g., 0.19 for 19%)"
          }
        },
        required: ["amount", "vatRate"]
      }
    }
  },
  {
    type: "function" as const,
    function: {
      name: "calculateLineItemTotal",
      description: "MUST BE CALLED for ANY line item total. DO NOT multiply quantity × price manually. Uses Banker's rounding for ZUGFeRD compliance. Call for each line item that needs a total. Returns: {total}",
      parameters: {
        type: "object",
        properties: {
          quantity: {
            type: "number",
            description: "Quantity of items (must be >= 0)"
          },
          unitPrice: {
            type: "number",
            description: "Unit price per item (must be >= 0)"
          }
        },
        required: ["quantity", "unitPrice"]
      }
    }
  },
  {
    type: "function" as const,
    function: {
      name: "calculateDiscountedAmount",
      description: "MUST BE CALLED for ANY discount calculation. DO NOT calculate discounts manually. Uses Banker's rounding for ZUGFeRD compliance. Call when applying percentage discounts. Returns: {discountAmount, discountedAmount, originalAmount}",
      parameters: {
        type: "object",
        properties: {
          amount: {
            type: "number",
            description: "Original amount before discount (must be >= 0)"
          },
          discountPercentage: {
            type: "number",
            description: "Discount percentage (0-100, e.g., 3 for 3%)"
          }
        },
        required: ["amount", "discountPercentage"]
      }
    }
  },
  {
    type: "function" as const,
    function: {
      name: "determineBUSchluessel",
      description: "MUST BE CALLED to get DATEV BU-Schlüssel (posting key) for INCOMING invoices. First analyze vendor's country from address/VAT ID, then call with: DOMESTIC(DE), EU(AT,BE,FR,IT,NL,etc), or NON_EU(US,CH,UK,CN). Returns correct BU code for DATEV. Returns: {buSchluessel, transactionType, documentType}",
      parameters: {
        type: "object",
        properties: {
          transactionType: {
            type: "string",
            enum: ["DOMESTIC", "EU", "NON_EU"],
            description: "Transaction type based on vendor location: DOMESTIC=vendor in Germany (DE), EU=vendor in EU but not Germany (AT,BE,FR,IT,NL,etc), NON_EU=vendor outside EU (US,CH,UK,CN,etc). Analyze vendor address or VAT ID prefix to determine."
          },
          vatRate: {
            type: "number",
            description: "VAT rate as percentage (e.g., 19 for 19%, 7 for 7%, 0 for exempt)"
          },
          documentType: {
            type: "string",
            enum: ["380", "381"],
            description: "Document type: '380' for invoice (default), '381' for credit note"
          }
        },
        required: ["transactionType", "vatRate"]
      }
    }
  },
  {
    type: "function" as const,
    function: {
      name: "determineSachkonto",
      description: "MUST BE CALLED to get DATEV Sachkonto (GL account) for INCOMING invoices. Analyze item description to categorize: OFFICE(supplies), GOODS(products), SERVICES(consulting), FREIGHT(shipping), IT(software), OTHER. Returns correct expense account. Returns: {sachkonto, category, vatRate}",
      parameters: {
        type: "object",
        properties: {
          category: {
            type: "string",
            enum: ["OFFICE", "GOODS", "SERVICES", "FREIGHT", "IT", "OTHER"],
            description: "Item category: OFFICE=office supplies/stationery/printer consumables, GOODS=physical products/merchandise/raw materials, SERVICES=consulting/professional services/maintenance, FREIGHT=shipping/delivery/transport, IT=software/licenses/hosting/cloud, OTHER=default fallback"
          },
          vatRate: {
            type: "number",
            description: "VAT rate as percentage (e.g., 19 for 19%, 7 for 7%, 0 for exempt)"
          }
        },
        required: ["category", "vatRate"]
      }
    }
  },
  {
    type: "function" as const,
    function: {
      name: "calculateSkontoAmount",
      description: "MUST BE CALLED for Skonto (early payment discount). DO NOT calculate manually. SKIP for credit notes (381). Uses Banker's rounding. Call when paymentTerms mentions Skonto percentage and days. Returns: {skontoAmount, amountAfterSkonto, originalAmount, skontoDeadline, skontoDays}",
      parameters: {
        type: "object",
        properties: {
          invoiceTotal: {
            type: "number",
            description: "Total invoice amount before skonto discount (must be >= 0)"
          },
          skontoPercentage: {
            type: "number",
            description: "Skonto discount percentage (0-100, e.g., 2 for 2%, 3 for 3%)"
          },
          invoiceDate: {
            type: "string",
            description: "Invoice date in ISO format (YYYY-MM-DD) for calculating skonto deadline"
          },
          skontoDays: {
            type: "number",
            description: "Number of days for early payment to receive skonto (e.g., 10, 14, 30)"
          },
          documentType: {
            type: "string",
            description: "Document type code: '380' for invoice (default), '381' for credit note. Credit notes cannot have skonto."
          }
        },
        required: ["invoiceTotal", "skontoPercentage", "invoiceDate", "skontoDays"]
      }
    }
  },
  {
    type: "function" as const,
    function: {
      name: "calculateEarlyPaymentDiscount",
      description: "MUST BE CALLED for early payment discount fields (discountedTotal, discountDueDate). SKIP for credit notes (381). Extract discountPercentage and discountDays from paymentTerms, then call this. Uses Banker's rounding. Returns: {discountAmount, discountedTotal, discountDueDate}",
      parameters: {
        type: "object",
        properties: {
          invoiceTotal: {
            type: "number",
            description: "Total invoice amount from summary.invoiceTotal"
          },
          discountPercentage: {
            type: "number",
            description: "Discount percentage you extracted from paymentTerms (e.g., 3 for 3%)"
          },
          invoiceDate: {
            type: "string",
            description: "Invoice date from invoice.invoiceDate in YYYY-MM-DD format"
          },
          discountDays: {
            type: "number",
            description: "Discount days you extracted from paymentTerms (e.g., 10, 14)"
          },
          documentType: {
            type: "string",
            description: "Document type code: '380' for invoice (default), '381' for credit note. Credit notes cannot have discounts."
          }
        },
        required: ["invoiceTotal", "discountPercentage", "invoiceDate", "discountDays"]
      }
    }
  }
];
