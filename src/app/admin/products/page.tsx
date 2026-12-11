import React from 'react';
import { getAllAdminProducts, getCategories } from '@/lib/dataService';
import { ProductListClient } from './ProductListClient';

export const dynamic = 'force-dynamic';

export default async function AdminProductsPage() {
  const [products, categories] = await Promise.all([
    getAllAdminProducts(),
    getCategories(),
  ]);

  return <ProductListClient initialProducts={products} categories={categories} />;
}

