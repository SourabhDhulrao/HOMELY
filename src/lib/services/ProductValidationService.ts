import { AffiliateValidationStatus, Category } from '../types';

const ASIN_REGEX = /^[A-Z0-9]{10}$/;

const AMAZON_INDIA_PRODUCT_HOSTS = new Set([
  'amazon.in',
  'www.amazon.in',
  'm.amazon.in',
  'smile.amazon.in',
]);

const AMAZON_SHORTLINK_HOSTS = new Set([
  'amzn.to',
  'www.amzn.to',
  'amzn.in',
  'www.amzn.in',
  'amzn.eu',
  'www.amzn.eu',
  'a.co',
  'link.amazon',
  'www.link.amazon',
]);

/**
 * Strip unsafe control characters and neutralize whitespace.
 * Never evaluates formulas.
 */
export function sanitizeText(value: unknown, maxLength = 5000): string {
  if (value === null || value === undefined) return '';
  let str = String(value)
    .replace(/\u0000/g, '')
    .replace(/[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim();

  if (str.length > maxLength) {
    str = str.slice(0, maxLength);
  }
  return str;
}

/**
 * Detect potential spreadsheet formula payloads in raw text cells.
 */
export function hasSpreadsheetFormulaPrefix(value: string): boolean {
  const trimmed = value.trimStart();
  if (!trimmed) return false;
  // Leading '=' or '+cmd|' / '@SUM' style formula syntax
  return /^(=|\+(?![0-9.])|@(?=[A-Za-z]))/.test(trimmed);
}

export function sanitizeSpreadsheetCellText(value: unknown, maxLength = 5000): {
  text: string;
  formulaStripped: boolean;
} {
  const raw = sanitizeText(value, maxLength);
  if (!raw) return { text: '', formulaStripped: false };

  if (hasSpreadsheetFormulaPrefix(raw)) {
    return {
      text: raw.replace(/^[=+@]+/, '').trim(),
      formulaStripped: true,
    };
  }
  return { text: raw, formulaStripped: false };
}

/**
 * Neutralize CSV formula injection and properly escape quotes for downloadable CSV reports.
 */
export function escapeCsvCell(value: unknown): string {
  const str = sanitizeText(value, 10000);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function isValidAsin(asin: string): boolean {
  return ASIN_REGEX.test(asin.trim().toUpperCase());
}

/**
 * Extract 10-character Amazon ASIN from recognized Amazon India URL formats.
 * Never invents an ASIN if none exists in the URL.
 */
export function extractAsinFromUrl(urlString: string): string {
  if (!urlString || typeof urlString !== 'string') return '';
  const trimmed = urlString.trim();
  if (!trimmed) return '';

  try {
    const url = new URL(trimmed);
    const path = url.pathname;

    const patterns = [
      /\/dp\/([A-Za-z0-9]{10})(?:[/?#]|$)/i,
      /\/gp\/product\/([A-Za-z0-9]{10})(?:[/?#]|$)/i,
      /\/gp\/aw\/d\/([A-Za-z0-9]{10})(?:[/?#]|$)/i,
      /\/exec\/obidos\/ASIN\/([A-Za-z0-9]{10})(?:[/?#]|$)/i,
      /\/product\/([A-Za-z0-9]{10})(?:[/?#]|$)/i,
    ];

    for (const pattern of patterns) {
      const match = path.match(pattern);
      if (match && match[1]) {
        return match[1].toUpperCase();
      }
    }

    // Check query parameters (e.g. pd_rd_i, asin)
    const paramCandidates = [
      url.searchParams.get('asin'),
      url.searchParams.get('ASIN'),
      url.searchParams.get('pd_rd_i'),
    ];
    for (const candidate of paramCandidates) {
      if (candidate && isValidAsin(candidate)) {
        return candidate.toUpperCase();
      }
    }

    return '';
  } catch {
    return '';
  }
}

export function isAmazonShortLinkHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    AMAZON_SHORTLINK_HOSTS.has(h) ||
    h.endsWith('.amzn.to') ||
    h.endsWith('.amzn.in') ||
    h.endsWith('.amzn.eu') ||
    h.endsWith('.link.amazon')
  );
}

export function isAmazonIndiaProductHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return AMAZON_INDIA_PRODUCT_HOSTS.has(h) || h.endsWith('.amazon.in');
}

export function isAllowedAmazonRedirectHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    isAmazonIndiaProductHost(h) ||
    isAmazonShortLinkHost(h) ||
    h === 'amazon.com' ||
    h.endsWith('.amazon.com')
  );
}

export interface AmazonUrlValidationResult {
  validForSave: boolean;
  validForPublish: boolean;
  status: AffiliateValidationStatus;
  message: string;
  isShortLink: boolean;
  isLinkAmazon: boolean;
  extractedAsin: string;
  trackingTag: string;
  normalizedUrl: string;
}

export function getExpectedPartnerTag(): string {
  return (
    process.env.AMAZON_PARTNER_TAG ||
    process.env.NEXT_PUBLIC_AMAZON_PARTNER_TAG ||
    'homelyindia-21'
  ).trim();
}

/**
 * Validate an Amazon India URL or Affiliate URL without inventing tracking tags or ASINs.
 */
export function validateAmazonAffiliateUrl(
  rawUrl: string,
  options?: {
    expectedPartnerTag?: string;
    resolvedUrl?: string;
    redirectAttempted?: boolean;
  }
): AmazonUrlValidationResult {
  const trimmed = sanitizeText(rawUrl, 2000);
  if (!trimmed) {
    return {
      validForSave: false,
      validForPublish: false,
      status: 'missing_url',
      message: 'Amazon affiliate URL is missing. Provide a valid Associates-generated URL.',
      isShortLink: false,
      isLinkAmazon: false,
      extractedAsin: '',
      trackingTag: '',
      normalizedUrl: '',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      validForSave: false,
      validForPublish: false,
      status: 'invalid_url',
      message: 'Invalid URL format.',
      isShortLink: false,
      isLinkAmazon: false,
      extractedAsin: '',
      trackingTag: '',
      normalizedUrl: trimmed,
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      validForSave: false,
      validForPublish: false,
      status: 'invalid_url',
      message: 'URL must use http:// or https://.',
      isShortLink: false,
      isLinkAmazon: false,
      extractedAsin: '',
      trackingTag: '',
      normalizedUrl: trimmed,
    };
  }

  const host = parsed.hostname.toLowerCase();
  const isShort = isAmazonShortLinkHost(host);
  const isLinkAmazon = host === 'link.amazon' || host.endsWith('.link.amazon');
  const isIndiaHost = isAmazonIndiaProductHost(host);

  if (!isShort && !isIndiaHost) {
    return {
      validForSave: false,
      validForPublish: false,
      status: 'invalid_url',
      message: `Unsupported domain "${host}". Must be an Amazon India (amazon.in) or approved short link (amzn.to / amzn.in).`,
      isShortLink: false,
      isLinkAmazon: false,
      extractedAsin: '',
      trackingTag: '',
      normalizedUrl: trimmed,
    };
  }

  const targetUrlToInspect = options?.resolvedUrl || trimmed;
  let inspectedUrl: URL = parsed;
  try {
    inspectedUrl = new URL(targetUrlToInspect);
  } catch {
    inspectedUrl = parsed;
  }

  const inspectedHost = inspectedUrl.hostname.toLowerCase();
  const resolvedToIndia = isAmazonIndiaProductHost(inspectedHost);
  const extractedAsin = extractAsinFromUrl(targetUrlToInspect);
  const trackingTag = (inspectedUrl.searchParams.get('tag') || '').trim();
  const expectedTag = (options?.expectedPartnerTag || getExpectedPartnerTag()).trim();

  // Handle short links (amzn.to, amzn.in, link.amazon)
  if (isShort) {
    // If redirect was resolved to a final destination:
    if (options?.resolvedUrl) {
      if (!resolvedToIndia) {
        return {
          validForSave: false,
          validForPublish: false,
          status: 'invalid_url',
          message: `Short link resolved to "${inspectedHost}", not an Amazon India product page.`,
          isShortLink: true,
          isLinkAmazon,
          extractedAsin: '',
          trackingTag: '',
          normalizedUrl: trimmed,
        };
      }
      if (!extractedAsin) {
        return {
          validForSave: isLinkAmazon ? false : true,
          validForPublish: false,
          status: 'unresolved_shortlink',
          message:
            'Short link resolved to Amazon India, but no product ASIN was found. Review destination URL.',
          isShortLink: true,
          isLinkAmazon,
          extractedAsin: '',
          trackingTag,
          normalizedUrl: trimmed,
        };
      }
      if (!trackingTag) {
        return {
          validForSave: true,
          validForPublish: false,
          status: 'missing_tag',
          message:
            'Resolved destination is missing an Associates tracking ID (?tag=). Please verify this is an Associates link.',
          isShortLink: true,
          isLinkAmazon,
          extractedAsin,
          trackingTag: '',
          normalizedUrl: trimmed,
        };
      }
      if (expectedTag && trackingTag.toLowerCase() !== expectedTag.toLowerCase()) {
        return {
          validForSave: true,
          validForPublish: false,
          status: 'different_tag',
          message: `Resolved Associates tag "${trackingTag}" differs from configured partner ID "${expectedTag}".`,
          isShortLink: true,
          isLinkAmazon,
          extractedAsin,
          trackingTag,
          normalizedUrl: trimmed,
        };
      }
      return {
        validForSave: true,
        validForPublish: true,
        status: 'valid',
        message: 'Short link verified to Amazon India product with matching Associates tag.',
        isShortLink: true,
        isLinkAmazon,
        extractedAsin,
        trackingTag,
        normalizedUrl: trimmed,
      };
    }

    // Unresolved short link:
    if (isLinkAmazon) {
      // Do not assume every link.amazon URL is a product URL or affiliate URL
      return {
        validForSave: true,
        validForPublish: false,
        status: 'unresolved_shortlink',
        message:
          'link.amazon URL could not be verified automatically. Confirm destination is an Amazon India product & affiliate link.',
        isShortLink: true,
        isLinkAmazon: true,
        extractedAsin: '',
        trackingTag: '',
        normalizedUrl: trimmed,
      };
    }

    // amzn.to / amzn.in shortlink (preserved as provided; flagged for review if ASIN unresolved)
    return {
      validForSave: true,
      validForPublish: false,
      status: 'unresolved_shortlink',
      message: options?.redirectAttempted
        ? 'Short link redirect could not be resolved automatically. Verify ASIN & destination manually.'
        : 'Amazon short link detected. Resolve or manually confirm ASIN before publishing.',
      isShortLink: true,
      isLinkAmazon: false,
      extractedAsin: '',
      trackingTag: '',
      normalizedUrl: trimmed,
    };
  }

  // Standard amazon.in URL:
  // Check Associates tag WITHOUT inventing one
  if (!trackingTag) {
    return {
      validForSave: true,
      validForPublish: false,
      status: 'missing_tag',
      message:
        'Missing Associates tracking parameter (?tag=...). Ordinary Amazon product links cannot be published without an Associates-generated URL.',
      isShortLink: false,
      isLinkAmazon: false,
      extractedAsin,
      trackingTag: '',
      normalizedUrl: trimmed,
    };
  }

  if (expectedTag && trackingTag.toLowerCase() !== expectedTag.toLowerCase()) {
    return {
      validForSave: true,
      validForPublish: false,
      status: 'different_tag',
      message: `Tracking tag "${trackingTag}" differs from expected Associates ID "${expectedTag}". Review before publishing.`,
      isShortLink: false,
      isLinkAmazon: false,
      extractedAsin,
      trackingTag,
      normalizedUrl: trimmed,
    };
  }

  if (!extractedAsin) {
    return {
      validForSave: true,
      validForPublish: false,
      status: 'unresolved_shortlink',
      message: 'Valid Amazon India tracking link, but no product ASIN (/dp/ASIN) was detected in URL.',
      isShortLink: false,
      isLinkAmazon: false,
      extractedAsin: '',
      trackingTag,
      normalizedUrl: trimmed,
    };
  }

  return {
    validForSave: true,
    validForPublish: true,
    status: 'valid',
    message: 'Verified Amazon India Associates link.',
    isShortLink: false,
    isLinkAmazon: false,
    extractedAsin,
    trackingTag,
    normalizedUrl: trimmed,
  };
}

/**
 * Parse and validate positive INR price values (accepts "₹1,299", "999", "499.00").
 */
export function parsePositiveInrPrice(rawPrice: unknown): {
  valid: boolean;
  amount: number | null;
  rawText: string;
  error?: string;
} {
  if (rawPrice === null || rawPrice === undefined) {
    return { valid: true, amount: null, rawText: '' };
  }
  const rawText = sanitizeText(rawPrice, 50);
  if (!rawText) {
    return { valid: true, amount: null, rawText: '' };
  }

  const cleaned = rawText
    .replace(/₹/g, '')
    .replace(/rs\.?/gi, '')
    .replace(/inr/gi, '')
    .replace(/,/g, '')
    .trim();

  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
    return {
      valid: false,
      amount: null,
      rawText,
      error: `Invalid price "${rawText}". Must be a positive INR number.`,
    };
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) {
    return {
      valid: false,
      amount: null,
      rawText,
      error: `Price "${rawText}" must be greater than zero.`,
    };
  }

  if (num > 10000000) {
    return {
      valid: false,
      amount: null,
      rawText,
      error: `Price "${rawText}" exceeds reasonable catalog limit.`,
    };
  }

  return { valid: true, amount: Math.round(num * 100) / 100, rawText };
}

/**
 * Validate product image URL (empty allowed as draft with placeholder, rejects javascript/data/invalid URLs).
 */
export function validateProductImageUrl(rawImageUrl: unknown): {
  status: 'valid' | 'missing' | 'invalid_url';
  url: string;
  error?: string;
} {
  const trimmed = sanitizeText(rawImageUrl, 2000);
  if (!trimmed) {
    return { status: 'missing', url: '' };
  }

  if (trimmed.startsWith('/uploads/')) {
    return { status: 'valid', url: trimmed };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        status: 'invalid_url',
        url: '',
        error: 'Image URL must use http:// or https://.',
      };
    }
    return { status: 'valid', url: trimmed };
  } catch {
    return {
      status: 'invalid_url',
      url: '',
      error: `Invalid image URL "${trimmed}".`,
    };
  }
}

export function parseBooleanFlag(val: unknown, defaultValue = false): boolean {
  if (typeof val === 'boolean') return val;
  const str = sanitizeText(val, 20).toLowerCase();
  if (!str) return defaultValue;
  if (['true', '1', 'yes', 'y'].includes(str)) return true;
  if (['false', '0', 'no', 'n'].includes(str)) return false;
  return defaultValue;
}

function normalizeLabel(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const CATEGORY_KEYWORD_RULES: Array<{ targetSlug: string; keywords: string[] }> = [
  {
    targetSlug: 'wardrobe-organization',
    keywords: [
      'wardrobe',
      'closet',
      'saree',
      'hanger',
      'hangers',
      'garment',
      'clothes organizer',
      'drawer divider',
    ],
  },
  {
    targetSlug: 'kitchen-essentials',
    keywords: [
      'kitchen',
      'vegetable chopper',
      'chopper',
      'electric kettle',
      'kettle',
      'kitchen appliances',
      'cookware',
      'oil dispenser',
      'spice',
      'pantry jar',
      'glass jar',
      'cutlery',
      'mug',
      'bowl',
    ],
  },
  {
    targetSlug: 'lamps-lighting',
    keywords: [
      'lamp',
      'lamps',
      'lighting',
      'sconce',
      'lantern',
      'table lamp',
      'floor lamp',
      'pendant light',
    ],
  },
  {
    targetSlug: 'wall-decor',
    keywords: [
      'wall decor',
      'wall art',
      'wall hanging',
      'mirror',
      'photo frame',
      'floating shelf',
      'wall shelf',
      'tapestry',
    ],
  },
  {
    targetSlug: 'small-space-solutions',
    keywords: [
      'small space',
      'compact',
      'rental',
      'adhesive hook',
      'wall hook',
      'over door',
      'narrow cart',
      'rolling cart',
      'gap organizer',
    ],
  },
  {
    targetSlug: 'desk-organization',
    keywords: [
      'desk',
      'study',
      'workspace',
      'cable management',
      'laptop stand',
      'pen stand',
      'desk mat',
    ],
  },
  {
    targetSlug: 'home-organization',
    keywords: [
      'storage and organization',
      'storage containers',
      'storage container',
      'home organization',
      'organizer',
      'storage bin',
      'storage basket',
      'laundry basket',
      'fridge organizer',
      'storage',
    ],
  },
  {
    targetSlug: 'home-decor',
    keywords: [
      'home decor',
      'seasonal decor',
      'christmas',
      'festive',
      'fairy lights',
      'fairy light',
      'bedroom and living',
      'bedroom',
      'living room',
      'blanket',
      'blankets',
      'throw',
      'cushion',
      'vase',
      'ceramic',
      'candle',
      'decor',
    ],
  },
];

/**
 * Map imported category / product title to an existing HOMELY category without creating duplicates.
 */
export function mapToExistingCategory(
  rawCategory: string,
  productName: string,
  description: string,
  existingCategories: Category[]
): {
  category_id: string;
  category_name: string;
  confidence: 'exact' | 'mapped' | 'unmatched';
} {
  const fallback = existingCategories[0] || {
    id: 'cat-1',
    name: 'Home Decor',
    slug: 'home-decor',
    description: '',
    image_url: '',
    is_active: true,
  };

  const normRaw = normalizeLabel(rawCategory);

  // 1. Direct match by id, slug, or normalized name
  if (normRaw) {
    const exactMatch = existingCategories.find(
      (c) =>
        c.id.toLowerCase() === rawCategory.trim().toLowerCase() ||
        c.slug.toLowerCase() === rawCategory.trim().toLowerCase() ||
        normalizeLabel(c.name) === normRaw ||
        normalizeLabel(c.slug) === normRaw
    );
    if (exactMatch) {
      return {
        category_id: exactMatch.id,
        category_name: exactMatch.name,
        confidence: 'exact',
      };
    }
  }

  // 2. Keyword/synonym mapping using rawCategory first, then title + description
  const searchPool = normRaw || normalizeLabel(`${productName} ${description}`);
  if (searchPool) {
    for (const rule of CATEGORY_KEYWORD_RULES) {
      if (rule.keywords.some((kw) => searchPool.includes(kw))) {
        const matchedCat = existingCategories.find((c) => c.slug === rule.targetSlug);
        if (matchedCat) {
          return {
            category_id: matchedCat.id,
            category_name: matchedCat.name,
            confidence: 'mapped',
          };
        }
      }
    }
  }

  // Try matching title/description if rawCategory existed but wasn't matched directly
  if (normRaw && (productName || description)) {
    const fallbackPool = normalizeLabel(`${productName} ${description}`);
    for (const rule of CATEGORY_KEYWORD_RULES) {
      if (rule.keywords.some((kw) => fallbackPool.includes(kw))) {
        const matchedCat = existingCategories.find((c) => c.slug === rule.targetSlug);
        if (matchedCat) {
          return {
            category_id: matchedCat.id,
            category_name: matchedCat.name,
            confidence: 'mapped',
          };
        }
      }
    }
  }

  return {
    category_id: fallback.id,
    category_name: fallback.name,
    confidence: 'unmatched',
  };
}
