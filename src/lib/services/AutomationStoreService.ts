import { cache } from 'react';
import { isSupabaseConfigured, supabaseAdmin } from '../supabase';
import {
  AutomationLog,
  AutomationSettings,
  PinterestBoard,
  PinterestConnection,
  PinterestPinJob,
  PublicPinterestConnectionStatus,
} from '../types';

export const HARD_DAILY_PIN_LIMIT = 3;
export const IST_TIMEZONE = 'Asia/Kolkata';

const DEFAULT_SETTINGS: AutomationSettings = {
  id: 'default',
  auto_product_import_enabled: true,
  auto_pinterest_publish_enabled: false,
  publishing_schedule: 'spaced_throughout_day',
  max_pins_per_day: 3,
  require_manual_approval: true,
  automation_paused: false,
  timezone: IST_TIMEZONE,
  default_pinterest_board_id: null,
  n8n_webhook_url: process.env.N8N_WEBHOOK_URL || null,
  n8n_last_heartbeat_at: null,
  updated_at: new Date().toISOString(),
};

// In-memory fallback stores when Supabase is not configured or tables haven't been migrated yet
let memorySettings: AutomationSettings = { ...DEFAULT_SETTINGS };
let memoryPinterestConnection: PinterestConnection | null = null;
let memoryPinterestProfileUrl: string = (process.env.NEXT_PUBLIC_PINTEREST_PROFILE_URL || '').trim();
let memoryPinterestBoardName: string = 'HOMELY Finds';
let memoryPinterestWebhookUrl: string = '';
let memoryPinterestBoards: PinterestBoard[] = [];
let memoryPinJobs: PinterestPinJob[] = [];
let memoryAutomationLogs: AutomationLog[] = [];

function isMissingTable(error: any): boolean {
  const msg = `${error?.message || ''} ${error?.details || ''}`.toLowerCase();
  return (
    error?.code === '42P01' ||
    error?.code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

/* =========================================================================
   ASIA/KOLKATA DATE & SCHEDULING HELPERS
========================================================================= */

export function getIstDateKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function addDaysToIstDateKey(istDateKey: string, days: number): string {
  const base = new Date(`${istDateKey}T12:00:00+05:30`);
  base.setUTCDate(base.getUTCDate() + days);
  return getIstDateKey(base);
}

export const SPACED_IST_SLOTS = ['10:00', '14:30', '19:30'];

/* =========================================================================
   AUTOMATION SETTINGS
========================================================================= */

export async function getAutomationSettings(): Promise<AutomationSettings> {
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .from('automation_settings')
        .select('*')
        .eq('id', 'default')
        .maybeSingle();

      if (!error && data) {
        return {
          ...DEFAULT_SETTINGS,
          ...data,
          max_pins_per_day: Math.max(
            1,
            Math.min(HARD_DAILY_PIN_LIMIT, Number(data.max_pins_per_day) || HARD_DAILY_PIN_LIMIT)
          ),
          timezone: IST_TIMEZONE,
        };
      }

      if (!error && !data) {
        await supabaseAdmin.from('automation_settings').upsert(DEFAULT_SETTINGS);
        return { ...DEFAULT_SETTINGS };
      }
    } catch {
      // Fallback to memory
    }
  }

  return { ...memorySettings };
}

export async function updateAutomationSettings(
  patch: Partial<AutomationSettings>
): Promise<AutomationSettings> {
  const current = await getAutomationSettings();
  const cappedMaxPins =
    patch.max_pins_per_day !== undefined
      ? Math.max(1, Math.min(HARD_DAILY_PIN_LIMIT, Number(patch.max_pins_per_day) || HARD_DAILY_PIN_LIMIT))
      : current.max_pins_per_day;

  const next: AutomationSettings = {
    ...current,
    ...patch,
    id: 'default',
    max_pins_per_day: cappedMaxPins,
    publishing_schedule: 'spaced_throughout_day',
    timezone: IST_TIMEZONE,
    updated_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { error } = await supabaseAdmin.from('automation_settings').upsert(next);
      if (error && !isMissingTable(error)) {
        throw new Error(`Failed to save automation settings: ${error.message}`);
      }
    } catch (e: any) {
      if (!isMissingTable(e)) {
        console.warn('Supabase automation_settings upsert warning:', e?.message);
      }
    }
  }

  memorySettings = next;
  return next;
}

/* =========================================================================
   PINTEREST CONNECTIONS & BOARDS
========================================================================= */

export function isPinterestOAuthConfigured(): boolean {
  return Boolean(process.env.PINTEREST_CLIENT_ID && process.env.PINTEREST_CLIENT_SECRET);
}

export async function getPinterestConnectionRaw(): Promise<PinterestConnection | null> {
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .from('pinterest_connections')
        .select('*')
        .eq('id', 'default')
        .maybeSingle();
      if (!error && data) {
        return data as PinterestConnection;
      }
    } catch {
      // Fallback
    }
  }
  return memoryPinterestConnection;
}

export async function getPublicPinterestConnectionStatus(): Promise<PublicPinterestConnectionStatus> {
  const configured = isPinterestOAuthConfigured();
  const conn = await getPinterestConnectionRaw();

  if (!conn || conn.status === 'disconnected') {
    return {
      configured,
      connected: false,
      status: configured ? 'disconnected' : 'not_configured',
      pinterest_user_id: null,
      username: null,
      account_type: null,
      token_expires_at: null,
      scopes: null,
      connected_at: null,
    };
  }

  return {
    configured,
    connected: conn.status === 'connected',
    status: conn.status,
    pinterest_user_id: conn.pinterest_user_id,
    username: conn.username,
    account_type: conn.account_type,
    token_expires_at: conn.token_expires_at,
    scopes: conn.scopes,
    connected_at: conn.connected_at,
  };
}

export async function savePinterestConnection(
  connection: Omit<PinterestConnection, 'id' | 'updated_at'>
): Promise<PinterestConnection> {
  const full: PinterestConnection = {
    ...connection,
    id: 'default',
    updated_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      await supabaseAdmin.from('pinterest_connections').upsert(full);
    } catch {
      // Fallback
    }
  }

  memoryPinterestConnection = full;
  return full;
}

export async function disconnectPinterestConnection(): Promise<void> {
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      await supabaseAdmin.from('pinterest_boards').delete().eq('connection_id', 'default');
      await supabaseAdmin.from('pinterest_connections').delete().eq('id', 'default');
    } catch {
      // Fallback
    }
  }
  memoryPinterestConnection = null;
  memoryPinterestBoards = [];
}

export function normalizePinterestUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const withProto = trimmed.startsWith('http://') || trimmed.startsWith('https://')
      ? trimmed
      : `https://${trimmed}`;
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    const host = parsed.hostname.toLowerCase();
    const isPinterest =
      host === 'pinterest.com' ||
      host.endsWith('.pinterest.com') ||
      host === 'pinterest.in' ||
      host.endsWith('.pinterest.in') ||
      host === 'pin.it';
    return isPinterest ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export async function getSavedPinterestProfileUrl(): Promise<string> {
  const envProfile = normalizePinterestUrl(process.env.NEXT_PUBLIC_PINTEREST_PROFILE_URL || '');
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { data: rows } = await supabaseAdmin
        .from('pinterest_connections')
        .select('id, username, status')
        .in('id', ['profile_config', 'default']);

      const profileRow = rows?.find((r: any) => r.id === 'profile_config');
      if (profileRow?.username) {
        const normalized = normalizePinterestUrl(profileRow.username);
        if (normalized) return normalized;
      }

      const oauthRow = rows?.find((r: any) => r.id === 'default');
      if (oauthRow?.status === 'connected' && oauthRow?.username) {
        return `https://www.pinterest.com/${String(oauthRow.username).replace(/^@/, '')}/`;
      }
    } catch {
      // Fallback
    }
  }

  if (memoryPinterestConnection?.status === 'connected' && memoryPinterestConnection.username) {
    return `https://www.pinterest.com/${memoryPinterestConnection.username.replace(/^@/, '')}/`;
  }
  return memoryPinterestProfileUrl || envProfile;
}

export const getCachedPinterestProfileUrl = cache(getSavedPinterestProfileUrl);

export async function savePinterestProfileUrl(rawUrl: string): Promise<string> {
  const normalized = rawUrl.trim() ? normalizePinterestUrl(rawUrl) : '';
  if (rawUrl.trim() && !normalized) {
    throw new Error('Pinterest profile/board URL must be a valid pinterest.com or pin.it link.');
  }

  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      if (!normalized) {
        await supabaseAdmin.from('pinterest_connections').delete().eq('id', 'profile_config');
      } else {
        await supabaseAdmin.from('pinterest_connections').upsert({
          id: 'profile_config',
          pinterest_user_id: 'profile_override',
          username: normalized,
          account_type: 'PROFILE_URL',
          access_token_encrypted: '',
          refresh_token_encrypted: null,
          status: 'disconnected',
          updated_at: new Date().toISOString(),
        });
      }
    } catch {
      // Fallback
    }
  }

  memoryPinterestProfileUrl = normalized;
  return normalized;
}

export async function getSavedPinterestBoardName(): Promise<string> {
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { data } = await supabaseAdmin
        .from('pinterest_connections')
        .select('username')
        .eq('id', 'board_name_config')
        .maybeSingle();
      if (data?.username && String(data.username).trim()) {
        return String(data.username).trim();
      }
    } catch {
      // Fallback
    }
  }
  return memoryPinterestBoardName || 'HOMELY Finds';
}

export async function savePinterestBoardName(boardName: string): Promise<string> {
  const clean = (boardName || '').trim() || 'HOMELY Finds';
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      await supabaseAdmin.from('pinterest_connections').upsert({
        id: 'board_name_config',
        pinterest_user_id: 'board_name_override',
        username: clean,
        account_type: 'BOARD_NAME',
        access_token_encrypted: '',
        refresh_token_encrypted: null,
        status: 'disconnected',
        updated_at: new Date().toISOString(),
      });
    } catch {
      // Fallback
    }
  }
  memoryPinterestBoardName = clean;
  return clean;
}

export function isExternalAutomationBridgeUrl(rawUrl: string): boolean {
  try {
    const host = new URL((rawUrl || '').trim()).hostname.toLowerCase();
    return (
      host.endsWith('.make.com') ||
      host === 'make.com' ||
      host.endsWith('.integromat.com') ||
      host === 'integromat.com' ||
      host.endsWith('.zapier.com') ||
      host === 'zapier.com'
    );
  } catch {
    return false;
  }
}

export async function getSavedPinterestWebhookUrl(): Promise<string> {
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { data } = await supabaseAdmin
        .from('pinterest_connections')
        .select('username')
        .eq('id', 'make_webhook_config')
        .maybeSingle();
      if (data?.username && String(data.username).trim()) {
        return String(data.username).trim();
      }
    } catch {
      // Fallback
    }
  }

  if (memoryPinterestWebhookUrl) return memoryPinterestWebhookUrl;
  const settings = await getAutomationSettings();
  if (settings.n8n_webhook_url && isExternalAutomationBridgeUrl(settings.n8n_webhook_url)) {
    return settings.n8n_webhook_url.trim();
  }
  return '';
}

export async function savePinterestWebhookUrl(webhookUrl: string): Promise<string> {
  const clean = (webhookUrl || '').trim();
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      if (!clean) {
        await supabaseAdmin.from('pinterest_connections').delete().eq('id', 'make_webhook_config');
      } else {
        await supabaseAdmin.from('pinterest_connections').upsert({
          id: 'make_webhook_config',
          pinterest_user_id: 'make_webhook_override',
          username: clean,
          account_type: 'WEBHOOK_URL',
          access_token_encrypted: '',
          refresh_token_encrypted: null,
          status: 'disconnected',
          updated_at: new Date().toISOString(),
        });
      }
    } catch {
      // Fallback
    }
  }
  memoryPinterestWebhookUrl = clean;

  // Prevent Make/Zapier Pinterest webhook URLs from also receiving generic n8n system events
  const settings = await getAutomationSettings();
  if (
    settings.n8n_webhook_url &&
    (settings.n8n_webhook_url.trim() === clean || isExternalAutomationBridgeUrl(settings.n8n_webhook_url))
  ) {
    await updateAutomationSettings({ n8n_webhook_url: null });
  }

  return clean;
}

export async function getPinterestBoards(): Promise<PinterestBoard[]> {
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .from('pinterest_boards')
        .select('*')
        .order('name', { ascending: true });
      if (!error && data) {
        return data as PinterestBoard[];
      }
    } catch {
      // Fallback
    }
  }
  return [...memoryPinterestBoards].sort((a, b) => a.name.localeCompare(b.name));
}

export async function savePinterestBoards(boards: PinterestBoard[]): Promise<PinterestBoard[]> {
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      if (boards.length > 0) {
        await supabaseAdmin.from('pinterest_boards').upsert(boards);
      }
    } catch {
      // Fallback
    }
  }
  memoryPinterestBoards = boards;
  return boards;
}

export async function selectDefaultPinterestBoard(boardId: string): Promise<void> {
  const boards = await getPinterestBoards();
  const updated = boards.map((b) => ({
    ...b,
    is_selected: b.id === boardId,
  }));
  await savePinterestBoards(updated);
  await updateAutomationSettings({ default_pinterest_board_id: boardId });
}

/* =========================================================================
   PINTEREST PIN JOBS & DAILY QUOTA (ASIA/KOLKATA, MAX 3/DAY)
========================================================================= */

export async function getPinterestPinJobs(limit = 100): Promise<PinterestPinJob[]> {
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .from('pinterest_pin_jobs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (!error && data) {
        return data as PinterestPinJob[];
      }
    } catch {
      // Fallback
    }
  }
  return [...memoryPinJobs]
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, limit);
}

export async function getPinterestPinJobById(id: string): Promise<PinterestPinJob | null> {
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .from('pinterest_pin_jobs')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (!error && data) {
        return data as PinterestPinJob;
      }
    } catch {
      // Fallback
    }
  }
  return memoryPinJobs.find((j) => j.id === id) || null;
}

export async function findPinterestPinJobByDedupeKey(
  dedupeKey: string
): Promise<PinterestPinJob | null> {
  if (!dedupeKey) return null;
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .from('pinterest_pin_jobs')
        .select('*')
        .eq('dedupe_key', dedupeKey)
        .maybeSingle();
      if (!error && data) {
        return data as PinterestPinJob;
      }
    } catch {
      // Fallback
    }
  }
  return memoryPinJobs.find((j) => j.dedupe_key === dedupeKey) || null;
}

export async function savePinterestPinJob(
  job: Omit<PinterestPinJob, 'id' | 'created_at' | 'updated_at'> & {
    id?: string;
    created_at?: string;
  }
): Promise<PinterestPinJob> {
  const now = new Date().toISOString();
  const full: PinterestPinJob = {
    ...job,
    id: job.id || `pinjob-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    created_at: job.created_at || now,
    updated_at: now,
  };

  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { product_name: _pn, product_slug: _ps, board_name: _bn, ...dbRow } = full as any;
      const { error } = await supabaseAdmin.from('pinterest_pin_jobs').upsert(dbRow);
      if (error && !isMissingTable(error)) {
        throw new Error(`Database error saving Pin job: ${error.message}`);
      }
    } catch (e: any) {
      if (!isMissingTable(e)) {
        console.warn('Supabase pin job save warning:', e?.message);
      }
    }
  }

  const idx = memoryPinJobs.findIndex((j) => j.id === full.id);
  if (idx >= 0) {
    memoryPinJobs[idx] = full;
  } else {
    memoryPinJobs.unshift(full);
  }
  return full;
}

/**
 * Counts Pins published (or actively publishing) for a given Asia/Kolkata calendar date.
 */
export async function countPublishedPinsForIstDate(istDateKey: string): Promise<number> {
  const jobs = await getPinterestPinJobs(500);
  return jobs.filter((job) => {
    if (job.status !== 'published' && job.status !== 'publishing') return false;
    const refTs = job.published_at || job.updated_at;
    if (!refTs) return false;
    return getIstDateKey(new Date(refTs)) === istDateKey;
  }).length;
}

export async function getDailyPinQuotaStatus(): Promise<{
  istDateKey: string;
  publishedToday: number;
  maxPerDay: number;
  remainingToday: number;
}> {
  const settings = await getAutomationSettings();
  const maxPerDay = Math.min(HARD_DAILY_PIN_LIMIT, settings.max_pins_per_day || HARD_DAILY_PIN_LIMIT);
  const istDateKey = getIstDateKey(new Date());
  const publishedToday = await countPublishedPinsForIstDate(istDateKey);
  return {
    istDateKey,
    publishedToday,
    maxPerDay,
    remainingToday: Math.max(0, maxPerDay - publishedToday),
  };
}

/**
 * Computes the next spaced Asia/Kolkata publishing slot respecting max_pins_per_day (<= 3).
 */
export async function computeNextSpacedSlotIST(): Promise<string> {
  const settings = await getAutomationSettings();
  const maxPerDay = Math.min(HARD_DAILY_PIN_LIMIT, settings.max_pins_per_day || HARD_DAILY_PIN_LIMIT);
  const slots = SPACED_IST_SLOTS.slice(0, maxPerDay);
  const jobs = await getPinterestPinJobs(500);
  const nowMs = Date.now();
  const todayKey = getIstDateKey(new Date());

  for (let dayOffset = 0; dayOffset < 30; dayOffset++) {
    const dateKey = dayOffset === 0 ? todayKey : addDaysToIstDateKey(todayKey, dayOffset);

    const usedSlotsOnDay = jobs.filter((j) => {
      if (j.status === 'published' || j.status === 'publishing') {
        const ts = j.published_at || j.updated_at;
        return ts && getIstDateKey(new Date(ts)) === dateKey;
      }
      if (j.status === 'scheduled' && j.scheduled_for) {
        return getIstDateKey(new Date(j.scheduled_for)) === dateKey;
      }
      return false;
    });

    if (usedSlotsOnDay.length >= maxPerDay) {
      continue;
    }

    for (const hhmm of slots) {
      const slotDate = new Date(`${dateKey}T${hhmm}:00+05:30`);
      const slotMs = slotDate.getTime();
      if (slotMs <= nowMs + 60_000) continue;

      const collision = usedSlotsOnDay.some((u) => {
        const uTs = new Date(u.scheduled_for || u.published_at || u.updated_at).getTime();
        return Math.abs(uTs - slotMs) < 30 * 60_000;
      });
      if (!collision) {
        return slotDate.toISOString();
      }
    }
  }

  // Fallback to tomorrow 10:00 IST
  const tomorrowKey = addDaysToIstDateKey(todayKey, 1);
  return new Date(`${tomorrowKey}T10:00:00+05:30`).toISOString();
}

/* =========================================================================
   AUTOMATION LOGS
========================================================================= */

export async function logAutomationEvent(entry: {
  event_type: string;
  source?: string;
  status: 'success' | 'warning' | 'error' | 'info';
  message: string;
  entity_type?: string | null;
  entity_id?: string | null;
  details?: Record<string, any>;
  retry_count?: number;
}): Promise<AutomationLog> {
  const full: AutomationLog = {
    id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    event_type: entry.event_type,
    source: entry.source || 'system',
    status: entry.status,
    message: entry.message,
    entity_type: entry.entity_type || null,
    entity_id: entry.entity_id || null,
    details: entry.details || {},
    retry_count: entry.retry_count || 0,
    created_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      await supabaseAdmin.from('automation_logs').insert(full);
    } catch {
      // Fallback
    }
  }

  memoryAutomationLogs.unshift(full);
  if (memoryAutomationLogs.length > 500) {
    memoryAutomationLogs = memoryAutomationLogs.slice(0, 500);
  }

  return full;
}

export async function getAutomationLogs(limit = 100): Promise<AutomationLog[]> {
  if (isSupabaseConfigured && supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .from('automation_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (!error && data) {
        return data as AutomationLog[];
      }
    } catch {
      // Fallback
    }
  }

  return memoryAutomationLogs.slice(0, limit);
}
