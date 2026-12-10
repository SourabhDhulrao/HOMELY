import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth';
import {
  getAllAdminProducts,
  getCategories,
  getProductById,
  saveProduct,
} from '@/lib/dataService';
import { logAutomationEvent } from '@/lib/services/AutomationStoreService';
import { N8nService } from '@/lib/services/N8nService';
import { PinterestService } from '@/lib/services/PinterestService';
import {
  extractAsinFromUrl,
  isValidAsin,
  sanitizeText,
  validateAmazonAffiliateUrl,
  validateProductImageUrl,
} from '@/lib/services/ProductValidationService';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    const action = String(body.action || '');
    const productIds: string[] = Array.isArray(body.productIds) ? body.productIds : [];
    const expectedPartnerTag =
      typeof body.expectedPartnerTag === 'string' && body.expectedPartnerTag.trim()
        ? body.expectedPartnerTag.trim()
        : undefined;

    if (action === 'update_row' && body.productUpdate?.id) {
      const existing = await getProductById(String(body.productUpdate.id));
      if (!existing) {
        return NextResponse.json({ error: 'Draft product not found.' }, { status: 404 });
      }

      const patch = body.productUpdate;
      const nextName =
        patch.name !== undefined ? sanitizeText(patch.name, 300) : existing.name;
      const nextDescription =
        patch.description !== undefined
          ? sanitizeText(patch.description, 4000)
          : existing.description;
      const nextCategoryId =
        patch.category_id !== undefined ? String(patch.category_id) : existing.category_id;
      const nextAffiliateUrl =
        patch.amazon_affiliate_url !== undefined
          ? sanitizeText(patch.amazon_affiliate_url, 2000)
          : existing.amazon_affiliate_url;
      const nextAsin =
        patch.asin !== undefined
          ? sanitizeText(patch.asin, 20).toUpperCase()
          : existing.asin || '';
      const nextImageUrl =
        patch.image_url !== undefined
          ? sanitizeText(patch.image_url, 2000)
          : existing.image_url;
      const nextPrice =
        patch.price_amount !== undefined
          ? patch.price_amount === null || patch.price_amount === ''
            ? null
            : Number(patch.price_amount)
          : existing.price_amount;

      if (nextPrice !== null && (!Number.isFinite(nextPrice) || nextPrice <= 0)) {
        return NextResponse.json(
          { error: 'Verified price must be a positive INR number or left blank.' },
          { status: 400 }
        );
      }

      const imgCheck = validateProductImageUrl(nextImageUrl);
      if (imgCheck.status === 'invalid_url') {
        return NextResponse.json({ error: imgCheck.error || 'Invalid image URL.' }, { status: 400 });
      }

      const urlCheck = validateAmazonAffiliateUrl(nextAffiliateUrl, { expectedPartnerTag });
      if (!urlCheck.validForSave) {
        return NextResponse.json({ error: urlCheck.message }, { status: 400 });
      }

      if (nextAsin && !isValidAsin(nextAsin)) {
        return NextResponse.json({ error: 'ASIN must be 10 alphanumeric characters.' }, { status: 400 });
      }

      if (
        nextAsin &&
        urlCheck.extractedAsin &&
        nextAsin !== urlCheck.extractedAsin
      ) {
        return NextResponse.json(
          {
            error: `ASIN (${nextAsin}) does not match ASIN in affiliate URL (${urlCheck.extractedAsin}).`,
          },
          { status: 400 }
        );
      }

      const nextAllowWithoutImage =
        patch.allow_publish_without_image !== undefined
          ? Boolean(patch.allow_publish_without_image)
          : Boolean(existing.allow_publish_without_image);

      const reviewReasons: string[] = [];
      if (!nextName) reviewReasons.push('Product name is missing.');
      if (!imgCheck.url && !nextAllowWithoutImage) reviewReasons.push('Product image is missing.');
      if (!urlCheck.validForPublish) reviewReasons.push(urlCheck.message);

      const saved = await saveProduct({
        ...existing,
        name: nextName,
        description: nextDescription,
        category_id: nextCategoryId,
        amazon_affiliate_url: nextAffiliateUrl,
        asin: nextAsin || urlCheck.extractedAsin,
        image_url: imgCheck.url,
        images: imgCheck.url ? [imgCheck.url] : [],
        image_alt: sanitizeText(patch.image_alt ?? existing.image_alt, 300) || nextName,
        image_source: imgCheck.url
          ? imgCheck.url.includes('supabase') || imgCheck.url.startsWith('/uploads')
            ? 'uploaded'
            : patch.image_source || existing.image_source || 'manual'
          : 'none',
        image_retrieval_status: imgCheck.url ? 'verified' : 'missing',
        allow_publish_without_image: nextAllowWithoutImage,
        price_amount: nextPrice,
        needs_review: reviewReasons.length > 0,
        review_notes: reviewReasons.join(' | '),
      });

      revalidatePath('/', 'layout');
      return NextResponse.json({ success: true, product: saved });
    }

    if (action === 'keep_draft') {
      let updated = 0;
      for (const id of productIds) {
        const existing = await getProductById(id);
        if (!existing) continue;
        await saveProduct({
          ...existing,
          is_published: false,
        });
        updated++;
      }
      revalidatePath('/', 'layout');
      return NextResponse.json({ success: true, updated, skipped: [] });
    }

    if (action === 'publish_selected' || action === 'publish_all_approved') {
      const [allProducts, categories] = await Promise.all([
        getAllAdminProducts(),
        getCategories(),
      ]);

      const targetProducts =
        action === 'publish_all_approved'
          ? allProducts.filter((p) => !p.is_published)
          : allProducts.filter((p) => productIds.includes(p.id));

      const published: string[] = [];
      const skipped: Array<{ id: string; name: string; reason: string }> = [];

      for (const prod of targetProducts) {
        const reasons: string[] = [];

        if (!prod.name || prod.name.trim().length === 0) {
          reasons.push('Product name is missing.');
        }

        const catExists = categories.some((c) => c.id === prod.category_id);
        if (!catExists) {
          reasons.push('Category is invalid or unmapped.');
        }

        const urlCheck = validateAmazonAffiliateUrl(prod.amazon_affiliate_url, {
          expectedPartnerTag,
        });
        if (!urlCheck.validForPublish) {
          reasons.push(urlCheck.message);
        }

        const urlAsin = extractAsinFromUrl(prod.amazon_affiliate_url);
        if (prod.asin && urlAsin && prod.asin.toUpperCase() !== urlAsin) {
          reasons.push(
            `ASIN (${prod.asin}) does not match URL ASIN (${urlAsin}).`
          );
        }

        if (!prod.image_url && !prod.allow_publish_without_image) {
          reasons.push(
            'Missing verified matching product image (upload a photo or explicitly allow publishing without image).'
          );
        }

        if (
          prod.price_amount !== null &&
          prod.price_amount !== undefined &&
          (!Number.isFinite(prod.price_amount) || prod.price_amount <= 0)
        ) {
          reasons.push('Price must be a positive INR amount or omitted.');
        }

        if (reasons.length > 0) {
          skipped.push({
            id: prod.id,
            name: prod.name || `Draft (${prod.asin || prod.id})`,
            reason: reasons.join(' '),
          });
          continue;
        }

        const savedProd = await saveProduct({
          ...prod,
          is_published: true,
          needs_review: false,
          review_notes: '',
        });
        published.push(prod.id);

        try {
          await PinterestService.handleProductPublished(savedProd.id);
          await N8nService.emitEvent('product_published', { product: savedProd });
        } catch {
          // Automation triggers must not roll back valid product publish
        }
      }

      if (published.length > 0) {
        await logAutomationEvent({
          event_type: 'product_published',
          source: 'admin',
          status: 'success',
          message: `Published ${published.length} product(s) from bulk review queue and queued Pinterest Pin drafts.`,
        });
      }

      revalidatePath('/', 'layout');
      return NextResponse.json({
        success: true,
        publishedCount: published.length,
        publishedIds: published,
        skipped,
      });
    }

    return NextResponse.json({ error: 'Unsupported bulk publish action.' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to execute publish workflow.' },
      { status: 500 }
    );
  }
}
