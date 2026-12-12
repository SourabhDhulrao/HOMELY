import React from 'react';
import { getAllAdminProducts, getCategories } from '@/lib/dataService';
import {
  getPinterestPinJobs,
  getPublicPinterestConnectionStatus,
  getSavedPinterestProfileUrl,
} from '@/lib/services/AutomationStoreService';
import { ProductListClient } from './ProductListClient';

export const dynamic = 'force-dynamic';

export default async function AdminProductsPage() {
  const [products, categories, pinterestStatus, pinterestProfileUrl, initialPinJobs] =
    await Promise.all([
      getAllAdminProducts(),
      getCategories(),
      getPublicPinterestConnectionStatus(),
      getSavedPinterestProfileUrl(),
      getPinterestPinJobs(300),
    ]);

  return (
    <ProductListClient
      initialProducts={products}
      categories={categories}
      pinterestConnected={pinterestStatus.connected}
      pinterestProfileUrl={pinterestProfileUrl}
      initialPinJobs={initialPinJobs}
    />
  );
}
