import { getAmazonItemDetails, isAmazonApiConfigured } from '../amazonCreatorsApi';
import { getProductById, saveProduct } from '../dataService';
import { AmazonProductProvider, Product } from '../types';
import { logAutomationEvent } from './AutomationStoreService';

/**
 * Authorized Amazon Creators API provider.
 * Uses official credentials when configured and eligible; NEVER returns fake or simulated data.
 */
export class AuthorizedAmazonCreatorsProvider implements AmazonProductProvider {
  public readonly providerName = 'Amazon Creators API (India)';

  public isConfigured(): boolean {
    return isAmazonApiConfigured();
  }

  public async lookupByAsin(asin: string): Promise<Partial<Product> | null> {
    if (!this.isConfigured() || !asin) {
      return null;
    }

    const cleanAsin = asin.trim().toUpperCase();
    const item = await getAmazonItemDetails(cleanAsin);
    if (!item) {
      return null;
    }

    const hasOfficialImage = Boolean(item.imageUrl && item.imageUrl.trim().length > 0);
    const featureDescription =
      item.features && item.features.length > 0 ? item.features.join('. ') : '';

    return {
      name: item.title || '',
      description: featureDescription,
      image_url: hasOfficialImage ? item.imageUrl : '',
      images: hasOfficialImage ? [item.imageUrl] : [],
      image_source: hasOfficialImage ? 'amazon_creators_api' : 'none',
      image_license_info: hasOfficialImage
        ? 'Official Amazon Creators API asset reference (live API URL, not permanently cached)'
        : '',
      image_retrieval_status: hasOfficialImage ? 'verified' : 'missing',
      // Never invent missing prices
      price_amount: item.price?.amount ?? null,
      price_last_updated: item.price?.amount ? new Date().toISOString() : null,
      amazon_data_last_updated: new Date().toISOString(),
      source_type: 'amazon_creators_api',
    };
  }
}

export class AmazonEnrichmentService {
  private static provider = new AuthorizedAmazonCreatorsProvider();

  public static getStatus() {
    return {
      configured: this.provider.isConfigured(),
      provider: this.provider.providerName,
    };
  }

  /**
   * Enriches an existing product using authorized Amazon Creators API data without
   * overwriting existing affiliate URLs/tracking IDs or inventing missing fields.
   */
  public static async enrichProductById(productId: string): Promise<{
    enriched: boolean;
    product: Product | null;
    reason?: string;
  }> {
    const existing = await getProductById(productId);
    if (!existing) {
      return { enriched: false, product: null, reason: 'Product not found.' };
    }

    if (!this.provider.isConfigured()) {
      await logAutomationEvent({
        event_type: 'amazon_enrich',
        source: 'amazon',
        status: 'info',
        message: `Skipped Amazon enrichment for "${existing.name || existing.asin || existing.id}": Amazon Creators API credentials not configured.`,
        entity_type: 'product',
        entity_id: existing.id,
      });
      return {
        enriched: false,
        product: existing,
        reason: 'Amazon Creators API credentials are not configured.',
      };
    }

    if (!existing.asin) {
      return {
        enriched: false,
        product: existing,
        reason: 'Product does not have a valid ASIN for API lookup.',
      };
    }

    try {
      const apiData = await this.provider.lookupByAsin(existing.asin);
      if (!apiData) {
        await logAutomationEvent({
          event_type: 'amazon_enrich',
          source: 'amazon',
          status: 'warning',
          message: `No eligible Amazon Creators API data returned for ASIN ${existing.asin}.`,
          entity_type: 'product',
          entity_id: existing.id,
        });
        return {
          enriched: false,
          product: existing,
          reason: `No Amazon Creators API data returned for ASIN ${existing.asin}.`,
        };
      }

      const nextImage = existing.image_url || apiData.image_url || '';
      const updated = await saveProduct({
        ...existing,
        name: existing.name || apiData.name || '',
        description: existing.description || apiData.description || '',
        image_url: nextImage,
        images:
          existing.images && existing.images.length > 0
            ? existing.images
            : apiData.images || [],
        image_source: existing.image_url
          ? existing.image_source
          : apiData.image_source || 'none',
        image_license_info: existing.image_url
          ? existing.image_license_info
          : apiData.image_license_info || '',
        image_retrieval_status: existing.image_url
          ? existing.image_retrieval_status
          : apiData.image_retrieval_status || 'missing',
        // Preserve original affiliate URL & tracking tag strictly
        amazon_affiliate_url: existing.amazon_affiliate_url,
        price_amount: apiData.price_amount ?? existing.price_amount,
        price_last_updated: apiData.price_last_updated ?? existing.price_last_updated,
        amazon_data_last_updated: apiData.amazon_data_last_updated,
        needs_review: !(existing.name || apiData.name) || !nextImage,
      });

      await logAutomationEvent({
        event_type: 'amazon_enrich',
        source: 'amazon',
        status: 'success',
        message: `Enriched product "${updated.name || updated.asin}" via Amazon Creators API.`,
        entity_type: 'product',
        entity_id: updated.id,
      });

      return { enriched: true, product: updated };
    } catch (error: any) {
      await logAutomationEvent({
        event_type: 'amazon_enrich',
        source: 'amazon',
        status: 'error',
        message: `Amazon enrichment failed for ${existing.asin}: ${error?.message || 'Unknown error'}`,
        entity_type: 'product',
        entity_id: existing.id,
      });
      return {
        enriched: false,
        product: existing,
        reason: error?.message || 'Amazon enrichment failed.',
      };
    }
  }
}
