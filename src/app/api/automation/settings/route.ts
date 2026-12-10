import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import {
  getAutomationSettings,
  logAutomationEvent,
  updateAutomationSettings,
} from '@/lib/services/AutomationStoreService';

export const dynamic = 'force-dynamic';

export async function PUT(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    const prev = await getAutomationSettings();

    const patch: Record<string, any> = {};
    if (typeof body.auto_product_import_enabled === 'boolean') {
      patch.auto_product_import_enabled = body.auto_product_import_enabled;
    }
    if (typeof body.auto_pinterest_publish_enabled === 'boolean') {
      patch.auto_pinterest_publish_enabled = body.auto_pinterest_publish_enabled;
    }
    if (body.max_pins_per_day !== undefined) {
      const requested = Number(body.max_pins_per_day);
      patch.max_pins_per_day = Math.max(1, Math.min(3, Number.isFinite(requested) ? requested : 3));
    }
    if (typeof body.require_manual_approval === 'boolean') {
      patch.require_manual_approval = body.require_manual_approval;
    }
    if (typeof body.automation_paused === 'boolean') {
      patch.automation_paused = body.automation_paused;
    }
    if (body.default_pinterest_board_id !== undefined) {
      patch.default_pinterest_board_id = body.default_pinterest_board_id
        ? String(body.default_pinterest_board_id)
        : null;
    }
    if (body.n8n_webhook_url !== undefined) {
      const url = String(body.n8n_webhook_url || '').trim();
      if (url) {
        try {
          const parsed = new URL(url);
          if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            return NextResponse.json(
              { error: 'n8n webhook URL must start with http:// or https://.' },
              { status: 400 }
            );
          }
        } catch {
          return NextResponse.json({ error: 'Invalid n8n webhook URL.' }, { status: 400 });
        }
      }
      patch.n8n_webhook_url = url || null;
    }

    const updated = await updateAutomationSettings(patch);

    if (
      typeof body.automation_paused === 'boolean' &&
      body.automation_paused !== prev.automation_paused
    ) {
      await logAutomationEvent({
        event_type: 'automation_paused',
        source: 'admin',
        status: updated.automation_paused ? 'warning' : 'success',
        message: updated.automation_paused
          ? 'Automation paused by administrator.'
          : 'Automation resumed by administrator.',
      });
    } else {
      await logAutomationEvent({
        event_type: 'automation_settings_updated',
        source: 'admin',
        status: 'info',
        message: `Updated automation settings (Auto-import: ${updated.auto_product_import_enabled}, Auto-Pinterest: ${updated.auto_pinterest_publish_enabled}, Manual approval: ${updated.require_manual_approval}, Max/day IST: ${updated.max_pins_per_day}).`,
      });
    }

    return NextResponse.json({ success: true, settings: updated });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to update automation settings.' },
      { status: 500 }
    );
  }
}
