import React from 'react';
import { getAllAdminProducts, getCategories } from '@/lib/dataService';
import {
  getAutomationSettings,
  getPinterestPinJobs,
  getPublicPinterestConnectionStatus,
  getSavedPinterestBoardName,
  getSavedPinterestProfileUrl,
} from '@/lib/services/AutomationStoreService';
import { ProductListClient } from './ProductListClient';

export const dynamic = 'force-dynamic';

export default async function AdminProductsPage() {
  const [
    products,
    categories,
    pinterestStatus,
    pinterestProfileUrl,
    pinterestBoardName,
    automationSettings,
    initialPinJobs,
  ] = await Promise.all([
    getAllAdminProducts(),
    getCategories(),
    getPublicPinterestConnectionStatus(),
    getSavedPinterestProfileUrl(),
    getSavedPinterestBoardName(),
    getAutomationSettings(),
    getPinterestPinJobs(300),
  ]);

  return (
    <ProductListClient
      initialProducts={products}
      categories={categories}
      pinterestConnected={pinterestStatus.connected}
      pinterestProfileUrl={pinterestProfileUrl}
      pinterestBoardName={pinterestBoardName}
      pinterestWebhookUrl={automationSettings.n8n_webhook_url || ''}
      initialPinJobs={initialPinJobs}
    />
  );
}
