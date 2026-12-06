import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { getAllAdminProducts, getImportHistory, getImportJobById } from '@/lib/dataService';
import { ProductImportService } from '@/lib/services/ProductImportService';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const jobId = searchParams.get('jobId');
    const format = searchParams.get('format');

    if (jobId) {
      const job = await getImportJobById(jobId);
      if (!job) {
        return NextResponse.json({ error: 'Import job not found.' }, { status: 404 });
      }

      if (format === 'csv') {
        const csv = ProductImportService.generateErrorsCsv(job.errors || []);
        return new NextResponse(csv, {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="homely-import-errors-${job.id}.csv"`,
            'Cache-Control': 'no-store',
          },
        });
      }

      return NextResponse.json({ success: true, job });
    }

    const [jobs, products] = await Promise.all([
      getImportHistory(50),
      getAllAdminProducts(),
    ]);

    const totalProductsImported = jobs.reduce((acc, j) => acc + (j.successful_rows || 0), 0);
    const successfullyImported = totalProductsImported;
    const duplicateProductsDetected = jobs.reduce((acc, j) => acc + (j.duplicate_rows || 0), 0);
    const failedImports = jobs.reduce((acc, j) => acc + (j.failed_rows || 0), 0);
    const draftProducts = products.filter((p) => !p.is_published).length;
    const publishedProducts = products.filter((p) => p.is_published).length;
    const productsRequiringReview = products.filter(
      (p) =>
        p.needs_review ||
        !p.is_published ||
        !p.image_url ||
        !p.name ||
        !p.amazon_affiliate_url
    ).length;

    return NextResponse.json({
      success: true,
      jobs,
      stats: {
        totalProductsImported,
        successfullyImported,
        productsRequiringReview,
        duplicateProductsDetected,
        failedImports,
        draftProducts,
        publishedProducts,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to load import history.' },
      { status: 500 }
    );
  }
}
