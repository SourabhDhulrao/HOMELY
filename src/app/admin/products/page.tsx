import React from 'react';
import { getAllAdminProducts, getCategories } from '@/lib/dataService';
import {
  getPinterestPinJobs,
  getPublicPinterestConnectionStatus,
  getSavedPinterestBoardName,
  getSavedPinterestProfileUrl,
  getSavedPinterestWebhookUrl,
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
    pinterestWebhookUrl,
    initialPinJobs,
  ] = await Promise.all([
    getAllAdminProducts(),
    getCategories(),
    getPublicPinterestConnectionStatus(),
    getSavedPinterestProfileUrl(),
    getSavedPinterestBoardName(),
    getSavedPinterestWebhookUrl(),
    getPinterestPinJobs(300),
  ]);

  return (
    <ProductListClient
      initialProducts={products}
      categories={categories}
      pinterestConnected={pinterestStatus.connected}
      pinterestProfileUrl={pinterestProfileUrl}
      pinterestBoardName={pinterestBoardName}
      pinterestWebhookUrl={pinterestWebhookUrl}
      initialPinJobs={initialPinJobs}
    />
  );
}
