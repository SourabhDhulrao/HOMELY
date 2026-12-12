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
  getSavedPinterestProfileUrl,
  logAutomationEvent,
  normalizePinterestUrl,
  savePinterestPinJob,
  savePinterestProfileUrl,
} from '@/lib/services/AutomationStoreService';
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
    const [pinterest, boards, quota, jobs, profileUrl] = await Promise.all([
      getPublicPinterestConnectionStatus(),
      getPinterestBoards(),
      getDailyPinQuotaStatus(),
      getPinterestPinJobs(300),
      getSavedPinterestProfileUrl(),
    ]);

    return NextResponse.json({
      success: true,
      pinterest,
      boards,
      quota,
      profileUrl,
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

    if (action === 'publish_all' || action === 'publish_one') {
      const targetProductId = action === 'publish_one' ? String(body.productId || '') : '';
      if (action === 'publish_one' && !targetProductId) {
        return NextResponse.json({ error: 'productId is required.' }, { status: 400 });
      }

      const [allProducts, pinterestStatus, settings, boards, quota, profileUrl] = await Promise.all([
        getAllAdminProducts(),
        getPublicPinterestConnectionStatus(),
        getAutomationSettings(),
        getPinterestBoards(),
        getDailyPinQuotaStatus(),
        getSavedPinterestProfileUrl(),
      ]);

      const targets =
        action === 'publish_one'
          ? allProducts.filter((p) => p.id === targetProductId)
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
