import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { logAutomationEvent } from '@/lib/services/AutomationStoreService';
import { PinterestService } from '@/lib/services/PinterestService';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const origin = request.nextUrl.origin;
  const { searchParams } = request.nextUrl;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const oauthError = searchParams.get('error');

  if (oauthError) {
    await logAutomationEvent({
      event_type: 'pinterest_oauth',
      source: 'pinterest',
      status: 'error',
      message: `Pinterest OAuth denied: ${oauthError}`,
    });
    return NextResponse.redirect(
      new URL(`/admin/automation?pinterest_error=${encodeURIComponent(oauthError)}`, origin)
    );
  }

  const storedState = request.cookies.get('homely_pinterest_oauth_state')?.value;
  if (!code || !state || !storedState || state !== storedState) {
    return NextResponse.redirect(
      new URL('/admin/automation?pinterest_error=invalid_state', origin)
    );
  }

  try {
    await PinterestService.exchangeCodeForConnection(code, origin);
    const res = NextResponse.redirect(
      new URL('/admin/automation?pinterest_connected=1', origin)
    );
    res.cookies.delete('homely_pinterest_oauth_state');
    return res;
  } catch (err: any) {
    const res = NextResponse.redirect(
      new URL(
        `/admin/automation?pinterest_error=${encodeURIComponent(err?.message || 'oauth_failed')}`,
        origin
      )
    );
    res.cookies.delete('homely_pinterest_oauth_state');
    return res;
  }
}
