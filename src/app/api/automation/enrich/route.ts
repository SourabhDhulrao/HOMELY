import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth';
import { getProductById, saveProduct } from '@/lib/dataService';
import { AiContentService } from '@/lib/services/AiContentService';
import { AmazonEnrichmentService } from '@/lib/services/AmazonEnrichmentService';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    const action = String(body.action || '');
    const productId = String(body.productId || '');

    if (!productId) {
      return NextResponse.json({ error: 'productId is required.' }, { status: 400 });
    }

    if (action === 'amazon_enrich') {
      const res = await AmazonEnrichmentService.enrichProductById(productId);
      revalidatePath('/', 'layout');
      return NextResponse.json({ success: res.enriched, ...res });
    }

    if (action === 'ai_description') {
      const product = await getProductById(productId);
      if (!product) {
        return NextResponse.json({ error: 'Product not found.' }, { status: 404 });
      }
      const aiRes = await AiContentService.generateOriginalDescription(product);
      if (!aiRes.generated) {
        return NextResponse.json({
          success: false,
          generated: false,
          reason: aiRes.reason,
          product,
        });
      }

      const updated = await saveProduct({
        ...product,
        description: aiRes.description,
        ai_description_generated: true,
      });
      revalidatePath('/', 'layout');
      return NextResponse.json({
        success: true,
        generated: true,
        product: updated,
      });
    }

    return NextResponse.json({ error: 'Unsupported enrichment action.' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Enrichment request failed.' },
      { status: 500 }
    );
  }
}
