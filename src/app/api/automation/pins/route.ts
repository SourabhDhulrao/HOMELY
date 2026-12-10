import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { getProductById } from '@/lib/dataService';
import {
  getDailyPinQuotaStatus,
  getPinterestPinJobs,
} from '@/lib/services/AutomationStoreService';
import { PinterestService } from '@/lib/services/PinterestService';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const [pinJobs, quota] = await Promise.all([
      getPinterestPinJobs(100),
      getDailyPinQuotaStatus(),
    ]);
    return NextResponse.json({ success: true, pinJobs, quota });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch Pinterest Pin queue.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    const action = String(body.action || '');

    if (action === 'generate') {
      const productId = String(body.productId || '');
      if (!productId) {
        return NextResponse.json({ error: 'productId is required.' }, { status: 400 });
      }
      const product = await getProductById(productId);
      if (!product) {
        return NextResponse.json({ error: 'Product not found.' }, { status: 404 });
      }
      const result = await PinterestService.createPinJobForProduct(product, {
        boardId: body.boardId ? String(body.boardId) : undefined,
        forceRegenerate: Boolean(body.forceRegenerate),
      });
      return NextResponse.json({ success: true, ...result });
    }

    if (action === 'approve') {
      const jobId = String(body.jobId || '');
      if (!jobId) return NextResponse.json({ error: 'jobId is required.' }, { status: 400 });
      const job = await PinterestService.approveAndSchedulePinJob(jobId, {
        pin_title: body.pin_title,
        pin_description: body.pin_description,
        board_id: body.board_id,
      });
      return NextResponse.json({ success: true, job });
    }

    if (action === 'publish_now' || action === 'retry') {
      const jobId = String(body.jobId || '');
      if (!jobId) return NextResponse.json({ error: 'jobId is required.' }, { status: 400 });
      const job = await PinterestService.publishPinJob(jobId);
      return NextResponse.json({ success: true, job });
    }

    if (action === 'reject') {
      const jobId = String(body.jobId || '');
      if (!jobId) return NextResponse.json({ error: 'jobId is required.' }, { status: 400 });
      const job = await PinterestService.rejectPinJob(jobId);
      return NextResponse.json({ success: true, job });
    }

    if (action === 'dispatch_due') {
      const result = await PinterestService.dispatchDueScheduledPins();
      return NextResponse.json({ success: true, ...result });
    }

    return NextResponse.json({ error: 'Unsupported Pin queue action.' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Pin action failed.' },
      { status: 400 }
    );
  }
}
