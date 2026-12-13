import { cache } from 'react';
import { INITIAL_CATEGORIES, INITIAL_PRODUCTS, INITIAL_ARTICLES } from './sampleData';
import {
  Product,
  Category,
  Article,
  FilterOptions,
  ProductImportJob,
  ProductImportError,
} from './types';
import {
  supabase,
  supabaseAdmin,
  isSupabaseConfigured,
  getSupabaseKeyDiagnostics,
} from './supabase';
import { getPinterestPinJobs } from './services/AutomationStoreService';

// In-memory runtime store used when Supabase is not configured or for local fallback
let memoryProducts: Product[] = [...INITIAL_PRODUCTS];
const deletedMemoryProductIds = new Set<string>();
const memoryCategories: Category[] = [...INITIAL_CATEGORIES];
let memoryArticles: Article[] = [...INITIAL_ARTICLES];
const memorySubscribers: string[] = [];
let memoryImportJobs: ProductImportJob[] = [];
let memoryImportErrors: ProductImportError[] = [];

// Avoid repeated seeding & category verification roundtrips in the same warm container
let hasAttemptedInitialSeed = false;
let hasEnsuredCategories = false;

function getReadClient() {
  return supabase || supabaseAdmin;
}

function getMemoryProductsList(): Product[] {
  const customOrEdited = memoryProducts.filter(
    (p) => !INITIAL_PRODUCTS.some((init) => init.id === p.id) && !deletedMemoryProductIds.has(p.id)
  );
  const base = INITIAL_PRODUCTS.filter((init) => !deletedMemoryProductIds.has(init.id)).map((init) => {
    const edited = memoryProducts.find((p) => p.id === init.id);
    return edited || init;
  });
  return [...customOrEdited, ...base];
}

function enrichProduct(item: any): Product {
  const cat = memoryCategories.find((c) => c.id === item.category_id);
  const images =
    Array.isArray(item.images) && item.images.length > 0
      ? item.images.filter((img: any) => typeof img === 'string' && img.trim().length > 0)
      : item.image_url && String(item.image_url).trim().length > 0
      ? [item.image_url]
      : [];

  const rawSpecs =
    item.specs && typeof item.specs === 'object' && !Array.isArray(item.specs)
      ? { ...item.specs }
      : undefined;
  const specPinUrl =
    rawSpecs && typeof rawSpecs._pinterest_pin_url === 'string'
      ? rawSpecs._pinterest_pin_url
      : '';
  if (rawSpecs && '_pinterest_pin_url' in rawSpecs) {
    delete rawSpecs._pinterest_pin_url;
  }
  const cleanSpecs = rawSpecs && Object.keys(rawSpecs).length > 0 ? rawSpecs : undefined;
  const pinUrl =
    (typeof item.pinterest_pin_url === 'string' ? item.pinterest_pin_url.trim() : '') ||
    specPinUrl.trim();

  return {
    ...item,
    image_url: typeof item.image_url === 'string' ? item.image_url : '',
    images,
    image_source: item.image_source || (item.image_url ? 'manual' : 'none'),
    image_license_info: item.image_license_info || '',
    image_retrieval_status:
      item.image_retrieval_status || (item.image_url ? 'verified' : 'missing'),
    allow_publish_without_image: Boolean(item.allow_publish_without_image),
    ai_description_generated: Boolean(item.ai_description_generated),
    needs_review: Boolean(item.needs_review),
    review_notes: item.review_notes || '',
    pinterest_pin_url: pinUrl || undefined,
    specs: cleanSpecs,
    category_name: item.category_name || cat?.name || 'Home Decor',
    category_slug: item.category_slug || cat?.slug || 'home-decor',
  };
}

function buildSpecsPayload(product: Product): Record<string, any> | null {
  const base =
    product.specs && typeof product.specs === 'object' ? { ...product.specs } : {};
  if (product.pinterest_pin_url && product.pinterest_pin_url.trim()) {
    base._pinterest_pin_url = product.pinterest_pin_url.trim();
  } else {
    delete base._pinterest_pin_url;
  }
  return Object.keys(base).length > 0 ? base : null;
}

async function attachPublishedPinUrls(items: Product[]): Promise<Product[]> {
  if (items.length === 0) return items;
  const missingPinIds = items
    .filter((p) => !(p.pinterest_pin_url && p.pinterest_pin_url.trim()))
    .map((p) => p.id);
  if (missingPinIds.length === 0) return items;

  try {
    const pinUrlByProduct = new Map<string, string>();
    if (isSupabaseConfigured && supabaseAdmin && missingPinIds.length <= 50) {
      const { data, error } = await supabaseAdmin
        .from('pinterest_pin_jobs')
        .select('product_id, pinterest_pin_id')
        .eq('status', 'published')
        .in('product_id', missingPinIds)
        .not('pinterest_pin_id', 'is', null);
      if (!error && data) {
        for (const row of data) {
          if (!row.pinterest_pin_id || pinUrlByProduct.has(row.product_id)) continue;
          const rawId = String(row.pinterest_pin_id).trim();
          const url =
            rawId.startsWith('http://') || rawId.startsWith('https://')
              ? rawId
              : `https://www.pinterest.com/pin/${rawId}/`;
          pinUrlByProduct.set(row.product_id, url);
        }
      }
    } else {
      const jobs = await getPinterestPinJobs(500);
      for (const job of jobs) {
        if (job.status !== 'published' || !job.pinterest_pin_id) continue;
        if (pinUrlByProduct.has(job.product_id)) continue;
        const rawId = String(job.pinterest_pin_id).trim();
        const url =
          rawId.startsWith('http://') || rawId.startsWith('https://')
            ? rawId
            : `https://www.pinterest.com/pin/${rawId}/`;
        pinUrlByProduct.set(job.product_id, url);
      }
    }

    if (pinUrlByProduct.size === 0) return items;
    return items.map((p) => {
      if (p.pinterest_pin_url && p.pinterest_pin_url.trim()) return p;
      const jobPinUrl = pinUrlByProduct.get(p.id);
      return jobPinUrl ? { ...p, pinterest_pin_url: jobPinUrl } : p;
    });
  } catch {
    return items;
  }
}

function toSupabaseProductRow(
  product: Product,
  mode: 'automation' | 'full' | 'extended' | 'core'
): Record<string, any> {
  const row: Record<string, any> = {
    id: product.id,
    name: product.name ?? '',
    slug: product.slug,
    description: product.description ?? '',
    category_id: product.category_id || 'cat-1',
    asin: product.asin || '',
    amazon_affiliate_url: product.amazon_affiliate_url,
    image_url: product.image_url ?? '',
    image_alt: product.image_alt ?? '',
    editorial_note: product.editorial_note ?? '',
    best_for: product.best_for ?? '',
    featured: Boolean(product.featured),
    is_published: product.is_published ?? true,
    source_type:
      mode === 'core' &&
      product.source_type !== 'manual' &&
      product.source_type !== 'amazon_creators_api'
        ? 'manual'
        : product.source_type || 'manual',
    price_amount: product.price_amount ?? null,
    currency: product.currency || 'INR',
    price_last_updated: product.price_last_updated || null,
    created_at: product.created_at,
    updated_at: product.updated_at,
  };

  if (mode === 'extended' || mode === 'full' || mode === 'automation') {
    row.images = product.images && product.images.length > 0 ? product.images : [];
    row.editorial_label = product.editorial_label || null;
    row.specs = buildSpecsPayload(product);
  }

  if (mode === 'full' || mode === 'automation') {
    row.needs_review = Boolean(product.needs_review);
    row.review_notes = product.review_notes || '';
    row.import_job_id = product.import_job_id || null;
  }

  if (mode === 'automation') {
    row.image_source = product.image_source || (product.image_url ? 'manual' : 'none');
    row.image_license_info = product.image_license_info || '';
    row.image_retrieval_status =
      product.image_retrieval_status || (product.image_url ? 'verified' : 'missing');
    row.allow_publish_without_image = Boolean(product.allow_publish_without_image);
    row.ai_description_generated = Boolean(product.ai_description_generated);
  }

  return row;
}

function isMissingColumnOrConstraintError(error: any): boolean {
  const msg = `${error?.message || ''} ${error?.details || ''}`.toLowerCase();
  return (
    error?.code === 'PGRST204' ||
    error?.code === '42703' ||
    error?.code === '23514' ||
    msg.includes('column') ||
    msg.includes('schema cache') ||
    msg.includes('check constraint')
  );
}

function isMissingTableError(error: any): boolean {
  const msg = `${error?.message || ''} ${error?.details || ''}`.toLowerCase();
  return (
    error?.code === '42P01' ||
    error?.code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

async function ensureCategoriesInSupabase(): Promise<void> {
  if (!isSupabaseConfigured || !supabaseAdmin || hasEnsuredCategories) return;
  const rows = INITIAL_CATEGORIES.map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    description: c.description,
    image_url: c.image_url,
    is_active: c.is_active,
  }));
  const { error } = await supabaseAdmin
    .from('categories')
    .upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
  if (!error) {
    hasEnsuredCategories = true;
  }
}

async function seedProductsIfEmptyInSupabase(): Promise<boolean> {
  if (!isSupabaseConfigured || !supabaseAdmin || hasAttemptedInitialSeed) return false;
  hasAttemptedInitialSeed = true;

  try {
    await ensureCategoriesInSupabase();
    const extendedRows = INITIAL_PRODUCTS.map((p) => toSupabaseProductRow(p, 'extended'));
    let { error } = await supabaseAdmin
      .from('products')
      .upsert(extendedRows, { onConflict: 'id', ignoreDuplicates: true });

    if (error && isMissingColumnOrConstraintError(error)) {
      const coreRows = INITIAL_PRODUCTS.map((p) => toSupabaseProductRow(p, 'core'));
      const retry = await supabaseAdmin
        .from('products')
        .upsert(coreRows, { onConflict: 'id', ignoreDuplicates: true });
      error = retry.error;
    }

    return !error;
  } catch {
    return false;
  }
}

export async function checkSupabaseTablesReady(): Promise<{
  configured: boolean;
  ready: boolean;
  message?: string;
  keyIssue?: boolean;
  grantIssue?: boolean;
}> {
  if (!isSupabaseConfigured) {
    return { configured: false, ready: false };
  }

  const keyDiag = getSupabaseKeyDiagnostics();
  if (
    keyDiag.serviceKeyState === 'missing_service_key' ||
    keyDiag.serviceKeyState === 'wrong_publishable_key' ||
    keyDiag.serviceKeyState === 'wrong_anon_jwt'
  ) {
    return {
      configured: true,
      ready: false,
      keyIssue: true,
      message: keyDiag.hint,
    };
  }

  if (!supabaseAdmin) {
    return {
      configured: true,
      ready: false,
      keyIssue: true,
      message: keyDiag.hint,
    };
  }

  try {
    const { error } = await supabaseAdmin.from('products').select('id').limit(1);
    if (error) {
      const lower = `${error.message || ''} ${error.code || ''}`.toLowerCase();
      if (error.code === '42501' || lower.includes('permission denied')) {
        return {
          configured: true,
          ready: false,
          grantIssue: true,
          message:
            'Supabase denied table permission for products. Run the GRANT SQL block (Section 12 of supabase/schema.sql) inside your Supabase Dashboard → SQL Editor.',
        };
      }
      return { configured: true, ready: false, message: error.message };
    }

    // Verify actual write privilege non-destructively (SELECT can pass while INSERT/UPDATE is still denied)
    const { error: writeProbeError } = await supabaseAdmin
      .from('products')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', '__homely_perm_check_never_exists__');

    if (writeProbeError) {
      const lower = `${writeProbeError.message || ''} ${writeProbeError.code || ''}`.toLowerCase();
      if (writeProbeError.code === '42501' || lower.includes('permission denied')) {
        return {
          configured: true,
          ready: false,
          grantIssue: true,
          message:
            'Supabase allows reading products but denied writing (INSERT/UPDATE). Open Supabase Dashboard → SQL Editor and run: GRANT USAGE ON SCHEMA public TO service_role; GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role; GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;',
        };
      }
    }

    return { configured: true, ready: true };
  } catch (e: any) {
    return {
      configured: true,
      ready: false,
      message: e?.message || 'Unable to query Supabase products table',
    };
  }
}

/* =========================================================================
   PRODUCTS
========================================================================= */

export async function getProducts(
  options?: FilterOptions
): Promise<{ products: Product[]; total: number }> {
  let list: Product[] = [];
  const readClient = getReadClient();

  if (isSupabaseConfigured && readClient) {
    try {
      let query = readClient
        .from('products')
        .select('*')
        .eq('is_published', true)
        .order('created_at', { ascending: false });

      if (options?.category && options.category !== 'all') {
        const cat = memoryCategories.find(
          (c) => c.slug === options.category || c.id === options.category
        );
        if (cat) {
          query = query.eq('category_id', cat.id);
        }
      }

      if (options?.onlyFeatured) {
        query = query.eq('featured', true);
      }

      const { data, error } = await query;
      if (!error && data) {
        if (data.length === 0 && !options?.category && !options?.onlyFeatured) {
          const adminCheck = supabaseAdmin
            ? await supabaseAdmin.from('products').select('id').limit(1)
            : null;
          if (adminCheck && !adminCheck.error && adminCheck.data && adminCheck.data.length === 0) {
            const seeded = await seedProductsIfEmptyInSupabase();
            if (seeded) {
              const { data: seededData } = await readClient
                .from('products')
                .select('*')
                .eq('is_published', true)
                .order('created_at', { ascending: false });
              list = (seededData || []).map(enrichProduct);
            } else {
              list = getMemoryProductsList();
            }
          } else {
            list = [];
          }
        } else {
          list = data.map(enrichProduct);
        }
      } else {
        list = getMemoryProductsList();
      }
    } catch {
      list = getMemoryProductsList();
    }
  } else {
    list = getMemoryProductsList();
  }

  // Filter in memory for search, verified price ranges, and sorting
  let filtered = list.filter((p) => p.is_published);

  if (options?.category && options.category !== 'all') {
    filtered = filtered.filter(
      (p) => p.category_slug === options.category || p.category_id === options.category
    );
  }

  if (options?.onlyFeatured) {
    filtered = filtered.filter((p) => p.featured);
  }

  if (options?.priceRange && options.priceRange !== 'all') {
    filtered = filtered.filter((p) => {
      if (p.price_amount === null || p.price_amount === undefined) return false;
      switch (options.priceRange) {
        case 'under-299':
          return p.price_amount <= 299;
        case 'under-499':
          return p.price_amount <= 499;
        case 'under-999':
          return p.price_amount <= 999;
        case 'under-1499':
          return p.price_amount <= 1499;
        default:
          return true;
      }
    });
  }

  if (options?.searchQuery && options.searchQuery.trim().length > 0) {
    const q = options.searchQuery.toLowerCase().trim();
    filtered = filtered.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q) ||
        (p.editorial_note || '').toLowerCase().includes(q) ||
        (p.best_for || '').toLowerCase().includes(q) ||
        (p.category_name && p.category_name.toLowerCase().includes(q))
    );
  }

  if (options?.sortBy) {
    switch (options.sortBy) {
      case 'price-asc':
        filtered.sort((a, b) => {
          if (a.price_amount === null) return 1;
          if (b.price_amount === null) return -1;
          return a.price_amount - b.price_amount;
        });
        break;
      case 'price-desc':
        filtered.sort((a, b) => {
          if (a.price_amount === null) return 1;
          if (b.price_amount === null) return -1;
          return b.price_amount - a.price_amount;
        });
        break;
      case 'newest':
        filtered.sort(
          (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
        break;
      case 'featured':
      default:
        filtered.sort((a, b) => {
          const featDiff = (b.featured ? 1 : 0) - (a.featured ? 1 : 0);
          if (featDiff !== 0) return featDiff;
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        });
        break;
    }
  }

  const enrichedWithPins = await attachPublishedPinUrls(filtered);
  return { products: enrichedWithPins, total: enrichedWithPins.length };
}

export async function getAllAdminProducts(): Promise<Product[]> {
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .from('products')
        .select('*')
        .order('created_at', { ascending: false });
      if (!error && data) {
        if (data.length === 0) {
          const seeded = await seedProductsIfEmptyInSupabase();
          if (seeded) {
            const { data: seededData } = await supabaseAdmin
              .from('products')
              .select('*')
              .order('created_at', { ascending: false });
            return attachPublishedPinUrls((seededData || []).map(enrichProduct));
          }
        }
        return attachPublishedPinUrls(data.map(enrichProduct));
      }
    } catch {
      // Fallback
    }
  }
  return attachPublishedPinUrls(getMemoryProductsList());
}

export async function getProductBySlug(slug: string): Promise<Product | null> {
  const readClient = getReadClient();
  if (isSupabaseConfigured && readClient) {
    try {
      const { data, error } = await readClient
        .from('products')
        .select('*')
        .eq('slug', slug)
        .maybeSingle();
      if (!error && data) {
        const [withPin] = await attachPublishedPinUrls([enrichProduct(data)]);
        return withPin;
      }
      if (!error && !data) {
        const adminCheck = supabaseAdmin
          ? await supabaseAdmin.from('products').select('id').limit(1)
          : null;
        if (adminCheck && !adminCheck.error && adminCheck.data && adminCheck.data.length === 0) {
          await seedProductsIfEmptyInSupabase();
          const retry = await readClient.from('products').select('*').eq('slug', slug).maybeSingle();
          if (retry.data) {
            const [withPin] = await attachPublishedPinUrls([enrichProduct(retry.data)]);
            return withPin;
          }
        }
        return null;
      }
    } catch {
      // Fallback
    }
  }
  const found = getMemoryProductsList().find((p) => p.slug === slug);
  if (!found) return null;
  const [withPin] = await attachPublishedPinUrls([found]);
  return withPin;
}

export async function getRelatedProducts(
  categoryId: string,
  excludeProductId: string,
  limit = 4
): Promise<Product[]> {
  const readClient = getReadClient();
  if (isSupabaseConfigured && readClient) {
    try {
      const { data, error } = await readClient
        .from('products')
        .select('*')
        .eq('is_published', true)
        .eq('category_id', categoryId)
        .neq('id', excludeProductId)
        .order('featured', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(limit);
      if (!error && data) {
        return attachPublishedPinUrls(data.map(enrichProduct));
      }
    } catch {
      // Fallback
    }
  }
  const memRelated = getMemoryProductsList()
    .filter((p) => p.is_published && p.category_id === categoryId && p.id !== excludeProductId)
    .slice(0, limit);
  return attachPublishedPinUrls(memRelated);
}

export async function getProductById(id: string): Promise<Product | null> {
  const client = supabaseAdmin || getReadClient();
  if (isSupabaseConfigured && client) {
    try {
      const { data, error } = await client
        .from('products')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (!error && data) {
        const [withPin] = await attachPublishedPinUrls([enrichProduct(data)]);
        return withPin;
      }
      if (!error && !data) {
        return null;
      }
    } catch {
      // Fallback
    }
  }
  const found = getMemoryProductsList().find((p) => p.id === id);
  if (!found) return null;
  const [withPin] = await attachPublishedPinUrls([found]);
  return withPin;
}

export async function saveProduct(
  product: Partial<Product> & { amazon_affiliate_url: string }
): Promise<Product> {
  const now = new Date().toISOString();
  const id =
    product.id || `prod-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
  const rawName = (product.name ?? '').trim();
  const baseSlug =
    product.slug ||
    (rawName
      ? rawName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '')
      : '');
  const slug =
    baseSlug ||
    (product.asin
      ? `draft-${product.asin.toLowerCase()}-${Date.now().toString(36)}`
      : `draft-${Date.now().toString(36)}`);

  const category = memoryCategories.find((c) => c.id === product.category_id);

  // IMPORTANT: Never substitute random/stock Unsplash images when image_url is missing.
  const providedImages = (product.images || []).filter(
    (img) => typeof img === 'string' && img.trim().length > 0
  );
  const primaryImage =
    (typeof product.image_url === 'string' ? product.image_url.trim() : '') ||
    providedImages[0] ||
    '';

  const fullProduct: Product = {
    id,
    name: rawName,
    slug,
    description: product.description ?? '',
    category_id: product.category_id || 'cat-1',
    category_name: category?.name || 'Home Decor',
    category_slug: category?.slug || 'home-decor',
    asin: product.asin ? product.asin.toUpperCase().trim() : '',
    amazon_affiliate_url: product.amazon_affiliate_url,
    image_url: primaryImage,
    images: providedImages.length > 0 ? providedImages : primaryImage ? [primaryImage] : [],
    image_alt: product.image_alt ?? rawName,
    image_source:
      product.image_source ||
      (primaryImage
        ? primaryImage.includes('supabase') || primaryImage.startsWith('/uploads')
          ? 'uploaded'
          : product.source_type === 'amazon_creators_api'
          ? 'amazon_creators_api'
          : 'manual'
        : 'none'),
    image_license_info: product.image_license_info ?? '',
    image_retrieval_status:
      product.image_retrieval_status || (primaryImage ? 'verified' : 'missing'),
    allow_publish_without_image: Boolean(product.allow_publish_without_image),
    ai_description_generated: Boolean(product.ai_description_generated),
    editorial_note: product.editorial_note ?? '',
    best_for: product.best_for ?? '',
    featured: product.featured ?? false,
    is_published: product.is_published ?? true,
    needs_review: product.needs_review ?? !primaryImage,
    review_notes: product.review_notes ?? '',
    import_job_id: product.import_job_id ?? null,
    source_type: product.source_type || 'manual',
    price_amount: product.price_amount ?? null,
    currency: product.currency || 'INR',
    price_last_updated: product.price_amount ? product.price_last_updated || now : null,
    editorial_label: product.editorial_label,
    specs: product.specs,
    pinterest_pin_url: product.pinterest_pin_url ? product.pinterest_pin_url.trim() : undefined,
    created_at: product.created_at || now,
    updated_at: now,
  };

  if (isSupabaseConfigured) {
    const keyDiag = getSupabaseKeyDiagnostics();
    if (
      !supabaseAdmin ||
      keyDiag.serviceKeyState === 'missing_service_key' ||
      keyDiag.serviceKeyState === 'wrong_publishable_key' ||
      keyDiag.serviceKeyState === 'wrong_anon_jwt'
    ) {
      throw new Error(keyDiag.hint);
    }

    if (!hasAttemptedInitialSeed) {
      const existingCheck = await supabaseAdmin.from('products').select('id').limit(1);
      if (!existingCheck.error && existingCheck.data && existingCheck.data.length === 0) {
        await seedProductsIfEmptyInSupabase();
      } else {
        hasAttemptedInitialSeed = true;
      }
    }
    await ensureCategoriesInSupabase();

    const upsertWithFallback = async (p: Product) => {
      let res = await supabaseAdmin!
        .from('products')
        .upsert(toSupabaseProductRow(p, 'automation'));
      if (res.error && isMissingColumnOrConstraintError(res.error)) {
        res = await supabaseAdmin!
          .from('products')
          .upsert(toSupabaseProductRow(p, 'full'));
      }
      if (res.error && isMissingColumnOrConstraintError(res.error)) {
        res = await supabaseAdmin!
          .from('products')
          .upsert(toSupabaseProductRow(p, 'extended'));
      }
      if (res.error && isMissingColumnOrConstraintError(res.error)) {
        res = await supabaseAdmin!
          .from('products')
          .upsert(toSupabaseProductRow(p, 'core'));
      }
      return res;
    };

    let { error } = await upsertWithFallback(fullProduct);

    if (error && (error.code === '23503' || `${error.message || ''}`.toLowerCase().includes('foreign key'))) {
      fullProduct.import_job_id = null;
      const retryFk = await upsertWithFallback(fullProduct);
      error = retryFk.error;
    }

    if (error && error.code === '23505' && !product.id) {
      const randSuffix = Math.random().toString(36).substring(2, 6);
      fullProduct.slug = `${slug}-${Date.now().toString().slice(-4)}-${randSuffix}`;
      const retrySlug = await upsertWithFallback(fullProduct);
      error = retrySlug.error;
    }

    if (error) {
      if (isMissingTableError(error)) {
        throw new Error(
          'Supabase "products" table does not exist yet. Run supabase/schema.sql in your Supabase SQL Editor so products save permanently.'
        );
      }
      const lowerMsg = `${error.message || ''}`.toLowerCase();
      if (error.code === '42501' || lowerMsg.includes('permission denied')) {
        throw new Error(
          `Permission denied for table "products". Check two things: (1) Run Section 12 GRANT SQL in Supabase SQL Editor ("GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;"), and (2) Verify SUPABASE_SERVICE_ROLE_KEY in Vercel is the Secret key (sb_secret_...) for this exact Supabase project (${keyDiag.hint}).`
        );
      }
      throw new Error(`Database error while saving product: ${error.message}`);
    }
  }

  deletedMemoryProductIds.delete(id);
  const existingIdx = memoryProducts.findIndex((p) => p.id === id);
  if (existingIdx >= 0) {
    memoryProducts[existingIdx] = fullProduct;
  } else {
    memoryProducts.unshift(fullProduct);
  }

  return fullProduct;
}

export async function bulkUpdateProductsPublishStatus(
  productIds: string[],
  isPublished: boolean
): Promise<{ updated: number; skipped: Array<{ id: string; reason: string }> }> {
  const skipped: Array<{ id: string; reason: string }> = [];
  let updated = 0;

  for (const id of productIds) {
    const existing = await getProductById(id);
    if (!existing) {
      skipped.push({ id, reason: 'Product not found.' });
      continue;
    }

    if (isPublished) {
      if (!existing.name || existing.name.trim().length === 0) {
        skipped.push({ id, reason: 'Product name is required before publishing.' });
        continue;
      }
      if (!existing.category_id) {
        skipped.push({ id, reason: 'Valid category is required before publishing.' });
        continue;
      }
      if (!existing.amazon_affiliate_url) {
        skipped.push({ id, reason: 'Amazon affiliate URL is required before publishing.' });
        continue;
      }
    }

    await saveProduct({
      ...existing,
      is_published: isPublished,
      needs_review: isPublished ? false : existing.needs_review,
      review_notes: isPublished ? '' : existing.review_notes,
    });
    updated += 1;
  }

  return { updated, skipped };
}

export async function deleteProduct(id: string): Promise<boolean> {
  if (isSupabaseConfigured && supabaseAdmin) {
    const { error } = await supabaseAdmin.from('products').delete().eq('id', id);
    if (error && !isMissingTableError(error)) {
      throw new Error(`Failed to delete product from database: ${error.message}`);
    }
  }
  deletedMemoryProductIds.add(id);
  memoryProducts = memoryProducts.filter((p) => p.id !== id);
  return true;
}

/* =========================================================================
   BULK IMPORT JOBS & ERROR HISTORY
========================================================================= */

export async function findImportJobBySubmissionHash(
  submissionHash: string
): Promise<ProductImportJob | null> {
  if (!submissionHash) return null;

  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .from('product_import_jobs')
        .select('*')
        .eq('submission_hash', submissionHash)
        .in('status', ['processing', 'completed', 'partial'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!error && data) {
        const isRecentProcessing =
          data.status === 'processing' &&
          Date.now() - new Date(data.created_at).getTime() < 60_000;
        const hasImportedProducts =
          ['completed', 'partial'].includes(data.status) && Number(data.successful_rows || 0) > 0;
        if (isRecentProcessing || hasImportedProducts) {
          return data as ProductImportJob;
        }
      }
    } catch {
      // Fallback to memory
    }
  }

  return (
    memoryImportJobs.find(
      (j) =>
        j.submission_hash === submissionHash &&
        (j.status === 'processing' ||
          (['completed', 'partial'].includes(j.status) && Number(j.successful_rows || 0) > 0))
    ) || null
  );
}

export async function createImportJob(
  job: Omit<ProductImportJob, 'id' | 'created_at' | 'completed_at'> & { id?: string }
): Promise<ProductImportJob> {
  const now = new Date().toISOString();
  const fullJob: ProductImportJob = {
    id: job.id || `job-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    admin_user_id: job.admin_user_id || 'admin',
    import_method: job.import_method,
    original_filename: job.original_filename || null,
    submission_hash: job.submission_hash || null,
    total_rows: job.total_rows || 0,
    successful_rows: job.successful_rows || 0,
    failed_rows: job.failed_rows || 0,
    duplicate_rows: job.duplicate_rows || 0,
    review_rows: job.review_rows || 0,
    status: job.status || 'processing',
    summary: job.summary || {},
    created_at: now,
    completed_at: null,
  };

  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      let { error } = await supabaseAdmin.from('product_import_jobs').insert(fullJob);
      if (error && isMissingColumnOrConstraintError(error)) {
        const coreJob = {
          id: fullJob.id,
          admin_user_id: fullJob.admin_user_id,
          import_method: fullJob.import_method,
          original_filename: fullJob.original_filename,
          total_rows: fullJob.total_rows,
          successful_rows: fullJob.successful_rows,
          failed_rows: fullJob.failed_rows,
          duplicate_rows: fullJob.duplicate_rows,
          status: fullJob.status,
          created_at: fullJob.created_at,
          completed_at: fullJob.completed_at,
        };
        const retryCore = await supabaseAdmin.from('product_import_jobs').insert(coreJob);
        error = retryCore.error;
      }
      if (error && !isMissingTableError(error)) {
        console.warn('Supabase import job insert warning:', error.message);
      }
    } catch {
      // Fallback
    }
  }

  memoryImportJobs.unshift(fullJob);
  return fullJob;
}

export async function updateImportJob(
  jobId: string,
  updates: Partial<ProductImportJob>
): Promise<ProductImportJob | null> {
  const idx = memoryImportJobs.findIndex((j) => j.id === jobId);
  const updated: ProductImportJob = {
    ...(idx >= 0 ? memoryImportJobs[idx] : ({ id: jobId } as ProductImportJob)),
    ...updates,
  };

  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { errors: _ignored, ...dbUpdates } = updated as any;
      const res = await supabaseAdmin.from('product_import_jobs').update(dbUpdates).eq('id', jobId);
      if (res.error && isMissingColumnOrConstraintError(res.error)) {
        const {
          submission_hash: _s,
          review_rows: _r,
          summary: _sum,
          ...coreUpdates
        } = dbUpdates;
        await supabaseAdmin.from('product_import_jobs').update(coreUpdates).eq('id', jobId);
      }
    } catch {
      // Fallback
    }
  }

  if (idx >= 0) {
    memoryImportJobs[idx] = updated;
  }
  return updated;
}

export async function addImportErrors(
  importJobId: string,
  errors: Array<{ row_number: number; source_value: string; error_message: string }>
): Promise<ProductImportError[]> {
  if (errors.length === 0) return [];
  const now = new Date().toISOString();
  const rows: ProductImportError[] = errors.map((e, i) => ({
    id: `imperr-${Date.now()}-${i}-${Math.random().toString(36).substring(2, 6)}`,
    import_job_id: importJobId,
    row_number: e.row_number,
    source_value: e.source_value,
    error_message: e.error_message,
    created_at: now,
  }));

  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      await supabaseAdmin.from('product_import_errors').insert(rows);
    } catch {
      // Fallback
    }
  }

  memoryImportErrors.unshift(...rows);
  return rows;
}

export async function getImportHistory(limit = 50): Promise<ProductImportJob[]> {
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { data: jobs, error } = await supabaseAdmin
        .from('product_import_jobs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);

      if (!error && jobs) {
        const jobIds = jobs.map((j: any) => j.id);
        let errorsByJob: Record<string, ProductImportError[]> = {};
        if (jobIds.length > 0) {
          const { data: errRows } = await supabaseAdmin
            .from('product_import_errors')
            .select('*')
            .in('import_job_id', jobIds)
            .order('row_number', { ascending: true });
          for (const err of errRows || []) {
            if (!errorsByJob[err.import_job_id]) errorsByJob[err.import_job_id] = [];
            errorsByJob[err.import_job_id].push(err as ProductImportError);
          }
        }
        return jobs.map((j: any) => ({
          ...(j as ProductImportJob),
          errors: errorsByJob[j.id] || [],
        }));
      }
    } catch {
      // Fallback
    }
  }

  return memoryImportJobs.slice(0, limit).map((job) => ({
    ...job,
    errors: memoryImportErrors.filter((e) => e.import_job_id === job.id),
  }));
}

export async function getImportJobById(jobId: string): Promise<ProductImportJob | null> {
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { data: job, error } = await supabaseAdmin
        .from('product_import_jobs')
        .select('*')
        .eq('id', jobId)
        .maybeSingle();
      if (!error && job) {
        const { data: errRows } = await supabaseAdmin
          .from('product_import_errors')
          .select('*')
          .eq('import_job_id', jobId)
          .order('row_number', { ascending: true });
        return {
          ...(job as ProductImportJob),
          errors: (errRows || []) as ProductImportError[],
        };
      }
    } catch {
      // Fallback
    }
  }

  const job = memoryImportJobs.find((j) => j.id === jobId);
  if (!job) return null;
  return {
    ...job,
    errors: memoryImportErrors.filter((e) => e.import_job_id === jobId),
  };
}

/* =========================================================================
   CATEGORIES
========================================================================= */

export async function getCategories(): Promise<Category[]> {
  const readClient = getReadClient();
  if (isSupabaseConfigured && readClient) {
    try {
      const { data, error } = await readClient.from('categories').select('*').eq('is_active', true);
      if (!error && data && data.length > 0) {
        return data;
      }
    } catch {
      // Fallback
    }
  }
  return [...memoryCategories];
}

export async function getCategoryBySlug(slug: string): Promise<Category | null> {
  const cats = await getCategories();
  return cats.find((c) => c.slug === slug) || null;
}

/* =========================================================================
   ARTICLES (JOURNAL)
========================================================================= */

export async function getArticles(): Promise<Article[]> {
  const readClient = getReadClient();
  if (isSupabaseConfigured && readClient) {
    try {
      const { data, error } = await readClient
        .from('articles')
        .select('*')
        .eq('published', true)
        .order('published_at', { ascending: false });
      if (!error && data && data.length > 0) {
        return data;
      }
    } catch {
      // Fallback
    }
  }
  return [...memoryArticles];
}

export async function getAllAdminArticles(): Promise<Article[]> {
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .from('articles')
        .select('*')
        .order('created_at', { ascending: false });
      if (!error && data && data.length > 0) {
        return data;
      }
    } catch {
      // Fallback
    }
  }
  return [...memoryArticles];
}

export async function getArticleBySlug(slug: string): Promise<Article | null> {
  const readClient = getReadClient();
  if (isSupabaseConfigured && readClient) {
    try {
      const { data, error } = await readClient
        .from('articles')
        .select('*')
        .eq('slug', slug)
        .maybeSingle();
      if (!error && data) {
        return data;
      }
    } catch {
      // Fallback
    }
  }
  return memoryArticles.find((a) => a.slug === slug) || null;
}

export async function saveArticle(
  article: Partial<Article> & { title: string; content: string }
): Promise<Article> {
  const now = new Date().toISOString();
  const id = article.id || `art-${Date.now()}`;
  const slug =
    article.slug ||
    article.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

  const fullArticle: Article = {
    id,
    title: article.title,
    slug,
    excerpt: article.excerpt || article.content.slice(0, 160) + '...',
    content: article.content,
    cover_image:
      article.cover_image ||
      'https://images.unsplash.com/photo-1583847268964-b28dc8f51f92?q=80&w=1200&auto=format&fit=crop',
    author: article.author || 'HOMELY Editorial Team',
    published: article.published ?? true,
    published_at: article.published_at || now,
    created_at: article.created_at || now,
    updated_at: now,
    read_time: article.read_time || '4 min read',
    tags: article.tags || ['Home Living'],
    featured_product_ids: article.featured_product_ids || [],
  };

  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      let { error } = await supabaseAdmin.from('articles').upsert(fullArticle);
      if (error && isMissingColumnOrConstraintError(error)) {
        const coreArticle = {
          id: fullArticle.id,
          title: fullArticle.title,
          slug: fullArticle.slug,
          excerpt: fullArticle.excerpt,
          content: fullArticle.content,
          cover_image: fullArticle.cover_image,
          author: fullArticle.author,
          published: fullArticle.published,
          published_at: fullArticle.published_at,
          created_at: fullArticle.created_at,
          updated_at: fullArticle.updated_at,
        };
        await supabaseAdmin.from('articles').upsert(coreArticle);
      }
    } catch (e) {
      console.warn('Supabase article upsert warning:', e);
    }
  }

  const existingIdx = memoryArticles.findIndex((a) => a.id === id);
  if (existingIdx >= 0) {
    memoryArticles[existingIdx] = fullArticle;
  } else {
    memoryArticles.unshift(fullArticle);
  }

  return fullArticle;
}

export async function deleteArticle(id: string): Promise<boolean> {
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      await supabaseAdmin.from('articles').delete().eq('id', id);
    } catch {
      // Fallback
    }
  }
  memoryArticles = memoryArticles.filter((a) => a.id !== id);
  return true;
}

/* =========================================================================
   NEWSLETTER
========================================================================= */

export async function addNewsletterSubscriber(
  email: string
): Promise<{ success: boolean; message: string }> {
  const normalized = email.toLowerCase().trim();
  if (!normalized || !normalized.includes('@')) {
    return { success: false, message: 'Please provide a valid email address.' };
  }

  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { error } = await supabaseAdmin
        .from('newsletters')
        .insert({ email: normalized, status: 'active' });
      if (error && error.code !== '23505') {
        return { success: false, message: 'Could not record subscription. Please try again.' };
      }
    } catch {
      // Fallback
    }
  }

  if (!memorySubscribers.includes(normalized)) {
    memorySubscribers.push(normalized);
  }

  return {
    success: true,
    message: 'Thank you for joining our circle. Thoughtful finds will arrive occasionally.',
  };
}

/* =========================================================================
   REQUEST-DEDUPLICATED STOREFRONT READERS (React cache())
========================================================================= */

export const getCachedProducts = cache(getProducts);
export const getCachedProductBySlug = cache(getProductBySlug);
export const getCachedRelatedProducts = cache(getRelatedProducts);
export const getCachedCategories = cache(getCategories);
export const getCachedCategoryBySlug = cache(getCategoryBySlug);
export const getCachedArticles = cache(getArticles);
export const getCachedArticleBySlug = cache(getArticleBySlug);
