import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth';
import {
  getAllAdminProducts,
  getProductById,
  saveProduct,
} from '@/lib/dataService';
import {
  getAutomationSettings,
  getDailyPinQuotaStatus,
  getPinterestBoards,
  getPinterestPinJobs,
  getPublicPinterestConnectionStatus,
  getSavedPinterestBoardName,
  getSavedPinterestProfileUrl,
  logAutomationEvent,
  normalizePinterestUrl,
  savePinterestBoardName,
  savePinterestPinJob,
  savePinterestProfileUrl,
  updateAutomationSettings,
} from '@/lib/services/AutomationStoreService';
import { signWebhookPayload } from '@/lib/services/CryptoService';
import { getN8nSharedSecret } from '@/lib/services/N8nService';
import { buildPinterestPinMetadata } from '@/lib/services/PinterestExportHelper';
import { getSiteBaseUrl, PinterestService } from '@/lib/services/PinterestService';
import { buildPinterestPinUrl } from '@/lib/utils';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function extractPinIdFromUrl(pinUrl: string): string {
  const match = pinUrl.match(/\/pin\/(\d+)/i);
  return match?.[1] || pinUrl;
}

export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const [pinterest, boards, quota, jobs, profileUrl, boardName, settings] = await Promise.all([
      getPublicPinterestConnectionStatus(),
      getPinterestBoards(),
      getDailyPinQuotaStatus(),
      getPinterestPinJobs(300),
      getSavedPinterestProfileUrl(),
      getSavedPinterestBoardName(),
      getAutomationSettings(),
    ]);

    return NextResponse.json({
      success: true,
      pinterest,
      boards,
      quota,
      profileUrl,
      boardName,
      webhookUrl: settings.n8n_webhook_url || '',
      jobs,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to load Pinterest status.' },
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
    const siteBase = getSiteBaseUrl();

    if (action === 'save_pin_links') {
      const items: Array<{ productId: string; pinUrl: string }> = Array.isArray(body.items)
        ? body.items
        : [];
      const hasProfileField = typeof body.profileUrl === 'string';

      let savedProfileUrl: string | undefined;
      if (hasProfileField) {
        savedProfileUrl = await savePinterestProfileUrl(body.profileUrl);
      } else {
        savedProfileUrl = await getSavedPinterestProfileUrl();
      }

      let updatedCount = 0;
      const now = new Date().toISOString();

      for (const item of items) {
        const productId = String(item.productId || '').trim();
        if (!productId) continue;

        const rawPinUrl = String(item.pinUrl || '').trim();
        const normalized = rawPinUrl ? normalizePinterestUrl(rawPinUrl) : '';
        if (rawPinUrl && !normalized) {
          return NextResponse.json(
            {
              error: `Invalid Pinterest URL "${rawPinUrl}". Use a https://www.pinterest.com/pin/... or https://pin.it/... URL.`,
            },
            { status: 400 }
          );
        }

        const existing = await getProductById(productId);
        if (!existing) continue;

        await saveProduct({
          ...existing,
          pinterest_pin_url: normalized || undefined,
        });

        if (normalized) {
          const dedupeKey = `${existing.id}:manual_pin`;
          const allJobs = await getPinterestPinJobs(300);
          const existingJob = allJobs.find(
            (j) => j.product_id === existing.id && (j.dedupe_key === dedupeKey || j.status === 'published')
          );

          await savePinterestPinJob({
            id: existingJob?.id,
            created_at: existingJob?.created_at,
            product_id: existing.id,
            product_name: existing.name,
            product_slug: existing.slug,
            board_id: existingJob?.board_id || null,
            board_name: existingJob?.board_name || 'Manual / Saved Pin',
            pin_title: existingJob?.pin_title || existing.name.slice(0, 100),
            pin_description:
              existingJob?.pin_description ||
              (existing.description || existing.editorial_note || existing.name).slice(0, 480),
            image_url: existing.image_url || '',
            destination_url: `${siteBase}/product/${existing.slug}`,
            status: 'published',
            scheduled_for: null,
            published_at: now,
            pinterest_pin_id: extractPinIdFromUrl(normalized),
            retry_count: 0,
            max_retries: 3,
            last_error: null,
            approved_by: 'admin',
            approved_at: now,
            dedupe_key: dedupeKey,
          });
        }

        updatedCount++;
      }

      await logAutomationEvent({
        event_type: 'pinterest_pin_published',
        source: 'admin',
        status: 'success',
        message: `Updated live Pinterest Pin links for ${updatedCount} product(s).`,
      });

      revalidatePath('/', 'layout');
      const [products, jobs] = await Promise.all([
        getAllAdminProducts(),
        getPinterestPinJobs(300),
      ]);

      return NextResponse.json({
        success: true,
        updatedCount,
        profileUrl: savedProfileUrl,
        products,
        jobs,
      });
    }

    if (action === 'dispatch_webhook') {
      const requestedIds: string[] = Array.isArray(body.productIds)
        ? body.productIds.map((id: any) => String(id).trim()).filter(Boolean)
        : [];
      const [allProducts, settings, savedBoard] = await Promise.all([
        getAllAdminProducts(),
        getAutomationSettings(),
        getSavedPinterestBoardName(),
      ]);

      const rawWebhookUrl =
        typeof body.webhookUrl === 'string' && body.webhookUrl.trim()
          ? body.webhookUrl.trim()
          : (settings.n8n_webhook_url || process.env.N8N_WEBHOOK_URL || '').trim();

      if (!rawWebhookUrl) {
        return NextResponse.json(
          {
            error:
              'Please enter your Make.com, Zapier, or n8n Webhook URL before dispatching Pins.',
          },
          { status: 400 }
        );
      }

      let parsedWebhook: URL;
      try {
        parsedWebhook = new URL(rawWebhookUrl);
        if (parsedWebhook.protocol !== 'https:' && parsedWebhook.protocol !== 'http:') {
          throw new Error('Invalid protocol');
        }
        if (
          process.env.VERCEL === '1' &&
          /^(localhost|127\.0\.0\.1|0\.0\.0\.0|::1)$/i.test(parsedWebhook.hostname)
        ) {
          return NextResponse.json(
            { error: 'Production webhook URL cannot point to localhost.' },
            { status: 400 }
          );
        }
      } catch {
        return NextResponse.json(
          { error: 'Webhook URL must be a valid https:// or http:// URL.' },
          { status: 400 }
        );
      }

      const boardName =
        typeof body.boardName === 'string' && body.boardName.trim()
          ? await savePinterestBoardName(body.boardName.trim())
          : savedBoard;

      await updateAutomationSettings({ n8n_webhook_url: rawWebhookUrl });

      const targets =
        requestedIds.length > 0
          ? allProducts.filter((p) => requestedIds.includes(p.id))
          : allProducts.filter((p) => p.is_published);

      if (targets.length === 0) {
        return NextResponse.json(
          { error: 'No matching products selected or published to send to webhook.' },
          { status: 400 }
        );
      }

      const batch = targets.slice(0, 50);
      const secret = getN8nSharedSecret();
      let sentCount = 0;
      let skippedCount = 0;
      const failures: Array<{ productId: string; name: string; error: string }> = [];

      for (const prod of batch) {
        const meta = buildPinterestPinMetadata(prod, boardName, siteBase);
        if (!meta.imageUrl) {
          skippedCount++;
          failures.push({
            productId: prod.id,
            name: prod.name,
            error: 'Missing public product image URL.',
          });
          continue;
        }

        const payload = {
          event: 'pinterest_publish_pin',
          timestamp: new Date().toISOString(),
          ...meta,
          callbackUrl: `${siteBase}/api/webhooks/n8n`,
          callbackAction: 'record_pin_url',
        };
        const bodyText = JSON.stringify(payload);
        const signature = secret ? signWebhookPayload(bodyText, secret) : '';

        try {
          const res = await fetch(rawWebhookUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-homely-event': 'pinterest_publish_pin',
              ...(signature ? { 'x-homely-signature': `sha256=${signature}` } : {}),
            },
            body: bodyText,
          });

          if (!res.ok) {
            failures.push({
              productId: prod.id,
              name: prod.name,
              error: `Webhook returned HTTP ${res.status}`,
            });
          } else {
            sentCount++;
          }
        } catch (err: any) {
          failures.push({
            productId: prod.id,
            name: prod.name,
            error: err?.message || 'Network error calling webhook.',
          });
        }
      }

      await logAutomationEvent({
        event_type: 'n8n_webhook',
        source: 'admin',
        status: failures.length > 0 && sentCount === 0 ? 'error' : failures.length > 0 ? 'warning' : 'success',
        message: `Dispatched ${sentCount}/${batch.length} product(s) to Make/Zapier/n8n Pinterest webhook (board: "${boardName}").`,
      });

      const refreshedJobs = await getPinterestPinJobs(300);
      return NextResponse.json({
        success: sentCount > 0 || failures.length === 0,
        sentCount,
        skippedCount,
        failedCount: failures.length - skippedCount,
        totalTargeted: batch.length,
        failures,
        webhookUrl: rawWebhookUrl,
        boardName,
        jobs: refreshedJobs,
      });
    }

    if (action === 'publish_all' || action === 'publish_one' || action === 'publish_selected') {
      const targetProductId = action === 'publish_one' ? String(body.productId || '') : '';
      const requestedIds: string[] = Array.isArray(body.productIds)
        ? body.productIds.map((id: any) => String(id).trim()).filter(Boolean)
        : [];
      if (action === 'publish_one' && !targetProductId) {
        return NextResponse.json({ error: 'productId is required.' }, { status: 400 });
      }

      const [allProducts, pinterestStatus, settings, boards, quota, profileUrl, boardName] =
        await Promise.all([
          getAllAdminProducts(),
          getPublicPinterestConnectionStatus(),
          getAutomationSettings(),
          getPinterestBoards(),
          getDailyPinQuotaStatus(),
          getSavedPinterestProfileUrl(),
          getSavedPinterestBoardName(),
        ]);

      const targets =
        action === 'publish_one'
          ? allProducts.filter((p) => p.id === targetProductId)
          : requestedIds.length > 0
          ? allProducts.filter((p) => requestedIds.includes(p.id))
          : allProducts.filter((p) => p.is_published);

      if (targets.length === 0) {
        return NextResponse.json(
          { error: 'No published products found to publish on Pinterest.' },
          { status: 400 }
        );
      }

      const hasBoard = Boolean(settings.default_pinterest_board_id || boards.length > 0);
      const canUseApi = pinterestStatus.connected && hasBoard;

      if (canUseApi) {
        let publishedNow = 0;
        let scheduledLater = 0;
        let alreadyPinned = 0;
        const skipped: Array<{ id: string; name: string; reason: string }> = [];
        let remainingToday = settings.automation_paused ? 0 : quota.remainingToday;

        for (const prod of targets) {
          if (prod.pinterest_pin_url) {
            alreadyPinned++;
            continue;
          }
          if (!prod.image_url) {
            skipped.push({
              id: prod.id,
              name: prod.name || prod.id,
              reason: 'Missing product image.',
            });
            continue;
          }

          try {
            const { job } = await PinterestService.createPinJobForProduct(prod);
            if (job.status === 'published' && job.pinterest_pin_id) {
              alreadyPinned++;
              continue;
            }

            const scheduledJob =
              job.status === 'scheduled' && job.approved_at
                ? job
                : await PinterestService.approveAndSchedulePinJob(job.id);

            if (remainingToday > 0) {
              const published = await PinterestService.publishPinJob(scheduledJob.id);
              if (published.status === 'published') {
                publishedNow++;
                remainingToday--;
              } else {
                scheduledLater++;
              }
            } else {
              scheduledLater++;
            }
          } catch (err: any) {
            skipped.push({
              id: prod.id,
              name: prod.name || prod.id,
              reason: err?.message || 'Failed to schedule/publish Pin.',
            });
          }
        }

        revalidatePath('/', 'layout');
        const [refreshedProducts, refreshedJobs] = await Promise.all([
          getAllAdminProducts(),
          getPinterestPinJobs(300),
        ]);

        return NextResponse.json({
          success: true,
          mode: 'api',
          connected: true,
          publishedNow,
          scheduledLater,
          alreadyPinned,
          skipped,
          products: refreshedProducts,
          jobs: refreshedJobs,
        });
      }

      // Pinterest Business OAuth is not connected yet: prepare Pin drafts + direct Pinterest composer links
      const existingJobs = await getPinterestPinJobs(300);
      const items = [];

      for (const prod of targets) {
        let job = existingJobs.find((j) => j.product_id === prod.id);
        if (!job) {
          try {
            const created = await PinterestService.createPinJobForProduct(prod);
            job = created.job;
          } catch {
            // Non-blocking
          }
        }

        const productPageUrl = `${siteBase}/product/${prod.slug}`;
        const pinTitle = job?.pin_title || prod.name;
        const pinDescription =
          job?.pin_description ||
          `${prod.name}${prod.editorial_note ? ` — ${prod.editorial_note}` : ''}`;

        items.push({
          productId: prod.id,
          name: prod.name,
          slug: prod.slug,
          imageUrl: prod.image_url,
          productPageUrl,
          pinTitle,
          pinDescription,
          pinUrl: prod.pinterest_pin_url || '',
          createPinUrl: buildPinterestPinUrl({
            url: productPageUrl,
            media: prod.image_url,
            description: pinTitle,
          }),
        });
      }

      const refreshedJobs = await getPinterestPinJobs(300);
      return NextResponse.json({
        success: true,
        mode: 'manual',
        connected: false,
        profileUrl,
        boardName,
        webhookUrl: settings.n8n_webhook_url || '',
        items,
        jobs: refreshedJobs,
      });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to process Pinterest action.' },
      { status: 500 }
    );
  }
}
