import crypto from 'crypto';
import {
  BulkImportPreviewRow,
  BulkImportSummary,
  Category,
  ImportMethod,
  Product,
  ProductImportError,
  ProductImportJob,
} from '../types';
import {
  addImportErrors,
  createImportJob,
  findImportJobBySubmissionHash,
  saveProduct,
  updateImportJob,
} from '../dataService';
import { logAutomationEvent } from './AutomationStoreService';
import { N8nService } from './N8nService';
import { DuplicateDetectionService } from './DuplicateDetectionService';
import {
  escapeCsvCell,
  extractAsinFromUrl,
  isValidAsin,
  mapToExistingCategory,
  parsePositiveInrPrice,
  sanitizeText,
  validateAmazonAffiliateUrl,
  validateProductImageUrl,
} from './ProductValidationService';

const BATCH_SIZE = 25;
const activeSubmissionHashes = new Set<string>();

export class ProductImportService {
  /**
   * Builds aggregate counts for preview tables & dashboards.
   */
  public static buildSummary(rows: BulkImportPreviewRow[]): BulkImportSummary {
    return {
      totalRows: rows.length,
      validRows: rows.filter((r) => r.importStatus === 'valid').length,
      reviewRows: rows.filter((r) => r.importStatus === 'needs_review').length,
      duplicateRows: rows.filter((r) => r.duplicateStatus !== 'none').length,
      invalidRows: rows.filter((r) => r.importStatus === 'invalid').length,
      missingImages: rows.filter((r) => r.imageStatus === 'missing').length,
      missingAffiliateUrls: rows.filter(
        (r) =>
          r.affiliateStatus === 'missing_url' ||
          r.affiliateStatus === 'missing_tag' ||
          r.affiliateStatus === 'invalid_url'
      ).length,
    };
  }

  /**
   * Re-validates & re-checks duplicates after the administrator edits preview rows in the UI.
   */
  public static reevaluatePreviewRows(params: {
    rows: BulkImportPreviewRow[];
    existingProducts: Product[];
    categories: Category[];
    importMethod: ImportMethod;
    expectedPartnerTag?: string;
  }): BulkImportPreviewRow[] {
    const isLinkOnly = params.importMethod === 'amazon_links';

    const revalidated = params.rows.map((row) => {
      const productName = sanitizeText(row.product_name, 300);
      const description = sanitizeText(row.description, 4000);
      const amazonAffiliateUrl = sanitizeText(row.amazon_affiliate_url, 2000);
      const amazonProductUrl = sanitizeText(row.amazon_product_url, 2000);
      const suppliedAsin = sanitizeText(row.asin, 20).toUpperCase();
      const rawImageUrl = sanitizeText(row.image_url, 2000);
      const rawPrice =
        row.price_amount !== null && row.price_amount !== undefined
          ? String(row.price_amount)
          : sanitizeText(row.rawPrice, 50);

      const errors: string[] = [];
      const warnings: string[] = [];
      const reviewReasons: string[] = [];

      if (!isLinkOnly && !productName) {
        errors.push('Missing required field: product_name.');
      } else if (isLinkOnly && !productName) {
        reviewReasons.push('Product name is blank — requires manual completion before publishing.');
      }

      const urlCheck = validateAmazonAffiliateUrl(amazonAffiliateUrl, {
        expectedPartnerTag: params.expectedPartnerTag,
        resolvedUrl:
          row.resolvedUrl && amazonAffiliateUrl === row.sourceValue
            ? row.resolvedUrl
            : undefined,
      });

      if (!urlCheck.validForSave) {
        errors.push(urlCheck.message);
      } else if (!urlCheck.validForPublish) {
        reviewReasons.push(urlCheck.message);
      }

      const affiliateUrlAsin = urlCheck.extractedAsin;
      const prodUrlAsin = amazonProductUrl ? extractAsinFromUrl(amazonProductUrl) : '';
      const urlAsin = affiliateUrlAsin || prodUrlAsin;
      const finalAsin = suppliedAsin || urlAsin;

      if (suppliedAsin) {
        if (!isValidAsin(suppliedAsin)) {
          errors.push(`Invalid ASIN "${suppliedAsin}". Must be 10 alphanumeric characters.`);
        } else if (affiliateUrlAsin && suppliedAsin !== affiliateUrlAsin) {
          if (isLinkOnly) {
            reviewReasons.push(
              `Supplied ASIN (${suppliedAsin}) differs from link ASIN (${affiliateUrlAsin}) — verify exact variant before publishing.`
            );
          } else {
            errors.push(
              `ASIN mismatch: supplied ASIN (${suppliedAsin}) does not match URL ASIN (${affiliateUrlAsin}).`
            );
          }
        } else if (prodUrlAsin && suppliedAsin !== prodUrlAsin) {
          if (isLinkOnly) {
            reviewReasons.push(
              `Supplied ASIN (${suppliedAsin}) differs from resolved link ASIN (${prodUrlAsin}) — verify exact variant before publishing.`
            );
          } else {
            errors.push(
              `ASIN mismatch: supplied ASIN (${suppliedAsin}) does not match product URL ASIN (${prodUrlAsin}).`
            );
          }
        }
      } else if (!urlAsin) {
        reviewReasons.push('ASIN could not be extracted — verify manually.');
      }

      const priceCheck = parsePositiveInrPrice(rawPrice);
      if (!priceCheck.valid && priceCheck.error) {
        errors.push(priceCheck.error);
      }

      const imageCheck = validateProductImageUrl(rawImageUrl);
      if (imageCheck.status === 'invalid_url' && imageCheck.error) {
        errors.push(imageCheck.error);
      } else if (imageCheck.status === 'missing') {
        reviewReasons.push('Missing product image — neutral placeholder will be used.');
      }

      const selectedCat = params.categories.find((c) => c.id === row.category_id);
      const catMap = selectedCat
        ? {
            category_id: selectedCat.id,
            category_name: selectedCat.name,
            confidence: 'exact' as const,
          }
        : mapToExistingCategory(row.rawCategory, productName, description, params.categories);

      return {
        ...row,
        product_name: productName,
        description,
        category_id: catMap.category_id,
        category_name: catMap.category_name,
        category_confidence: catMap.confidence,
        image_url: imageCheck.url,
        image_alt: sanitizeText(row.image_alt, 300) || productName,
        amazon_product_url: amazonProductUrl,
        amazon_affiliate_url: urlCheck.normalizedUrl || amazonAffiliateUrl,
        asin: finalAsin,
        urlAsin,
        price_amount: priceCheck.amount,
        rawPrice,
        affiliateStatus: urlCheck.status,
        affiliateMessage: urlCheck.message,
        imageStatus: imageCheck.status,
        errors,
        warnings,
        reviewReasons,
        importStatus:
          errors.length > 0
            ? ('invalid' as const)
            : reviewReasons.length > 0
            ? ('needs_review' as const)
            : ('valid' as const),
      };
    });

    const detector = new DuplicateDetectionService(params.existingProducts);
    const annotated = detector.annotateBatch(revalidated);

    // Preserve explicit user selection & resolution choices from UI when valid
    return annotated.map((item, idx) => {
      const prev = params.rows[idx];
      if (!prev) return item;
      const keepResolution =
        item.duplicateStatus !== 'none'
          ? prev.resolution || 'skip'
          : prev.resolution === 'create_separate'
          ? 'create_separate'
          : 'create';
      return {
        ...item,
        resolution: keepResolution,
        selected:
          item.errors.length > 0
            ? false
            : prev.selected !== undefined
            ? prev.selected
            : item.duplicateStatus === 'none',
      };
    });
  }

  public static computeSubmissionHash(params: {
    importMethod: ImportMethod;
    originalFilename?: string | null;
    rows: BulkImportPreviewRow[];
    submissionToken?: string;
  }): string {
    const rowDigest = params.rows.map((row) => ({
      n: row.rowNumber,
      u: row.amazon_affiliate_url,
      a: row.asin,
      p: row.product_name,
      d: row.description,
      img: row.image_url,
      c: row.category_id,
      pr: row.price_amount,
      res: row.resolution,
      sel: row.selected,
    }));
    const fingerprint = JSON.stringify({
      t: params.submissionToken || '',
      m: params.importMethod,
      f: params.originalFilename || '',
      r: rowDigest,
    });
    return crypto.createHash('sha256').update(fingerprint).digest('hex').slice(0, 32);
  }

  /**
   * Commits approved rows in controlled batches, logging errors and preventing duplicate concurrent runs.
   * Imported products are ALWAYS saved initially as Drafts (is_published = false) for review.
   */
  public static async executeImport(params: {
    rows: BulkImportPreviewRow[];
    existingProducts: Product[];
    categories: Category[];
    importMethod: ImportMethod;
    originalFilename?: string | null;
    adminUserId?: string;
    submissionToken?: string;
    expectedPartnerTag?: string;
  }): Promise<{
    job: ProductImportJob;
    importedProducts: Product[];
    errors: ProductImportError[];
    duplicateSubmissionPrevented: boolean;
  }> {
    const submissionHash = this.computeSubmissionHash({
      importMethod: params.importMethod,
      originalFilename: params.originalFilename,
      rows: params.rows,
      submissionToken: params.submissionToken,
    });

    // Guard against concurrent duplicate submission or accidental double submit
    if (activeSubmissionHashes.has(submissionHash)) {
      throw new Error('This import batch is already being processed. Please wait for completion.');
    }

    const existingJob = await findImportJobBySubmissionHash(submissionHash);
    if (existingJob) {
      return {
        job: existingJob,
        importedProducts: [],
        errors: existingJob.errors || [],
        duplicateSubmissionPrevented: true,
      };
    }

    activeSubmissionHashes.add(submissionHash);

    try {
      // Always re-run server-side validation — never trust client-side state alone
      const validatedRows = this.reevaluatePreviewRows({
        rows: params.rows,
        existingProducts: params.existingProducts,
        categories: params.categories,
        importMethod: params.importMethod,
        expectedPartnerTag: params.expectedPartnerTag,
      });

      const job = await createImportJob({
        admin_user_id: params.adminUserId || 'admin',
        import_method: params.importMethod,
        original_filename: params.originalFilename || null,
        submission_hash: submissionHash,
        total_rows: validatedRows.length,
        successful_rows: 0,
        failed_rows: 0,
        duplicate_rows: 0,
        review_rows: 0,
        status: 'processing',
        summary: {},
      });

      const importedProducts: Product[] = [];
      const rowErrorsToRecord: Array<{
        row_number: number;
        source_value: string;
        error_message: string;
      }> = [];

      let successCount = 0;
      let duplicateCount = 0;
      let reviewCount = 0;
      let missingImageCount = 0;
      let missingAffiliateCount = 0;

      const sourceType =
        params.importMethod === 'amazon_links' ? 'amazon_link_import' : 'csv_import';

      // Track intra-commit ASIN/URLs to prevent creating duplicates within the same run
      const committedAsins = new Set<string>();

      const SAVE_CONCURRENCY = 5;

      for (let start = 0; start < validatedRows.length; start += BATCH_SIZE) {
        const batch = validatedRows.slice(start, start + BATCH_SIZE);
        const rowsToSave: Array<{
          row: BulkImportPreviewRow;
          effectiveAsin: string;
          needsReview: boolean;
        }> = [];

        for (const row of batch) {
          if (row.imageStatus === 'missing') missingImageCount++;
          if (
            row.affiliateStatus === 'missing_url' ||
            row.affiliateStatus === 'missing_tag' ||
            row.affiliateStatus === 'invalid_url'
          ) {
            missingAffiliateCount++;
          }

          // Validation errors fail the row cleanly without halting valid rows
          if (row.errors.length > 0) {
            rowErrorsToRecord.push({
              row_number: row.rowNumber,
              source_value: row.sourceValue,
              error_message: row.errors.join(' | '),
            });
            continue;
          }

          // Respect unselected rows or explicit skips
          if (!row.selected || row.resolution === 'skip') {
            if (row.duplicateStatus !== 'none') {
              duplicateCount++;
            } else {
              rowErrorsToRecord.push({
                row_number: row.rowNumber,
                source_value: row.sourceValue,
                error_message: 'Row skipped by administrator before import.',
              });
            }
            continue;
          }

          // Intra-commit duplicate guard unless administrator explicitly chose create_separate
          const effectiveAsin = (row.asin || row.urlAsin || '').toUpperCase();
          if (
            effectiveAsin &&
            committedAsins.has(effectiveAsin) &&
            row.resolution !== 'create_separate'
          ) {
            duplicateCount++;
            continue;
          }

          if (effectiveAsin) {
            committedAsins.add(effectiveAsin);
          }

          const needsReview =
            row.reviewReasons.length > 0 ||
            row.imageStatus === 'missing' ||
            !row.product_name ||
            row.affiliateStatus !== 'valid';

          if (needsReview) reviewCount++;
          rowsToSave.push({ row, effectiveAsin, needsReview });
        }

        for (let i = 0; i < rowsToSave.length; i += SAVE_CONCURRENCY) {
          const slice = rowsToSave.slice(i, i + SAVE_CONCURRENCY);
          await Promise.all(
            slice.map(async ({ row, effectiveAsin, needsReview }) => {
              try {
                const isExplicitUpdate =
                  row.resolution === 'update' && Boolean(row.duplicateMatch?.id);
                const existingMatch = isExplicitUpdate
                  ? params.existingProducts.find((p) => p.id === row.duplicateMatch?.id)
                  : undefined;

                const saved = await saveProduct({
                  id: isExplicitUpdate ? existingMatch?.id : undefined,
                  slug:
                    isExplicitUpdate && existingMatch
                      ? existingMatch.slug
                      : row.resolution === 'create_separate' && row.product_name
                      ? `${row.product_name
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/(^-|-$)/g, '')}-${Date.now().toString(36).slice(-4)}-${Math.random()
                          .toString(36)
                          .slice(2, 5)}`
                      : undefined,
                  name: row.product_name || existingMatch?.name || '',
                  description: row.description || existingMatch?.description || '',
                  category_id: row.category_id || existingMatch?.category_id || 'cat-1',
                  asin: effectiveAsin || existingMatch?.asin || '',
                  amazon_affiliate_url: row.amazon_affiliate_url,
                  image_url: row.image_url || existingMatch?.image_url || '',
                  image_alt: row.image_alt || row.product_name || existingMatch?.image_alt || '',
                  image_source: row.image_url
                    ? row.image_url.includes('supabase') || row.image_url.startsWith('/uploads')
                      ? 'uploaded'
                      : sourceType === 'amazon_link_import'
                      ? 'amazon_creators_api'
                      : 'csv_import'
                    : 'none',
                  image_retrieval_status: row.image_url ? 'verified' : 'missing',
                  editorial_note: row.editorial_note || existingMatch?.editorial_note || '',
                  best_for: row.best_for || existingMatch?.best_for || '',
                  featured: row.featured,
                  // CRITICAL: Imported products MUST initially be drafts (is_published: false) pending review.
                  is_published: false,
                  needs_review: needsReview,
                  review_notes: row.reviewReasons.join(' | '),
                  import_job_id: job.id,
                  source_type: sourceType,
                  price_amount: row.price_amount ?? existingMatch?.price_amount ?? null,
                  created_at: existingMatch?.created_at,
                });

                importedProducts.push(saved);
                successCount++;
              } catch (err: any) {
                if (effectiveAsin) {
                  committedAsins.delete(effectiveAsin);
                }
                rowErrorsToRecord.push({
                  row_number: row.rowNumber,
                  source_value: row.sourceValue,
                  error_message: err?.message || 'Unexpected database error while saving row.',
                });
              }
            })
          );
        }
      }

      const savedErrors = await addImportErrors(job.id, rowErrorsToRecord);
      const failedCount = rowErrorsToRecord.length;

      let finalStatus: ProductImportJob['status'] = 'completed';
      if (successCount === 0 && failedCount > 0) {
        finalStatus = 'failed';
      } else if (failedCount > 0) {
        finalStatus = 'partial';
      }

      const completedJob = await updateImportJob(job.id, {
        successful_rows: successCount,
        failed_rows: failedCount,
        duplicate_rows: duplicateCount,
        review_rows: reviewCount,
        status: finalStatus,
        completed_at: new Date().toISOString(),
        summary: {
          total_rows: validatedRows.length,
          successful_rows: successCount,
          duplicate_rows: duplicateCount,
          review_rows: reviewCount,
          missing_images: missingImageCount,
          missing_affiliate_urls: missingAffiliateCount,
          failed_rows: failedCount,
        },
      });

      const finalJob = {
        ...(completedJob || job),
        errors: savedErrors,
      };

      await logAutomationEvent({
        event_type: 'bulk_import',
        source: params.adminUserId || 'admin',
        status: failedCount > 0 ? (successCount > 0 ? 'warning' : 'error') : 'success',
        message: `Bulk import (${params.importMethod}) finished: ${successCount} saved as drafts, ${duplicateCount} duplicates, ${failedCount} failed.`,
        entity_type: 'product_import_job',
        entity_id: finalJob.id,
      });

      try {
        await N8nService.emitEvent('bulk_import_completed', {
          job: finalJob,
          importedCount: importedProducts.length,
        });
      } catch {
        // Non-blocking event dispatch
      }

      return {
        job: finalJob,
        importedProducts,
        errors: savedErrors,
        duplicateSubmissionPrevented: false,
      };
    } finally {
      activeSubmissionHashes.delete(submissionHash);
    }
  }

  /**
   * Generates a formula-injection-safe CSV report of import errors.
   */
  public static generateErrorsCsv(errors: ProductImportError[]): string {
    const header = 'row_number,source_value,error_message,created_at';
    const lines = errors.map((e) =>
      [
        escapeCsvCell(e.row_number),
        escapeCsvCell(e.source_value),
        escapeCsvCell(e.error_message),
        escapeCsvCell(e.created_at),
      ].join(',')
    );
    return [header, ...lines].join('\n');
  }
}
