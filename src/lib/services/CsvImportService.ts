import { readSheet } from 'read-excel-file/node';
import { BulkImportPreviewRow, Category, Product } from '../types';
import { DuplicateDetectionService } from './DuplicateDetectionService';
import {
  escapeCsvCell,
  extractAsinFromUrl,
  isValidAsin,
  mapToExistingCategory,
  parseBooleanFlag,
  parsePositiveInrPrice,
  sanitizeSpreadsheetCellText,
  sanitizeText,
  validateAmazonAffiliateUrl,
  validateProductImageUrl,
} from './ProductValidationService';

export const MAX_SPREADSHEET_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_IMPORT_ROWS = 1000; // Supports 500+ rows per import

export const CSV_TEMPLATE_COLUMNS = [
  'product_name',
  'description',
  'category',
  'image_url',
  'image_alt',
  'amazon_product_url',
  'amazon_affiliate_url',
  'asin',
  'price_inr',
  'editorial_note',
  'best_for',
  'featured',
  'is_published',
] as const;

export function getSampleCsvTemplate(): string {
  const header = CSV_TEMPLATE_COLUMNS.join(',');
  const sampleRows = [
    [
      'Warm White LED String Fairy Lights (10m)',
      'Flexible copper wire warm white fairy lights for cozy living room corners and balcony decor.',
      'Fairy lights',
      '',
      'Warm white LED fairy lights wrapped in glass jar',
      'https://www.amazon.in/dp/B09SAMPLE1',
      'https://www.amazon.in/dp/B09SAMPLE1?tag=homelyindia-21',
      'B09SAMPLE1',
      '399',
      'Creates soft evening ambient glow for Indian apartments.',
      'Balcony railings, bookshelves, and festive corners',
      'false',
      'false',
    ],
    [
      'Manual Stainless Steel Vegetable Chopper (900ml)',
      'Heavy-duty pull-cord chopper with 5 stainless steel blades for effortless daily prep.',
      'Vegetable choppers',
      '',
      'Stainless steel pull cord vegetable chopper',
      'https://www.amazon.in/dp/B09SAMPLE2',
      'https://www.amazon.in/dp/B09SAMPLE2?tag=homelyindia-21',
      'B09SAMPLE2',
      '549',
      'Reduces everyday onion and herb prep time without electricity.',
      'Daily Indian meal prep and compact kitchen counters',
      'false',
      'false',
    ],
    [
      'Airtight Modular Pantry Storage Containers (Set of 6)',
      'BPA-free transparent stackable dry-goods containers with silicone lock lids.',
      'Storage containers',
      '',
      'Stackable clear pantry storage containers',
      'https://www.amazon.in/dp/B09SAMPLE3',
      'https://www.amazon.in/dp/B09SAMPLE3?tag=homelyindia-21',
      'B09SAMPLE3',
      '999',
      'Keeps pulses, dry fruits, and pasta visible and moisture-free.',
      'Modular pantry shelves and kitchen cabinets',
      'false',
      'false',
    ],
  ];

  return [
    header,
    ...sampleRows.map((row) => row.map((cell) => escapeCsvCell(cell)).join(',')),
  ].join('\n');
}

/**
 * RFC-4180 compliant CSV parser handling BOM, CRLF/LF, quoted fields, and embedded commas/newlines.
 */
export function parseCsvText(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

function normalizeHeaderKey(raw: string): string {
  const norm = sanitizeText(raw, 100)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  const aliases: Record<string, string> = {
    name: 'product_name',
    title: 'product_name',
    product_title: 'product_name',
    price: 'price_inr',
    price_amount: 'price_inr',
    inr: 'price_inr',
    affiliate_url: 'amazon_affiliate_url',
    affiliate_link: 'amazon_affiliate_url',
    product_url: 'amazon_product_url',
    amazon_url: 'amazon_product_url',
    image: 'image_url',
    photo_url: 'image_url',
    alt: 'image_alt',
    cat: 'category',
    category_name: 'category',
    published: 'is_published',
  };

  return aliases[norm] || norm;
}

export function validateSpreadsheetFile(params: {
  filename: string;
  size: number;
  buffer: Buffer;
}): { format: 'csv' | 'xlsx'; error?: string } {
  const { filename, size, buffer } = params;
  const lower = filename.toLowerCase();

  if (size <= 0) {
    return { format: 'csv', error: 'Uploaded file is empty.' };
  }
  if (size > MAX_SPREADSHEET_BYTES) {
    return {
      format: 'csv',
      error: `File exceeds the ${Math.round(MAX_SPREADSHEET_BYTES / (1024 * 1024))}MB limit.`,
    };
  }

  if (lower.endsWith('.xlsx')) {
    // Must match PK ZIP magic bytes
    const isZip =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05);
    if (!isZip) {
      return {
        format: 'xlsx',
        error: 'Invalid .xlsx file signature. Please upload a valid Excel (.xlsx) workbook.',
      };
    }
    return { format: 'xlsx' };
  }

  if (lower.endsWith('.csv')) {
    // Reject binary payloads disguised as .csv
    const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
    if (sample.includes(0x00)) {
      return {
        format: 'csv',
        error: 'Uploaded .csv file appears to contain binary content and was rejected.',
      };
    }
    if (
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      buffer[2] === 0x03
    ) {
      return {
        format: 'csv',
        error: 'File appears to be a ZIP/XLSX archive renamed to .csv. Upload with .xlsx extension instead.',
      };
    }
    return { format: 'csv' };
  }

  return {
    format: 'csv',
    error: 'Unsupported file type. Only .csv and .xlsx files are accepted.',
  };
}

export class CsvImportService {
  /**
   * Parses raw CSV or XLSX file buffer into raw matrix rows without executing formulas.
   */
  public static async parseSpreadsheetBuffer(params: {
    filename: string;
    size: number;
    buffer: Buffer;
  }): Promise<{ format: 'csv' | 'xlsx'; rows: string[][] }> {
    const check = validateSpreadsheetFile(params);
    if (check.error) {
      throw new Error(check.error);
    }

    if (check.format === 'csv') {
      const text = params.buffer.toString('utf8');
      return { format: 'csv', rows: parseCsvText(text) };
    }

    const rawMatrix = await readSheet(params.buffer);
    const stringMatrix: string[][] = rawMatrix
      .map((row) =>
        row.map((cell) => {
          if (cell === null || cell === undefined) return '';
          if (cell instanceof Date) return cell.toISOString();
          return String(cell);
        })
      )
      .filter((r) => r.some((cell) => cell.trim().length > 0));

    return { format: 'xlsx', rows: stringMatrix };
  }

  /**
   * Parses, validates, maps categories, and detects duplicates across all spreadsheet rows.
   */
  public static async buildPreviewFromBuffer(params: {
    filename: string;
    size: number;
    buffer: Buffer;
    existingProducts: Product[];
    categories: Category[];
    expectedPartnerTag?: string;
  }): Promise<{ format: 'csv' | 'xlsx'; rows: BulkImportPreviewRow[] }> {
    const { format, rows: matrix } = await this.parseSpreadsheetBuffer({
      filename: params.filename,
      size: params.size,
      buffer: params.buffer,
    });

    if (matrix.length < 2) {
      throw new Error(
        'Spreadsheet must include a header row and at least one product data row.'
      );
    }

    const headerRow = matrix[0].map(normalizeHeaderKey);
    const dataRows = matrix.slice(1);

    if (dataRows.length > MAX_IMPORT_ROWS) {
      throw new Error(
        `Spreadsheet has ${dataRows.length} rows. Maximum ${MAX_IMPORT_ROWS} rows are allowed per import.`
      );
    }

    const hasRequiredHeaders =
      headerRow.includes('product_name') &&
      headerRow.includes('category') &&
      headerRow.includes('amazon_affiliate_url');

    if (!hasRequiredHeaders) {
      throw new Error(
        'Missing required columns. Ensure the file has "product_name", "category", and "amazon_affiliate_url" columns (download the sample CSV template for reference).'
      );
    }

    const previewRows: BulkImportPreviewRow[] = dataRows.map((cells, idx) => {
      const rowNumber = idx + 2; // 1-based accounting for header row
      const record: Record<string, string> = {};
      const formulaWarnings: string[] = [];

      headerRow.forEach((colKey, colIdx) => {
        if (!colKey) return;
        const sanitized = sanitizeSpreadsheetCellText(cells[colIdx] ?? '');
        record[colKey] = sanitized.text;
        if (sanitized.formulaStripped) {
          formulaWarnings.push(`Formula prefix stripped in column "${colKey}" for safety.`);
        }
      });

      const productName = sanitizeText(record.product_name, 300);
      const description = sanitizeText(record.description, 4000);
      const rawCategory = sanitizeText(record.category, 150);
      const rawImageUrl = sanitizeText(record.image_url, 2000);
      const imageAlt = sanitizeText(record.image_alt, 300) || productName;
      const amazonProductUrl = sanitizeText(record.amazon_product_url, 2000);
      const amazonAffiliateUrl = sanitizeText(record.amazon_affiliate_url, 2000);
      const suppliedAsin = sanitizeText(record.asin, 20).toUpperCase();
      const rawPrice = sanitizeText(record.price_inr, 50);
      const editorialNote = sanitizeText(record.editorial_note, 2000);
      const bestFor = sanitizeText(record.best_for, 500);
      const featured = parseBooleanFlag(record.featured, false);
      const requestedPublish = parseBooleanFlag(record.is_published, false);

      const errors: string[] = [];
      const warnings: string[] = [...formulaWarnings];
      const reviewReasons: string[] = [];

      if (!productName) {
        errors.push('Missing required field: product_name.');
      }
      if (!rawCategory) {
        errors.push('Missing required field: category.');
      }

      // Validate affiliate URL (do not invent tag)
      const urlCheck = validateAmazonAffiliateUrl(amazonAffiliateUrl, {
        expectedPartnerTag: params.expectedPartnerTag,
      });

      if (!urlCheck.validForSave) {
        errors.push(urlCheck.message);
      } else if (!urlCheck.validForPublish) {
        reviewReasons.push(urlCheck.message);
      }

      // Validate optional amazon_product_url if supplied
      let productUrlAsin = '';
      if (amazonProductUrl) {
        const prodUrlCheck = validateAmazonAffiliateUrl(amazonProductUrl, {
          expectedPartnerTag: params.expectedPartnerTag,
        });
        if (prodUrlCheck.status === 'invalid_url') {
          errors.push(`amazon_product_url: ${prodUrlCheck.message}`);
        } else {
          productUrlAsin = prodUrlCheck.extractedAsin;
        }
      }

      const affiliateUrlAsin = urlCheck.extractedAsin;
      const urlAsin = affiliateUrlAsin || productUrlAsin;

      // Validate supplied ASIN & detect ASIN mismatch
      let finalAsin = suppliedAsin || urlAsin;
      if (suppliedAsin) {
        if (!isValidAsin(suppliedAsin)) {
          errors.push(`Invalid ASIN format "${suppliedAsin}". Must be 10 alphanumeric characters.`);
        } else if (affiliateUrlAsin && suppliedAsin !== affiliateUrlAsin) {
          errors.push(
            `ASIN mismatch: supplied ASIN (${suppliedAsin}) does not match ASIN in affiliate URL (${affiliateUrlAsin}).`
          );
        } else if (productUrlAsin && suppliedAsin !== productUrlAsin) {
          errors.push(
            `ASIN mismatch: supplied ASIN (${suppliedAsin}) does not match ASIN in product URL (${productUrlAsin}).`
          );
        }
      } else if (!urlAsin) {
        reviewReasons.push('ASIN could not be extracted from URL — verify manually.');
      }

      // Validate price
      const priceCheck = parsePositiveInrPrice(rawPrice);
      if (!priceCheck.valid && priceCheck.error) {
        errors.push(priceCheck.error);
      }

      // Validate image
      const imageCheck = validateProductImageUrl(rawImageUrl);
      if (imageCheck.status === 'invalid_url' && imageCheck.error) {
        errors.push(imageCheck.error);
      } else if (imageCheck.status === 'missing') {
        reviewReasons.push('Missing product image — neutral placeholder will be used until uploaded.');
      }

      // Category mapping against existing HOMELY categories
      const catMap = mapToExistingCategory(rawCategory, productName, description, params.categories);
      if (rawCategory && catMap.confidence === 'unmatched') {
        reviewReasons.push(
          `Category "${rawCategory}" was not automatically matched — defaulted to "${catMap.category_name}". Verify manually.`
        );
      }

      if (requestedPublish) {
        warnings.push(
          'Row marked is_published=true in file, but will import as Draft pending final review.'
        );
      }

      const sourceValue = `${productName || '(No Title)'} | ${amazonAffiliateUrl || amazonProductUrl || '(No URL)'}`;

      return {
        rowNumber,
        sourceValue,
        product_name: productName,
        description,
        rawCategory,
        category_id: catMap.category_id,
        category_name: catMap.category_name,
        category_confidence: catMap.confidence,
        image_url: imageCheck.url,
        image_alt: imageAlt,
        amazon_product_url: amazonProductUrl,
        amazon_affiliate_url: urlCheck.normalizedUrl || amazonAffiliateUrl,
        asin: finalAsin,
        urlAsin,
        price_amount: priceCheck.amount,
        rawPrice,
        editorial_note: editorialNote,
        best_for: bestFor,
        featured,
        requested_publish: requestedPublish,
        affiliateStatus: urlCheck.status,
        affiliateMessage: urlCheck.message,
        imageStatus: imageCheck.status,
        duplicateStatus: 'none',
        resolution: 'create',
        selected: errors.length === 0,
        importStatus:
          errors.length > 0
            ? 'invalid'
            : reviewReasons.length > 0
            ? 'needs_review'
            : 'valid',
        errors,
        warnings,
        reviewReasons,
      };
    });

    const detector = new DuplicateDetectionService(params.existingProducts);
    return {
      format,
      rows: detector.annotateBatch(previewRows),
    };
  }
}
