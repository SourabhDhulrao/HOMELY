import React from 'react';
import {
  getAllAdminProducts,
  getCategories,
  getImportHistory,
} from '@/lib/dataService';
import { getExpectedPartnerTag } from '@/lib/services/ProductValidationService';
import { BulkImportClient } from './BulkImportClient';

export const dynamic = 'force-dynamic';

export default async function BulkImportPage() {
  const [products, categories, importJobs] = await Promise.all([
    getAllAdminProducts(),
    getCategories(),
    getImportHistory(50),
  ]);

  const expectedPartnerTag = getExpectedPartnerTag();

  return (
    <BulkImportClient
      initialProducts={products}
      categories={categories}
      initialJobs={importJobs}
      defaultPartnerTag={expectedPartnerTag}
    />
  );
}
