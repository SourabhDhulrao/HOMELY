import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { getAllAdminProducts } from '@/lib/dataService';
import {
  getSavedPinterestBoardName,
  logAutomationEvent,
  savePinterestBoardName,
} from '@/lib/services/AutomationStoreService';
import {
  buildPinterestPinMetadata,
  computeUtcScheduleTimestampForIndex,
  escapeCsvCell,
} from '@/lib/services/PinterestExportHelper';
import { getSiteBaseUrl } from '@/lib/services/PinterestService';

export const dynamic = 'force-dynamic';

const MAX_PINTEREST_CSV_ROWS = 200;

async function generatePinterestCsvResponse(params: {
  productIds?: string[];
  boardName?: string;
  scheduleMode?: string;
}) {
  const savedBoard = await getSavedPinterestBoardName();
  const boardName = params.boardName?.trim()
    ? await savePinterestBoardName(params.boardName.trim())
    : savedBoard;
  const scheduleMode = params.scheduleMode === 'spaced_3_per_day' ? 'spaced_3_per_day' : 'immediate';
  const siteBase = getSiteBaseUrl();

  const allProducts = await getAllAdminProducts();
  const requestedIds = Array.isArray(params.productIds)
    ? params.productIds.map((id) => String(id).trim()).filter(Boolean)
    : [];

  const filtered =
    requestedIds.length > 0
      ? allProducts.filter((p) => requestedIds.includes(p.id))
      : allProducts.filter((p) => p.is_published);

  if (filtered.length === 0) {
    return NextResponse.json(
      { error: 'No matching products selected or published for Pinterest CSV export.' },
      { status: 400 }
    );
  }

  const exportable = filtered
    .map((prod) => buildPinterestPinMetadata(prod, boardName, siteBase))
    .filter((item) => Boolean(item.imageUrl))
    .slice(0, MAX_PINTEREST_CSV_ROWS);

  if (exportable.length === 0) {
    return NextResponse.json(
      {
        error:
          'Selected products do not have a public image URL yet. Pinterest Bulk CSV requires a valid Media URL for each row.',
      },
      { status: 400 }
    );
  }

  // Exact Pinterest Business Bulk Import column headers (case-sensitive)
  const headers = [
    'Title',
    'Media URL',
    'Pinterest board',
    'Description',
    'Link',
    'Publish date',
    'Keywords',
  ];

  const lines: string[] = [headers.join(',')];
  exportable.forEach((item, index) => {
    const publishDate =
      scheduleMode === 'spaced_3_per_day' ? computeUtcScheduleTimestampForIndex(index) : '';
    lines.push(
      [
        escapeCsvCell(item.title, true),
        escapeCsvCell(item.imageUrl, false),
        escapeCsvCell(item.boardName, true),
        escapeCsvCell(item.description, true),
        escapeCsvCell(item.link, false),
        escapeCsvCell(publishDate, false),
        escapeCsvCell(item.keywords, true),
      ].join(',')
    );
  });

  await logAutomationEvent({
    event_type: 'pinterest_csv_export',
    source: 'admin',
    status: 'success',
    message: `Exported Pinterest Bulk CSV with ${exportable.length} product(s) for board "${boardName}" (${scheduleMode}).`,
  });

  const csvBody = '\uFEFF' + lines.join('\r\n');
  return new NextResponse(csvBody, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="homely-pinterest-bulk-pins.csv"',
      'X-Exported-Count': String(exportable.length),
      'X-Skipped-No-Image': String(Math.max(0, filtered.length - exportable.length)),
    },
  });
}

export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const idsParam = searchParams.get('ids') || '';
    const productIds = idsParam
      ? idsParam
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;

    return await generatePinterestCsvResponse({
      productIds,
      boardName: searchParams.get('board') || undefined,
      scheduleMode: searchParams.get('schedule') || 'immediate',
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to generate Pinterest Bulk CSV.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const body = await request.json().catch(() => ({}));
    return await generatePinterestCsvResponse({
      productIds: Array.isArray(body.productIds) ? body.productIds : undefined,
      boardName: typeof body.boardName === 'string' ? body.boardName : undefined,
      scheduleMode: typeof body.scheduleMode === 'string' ? body.scheduleMode : 'immediate',
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to generate Pinterest Bulk CSV.' },
      { status: 500 }
    );
  }
}
