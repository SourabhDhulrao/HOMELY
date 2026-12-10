import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { getCreatorsApiConfig, isAmazonApiConfigured } from '@/lib/amazonCreatorsApi';
import { getAllAdminProducts } from '@/lib/dataService';
import { getAiProviderStatus } from '@/lib/services/AiContentService';
import {
  getAutomationLogs,
  getAutomationSettings,
  getDailyPinQuotaStatus,
  getPinterestBoards,
  getPinterestPinJobs,
  getPublicPinterestConnectionStatus,
} from '@/lib/services/AutomationStoreService';
import { isN8nConfigured } from '@/lib/services/N8nService';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const [settings, pinterest, boards, quota, rawPinJobs, logs, products] = await Promise.all([
      getAutomationSettings(),
      getPublicPinterestConnectionStatus(),
      getPinterestBoards(),
      getDailyPinQuotaStatus(),
      getPinterestPinJobs(100),
      getAutomationLogs(100),
      getAllAdminProducts(),
    ]);

    const amazonConfig = getCreatorsApiConfig();
    const productById = new Map(products.map((p) => [p.id, p]));
    const boardById = new Map(boards.map((b) => [b.id, b]));

    const pinJobs = rawPinJobs.map((job) => {
      const prod = productById.get(job.product_id);
      const board = job.board_id ? boardById.get(job.board_id) : undefined;
      return {
        ...job,
        product_name: job.product_name || prod?.name || 'Untitled Product',
        product_slug: job.product_slug || prod?.slug || '',
        board_name: job.board_name || board?.name || null,
      };
    });

    return NextResponse.json({
      success: true,
      settings,
      amazon: {
        configured: isAmazonApiConfigured(),
        marketplace: amazonConfig.marketplace,
        partnerTag: amazonConfig.partnerTag,
        apiVersion: amazonConfig.version,
      },
      ai: getAiProviderStatus(),
      n8n: {
        ...isN8nConfigured(),
        outboundWebhookUrl: settings.n8n_webhook_url || '',
        lastHeartbeatAt: settings.n8n_last_heartbeat_at,
        inboundEndpointPath: '/api/webhooks/n8n',
      },
      pinterest,
      boards,
      quota,
      pinJobs,
      logs,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to load automation status.' },
      { status: 500 }
    );
  }
}
