import {
  AmazonProductProvider,
  BulkImportPreviewRow,
  Category,
  Product,
} from '../types';
import { DuplicateDetectionService } from './DuplicateDetectionService';
import {
  isAllowedAmazonRedirectHost,
  isAmazonShortLinkHost,
  mapToExistingCategory,
  sanitizeText,
  validateAmazonAffiliateUrl,
} from './ProductValidationService';

export const MAX_LINK_IMPORT_COUNT = 250;

/**
 * Future Amazon Creators API provider hook (Section 13).
 * Intentionally unimplemented until official API access is enabled — never simulates responses.
 */
export class FutureAmazonCreatorsProvider implements AmazonProductProvider {
  public readonly providerName = 'Amazon Creators API';

  public isConfigured(): boolean {
    return false;
  }

  public async lookupByAsin(_asin: string): Promise<Partial<Product> | null> {
    return null;
  }
}

export class AmazonLinkImportService {
  private provider: AmazonProductProvider;

  constructor(provider?: AmazonProductProvider) {
    this.provider = provider || new FutureAmazonCreatorsProvider();
  }

  /**
   * Parse multi-line text or .txt content into trimmed non-empty URL lines.
   */
  public static parseLinksText(rawText: string): string[] {
    const clean = sanitizeText(rawText, 250000);
    if (!clean) return [];
    return clean
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'));
  }

  /**
   * Safely resolves Amazon short links (amzn.to, amzn.in, link.amazon) with SSRF domain allowlisting.
   */
  public static async resolveShortLink(
    shortUrl: string,
    maxHops = 5
  ): Promise<{ resolvedUrl: string | null; attempted: boolean }> {
    let currentUrl = shortUrl;
    let attempted = false;

    for (let hop = 0; hop < maxHops; hop++) {
      let parsed: URL;
      try {
        parsed = new URL(currentUrl);
      } catch {
        return { resolvedUrl: null, attempted };
      }

      if (!isAllowedAmazonRedirectHost(parsed.hostname)) {
        return { resolvedUrl: null, attempted };
      }

      attempted = true;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);

      try {
        const res = await fetch(currentUrl, {
          method: 'HEAD',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': 'HOMELY-LinkVerifier/1.0',
          },
        });
        clearTimeout(timeout);

        const location = res.headers.get('location');
        if (location && res.status >= 300 && res.status < 400) {
          const nextUrl = new URL(location, currentUrl).toString();
          const nextParsed = new URL(nextUrl);
          if (!isAllowedAmazonRedirectHost(nextParsed.hostname)) {
            return { resolvedUrl: null, attempted };
          }
          currentUrl = nextUrl;
          continue;
        }

        // If HEAD returned non-redirect or 405, try a lightweight GET without downloading body
        if (res.status === 405) {
          const getCtrl = new AbortController();
          const getTimeout = setTimeout(() => getCtrl.abort(), 3500);
          const getRes = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            signal: getCtrl.signal,
            headers: { 'User-Agent': 'HOMELY-LinkVerifier/1.0' },
          });
          clearTimeout(getTimeout);
          const getLoc = getRes.headers.get('location');
          if (getLoc && getRes.status >= 300 && getRes.status < 400) {
            const nextUrl = new URL(getLoc, currentUrl).toString();
            const nextParsed = new URL(nextUrl);
            if (!isAllowedAmazonRedirectHost(nextParsed.hostname)) {
              return { resolvedUrl: null, attempted };
            }
            currentUrl = nextUrl;
            continue;
          }
        }

        // Reached terminal URL
        return {
          resolvedUrl: currentUrl !== shortUrl ? currentUrl : null,
          attempted,
        };
      } catch {
        clearTimeout(timeout);
        return {
          resolvedUrl: currentUrl !== shortUrl ? currentUrl : null,
          attempted,
        };
      }
    }

    return {
      resolvedUrl: currentUrl !== shortUrl ? currentUrl : null,
      attempted,
    };
  }

  /**
   * Process an array of Amazon URLs into preview draft rows.
   * Never invents product names, descriptions, images, prices, or tracking IDs.
   */
  public async buildPreview(params: {
    links: string[];
    existingProducts: Product[];
    categories: Category[];
    expectedPartnerTag?: string;
    resolveShortLinks?: boolean;
  }): Promise<BulkImportPreviewRow[]> {
    const {
      links,
      existingProducts,
      categories,
      expectedPartnerTag,
      resolveShortLinks = true,
    } = params;

    if (links.length > MAX_LINK_IMPORT_COUNT) {
      throw new Error(
        `Too many links in a single batch (${links.length}). Maximum supported is ${MAX_LINK_IMPORT_COUNT} links per batch.`
      );
    }

    const previewRows: BulkImportPreviewRow[] = new Array(links.length);
    const concurrency = 5;
    let cursor = 0;

    const processOne = async (index: number) => {
      const rawUrl = links[index];
      const rowNumber = index + 1;

      let resolvedUrl: string | undefined;
      let redirectAttempted = false;

      try {
        const parsed = new URL(rawUrl);
        if (resolveShortLinks && isAmazonShortLinkHost(parsed.hostname)) {
          const resolution = await AmazonLinkImportService.resolveShortLink(rawUrl);
          redirectAttempted = resolution.attempted;
          if (resolution.resolvedUrl) {
            resolvedUrl = resolution.resolvedUrl;
          }
        }
      } catch {
        // Invalid URL handled cleanly by validateAmazonAffiliateUrl below
      }

      const urlCheck = validateAmazonAffiliateUrl(rawUrl, {
        expectedPartnerTag,
        resolvedUrl,
        redirectAttempted,
      });

      const errors: string[] = [];
      const warnings: string[] = [];
      const reviewReasons: string[] = [];

      if (!urlCheck.validForSave) {
        errors.push(urlCheck.message);
      } else if (!urlCheck.validForPublish) {
        reviewReasons.push(urlCheck.message);
      }

      const asin = urlCheck.extractedAsin;
      if (!asin) {
        reviewReasons.push('ASIN could not be extracted from URL — manual ASIN verification needed.');
      }

      // Optional future API enrichment hook (returns null when Creators API is unconfigured)
      let enriched: Partial<Product> | null = null;
      if (asin && this.provider.isConfigured()) {
        enriched = await this.provider.lookupByAsin(asin);
      }

      const productName = enriched?.name || '';
      const description = enriched?.description || '';
      const imageUrl = enriched?.image_url || '';
      const priceAmount = enriched?.price_amount ?? null;

      if (!productName) {
        reviewReasons.push('Product name is blank — requires manual completion before publishing.');
      }
      if (!imageUrl) {
        reviewReasons.push('Product image is missing — upload exact product photo before publishing.');
      }

      const catMap = mapToExistingCategory('', productName, description, categories);
      if (catMap.confidence === 'unmatched') {
        reviewReasons.push('Category defaults to Home Decor — verify category manually.');
      }

      previewRows[index] = {
        rowNumber,
        sourceValue: rawUrl,
        product_name: productName,
        description,
        rawCategory: '',
        category_id: catMap.category_id,
        category_name: catMap.category_name,
        category_confidence: catMap.confidence,
        image_url: imageUrl,
        image_alt: productName,
        amazon_product_url: resolvedUrl || '',
        amazon_affiliate_url: urlCheck.normalizedUrl || rawUrl,
        asin,
        urlAsin: asin,
        price_amount: priceAmount,
        rawPrice: priceAmount !== null ? String(priceAmount) : '',
        editorial_note: '',
        best_for: '',
        featured: false,
        requested_publish: false,
        affiliateStatus: urlCheck.status,
        affiliateMessage: urlCheck.message,
        imageStatus: imageUrl ? 'valid' : 'missing',
        duplicateStatus: 'none',
        resolution: 'create',
        selected: errors.length === 0,
        importStatus: errors.length > 0 ? 'invalid' : 'needs_review',
        errors,
        warnings,
        reviewReasons,
        redirectResolved: Boolean(resolvedUrl),
        resolvedUrl,
      };
    };

    const workers = Array.from({ length: Math.min(concurrency, links.length) }, async () => {
      while (cursor < links.length) {
        const idx = cursor++;
        await processOne(idx);
      }
    });
    await Promise.all(workers);

    const detector = new DuplicateDetectionService(existingProducts);
    return detector.annotateBatch(previewRows);
  }
}
