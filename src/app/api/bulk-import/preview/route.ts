import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { getAllAdminProducts, getCategories } from '@/lib/dataService';
import { CsvImportService, MAX_SPREADSHEET_BYTES } from '@/lib/services/CsvImportService';
import { AmazonLinkImportService } from '@/lib/services/AmazonLinkImportService';
import { ProductImportService } from '@/lib/services/ProductImportService';
import { BulkImportPreviewRow, ImportMethod } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const contentType = request.headers.get('content-type') || '';
    const [existingProducts, categories] = await Promise.all([
      getAllAdminProducts(),
      getCategories(),
    ]);

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const mode = String(formData.get('mode') || 'csv');
      const expectedPartnerTag = String(formData.get('expectedPartnerTag') || '').trim() || undefined;
      const resolveShortLinks = String(formData.get('resolveShortLinks') ?? 'true') !== 'false';
      const file = formData.get('file') as File | null;

      if (mode === 'amazon_links') {
        let linksText = String(formData.get('linksText') || '');
        let originalFilename: string | null = null;

        if (file) {
          const lower = file.name.toLowerCase();
          if (!lower.endsWith('.txt') && !lower.endsWith('.csv')) {
            return NextResponse.json(
              { error: 'Link import file must be a .txt or .csv file containing one URL per line.' },
              { status: 400 }
            );
          }
          if (file.size > 2 * 1024 * 1024) {
            return NextResponse.json(
              { error: 'Links text file exceeds the 2MB limit.' },
              { status: 400 }
            );
          }
          const buf = Buffer.from(await file.arrayBuffer());
          if (buf.subarray(0, 4096).includes(0x00)) {
            return NextResponse.json(
              { error: 'Text file appears to contain binary content.' },
              { status: 400 }
            );
          }
          linksText = buf.toString('utf8');
          originalFilename = file.name;
        }

        const links = AmazonLinkImportService.parseLinksText(linksText);
        if (links.length === 0) {
          return NextResponse.json(
            { error: 'Please paste at least one Amazon India URL or upload a .txt file of links.' },
            { status: 400 }
          );
        }

        const linkService = new AmazonLinkImportService();
        const rows = await linkService.buildPreview({
          links,
          existingProducts,
          categories,
          expectedPartnerTag,
          resolveShortLinks,
        });

        return NextResponse.json({
          success: true,
          importMethod: 'amazon_links' as ImportMethod,
          originalFilename,
          rows,
          summary: ProductImportService.buildSummary(rows),
        });
      }

      // CSV / XLSX spreadsheet preview
      if (!file) {
        return NextResponse.json(
          { error: 'Please select a .csv or .xlsx file to upload.' },
          { status: 400 }
        );
      }

      if (file.size > MAX_SPREADSHEET_BYTES) {
        return NextResponse.json(
          { error: `File "${file.name}" exceeds the 10MB size limit.` },
          { status: 400 }
        );
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      const { format, rows } = await CsvImportService.buildPreviewFromBuffer({
        filename: file.name,
        size: file.size,
        buffer,
        existingProducts,
        categories,
        expectedPartnerTag,
      });

      return NextResponse.json({
        success: true,
        importMethod: format as ImportMethod,
        originalFilename: file.name,
        rows,
        summary: ProductImportService.buildSummary(rows),
      });
    }

    // JSON payload: either amazon_links paste or row re-evaluation after inline edits
    const body = await request.json();
    const expectedPartnerTag =
      typeof body.expectedPartnerTag === 'string' && body.expectedPartnerTag.trim()
        ? body.expectedPartnerTag.trim()
        : undefined;

    if (body.action === 'recheck' && Array.isArray(body.rows)) {
      const importMethod: ImportMethod = body.importMethod || 'csv';
      const rechecked = ProductImportService.reevaluatePreviewRows({
        rows: body.rows as BulkImportPreviewRow[],
        existingProducts,
        categories,
        importMethod,
        expectedPartnerTag,
      });

      return NextResponse.json({
        success: true,
        importMethod,
        rows: rechecked,
        summary: ProductImportService.buildSummary(rechecked),
      });
    }

    if (body.mode === 'amazon_links') {
      const links = AmazonLinkImportService.parseLinksText(String(body.linksText || ''));
      if (links.length === 0) {
        return NextResponse.json(
          { error: 'Please paste at least one Amazon India URL.' },
          { status: 400 }
        );
      }

      const linkService = new AmazonLinkImportService();
      const rows = await linkService.buildPreview({
        links,
        existingProducts,
        categories,
        expectedPartnerTag,
        resolveShortLinks: body.resolveShortLinks !== false,
      });

      return NextResponse.json({
        success: true,
        importMethod: 'amazon_links' as ImportMethod,
        originalFilename: null,
        rows,
        summary: ProductImportService.buildSummary(rows),
      });
    }

    return NextResponse.json({ error: 'Invalid preview request.' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to parse bulk import preview.' },
      { status: 400 }
    );
  }
}
