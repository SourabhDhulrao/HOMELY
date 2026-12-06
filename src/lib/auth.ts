import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';

export const ADMIN_COOKIE_NAME = 'homely_admin_auth';
export const ADMIN_COOKIE_VALUE = 'authenticated';

export function isAdminRequest(request: NextRequest): boolean {
  const cookie = request.cookies.get(ADMIN_COOKIE_NAME);
  return cookie?.value === ADMIN_COOKIE_VALUE;
}

export function isAdminSessionServer(): boolean {
  try {
    const cookieStore = cookies();
    return cookieStore.get(ADMIN_COOKIE_NAME)?.value === ADMIN_COOKIE_VALUE;
  } catch {
    return false;
  }
}

export function requireAdmin(request: NextRequest): NextResponse | null {
  if (!isAdminRequest(request)) {
    return NextResponse.json(
      { error: 'Unauthorized. Please log in to the HOMELY Admin Studio.' },
      { status: 401 }
    );
  }
  return null;
}
