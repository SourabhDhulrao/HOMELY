import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { getSampleCsvTemplate } from '@/lib/services/CsvImportService';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const csvContent = getSampleCsvTemplate();
  return new NextResponse(csvContent, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="homely-bulk-import-template.csv"',
      'Cache-Control': 'no-store',
    },
  });
}
