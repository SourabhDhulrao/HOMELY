import { Product } from '../types';
import { addDaysToIstDateKey, getIstDateKey, SPACED_IST_SLOTS } from './AutomationStoreService';
import { getSiteBaseUrl } from './PinterestService';

export interface PinterestPinPayloadItem {
  productId: string;
  asin: string;
  name: string;
  slug: string;
  title: string;
  description: string;
  keywords: string;
  category: string;
  priceInr: number | null;
  imageUrl: string;
  link: string;
  amazonAffiliateUrl: string;
  boardName: string;
}

export function resolveAbsoluteMediaUrl(imageUrl: string, siteBase: string = getSiteBaseUrl()): string {
  const raw = (imageUrl || '').trim();
  if (!raw) return '';
  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    return raw;
  }
  if (raw.startsWith('/')) {
    return `${siteBase}${raw}`;
  }
  return '';
}

export function buildPinterestPinMetadata(
  product: Product,
  boardName: string,
  siteBase: string = getSiteBaseUrl()
): PinterestPinPayloadItem {
  const cleanCategory = (product.category_name || 'Home Decor').trim();
  const title = (product.name || 'Curated Home Find').trim().slice(0, 100);
  const priceSnippet =
    product.price_amount !== null && product.price_amount !== undefined
      ? ` — ₹${Math.round(Number(product.price_amount))}`
      : '';
  const editorial = (product.editorial_note || product.description || '').trim();
  const rawDesc = editorial
    ? `${product.name}${priceSnippet}. ${editorial} Shop curated home essentials on HOMELY.`
    : `${product.name}${priceSnippet} — Thoughtfully curated ${cleanCategory.toLowerCase()} find on HOMELY.`;

  const description = rawDesc.replace(/\s+/g, ' ').trim().slice(0, 500);
  const keywords = [
    cleanCategory.toLowerCase(),
    'home decor',
    'indian home',
    'amazon india finds',
    'affordable home decor',
    'homely',
  ]
    .filter(Boolean)
    .join(', ');

  return {
    productId: product.id,
    asin: product.asin || '',
    name: product.name,
    slug: product.slug,
    title,
    description,
    keywords,
    category: cleanCategory,
    priceInr: product.price_amount ?? null,
    imageUrl: resolveAbsoluteMediaUrl(product.image_url, siteBase),
    link: `${siteBase}/product/${product.slug}`,
    amazonAffiliateUrl: product.amazon_affiliate_url || '',
    boardName: (boardName || 'HOMELY Finds').trim(),
  };
}

export function computeUtcScheduleTimestampForIndex(index: number): string {
  const dayOffset = Math.floor(index / SPACED_IST_SLOTS.length) + 1;
  const slotTime = SPACED_IST_SLOTS[index % SPACED_IST_SLOTS.length];
  const istDay = addDaysToIstDateKey(getIstDateKey(new Date()), dayOffset);
  const dt = new Date(`${istDay}T${slotTime}:00+05:30`);
  // Pinterest Bulk CSV expects UTC ISO datetime YYYY-MM-DDTHH:MM:SS
  return dt.toISOString().replace(/\.\d{3}Z$/, '');
}

export function escapeCsvCell(raw: string, guardFormula: boolean = true): string {
  let value = String(raw ?? '').replace(/\r?\n/g, ' ').trim();
  if (guardFormula && /^[=+\-@\t\r]/.test(value)) {
    value = `'${value}`;
  }
  return `"${value.replace(/"/g, '""')}"`;
}
