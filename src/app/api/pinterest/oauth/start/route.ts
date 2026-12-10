import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { isPinterestOAuthConfigured } from '@/lib/services/AutomationStoreService';
import { PinterestService } from '@/lib/services/PinterestService';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const origin = request.nextUrl.origin;

  if (!isPinterestOAuthConfigured()) {
    return NextResponse.redirect(
      new URL('/admin/automation?pinterest_error=missing_credentials', origin)
    );
  }

  const state = crypto.randomBytes(24).toString('hex');
  const authUrl = PinterestService.getAuthorizeUrl(state, origin);

  const response = NextResponse.redirect(authUrl);
  response.cookies.set('homely_pinterest_oauth_state', state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 600,
    path: '/',
  });

  return response;
}
