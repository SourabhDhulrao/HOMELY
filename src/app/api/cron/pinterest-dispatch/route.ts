import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/auth';
import { timingSafeSecretEquals } from '@/lib/services/CryptoService';
import { verifyN8nWebhookAuth } from '@/lib/services/N8nService';
import { PinterestService } from '@/lib/services/PinterestService';

export const dynamic = 'force-dynamic';

function isAuthorizedCronOrAdmin(request: NextRequest): boolean {
  if (isAdminRequest(request)) return true;
  if (verifyN8nWebhookAuth(request, '')) return true;

  const cronSecret = (process.env.CRON_SECRET || '').trim();
  if (!cronSecret) return false;

  const authHeader = request.headers.get('authorization') || '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return timingSafeSecretEquals(authHeader.slice(7).trim(), cronSecret);
  }
  return false;
}

export async function GET(request: NextRequest) {
  if (!isAuthorizedCronOrAdmin(request)) {
    return NextResponse.json({ error: 'Unauthorized scheduler call.' }, { status: 401 });
  }

  const result = await PinterestService.dispatchDueScheduledPins();
  return NextResponse.json({ success: true, ...result });
}

export async function POST(request: NextRequest) {
  return GET(request);
}
