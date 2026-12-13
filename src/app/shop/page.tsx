import React, { Suspense } from 'react';
import { Metadata } from 'next';
import {
  getCachedProducts as getProducts,
  getCachedCategories as getCategories,
} from '@/lib/dataService';
import { getCachedPinterestProfileUrl as getSavedPinterestProfileUrl } from '@/lib/services/AutomationStoreService';
import { ShopClient } from '@/components/shop/ShopClient';

export const revalidate = 60;

export const metadata: Metadata = {
  title: 'Shop All Curated Finds | HOMELY',
  description:
    'Browse our complete catalogue of thoughtful home decor, kitchen essentials, and apartment organizers for Indian living.',
};

export default async function ShopPage() {
  const [productsRes, categories, pinterestProfileUrl] = await Promise.all([
    getProducts({ onlyFeatured: false }),
    getCategories(),
    getSavedPinterestProfileUrl(),
  ]);

  return (
    <Suspense fallback={<div className="py-24 text-center text-warmgrey">Loading catalogue...</div>}>
      <ShopClient
        initialProducts={productsRes.products}
        categories={categories}
        pinterestProfileUrl={pinterestProfileUrl}
      />
    </Suspense>
  );
}

