import React from 'react';
import {
  getCachedProducts as getProducts,
  getCachedCategories as getCategories,
  getCachedArticles as getArticles,
} from '@/lib/dataService';
import { getCachedPinterestProfileUrl as getSavedPinterestProfileUrl } from '@/lib/services/AutomationStoreService';
import { HeroSection } from '@/components/home/HeroSection';
import { CategoryCards } from '@/components/home/CategoryCards';
import { TrendingFinds } from '@/components/home/TrendingFinds';
import { BudgetSection } from '@/components/home/BudgetSection';
import { EditorsPicksSection } from '@/components/home/EditorsPicksSection';
import { OrganizationGrid } from '@/components/home/OrganizationGrid';
import { JournalPreview } from '@/components/home/JournalPreview';
import { NewsletterSignup } from '@/components/ui/NewsletterSignup';

export const revalidate = 60;

export default async function HomePage() {
  const [productsRes, categories, articles, pinterestProfileUrl] = await Promise.all([
    getProducts({ onlyFeatured: false }),
    getCategories(),
    getArticles(),
    getSavedPinterestProfileUrl(),
  ]);

  const products = productsRes.products;

  return (
    <>
      <HeroSection />
      <CategoryCards categories={categories} />
      <TrendingFinds products={products} pinterestProfileUrl={pinterestProfileUrl} />
      <BudgetSection products={products} pinterestProfileUrl={pinterestProfileUrl} />
      <EditorsPicksSection products={products} pinterestProfileUrl={pinterestProfileUrl} />
      <OrganizationGrid />
      <JournalPreview articles={articles} />
      <NewsletterSignup />
    </>
  );
}

