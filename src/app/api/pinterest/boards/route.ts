import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import {
  getPinterestBoards,
  selectDefaultPinterestBoard,
} from '@/lib/services/AutomationStoreService';
import { PinterestService } from '@/lib/services/PinterestService';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const boards = await getPinterestBoards();
  return NextResponse.json({ success: true, boards });
}

export async function POST(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    const action = String(body.action || '');

    if (action === 'sync') {
      const boards = await PinterestService.syncBoards();
      return NextResponse.json({ success: true, boards });
    }

    if (action === 'select') {
      const boardId = String(body.boardId || '');
      if (!boardId) {
        return NextResponse.json({ error: 'boardId is required.' }, { status: 400 });
      }
      await selectDefaultPinterestBoard(boardId);
      const boards = await getPinterestBoards();
      return NextResponse.json({ success: true, boards });
    }

    if (action === 'disconnect') {
      await PinterestService.disconnect();
      return NextResponse.json({ success: true, boards: [] });
    }

    return NextResponse.json({ error: 'Unsupported board action.' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Pinterest board action failed.' },
      { status: 400 }
    );
  }
}
