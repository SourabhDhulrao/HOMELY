import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { isAdminRequest } from '@/lib/auth';
import {
  getAutomationSettings,
  logAutomationEvent,
} from '@/lib/services/AutomationStoreService';
import {
  isN8nConfigured,
  N8nService,
  verifyN8nWebhookAuth,
} from '@/lib/services/N8nService';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const rawBody = '';
  const authorized = isAdminRequest(request) || verifyN8nWebhookAuth(request, rawBody);
  if (!authorized) {
    return NextResponse.json({ error: 'Unauthorized webhook access.' }, { status: 401 });
  }

  const settings = await getAutomationSettings();
  return NextResponse.json({
    success: true,
    ...isN8nConfigured(),
    automation_paused: settings.automation_paused,
    lastHeartbeatAt: settings.n8n_last_heartbeat_at,
    timezone: settings.timezone,
    supportedActions: [
      'ping',
      'bulk_import',
      'enrich_product',
      'generate_ai_content',
      'product_published',
      'generate_pin',
      'dispatch_pins',
      'record_pin_url',
    ],
  });
}

export async function POST(request: NextRequest) {
  let rawBody = '';
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const authorized = isAdminRequest(request) || verifyN8nWebhookAuth(request, rawBody);
  if (!authorized) {
    await logAutomationEvent({
      event_type: 'n8n_webhook_unauthorized',
      source: 'n8n',
      status: 'error',
      message: 'Rejected unauthenticated inbound n8n webhook attempt.',
    });
    return NextResponse.json({ error: 'Unauthorized webhook signature or secret.' }, { status: 401 });
  }

  try {
    const body = rawBody ? JSON.parse(rawBody) : {};
    const result = await N8nService.handleInboundAction(body);
    revalidatePath('/', 'layout');
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    await logAutomationEvent({
      event_type: 'n8n_webhook',
      source: 'n8n',
      status: 'error',
      message: `Inbound n8n webhook error: ${error?.message || 'Unknown error'}`,
    });
    return NextResponse.json(
      { error: error?.message || 'Webhook execution failed.' },
      { status: 400 }
    );
  }
}
