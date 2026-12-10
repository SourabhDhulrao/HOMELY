import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth';
import { getProducts, saveProduct, getAllAdminProducts } from '@/lib/dataService';
import { N8nService } from '@/lib/services/N8nService';
import { PinterestService } from '@/lib/services/PinterestService';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const category = searchParams.get('category') || undefined;
    const priceRange = (searchParams.get('priceRange') as any) || undefined;
    const sortBy = (searchParams.get('sortBy') as any) || undefined;
    const searchQuery = searchParams.get('searchQuery') || undefined;
    const onlyFeatured = searchParams.get('featured') === 'true';
    const admin = searchParams.get('admin') === 'true';

    if (admin) {
      const authError = requireAdmin(request);
      if (authError) return authError;
      const all = await getAllAdminProducts();
      return NextResponse.json({ products: all, total: all.length });
    }

    const result = await getProducts({
      category,
      priceRange,
      sortBy,
      searchQuery,
      onlyFeatured,
    });

    return NextResponse.json(result);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    if (!body.name || !body.amazon_affiliate_url) {
      return NextResponse.json(
        { error: 'Product name and Amazon affiliate URL are required.' },
        { status: 400 }
      );
    }

    const willPublish = body.is_published ?? true;
    const hasImg = Boolean(
      (typeof body.image_url === 'string' && body.image_url.trim()) ||
        (Array.isArray(body.images) && body.images.length > 0)
    );
    if (willPublish && !hasImg && !body.allow_publish_without_image) {
      return NextResponse.json(
        {
          error:
            'A matching product image is required before publishing unless explicitly allowed.',
        },
        { status: 400 }
      );
    }

    const saved = await saveProduct(body);
    if (saved.is_published) {
      try {
        await PinterestService.handleProductPublished(saved.id);
        await N8nService.emitEvent('product_published', { product: saved });
      } catch {
        // Non-blocking automation hook
      }
    }
    revalidatePath('/', 'layout');
    return NextResponse.json({ success: true, product: saved });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
