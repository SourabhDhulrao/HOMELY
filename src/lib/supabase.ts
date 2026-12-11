import { createClient, SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (process.env.SUPABASE_URL || '').trim();
const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || '').trim();
const supabaseServiceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && (supabaseAnonKey || supabaseServiceKey));

export type SupabaseServiceKeyState =
  | 'unconfigured'
  | 'missing_service_key'
  | 'wrong_publishable_key'
  | 'wrong_anon_jwt'
  | 'valid_secret'
  | 'unknown_format';

function inspectJwtRole(token: string): string | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    const parsed = JSON.parse(json);
    return typeof parsed?.role === 'string' ? parsed.role : null;
  } catch {
    return null;
  }
}

/**
 * Ensures new opaque Supabase API keys (`sb_secret_...` / `sb_publishable_...`)
 * are sent strictly in the `apikey` header rather than as `Authorization: Bearer`.
 */
function createKeySafeFetch(apiKey: string): typeof fetch | undefined {
  const isOpaqueKey = apiKey.startsWith('sb_secret_') || apiKey.startsWith('sb_publishable_');
  if (!isOpaqueKey) return undefined;

  return (input, init) => {
    const headers = new Headers(init?.headers);
    const auth = headers.get('authorization') || '';
    if (auth === `Bearer ${apiKey}`) {
      headers.delete('authorization');
    }
    return fetch(input, { ...init, headers });
  };
}

export function getSupabaseKeyDiagnostics(): {
  configured: boolean;
  hasUrl: boolean;
  hasAnonKey: boolean;
  serviceKeyState: SupabaseServiceKeyState;
  hint: string;
} {
  if (!supabaseUrl) {
    return {
      configured: false,
      hasUrl: false,
      hasAnonKey: Boolean(supabaseAnonKey),
      serviceKeyState: 'unconfigured',
      hint: 'SUPABASE_URL is not configured.',
    };
  }

  if (!supabaseServiceKey) {
    return {
      configured: isSupabaseConfigured,
      hasUrl: true,
      hasAnonKey: Boolean(supabaseAnonKey),
      serviceKeyState: 'missing_service_key',
      hint: 'SUPABASE_SERVICE_ROLE_KEY is missing in environment variables. Copy the Secret key (sb_secret_... or legacy service_role key) from Supabase → Project Settings → API Keys into Vercel, then Redeploy.',
    };
  }

  if (supabaseServiceKey.startsWith('sb_publishable_')) {
    return {
      configured: true,
      hasUrl: true,
      hasAnonKey: Boolean(supabaseAnonKey),
      serviceKeyState: 'wrong_publishable_key',
      hint: 'SUPABASE_SERVICE_ROLE_KEY in Vercel currently holds a Publishable key (sb_publishable_...). Replace it with your Secret key (sb_secret_...) from Supabase → Project Settings → API Keys, then Redeploy.',
    };
  }

  if (supabaseServiceKey.startsWith('sb_secret_')) {
    return {
      configured: true,
      hasUrl: true,
      hasAnonKey: Boolean(supabaseAnonKey),
      serviceKeyState: 'valid_secret',
      hint: 'Using Supabase Secret key (sb_secret_...).',
    };
  }

  const jwtRole = inspectJwtRole(supabaseServiceKey);
  if (jwtRole === 'service_role') {
    return {
      configured: true,
      hasUrl: true,
      hasAnonKey: Boolean(supabaseAnonKey),
      serviceKeyState: 'valid_secret',
      hint: 'Using Supabase service_role JWT key.',
    };
  }

  if (jwtRole === 'anon') {
    return {
      configured: true,
      hasUrl: true,
      hasAnonKey: Boolean(supabaseAnonKey),
      serviceKeyState: 'wrong_anon_jwt',
      hint: 'SUPABASE_SERVICE_ROLE_KEY in Vercel currently holds the public anon key instead of service_role. Replace it with your Secret/service_role key from Supabase, then Redeploy.',
    };
  }

  return {
    configured: true,
    hasUrl: true,
    hasAnonKey: Boolean(supabaseAnonKey),
    serviceKeyState: 'unknown_format',
    hint: 'SUPABASE_SERVICE_ROLE_KEY is set.',
  };
}

const anonFetch = createKeySafeFetch(supabaseAnonKey);
const serviceFetch = createKeySafeFetch(supabaseServiceKey);

// Public client (with anon / publishable key)
export const supabase: SupabaseClient | null =
  isSupabaseConfigured && supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        ...(anonFetch ? { global: { fetch: anonFetch } } : {}),
      })
    : null;

// Admin/Server client (strictly uses service key so missing/wrong key never silently runs as anon)
export const supabaseAdmin: SupabaseClient | null =
  isSupabaseConfigured && supabaseUrl && supabaseServiceKey
    ? createClient(supabaseUrl, supabaseServiceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        ...(serviceFetch ? { global: { fetch: serviceFetch } } : {}),
      })
    : null;
