import { BulkImportPreviewRow, DuplicateMatchInfo, Product } from '../types';

export function normalizeUrlForComparison(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    const u = new URL(rawUrl.trim());
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const path = u.pathname.replace(/\/+$/, '');
    // Keep full path for short links, or normalized ASIN path for amazon.in
    return `${host}${path}`.toLowerCase();
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

export class DuplicateDetectionService {
  private byAsin = new Map<string, Product>();
  private byUrl = new Map<string, Product>();
  private bySlug = new Map<string, Product>();

  constructor(existingProducts: Product[]) {
    for (const prod of existingProducts) {
      if (prod.asin && prod.asin.trim()) {
        const key = prod.asin.trim().toUpperCase();
        if (!this.byAsin.has(key)) {
          this.byAsin.set(key, prod);
        }
      }
      if (prod.amazon_affiliate_url && prod.amazon_affiliate_url.trim()) {
        const urlKey = normalizeUrlForComparison(prod.amazon_affiliate_url);
        if (urlKey && !this.byUrl.has(urlKey)) {
          this.byUrl.set(urlKey, prod);
        }
      }
      if (prod.slug && prod.slug.trim()) {
        const slugKey = prod.slug.trim().toLowerCase();
        if (!this.bySlug.has(slugKey)) {
          this.bySlug.set(slugKey, prod);
        }
      }
    }
  }

  public findExistingProduct(params: {
    asin?: string;
    amazon_affiliate_url?: string;
    product_name?: string;
  }): DuplicateMatchInfo | undefined {
    const asin = (params.asin || '').trim().toUpperCase();
    let matched: Product | undefined;

    if (asin) {
      matched = this.byAsin.get(asin);
    }

    if (!matched && params.amazon_affiliate_url) {
      const urlKey = normalizeUrlForComparison(params.amazon_affiliate_url);
      if (urlKey) {
        matched = this.byUrl.get(urlKey);
      }
    }

    if (!matched && params.product_name) {
      const slugKey = params.product_name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      if (slugKey) {
        matched = this.bySlug.get(slugKey);
      }
    }

    if (!matched) return undefined;

    return {
      id: matched.id,
      name: matched.name || `Draft (${matched.asin || matched.id})`,
      slug: matched.slug,
      asin: matched.asin,
      is_published: matched.is_published,
      amazon_affiliate_url: matched.amazon_affiliate_url,
      image_url: matched.image_url,
    };
  }

  /**
   * Annotates an entire preview batch for both database duplicates and intra-batch duplicates.
   */
  public annotateBatch(rows: BulkImportPreviewRow[]): BulkImportPreviewRow[] {
    const seenAsinRows = new Map<string, number[]>();
    const seenUrlRows = new Map<string, number[]>();

    for (const row of rows) {
      const asinKey = (row.asin || row.urlAsin || '').trim().toUpperCase();
      if (asinKey) {
        const list = seenAsinRows.get(asinKey) || [];
        list.push(row.rowNumber);
        seenAsinRows.set(asinKey, list);
      }
      if (row.amazon_affiliate_url) {
        const urlKey = normalizeUrlForComparison(row.amazon_affiliate_url);
        if (urlKey) {
          const list = seenUrlRows.get(urlKey) || [];
          list.push(row.rowNumber);
          seenUrlRows.set(urlKey, list);
        }
      }
    }

    return rows.map((row) => {
      const effectiveAsin = (row.asin || row.urlAsin || '').trim().toUpperCase();
      const existingMatch = this.findExistingProduct({
        asin: effectiveAsin,
        amazon_affiliate_url: row.amazon_affiliate_url,
        product_name: row.product_name,
      });

      const inBatchRowSet = new Set<number>();
      if (effectiveAsin) {
        for (const rNum of seenAsinRows.get(effectiveAsin) || []) {
          if (rNum !== row.rowNumber) inBatchRowSet.add(rNum);
        }
      }
      if (row.amazon_affiliate_url) {
        const urlKey = normalizeUrlForComparison(row.amazon_affiliate_url);
        for (const rNum of seenUrlRows.get(urlKey) || []) {
          if (rNum !== row.rowNumber) inBatchRowSet.add(rNum);
        }
      }

      const duplicateRowNumbers = Array.from(inBatchRowSet).sort((a, b) => a - b);
      // Flag intra-batch duplicate on subsequent rows (keep first occurrence primary unless it's in DB)
      const isSecondInFile = duplicateRowNumbers.some((n) => n < row.rowNumber);

      let duplicateStatus: BulkImportPreviewRow['duplicateStatus'] = 'none';
      if (existingMatch && isSecondInFile) {
        duplicateStatus = 'existing_and_in_file';
      } else if (existingMatch) {
        duplicateStatus = 'existing_product';
      } else if (isSecondInFile) {
        duplicateStatus = 'in_file_duplicate';
      }

      const isDuplicate = duplicateStatus !== 'none';
      const warnings = [...row.warnings];
      if (existingMatch) {
        warnings.push(
          `Matches existing ${existingMatch.is_published ? 'published' : 'draft'} product "${existingMatch.name}"${existingMatch.asin ? ` (ASIN: ${existingMatch.asin})` : ''}.`
        );
      }
      if (isSecondInFile) {
        warnings.push(
          `Duplicate of earlier row(s) #${duplicateRowNumbers.filter((n) => n < row.rowNumber).join(', ')} in this import.`
        );
      }

      let importStatus = row.importStatus;
      if (row.errors.length > 0) {
        importStatus = 'invalid';
      } else if (isDuplicate) {
        importStatus = 'duplicate';
      } else if (row.reviewReasons.length > 0) {
        importStatus = 'needs_review';
      } else {
        importStatus = 'valid';
      }

      return {
        ...row,
        duplicateStatus,
        duplicateMatch: existingMatch,
        duplicateRowNumbers,
        resolution: isDuplicate ? 'skip' : 'create',
        selected: row.errors.length === 0 && !isDuplicate,
        importStatus,
        warnings,
      };
    });
  }
}
