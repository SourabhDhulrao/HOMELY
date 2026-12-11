import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth';
import { getAllAdminProducts, getCategories } from '@/lib/dataService';
import { ProductImportService } from '@/lib/services/ProductImportService';
import { BulkImportPreviewRow, ImportMethod } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    const rows = body.rows as BulkImportPreviewRow[];
    const importMethod = (body.importMethod || 'csv') as ImportMethod;
    const originalFilename =
      typeof body.originalFilename === 'string' ? body.originalFilename : null;
    const submissionToken =
      typeof body.submissionToken === 'string' ? body.submissionToken : undefined;
    const expectedPartnerTag =
      typeof body.expectedPartnerTag === 'string' && body.expectedPartnerTag.trim()
        ? body.expectedPartnerTag.trim()
        : undefined;

    if (!Array.isArray(rows) || rows.length === 0) {
      return NextResponse.json(
        { error: 'No rows provided for import.' },
        { status: 400 }
      );
    }

    const [existingProducts, categories] = await Promise.all([
      getAllAdminProducts(),
      getCategories(),
    ]);

    const result = await ProductImportService.executeImport({
      rows,
      existingProducts,
      categories,
      importMethod,
      originalFilename,
      adminUserId: 'admin',
      submissionToken,
      expectedPartnerTag,
    });

    revalidatePath('/', 'layout');

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Bulk import failed.' },
      { status: 500 }
    );
  }
}
