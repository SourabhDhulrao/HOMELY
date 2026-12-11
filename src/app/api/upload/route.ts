import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { ProductStorageService } from '@/lib/services/ProductStorageService';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const formData = await request.formData();
    let files = formData.getAll('files') as File[];

    if (!files || files.length === 0) {
      const single = formData.get('file') as File | null;
      if (single) {
        files = [single];
      }
    }

    if (!files || files.length === 0) {
      return NextResponse.json({ error: 'No image files provided for upload.' }, { status: 400 });
    }

    const stored = await ProductStorageService.uploadProductImages(files);
    const urls = stored.map((s) => s.url);
    const storageEngine = stored.some((s) => s.storage === 'supabase') ? 'supabase' : 'local';

    return NextResponse.json({
      success: true,
      urls,
      items: stored,
      storage: storageEngine,
      count: urls.length,
    });
  } catch (error: any) {
    console.error('File upload error:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to process image upload.' },
      { status: 400 }
    );
  }
}
