import { NextRequest } from 'next/server';
import { getAllAdminProducts, getCategories, getProductById } from '../dataService';
import { AiContentService } from './AiContentService';
import { AmazonEnrichmentService } from './AmazonEnrichmentService';
import { AmazonLinkImportService } from './AmazonLinkImportService';
import {
  getAutomationSettings,
  logAutomationEvent,
  updateAutomationSettings,
} from './AutomationStoreService';
import {
  signWebhookPayload,
  timingSafeSecretEquals,
  verifyWebhookSignature,
} from './CryptoService';
import { PinterestService } from './PinterestService';
import { ProductImportService } from './ProductImportService';

export function getN8nSharedSecret(): string {
  return (
    process.env.N8N_WEBHOOK_SECRET ||
    process.env.CRON_SECRET ||
    process.env.ADMIN_SECRET_KEY ||
    ''
  ).trim();
}

export function isN8nConfigured(): {
  inboundSecretConfigured: boolean;
  outboundWebhookConfigured: boolean;
} {
  return {
    inboundSecretConfigured: Boolean(process.env.N8N_WEBHOOK_SECRET || process.env.ADMIN_SECRET_KEY),
    outboundWebhookConfigured: Boolean(process.env.N8N_WEBHOOK_URL),
  };
}

export function verifyN8nWebhookAuth(request: NextRequest, rawBody: string): boolean {
  const secret = getN8nSharedSecret();
  if (!secret) return false;

  const signature =
    request.headers.get('x-homely-signature') || request.headers.get('x-n8n-signature') || '';
  if (signature && verifyWebhookSignature(rawBody, signature, secret)) {
    return true;
  }

  const headerSecret = request.headers.get('x-n8n-secret') || '';
  if (headerSecret && timingSafeSecretEquals(headerSecret, secret)) {
    return true;
  }

  const authHeader = request.headers.get('authorization') || '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (timingSafeSecretEquals(token, secret)) {
      return true;
    }
  }

  return false;
}

export class N8nService {
  /**
   * Sends signed event payloads to an external n8n webhook URL with safe retries.
   */
  public static async emitEvent(
    eventType: string,
    payload: Record<string, any>
  ): Promise<{ sent: boolean; reason?: string }> {
    const settings = await getAutomationSettings();
    if (settings.automation_paused) {
      return { sent: false, reason: 'Automation is paused.' };
    }

    const targetUrl = (settings.n8n_webhook_url || process.env.N8N_WEBHOOK_URL || '').trim();
    if (!targetUrl) {
      return { sent: false, reason: 'No n8n webhook URL configured.' };
    }

    const bodyText = JSON.stringify({
      event: eventType,
      timestamp: new Date().toISOString(),
      timezone: settings.timezone,
      payload,
    });

    const secret = getN8nSharedSecret();
    const signature = secret ? signWebhookPayload(bodyText, secret) : '';

    let lastErr = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(targetUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-homely-event': eventType,
            ...(signature ? { 'x-homely-signature': `sha256=${signature}` } : {}),
          },
          body: bodyText,
        });

        if (res.ok) {
          await updateAutomationSettings({ n8n_last_heartbeat_at: new Date().toISOString() });
          await logAutomationEvent({
            event_type: 'n8n_webhook',
            source: 'n8n',
            status: 'success',
            message: `Dispatched n8n webhook "${eventType}".`,
            retry_count: attempt,
          });
          return { sent: true };
        }

        lastErr = `n8n webhook HTTP ${res.status}`;
        if (res.status < 500 && res.status !== 429) break;
      } catch (e: any) {
        lastErr = e?.message || 'Network error calling n8n webhook.';
      }
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }

    await logAutomationEvent({
      event_type: 'n8n_webhook',
      source: 'n8n',
      status: 'error',
      message: `Failed dispatching n8n event "${eventType}": ${lastErr}`,
      retry_count: 2,
    });
    return { sent: false, reason: lastErr };
  }

  /**
   * Executes authenticated inbound actions from n8n workflows.
   */
  public static async handleInboundAction(body: Record<string, any>) {
    const action = String(body.action || '').trim();
    const settings = await getAutomationSettings();

    await updateAutomationSettings({ n8n_last_heartbeat_at: new Date().toISOString() });

    if (action === 'ping' || action === 'heartbeat') {
      await logAutomationEvent({
        event_type: 'n8n_heartbeat',
        source: 'n8n',
        status: 'info',
        message: 'Received authenticated n8n heartbeat ping.',
      });
      return { ok: true, action, paused: settings.automation_paused, timezone: settings.timezone };
    }

    if (settings.automation_paused) {
      await logAutomationEvent({
        event_type: 'n8n_webhook',
        source: 'n8n',
        status: 'warning',
        message: `Blocked n8n action "${action}" because automation is paused.`,
      });
      return { ok: false, blocked: true, reason: 'Automation is paused.' };
    }

    switch (action) {
      case 'bulk_import': {
        if (!settings.auto_product_import_enabled) {
          return { ok: false, reason: 'Automatic product importing is disabled in settings.' };
        }
        const links: string[] = Array.isArray(body.links)
          ? body.links.map(String)
          : AmazonLinkImportService.parseLinksText(String(body.linksText || ''));
        if (links.length === 0) {
          throw new Error('No links provided for n8n bulk_import.');
        }
        const [existingProducts, categories] = await Promise.all([
          getAllAdminProducts(),
          getCategories(),
        ]);
        const importer = new AmazonLinkImportService();
        const preview = await importer.buildPreview({
          links,
          existingProducts,
          categories,
        });
        const result = await ProductImportService.executeImport({
          rows: preview,
          existingProducts,
          categories,
          importMethod: 'amazon_links',
          originalFilename: 'n8n-webhook-import.txt',
          adminUserId: 'n8n',
          submissionToken: body.submissionToken ? String(body.submissionToken) : undefined,
        });
        await logAutomationEvent({
          event_type: 'bulk_import',
          source: 'n8n',
          status: result.job.failed_rows > 0 ? 'warning' : 'success',
          message: `n8n bulk import processed ${result.job.total_rows} links (${result.job.successful_rows} imported as drafts).`,
          entity_type: 'product_import_job',
          entity_id: result.job.id,
        });
        return { ok: true, ...result };
      }

      case 'enrich_product': {
        const productId = String(body.productId || '');
        if (!productId) throw new Error('productId is required.');
        const res = await AmazonEnrichmentService.enrichProductById(productId);
        return { ok: res.enriched, ...res };
      }

      case 'generate_ai_content': {
        const productId = String(body.productId || '');
        const product = await getProductById(productId);
        if (!product) throw new Error('Product not found.');
        const [descRes, pinCopy] = await Promise.all([
          AiContentService.generateOriginalDescription(product),
          AiContentService.generatePinterestPinCopy(product),
        ]);
        return { ok: true, descriptionResult: descRes, pinCopy };
      }

      case 'product_published':
      case 'generate_pin': {
        const productId = String(body.productId || '');
        if (!productId) throw new Error('productId is required.');
        const job = await PinterestService.handleProductPublished(productId);
        return { ok: Boolean(job), job };
      }

      case 'dispatch_pins': {
        const dispatchRes = await PinterestService.dispatchDueScheduledPins();
        return { ok: true, ...dispatchRes };
      }

      default:
        throw new Error(`Unsupported n8n action: "${action}"`);
    }
  }
}
