import { getProductById, saveProduct } from '../dataService';
import { PinterestBoard, PinterestConnection, PinterestPinJob, Product } from '../types';
import { AiContentService } from './AiContentService';
import {
  computeNextSpacedSlotIST,
  disconnectPinterestConnection,
  findPinterestPinJobByDedupeKey,
  getAutomationSettings,
  getDailyPinQuotaStatus,
  getPinterestBoards,
  getPinterestConnectionRaw,
  getPinterestPinJobById,
  getPinterestPinJobs,
  isPinterestOAuthConfigured,
  logAutomationEvent,
  savePinterestBoards,
  savePinterestConnection,
  savePinterestPinJob,
  selectDefaultPinterestBoard,
} from './AutomationStoreService';
import { decryptSecret, encryptSecret } from './CryptoService';

function getPinterestApiBase(): string {
  if (process.env.PINTEREST_SANDBOX_MODE === 'true') {
    return 'https://api-sandbox.pinterest.com/v5';
  }
  return (process.env.PINTEREST_API_BASE_URL || 'https://api.pinterest.com/v5').replace(/\/+$/, '');
}

export function getPinterestOAuthRedirectUri(origin?: string): string {
  if (process.env.PINTEREST_REDIRECT_URI) {
    return process.env.PINTEREST_REDIRECT_URI.trim();
  }
  const baseUrl = (origin || process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(
    /\/+$/,
    ''
  );
  return `${baseUrl}/api/pinterest/oauth/callback`;
}

export function getSiteBaseUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  if (configured && !(process.env.VERCEL === '1' && configured.includes('localhost'))) {
    return configured;
  }
  return 'https://homely-beta-seven.vercel.app';
}

function toAbsoluteImageUrl(imageUrl: string): string {
  if (!imageUrl) return '';
  if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
    return imageUrl;
  }
  if (imageUrl.startsWith('/')) {
    return `${getSiteBaseUrl()}${imageUrl}`;
  }
  return imageUrl;
}

export class PinterestService {
  public static getAuthorizeUrl(state: string, origin?: string): string {
    if (!isPinterestOAuthConfigured()) {
      throw new Error(
        'Pinterest OAuth credentials are not configured (set PINTEREST_CLIENT_ID and PINTEREST_CLIENT_SECRET).'
      );
    }

    const redirectUri = getPinterestOAuthRedirectUri(origin);
    const params = new URLSearchParams({
      client_id: process.env.PINTEREST_CLIENT_ID!,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'boards:read,boards:write,pins:read,pins:write,user_accounts:read',
      state,
    });

    return `https://www.pinterest.com/oauth/?${params.toString()}`;
  }

  public static async exchangeCodeForConnection(
    code: string,
    origin?: string
  ): Promise<{ connection: PinterestConnection; boards: PinterestBoard[] }> {
    if (!isPinterestOAuthConfigured()) {
      throw new Error('Pinterest OAuth credentials not configured.');
    }

    const apiBase = getPinterestApiBase();
    const redirectUri = getPinterestOAuthRedirectUri(origin);
    const basicAuth = Buffer.from(
      `${process.env.PINTEREST_CLIENT_ID}:${process.env.PINTEREST_CLIENT_SECRET}`
    ).toString('base64');

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    });

    const tokenRes = await fetch(`${apiBase}/oauth/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });

    if (!tokenRes.ok) {
      const errTxt = await tokenRes.text();
      await logAutomationEvent({
        event_type: 'pinterest_oauth',
        source: 'pinterest',
        status: 'error',
        message: `Pinterest OAuth token exchange failed (${tokenRes.status}).`,
        details: { body: errTxt.slice(0, 300) },
      });
      throw new Error(`Pinterest OAuth token exchange failed (${tokenRes.status}).`);
    }

    const tokenJson = await tokenRes.json();
    const accessToken = tokenJson.access_token;
    const refreshToken = tokenJson.refresh_token || '';
    const expiresInSec = Number(tokenJson.expires_in) || 3600;
    const refreshExpiresInSec = Number(tokenJson.refresh_token_expires_in) || 0;

    // Fetch account profile
    let userProfile: { id?: string; username?: string; account_type?: string } = {};
    const meRes = await fetch(`${apiBase}/user_account`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (meRes.ok) {
      userProfile = await meRes.json();
    }

    const now = Date.now();
    const connection = await savePinterestConnection({
      pinterest_user_id: userProfile.id || null,
      username: userProfile.username || 'Pinterest Business',
      account_type: userProfile.account_type || 'BUSINESS',
      access_token_encrypted: encryptSecret(accessToken),
      refresh_token_encrypted: refreshToken ? encryptSecret(refreshToken) : null,
      token_expires_at: new Date(now + expiresInSec * 1000).toISOString(),
      refresh_token_expires_at: refreshExpiresInSec
        ? new Date(now + refreshExpiresInSec * 1000).toISOString()
        : null,
      scopes: tokenJson.scope || 'boards:read,boards:write,pins:read,pins:write,user_accounts:read',
      status: 'connected',
      connected_at: new Date(now).toISOString(),
    });

    const boards = await this.syncBoardsWithToken(accessToken, connection.id);

    await logAutomationEvent({
      event_type: 'pinterest_oauth',
      source: 'pinterest',
      status: 'success',
      message: `Connected Pinterest account "${connection.username}" with ${boards.length} board(s).`,
      entity_type: 'pinterest_connection',
      entity_id: connection.id,
    });

    return { connection, boards };
  }

  public static async refreshAccessToken(
    conn: PinterestConnection
  ): Promise<{ accessToken: string; connection: PinterestConnection }> {
    if (!isPinterestOAuthConfigured()) {
      throw new Error('Pinterest OAuth credentials not configured.');
    }

    const refreshToken = decryptSecret(conn.refresh_token_encrypted);
    if (!refreshToken) {
      await savePinterestConnection({ ...conn, status: 'expired' });
      throw new Error('Pinterest refresh token missing. Please reconnect Pinterest Business.');
    }

    const apiBase = getPinterestApiBase();
    const basicAuth = Buffer.from(
      `${process.env.PINTEREST_CLIENT_ID}:${process.env.PINTEREST_CLIENT_SECRET}`
    ).toString('base64');

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });

    const res = await fetch(`${apiBase}/oauth/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });

    if (!res.ok) {
      await savePinterestConnection({ ...conn, status: 'expired' });
      await logAutomationEvent({
        event_type: 'pinterest_oauth',
        source: 'pinterest',
        status: 'error',
        message: `Pinterest OAuth token refresh failed (${res.status}). Reconnection required.`,
      });
      throw new Error('Pinterest OAuth session expired. Please reconnect your Pinterest account.');
    }

    const data = await res.json();
    const newAccessToken = data.access_token;
    const newRefreshToken = data.refresh_token || refreshToken;
    const now = Date.now();
    const expiresInSec = Number(data.expires_in) || 3600;

    const updated = await savePinterestConnection({
      ...conn,
      access_token_encrypted: encryptSecret(newAccessToken),
      refresh_token_encrypted: encryptSecret(newRefreshToken),
      token_expires_at: new Date(now + expiresInSec * 1000).toISOString(),
      status: 'connected',
    });

    await logAutomationEvent({
      event_type: 'pinterest_oauth',
      source: 'pinterest',
      status: 'info',
      message: 'Refreshed Pinterest Business OAuth access token automatically.',
    });

    return { accessToken: newAccessToken, connection: updated };
  }

  public static async getValidAccessToken(): Promise<string> {
    const conn = await getPinterestConnectionRaw();
    if (!conn || conn.status === 'disconnected') {
      throw new Error('Pinterest account is not connected.');
    }

    const expiresMs = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : 0;
    const needsRefresh = conn.status === 'expired' || (expiresMs > 0 && expiresMs <= Date.now() + 120_000);

    if (needsRefresh) {
      const refreshed = await this.refreshAccessToken(conn);
      return refreshed.accessToken;
    }

    return decryptSecret(conn.access_token_encrypted);
  }

  private static async syncBoardsWithToken(
    accessToken: string,
    connectionId: string
  ): Promise<PinterestBoard[]> {
    const apiBase = getPinterestApiBase();
    const res = await fetch(`${apiBase}/boards?page_size=100`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!res.ok) {
      throw new Error(`Failed to fetch Pinterest boards (${res.status}).`);
    }

    const data = await res.json();
    const settings = await getAutomationSettings();
    const existingBoards = await getPinterestBoards();
    const selectedBoardId =
      settings.default_pinterest_board_id || existingBoards.find((b) => b.is_selected)?.id || null;

    const now = new Date().toISOString();
    const boards: PinterestBoard[] = (data.items || []).map((b: any, idx: number) => ({
      id: String(b.id),
      connection_id: connectionId,
      name: String(b.name || 'Board'),
      description: String(b.description || ''),
      privacy: String(b.privacy || 'PUBLIC'),
      pin_count: Number(b.pin_count || 0),
      is_selected: selectedBoardId ? String(b.id) === selectedBoardId : idx === 0,
      synced_at: now,
    }));

    await savePinterestBoards(boards);
    if (!selectedBoardId && boards.length > 0) {
      await selectDefaultPinterestBoard(boards[0].id);
    }

    return boards;
  }

  public static async syncBoards(): Promise<PinterestBoard[]> {
    const token = await this.getValidAccessToken();
    const conn = await getPinterestConnectionRaw();
    const boards = await this.syncBoardsWithToken(token, conn?.id || 'default');
    await logAutomationEvent({
      event_type: 'pinterest_boards_sync',
      source: 'pinterest',
      status: 'success',
      message: `Synced ${boards.length} Pinterest board(s).`,
    });
    return boards;
  }

  public static async disconnect(): Promise<void> {
    await disconnectPinterestConnection();
    await logAutomationEvent({
      event_type: 'pinterest_oauth',
      source: 'admin',
      status: 'info',
      message: 'Disconnected Pinterest Business account.',
    });
  }

  /**
   * Generates a Pinterest Pin job for a HOMELY product.
   * Respects duplicate protection and ALWAYS routes to pending_approval when manual approval is enabled
   * or automatic Pinterest publishing is disabled.
   */
  public static async createPinJobForProduct(
    product: Product,
    options?: { boardId?: string | null; forceRegenerate?: boolean }
  ): Promise<{ job: PinterestPinJob; duplicatePrevented: boolean }> {
    const settings = await getAutomationSettings();
    const boards = await getPinterestBoards();
    const targetBoardId =
      options?.boardId ||
      settings.default_pinterest_board_id ||
      boards.find((b) => b.is_selected)?.id ||
      boards[0]?.id ||
      null;

    const dedupeKey = `${product.id}:${targetBoardId || 'default'}`;
    if (!options?.forceRegenerate) {
      const existing = await findPinterestPinJobByDedupeKey(dedupeKey);
      if (existing && existing.status !== 'rejected') {
        return { job: existing, duplicatePrevented: true };
      }
    }

    const copy = await AiContentService.generatePinterestPinCopy(product);
    const destinationUrl = `${getSiteBaseUrl()}/product/${product.slug}`;
    const imageUrl = product.image_url || '';

    // CRITICAL SAFETY RULE (Section 5): Never bypass approval when automatic publishing is disabled
    const canAutoSchedule =
      settings.auto_pinterest_publish_enabled && !settings.require_manual_approval;

    const scheduledFor = canAutoSchedule ? await computeNextSpacedSlotIST() : null;
    const status = canAutoSchedule ? 'scheduled' : 'pending_approval';

    const job = await savePinterestPinJob({
      product_id: product.id,
      product_name: product.name,
      product_slug: product.slug,
      board_id: targetBoardId,
      board_name: boards.find((b) => b.id === targetBoardId)?.name || null,
      pin_title: copy.title,
      pin_description: copy.description,
      image_url: imageUrl,
      destination_url: destinationUrl,
      status,
      scheduled_for: scheduledFor,
      published_at: null,
      pinterest_pin_id: null,
      retry_count: 0,
      max_retries: 3,
      last_error: !imageUrl ? 'Missing verified product image.' : null,
      approved_by: canAutoSchedule ? 'automation_policy' : null,
      approved_at: canAutoSchedule ? new Date().toISOString() : null,
      dedupe_key: options?.forceRegenerate ? `${dedupeKey}:${Date.now()}` : dedupeKey,
    });

    await logAutomationEvent({
      event_type: 'pinterest_pin_generated',
      source: 'pinterest',
      status: 'info',
      message: `Generated Pinterest Pin draft for "${product.name || product.asin}" (${status}).`,
      entity_type: 'pinterest_pin_job',
      entity_id: job.id,
    });

    return { job, duplicatePrevented: false };
  }

  public static async approveAndSchedulePinJob(
    jobId: string,
    overrides?: { pin_title?: string; pin_description?: string; board_id?: string | null }
  ): Promise<PinterestPinJob> {
    const job = await getPinterestPinJobById(jobId);
    if (!job) {
      throw new Error('Pin job not found.');
    }

    if (!job.image_url) {
      throw new Error('Cannot approve a Pin without a verified product image.');
    }

    const settings = await getAutomationSettings();
    const boards = await getPinterestBoards();
    const targetBoardId =
      overrides?.board_id !== undefined
        ? overrides.board_id
        : job.board_id || settings.default_pinterest_board_id || boards.find((b) => b.is_selected)?.id || null;

    const scheduledFor = await computeNextSpacedSlotIST();
    const updated = await savePinterestPinJob({
      ...job,
      pin_title: overrides?.pin_title ? overrides.pin_title.slice(0, 100) : job.pin_title,
      pin_description: overrides?.pin_description
        ? overrides.pin_description.slice(0, 500)
        : job.pin_description,
      board_id: targetBoardId,
      board_name: boards.find((b) => b.id === targetBoardId)?.name || job.board_name,
      status: 'scheduled',
      scheduled_for: scheduledFor,
      approved_by: 'admin',
      approved_at: new Date().toISOString(),
      last_error: null,
    });

    await logAutomationEvent({
      event_type: 'pinterest_pin_approved',
      source: 'admin',
      status: 'success',
      message: `Approved Pin "${updated.pin_title}" and scheduled for ${new Date(scheduledFor).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST.`,
      entity_type: 'pinterest_pin_job',
      entity_id: updated.id,
    });

    return updated;
  }

  public static async rejectPinJob(jobId: string): Promise<PinterestPinJob> {
    const job = await getPinterestPinJobById(jobId);
    if (!job) throw new Error('Pin job not found.');

    const updated = await savePinterestPinJob({
      ...job,
      status: 'rejected',
    });

    await logAutomationEvent({
      event_type: 'pinterest_pin_rejected',
      source: 'admin',
      status: 'info',
      message: `Rejected Pin "${updated.pin_title}".`,
      entity_type: 'pinterest_pin_job',
      entity_id: updated.id,
    });

    return updated;
  }

  /**
   * Publishes a single approved Pin via official Pinterest API v5 with OAuth refresh,
   * retry handling, and strict <= 3 Pins/day Asia/Kolkata enforcement.
   * NEVER marks a failed job as successful or invents a Pin ID.
   */
  public static async publishPinJob(jobId: string): Promise<PinterestPinJob> {
    const job = await getPinterestPinJobById(jobId);
    if (!job) throw new Error('Pin job not found.');

    if (job.status === 'published' && job.pinterest_pin_id) {
      return job;
    }

    const settings = await getAutomationSettings();
    if (settings.automation_paused) {
      throw new Error('Automation is currently paused. Resume automation before publishing Pins.');
    }

    // Strict approval guard (Section 5)
    if (!settings.auto_pinterest_publish_enabled || settings.require_manual_approval) {
      if (!job.approved_at || job.status === 'pending_approval' || job.status === 'rejected') {
        throw new Error(
          'Manual approval is required before Pin publishing. Approve this Pin first.'
        );
      }
    }

    if (!job.image_url) {
      throw new Error('Cannot publish Pin without a verified matching product image.');
    }

    const boardId = job.board_id || settings.default_pinterest_board_id;
    if (!boardId) {
      throw new Error('No Pinterest board selected for this Pin. Select a board first.');
    }

    // Strict 3/day Asia/Kolkata cap guard
    const quota = await getDailyPinQuotaStatus();
    if (quota.remainingToday <= 0) {
      const tomorrowSlot = await computeNextSpacedSlotIST();
      const deferred = await savePinterestPinJob({
        ...job,
        status: 'scheduled',
        scheduled_for: tomorrowSlot,
        last_error: `Daily limit of ${quota.maxPerDay} Pins/day (${quota.istDateKey} IST) reached; rescheduled.`,
      });
      await logAutomationEvent({
        event_type: 'pinterest_rate_limit',
        source: 'scheduler',
        status: 'warning',
        message: `Daily Pinterest limit (${quota.publishedToday}/${quota.maxPerDay} in Asia/Kolkata) reached. Rescheduled "${job.pin_title}".`,
        entity_type: 'pinterest_pin_job',
        entity_id: job.id,
      });
      return deferred;
    }

    const absoluteImageUrl = toAbsoluteImageUrl(job.image_url);
    if (!absoluteImageUrl.startsWith('http://') && !absoluteImageUrl.startsWith('https://')) {
      throw new Error('Pin image URL must be a publicly reachable HTTP/HTTPS URL.');
    }

    const apiBase = getPinterestApiBase();
    await savePinterestPinJob({ ...job, status: 'publishing' });

    let token = await this.getValidAccessToken();
    let attemptError: string | null = null;
    let retriesUsed = job.retry_count || 0;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(`${apiBase}/pins`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            board_id: boardId,
            title: job.pin_title.slice(0, 100),
            description: job.pin_description.slice(0, 500),
            link: job.destination_url,
            media_source: {
              source_type: 'image_url',
              url: absoluteImageUrl,
            },
          }),
        });

        // Handle expired OAuth token seamlessly once
        if (res.status === 401 && attempt === 0) {
          const conn = await getPinterestConnectionRaw();
          if (conn) {
            const refreshed = await this.refreshAccessToken(conn);
            token = refreshed.accessToken;
            continue;
          }
        }

        if (res.status === 429 || res.status >= 500) {
          retriesUsed += 1;
          const errBody = await res.text();
          attemptError = `Pinterest API transient error (${res.status}): ${errBody.slice(0, 200)}`;
          await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
          continue;
        }

        if (!res.ok) {
          const errBody = await res.text();
          attemptError = `Pinterest API error (${res.status}): ${errBody.slice(0, 250)}`;
          break;
        }

        const data = await res.json();
        const pinId = data?.id ? String(data.id) : null;
        if (!pinId) {
          attemptError = 'Pinterest API succeeded without returning a Pin ID.';
          break;
        }

        const publishedJob = await savePinterestPinJob({
          ...job,
          board_id: boardId,
          status: 'published',
          published_at: new Date().toISOString(),
          pinterest_pin_id: pinId,
          retry_count: retriesUsed,
          last_error: null,
        });

        try {
          const prod = await getProductById(publishedJob.product_id);
          if (prod) {
            await saveProduct({
              ...prod,
              pinterest_pin_url: `https://www.pinterest.com/pin/${pinId}/`,
            });
          }
        } catch {
          // Pin job already recorded cleanly
        }

        await logAutomationEvent({
          event_type: 'pinterest_pin_published',
          source: 'pinterest',
          status: 'success',
          message: `Published Pin "${publishedJob.pin_title}" (Pinterest Pin ID: ${pinId}).`,
          entity_type: 'pinterest_pin_job',
          entity_id: publishedJob.id,
          retry_count: retriesUsed,
        });

        return publishedJob;
      } catch (err: any) {
        retriesUsed += 1;
        attemptError = err?.message || 'Network error calling Pinterest API.';
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }

    // Never mark a failed job as successful
    const failedJob = await savePinterestPinJob({
      ...job,
      board_id: boardId,
      status: 'failed',
      retry_count: retriesUsed,
      last_error: attemptError || 'Pinterest publishing failed.',
    });

    await logAutomationEvent({
      event_type: 'pinterest_pin_published',
      source: 'pinterest',
      status: 'error',
      message: `Failed to publish Pin "${failedJob.pin_title}": ${failedJob.last_error}`,
      entity_type: 'pinterest_pin_job',
      entity_id: failedJob.id,
      retry_count: retriesUsed,
    });

    throw new Error(failedJob.last_error || 'Pinterest publishing failed.');
  }

  /**
   * Dispatches due scheduled Pins within Asia/Kolkata daily limit (max 3/day).
   */
  public static async dispatchDueScheduledPins(): Promise<{
    attempted: number;
    published: number;
    failed: number;
    skippedReason?: string;
  }> {
    const settings = await getAutomationSettings();
    if (settings.automation_paused) {
      return { attempted: 0, published: 0, failed: 0, skippedReason: 'Automation is paused.' };
    }

    const quota = await getDailyPinQuotaStatus();
    if (quota.remainingToday <= 0) {
      return {
        attempted: 0,
        published: 0,
        failed: 0,
        skippedReason: `Daily quota (${quota.publishedToday}/${quota.maxPerDay} in Asia/Kolkata) reached.`,
      };
    }

    const allJobs = await getPinterestPinJobs(300);
    const nowMs = Date.now();
    const dueJobs = allJobs
      .filter(
        (j) =>
          (j.status === 'scheduled' || j.status === 'approved') &&
          Boolean(j.approved_at) &&
          (!j.scheduled_for || new Date(j.scheduled_for).getTime() <= nowMs)
      )
      .slice(0, quota.remainingToday);

    let published = 0;
    let failed = 0;

    for (const job of dueJobs) {
      try {
        const res = await this.publishPinJob(job.id);
        if (res.status === 'published') published++;
      } catch {
        failed++;
      }
    }

    await logAutomationEvent({
      event_type: 'scheduler_run',
      source: 'scheduler',
      status: failed > 0 ? 'warning' : 'success',
      message: `Scheduled Pin dispatcher ran: ${published} published, ${failed} failed (IST today: ${quota.publishedToday + published}/${quota.maxPerDay}).`,
    });

    return { attempted: dueJobs.length, published, failed };
  }

  /**
   * Convenience helper triggered when a product transitions to published.
   */
  public static async handleProductPublished(productId: string): Promise<PinterestPinJob | null> {
    const settings = await getAutomationSettings();
    if (settings.automation_paused) return null;

    const product = await getProductById(productId);
    if (!product || !product.is_published) return null;

    const { job } = await this.createPinJobForProduct(product);
    return job;
  }
}
