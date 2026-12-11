import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { isAdminRequest, requireAdmin } from '@/lib/auth';
import { getProductById, saveProduct, deleteProduct } from '@/lib/dataService';
import { N8nService } from '@/lib/services/N8nService';
import { PinterestService } from '@/lib/services/PinterestService';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const product = await getProductById(params.id);
    if (!product || (!product.is_published && !isAdminRequest(request))) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }
    return NextResponse.json(product);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    const existing = await getProductById(params.id);
    if (!existing) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }
    const nextImageUrl =
      body.image_url !== undefined ? body.image_url : existing.image_url;
    const nextAllowNoImg =
      body.allow_publish_without_image !== undefined
        ? Boolean(body.allow_publish_without_image)
        : Boolean(existing.allow_publish_without_image);
    const nextIsPublished =
      body.is_published !== undefined ? Boolean(body.is_published) : existing.is_published;

    if (nextIsPublished && !nextImageUrl && !nextAllowNoImg) {
      return NextResponse.json(
        {
          error:
            'Cannot publish product without a verified matching image unless explicitly allowed.',
        },
        { status: 400 }
      );
    }

    const updated = await saveProduct({ ...existing, ...body, id: params.id });
    if (updated.is_published && !existing.is_published) {
      try {
        await PinterestService.handleProductPublished(updated.id);
        await N8nService.emitEvent('product_published', { product: updated });
      } catch {
        // Non-blocking automation hook
      }
    }
    revalidatePath('/', 'layout');
    return NextResponse.json({ success: true, product: updated });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const success = await deleteProduct(params.id);
    revalidatePath('/', 'layout');
    return NextResponse.json({ success });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
