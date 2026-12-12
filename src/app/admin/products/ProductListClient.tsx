'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  Star,
  Eye,
  Share2,
  Copy,
  Check,
  ExternalLink,
  X,
  AlertTriangle,
  CheckCircle2,
  ImageOff,
  Upload,
  Loader2,
  Clock,
  Link2,
} from 'lucide-react';
import { Product, Category, PinterestPinJob } from '@/lib/types';
import { formatINR, buildPinterestPinUrl, isValidAmazonIndiaUrl, getSiteBaseUrl } from '@/lib/utils';

interface ProductListClientProps {
  initialProducts: Product[];
  categories: Category[];
  pinterestConnected?: boolean;
  pinterestProfileUrl?: string;
  initialPinJobs?: PinterestPinJob[];
}

export function ProductListClient({
  initialProducts,
  categories,
  pinterestConnected = false,
  pinterestProfileUrl = '',
  initialPinJobs = [],
}: ProductListClientProps) {
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [pinJobs, setPinJobs] = useState<PinterestPinJob[]>(initialPinJobs);
  const [profileUrl, setProfileUrl] = useState<string>(pinterestProfileUrl);
  const [pinActionLoading, setPinActionLoading] = useState<boolean>(false);
  const [publishingProductId, setPublishingProductId] = useState<string | null>(null);
  const [pinBanner, setPinBanner] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [bulkPinModalOpen, setBulkPinModalOpen] = useState<boolean>(false);
  const [bulkPinConnected, setBulkPinConnected] = useState<boolean>(pinterestConnected);
  const [bulkPinItems, setBulkPinItems] = useState<
    Array<{
      productId: string;
      name: string;
      slug: string;
      imageUrl: string;
      productPageUrl: string;
      pinTitle: string;
      pinDescription: string;
      pinUrl: string;
      createPinUrl: string;
    }>
  >([]);
  const [bulkProfileInput, setBulkProfileInput] = useState<string>(pinterestProfileUrl);
  const [savingPinLinks, setSavingPinLinks] = useState<boolean>(false);
  const [singlePinUrlInput, setSinglePinUrlInput] = useState<string>('');
  const [savingSinglePin, setSavingSinglePin] = useState<boolean>(false);

  const publishedProductsList = products.filter((p) => p.is_published);
  const publishedProductsCount = publishedProductsList.length;
  const pinnedCount = publishedProductsList.filter((p) => Boolean(p.pinterest_pin_url)).length;

  const pinJobsByProductId = new Map<string, PinterestPinJob>();
  for (const job of pinJobs) {
    if (!pinJobsByProductId.has(job.product_id)) {
      pinJobsByProductId.set(job.product_id, job);
    }
  }

  const handleOpenSinglePinModal = (product: Product) => {
    setAffiliateModalProduct(product);
    setSinglePinUrlInput(product.pinterest_pin_url || '');
  };

  const handleSaveSinglePinUrl = async () => {
    if (!affiliateModalProduct) return;
    setSavingSinglePin(true);
    setPinBanner(null);
    try {
      const res = await fetch('/api/admin/products/pinterest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_pin_links',
          items: [
            {
              productId: affiliateModalProduct.id,
              pinUrl: singlePinUrlInput.trim(),
            },
          ],
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setPinBanner({
          type: 'error',
          message: data.error || 'Failed to save Pinterest Pin link.',
        });
        return;
      }
      if (Array.isArray(data.products)) {
        setProducts(data.products);
        const updated = data.products.find(
          (p: Product) => p.id === affiliateModalProduct.id
        );
        if (updated) {
          setAffiliateModalProduct(updated);
          setSinglePinUrlInput(updated.pinterest_pin_url || '');
        }
      }
      if (Array.isArray(data.jobs)) setPinJobs(data.jobs);
      setPinBanner({
        type: 'success',
        message: singlePinUrlInput.trim()
          ? `Saved live Pinterest Pin link for "${affiliateModalProduct.name}".`
          : `Cleared Pinterest Pin link for "${affiliateModalProduct.name}".`,
      });
    } catch {
      setPinBanner({
        type: 'error',
        message: 'Network error while saving Pinterest Pin link.',
      });
    } finally {
      setSavingSinglePin(false);
    }
  };

  const handleOpenPublishAllModal = async () => {
    setPinActionLoading(true);
    setPinBanner(null);
    try {
      const res = await fetch('/api/admin/products/pinterest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'publish_all' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setPinBanner({
          type: 'error',
          message: data.error || 'Could not process Publish All on Pinterest.',
        });
        return;
      }

      if (Array.isArray(data.products)) setProducts(data.products);
      if (Array.isArray(data.jobs)) setPinJobs(data.jobs);

      if (data.mode === 'api') {
        setBulkPinConnected(true);
        const parts: string[] = [];
        if (data.publishedNow > 0) parts.push(`${data.publishedNow} published live now`);
        if (data.scheduledLater > 0) parts.push(`${data.scheduledLater} scheduled in daily IST slots`);
        if (data.alreadyPinned > 0) parts.push(`${data.alreadyPinned} already live on Pinterest`);
        if (Array.isArray(data.skipped) && data.skipped.length > 0) {
          parts.push(`${data.skipped.length} skipped (missing image or API issue)`);
        }
        setPinBanner({
          type: 'success',
          message: `Pinterest API Queue Updated: ${parts.join(', ') || 'No new items queued.'}`,
        });
      } else {
        setBulkPinConnected(false);
        setBulkPinItems(Array.isArray(data.items) ? data.items : []);
        const nextProfile = typeof data.profileUrl === 'string' ? data.profileUrl : profileUrl;
        setProfileUrl(nextProfile);
        setBulkProfileInput(nextProfile);
        setBulkPinModalOpen(true);
      }
    } catch {
      setPinBanner({
        type: 'error',
        message: 'Network error while preparing Pinterest publishing.',
      });
    } finally {
      setPinActionLoading(false);
    }
  };

  const handlePublishOneOnPin = async (product: Product) => {
    setPublishingProductId(product.id);
    setPinBanner(null);
    try {
      const res = await fetch('/api/admin/products/pinterest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'publish_one', productId: product.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setPinBanner({
          type: 'error',
          message: data.error || `Failed to process Pinterest Pin for "${product.name}".`,
        });
        return;
      }

      if (Array.isArray(data.products)) setProducts(data.products);
      if (Array.isArray(data.jobs)) setPinJobs(data.jobs);

      if (data.mode === 'api') {
        setBulkPinConnected(true);
        const summary =
          data.publishedNow > 0
            ? `Published "${product.name}" live on Pinterest.`
            : data.scheduledLater > 0
            ? `Scheduled "${product.name}" into your daily IST Pinterest publishing slot.`
            : `"${product.name}" is already pinned on Pinterest.`;
        setPinBanner({ type: 'success', message: summary });
      } else {
        handleOpenSinglePinModal(product);
      }
    } catch {
      setPinBanner({
        type: 'error',
        message: `Network error while publishing "${product.name}" on Pinterest.`,
      });
    } finally {
      setPublishingProductId(null);
    }
  };

  const handleSaveBulkPinLinks = async () => {
    setSavingPinLinks(true);
    setPinBanner(null);
    try {
      const res = await fetch('/api/admin/products/pinterest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_pin_links',
          profileUrl: bulkProfileInput.trim(),
          items: bulkPinItems.map((item) => ({
            productId: item.productId,
            pinUrl: item.pinUrl.trim(),
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setPinBanner({
          type: 'error',
          message: data.error || 'Failed to save Pinterest Pin links.',
        });
        return;
      }

      if (Array.isArray(data.products)) setProducts(data.products);
      if (Array.isArray(data.jobs)) setPinJobs(data.jobs);
      if (typeof data.profileUrl === 'string') {
        setProfileUrl(data.profileUrl);
        setBulkProfileInput(data.profileUrl);
      }
      setBulkPinModalOpen(false);
      setPinBanner({
        type: 'success',
        message: `Saved live Pinterest links for ${data.updatedCount ?? bulkPinItems.length} product(s). Storefront "Show in Pin" buttons are now updated.`,
      });
    } catch {
      setPinBanner({
        type: 'error',
        message: 'Network error while saving Pinterest links.',
      });
    } finally {
      setSavingPinLinks(false);
    }
  };
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'needs-image' | 'needs-link'>('all');
  const [affiliateModalProduct, setAffiliateModalProduct] = useState<Product | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);

  const filtered = products.filter((p) => {
    const matchesCat = catFilter === 'all' || p.category_id === catFilter || p.category_slug === catFilter;
    const matchesSearch =
      (p.name || '').toLowerCase().includes(search.toLowerCase()) ||
      (p.description || '').toLowerCase().includes(search.toLowerCase()) ||
      p.asin?.toLowerCase().includes(search.toLowerCase());

    let matchesStatus = true;
    if (statusFilter === 'needs-image') {
      matchesStatus = !p.image_url || p.image_url.includes('unsplash');
    } else if (statusFilter === 'needs-link') {
      matchesStatus = !p.amazon_affiliate_url || !isValidAmazonIndiaUrl(p.amazon_affiliate_url);
    }

    return matchesCat && matchesSearch && matchesStatus;
  });

  const handleTogglePublish = async (id: string, current: boolean) => {
    const product = products.find((p) => p.id === id);
    if (!current && product) {
      if (!product.name || !product.name.trim()) {
        alert('Cannot publish a draft without a product name. Please edit the product first.');
        return;
      }
      if (!product.amazon_affiliate_url || !isValidAmazonIndiaUrl(product.amazon_affiliate_url)) {
        alert('Cannot publish without a verified Amazon India affiliate URL.');
        return;
      }
    }

    const updated = products.map((p) => (p.id === id ? { ...p, is_published: !current } : p));
    setProducts(updated);

    const res = await fetch(`/api/products/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_published: !current, needs_review: current ? product?.needs_review : false }),
    });

    if (!res.ok) {
      setProducts(products);
      const data = await res.json().catch(() => ({}));
      alert(data.error || 'Failed to update publish status.');
    } else {
      const data = await res.json().catch(() => null);
      if (data?.product) {
        setProducts((prev) => prev.map((p) => (p.id === id ? data.product : p)));
      }
    }
  };

  const handleToggleFeatured = async (id: string, current: boolean) => {
    const updated = products.map((p) => (p.id === id ? { ...p, featured: !current } : p));
    setProducts(updated);

    await fetch(`/api/products/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ featured: !current }),
    });
  };

  const handleDelete = async (id: string, name: string) => {
    if (confirm(`Are you sure you want to delete "${name}" from the catalogue?`)) {
      setProducts(products.filter((p) => p.id !== id));
      await fetch(`/api/products/${id}`, { method: 'DELETE' });
    }
  };

  const handleCopyLink = (url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleCopyCaption = (p: Product) => {
    const caption = `${p.name} — ${p.editorial_note}\n\nShop on Amazon India: ${p.amazon_affiliate_url}\n\n#homedecor #amazonfinds #indianhome #amazonindia #homeaesthetic #interiordecor #homely`;
    navigator.clipboard.writeText(caption);
    setCopiedCaption(true);
    setTimeout(() => setCopiedCaption(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-softborder">
        <div>
          <span className="text-xs uppercase tracking-widest text-terracotta font-semibold block">
            Manual Catalogue Control
          </span>
          <h1 className="font-editorial text-3xl font-medium text-charcoal">
            Products Directory ({products.length})
          </h1>
          <p className="text-xs text-warmgrey mt-1">
            Ensure every product find has an exact uploaded image and an authorized Amazon India destination link.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleOpenPublishAllModal}
            disabled={pinActionLoading}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#E60023] text-white rounded-sm text-xs uppercase font-medium hover:bg-[#ad081b] transition-colors shadow-sm disabled:opacity-60"
          >
            <ExternalLink className="w-4 h-4" />
            <span>Publish All on Pin ({pinnedCount}/{publishedProductsCount})</span>
          </button>
          <Link
            href="/admin/products/bulk-import"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-charcoal text-purewhite rounded-sm text-xs uppercase font-medium hover:bg-charcoal-600 transition-colors shadow-sm"
          >
            <Upload className="w-4 h-4" />
            <span>Bulk Import</span>
          </Link>
          <Link
            href="/admin/products/new"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-terracotta text-purewhite rounded-sm text-xs uppercase font-medium hover:bg-terracotta-600 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Product</span>
          </Link>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="bg-purewhite p-4 rounded-sm border border-softborder flex flex-col md:flex-row gap-3 items-center justify-between shadow-subtle">
        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-warmgrey absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, ASIN, or keyword..."
            className="w-full bg-ivory-50 border border-softborder focus:border-charcoal focus:outline-none text-charcoal text-xs pl-9 pr-4 py-2 rounded-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="bg-ivory-50 border border-softborder text-charcoal text-xs px-3 py-2 rounded-sm focus:outline-none focus:border-charcoal flex-1 sm:flex-initial"
          >
            <option value="all">All Statuses</option>
            <option value="needs-image">Needs Exact Image Upload</option>
            <option value="needs-link">Needs Link Verification</option>
          </select>

          {/* Category Filter */}
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="bg-ivory-50 border border-softborder text-charcoal text-xs px-3 py-2 rounded-sm focus:outline-none focus:border-charcoal flex-1 sm:flex-initial"
          >
            <option value="all">All Categories ({products.length})</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Pinterest Status Feedback Banner */}
      {pinBanner && (
        <div
          className={`p-3.5 rounded-sm border text-xs flex items-center justify-between gap-3 ${
            pinBanner.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : pinBanner.type === 'success'
              ? 'bg-sage-50 border-sage-200 text-sage-900'
              : 'bg-ivory-50 border-softborder text-charcoal'
          }`}
        >
          <span>{pinBanner.message}</span>
          <button
            type="button"
            onClick={() => setPinBanner(null)}
            className="text-current/70 hover:text-current p-0.5"
            aria-label="Dismiss message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Products Table */}
      <div className="bg-purewhite rounded-sm border border-softborder shadow-subtle overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-ivory-50 border-b border-softborder text-warmgrey uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Product Image</th>
                <th className="py-3 px-4">Title & Match Status</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Amazon Link Status</th>
                <th className="py-3 px-4 text-center">Featured</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-center">Pinterest Pin</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-softborder/60">
              {filtered.map((product) => {
                const isUploaded =
                  product.image_url?.startsWith('/uploads') ||
                  product.image_url?.includes('supabase');
                const hasValidLink =
                  product.amazon_affiliate_url &&
                  isValidAmazonIndiaUrl(product.amazon_affiliate_url);

                return (
                  <tr key={product.id} className="hover:bg-ivory-50/50">
                    <td className="py-3 px-4">
                      <div className="relative w-12 h-12 rounded overflow-hidden bg-ivory-100 flex-shrink-0 border border-softborder">
                        {product.image_url ? (
                          <Image
                            src={product.image_url}
                            alt={product.name}
                            fill
                            sizes="48px"
                            className="object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-warmgrey">
                            <ImageOff className="w-4 h-4" />
                          </div>
                        )}
                      </div>
                    </td>

                    <td className="py-3 px-4 max-w-xs">
                      {product.name ? (
                        <p className="font-semibold text-charcoal truncate">{product.name}</p>
                      ) : (
                        <p className="font-semibold text-amber-800 italic truncate">
                          Untitled Draft — Needs Details
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="text-[10px] text-warmgrey font-mono">
                          ASIN: {product.asin || 'None'}
                        </span>
                        {isUploaded ? (
                          <span className="text-[9px] font-bold text-sage-800 bg-sage-100 px-1.5 py-0.5 rounded uppercase">
                            Uploaded
                          </span>
                        ) : product.image_url ? (
                          <span className="text-[9px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded uppercase">
                            External Image
                          </span>
                        ) : (
                          <span className="text-[9px] font-bold text-terracotta bg-terracotta-50 px-1.5 py-0.5 rounded uppercase">
                            Missing Photo
                          </span>
                        )}
                        {product.needs_review && (
                          <span className="text-[9px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded uppercase">
                            Review
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-3 px-4 text-charcoal/80">
                      {product.category_name}
                    </td>

                    <td className="py-3 px-4">
                      {hasValidLink ? (
                        <div className="space-y-1">
                          <span className="text-sage-700 flex items-center gap-1 font-semibold text-[11px]">
                            <CheckCircle2 className="w-3.5 h-3.5 text-sage" />
                            <span>Verified Amazon Link</span>
                          </span>
                          <a
                            href={product.amazon_affiliate_url}
                            target="_blank"
                            rel="noopener noreferrer nofollow"
                            className="text-[10px] text-terracotta hover:underline inline-flex items-center gap-0.5 font-medium"
                          >
                            <span>Test Live Link</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        </div>
                      ) : (
                        <span className="text-terracotta flex items-center gap-1 font-semibold text-[11px]">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>Link Needs Setup</span>
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-center">
                      <button
                        onClick={() => handleToggleFeatured(product.id, product.featured)}
                        aria-label="Toggle featured"
                        className={`p-1.5 rounded transition-colors ${product.featured
                            ? 'text-terracotta bg-terracotta-50 hover:bg-terracotta-100'
                            : 'text-warmgrey hover:text-charcoal'
                          }`}
                      >
                        <Star className={`w-4 h-4 ${product.featured ? 'fill-current' : ''}`} />
                      </button>
                    </td>

                    <td className="py-3 px-4 text-center">
                      <button
                        onClick={() => handleTogglePublish(product.id, product.is_published)}
                        className={`px-2.5 py-1 rounded text-[10px] font-semibold uppercase tracking-wider transition-colors ${product.is_published
                            ? 'bg-sage-100 text-sage-800 hover:bg-sage-200'
                            : 'bg-ivory-200 text-charcoal/60 hover:bg-ivory-300'
                          }`}
                      >
                        {product.is_published ? 'Published' : 'Draft'}
                      </button>
                    </td>

                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      {(() => {
                        const rowJob = pinJobsByProductId.get(product.id);
                        const isBusy = publishingProductId === product.id;

                        if (product.pinterest_pin_url) {
                          return (
                            <div className="inline-flex items-center gap-1.5">
                              <a
                                href={product.pinterest_pin_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Open live Pin on Pinterest"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[#E60023] text-white text-[10px] font-semibold uppercase tracking-wider hover:bg-[#ad081b] transition-colors"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Show in Pin</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                              <button
                                type="button"
                                onClick={() => handleOpenSinglePinModal(product)}
                                title="Edit Pinterest Pin link"
                                className="p-1 text-warmgrey hover:text-charcoal rounded hover:bg-ivory-100 transition-colors"
                              >
                                <Link2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        }

                        if (
                          rowJob &&
                          (rowJob.status === 'scheduled' || rowJob.status === 'pending_approval')
                        ) {
                          return (
                            <button
                              type="button"
                              onClick={() => handlePublishOneOnPin(product)}
                              disabled={isBusy}
                              title="Publish or configure Pin link"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm bg-amber-50 border border-amber-300 text-amber-800 text-[10px] font-semibold uppercase tracking-wider hover:bg-amber-100 transition-colors disabled:opacity-60"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Clock className="w-3 h-3" />
                              )}
                              <span>
                                {rowJob.status === 'scheduled' ? 'Queued on Pin' : 'Publish on Pin'}
                              </span>
                            </button>
                          );
                        }

                        return (
                          <button
                            type="button"
                            onClick={() => handlePublishOneOnPin(product)}
                            disabled={isBusy}
                            title="Publish this product to Pinterest or attach its live Pin URL"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-[#E60023]/40 text-[#E60023] bg-[#E60023]/5 hover:bg-[#E60023] hover:text-white text-[10px] font-semibold uppercase tracking-wider transition-colors disabled:opacity-60"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Share2 className="w-3 h-3" />
                            )}
                            <span>Publish on Pin</span>
                          </button>
                        );
                      })()}
                    </td>

                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      {/* Pinterest Tools */}
                      <button
                        onClick={() => handleOpenSinglePinModal(product)}
                        title="Pinterest & Affiliate Creator Tools"
                        aria-label="Pinterest Tools"
                        className="inline-block p-1.5 text-terracotta hover:bg-terracotta-50 rounded transition-colors"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>

                      {/* View Live Customer Page */}
                      <Link
                        href={`/product/${product.slug}`}
                        target="_blank"
                        title={
                          product.is_published
                            ? 'View live customer page'
                            : 'Draft only — click the DRAFT button first to publish live'
                        }
                        aria-label="View live"
                        className={`inline-block p-1.5 transition-colors ${product.is_published
                            ? 'text-warmgrey hover:text-charcoal'
                            : 'text-warmgrey/45 hover:text-charcoal'
                          }`}
                      >
                        <Eye className="w-4 h-4" />
                      </Link>

                      {/* Edit Product & Replace Image */}
                      <Link
                        href={`/admin/products/${product.id}`}
                        title="Edit product find & upload photo"
                        aria-label="Edit product"
                        className="inline-block p-1.5 text-charcoal bg-ivory-100 hover:bg-ivory-200 border border-softborder rounded transition-colors"
                      >
                        <Edit2 className="w-4 h-4" />
                      </Link>

                      <button
                        onClick={() => handleDelete(product.id, product.name)}
                        title="Delete product"
                        aria-label="Delete product"
                        className="inline-block p-1.5 text-warmgrey hover:text-terracotta transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pinterest & Affiliate Creator Modal */}
      {affiliateModalProduct && (
        <div className="fixed inset-0 z-50 bg-charcoal/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-purewhite rounded-sm border border-softborder shadow-elevated max-w-md w-full p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-start justify-between pb-3 border-b border-softborder">
              <div className="flex items-center gap-2">
                <Share2 className="w-4 h-4 text-terracotta" />
                <h3 className="font-editorial text-lg font-medium text-charcoal">
                  Pinterest & Affiliate Creator Tools
                </h3>
              </div>
              <button
                onClick={() => setAffiliateModalProduct(null)}
                aria-label="Close modal"
                className="text-warmgrey hover:text-charcoal p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-3 p-3 bg-ivory-50 rounded-sm border border-softborder">
              <div className="relative w-12 h-12 rounded overflow-hidden flex-shrink-0 border border-softborder bg-purewhite">
                {affiliateModalProduct.image_url ? (
                  <Image
                    src={affiliateModalProduct.image_url}
                    alt={affiliateModalProduct.name}
                    fill
                    sizes="48px"
                    className="object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-warmgrey">
                    <ImageOff className="w-4 h-4" />
                  </div>
                )}
              </div>
              <div className="overflow-hidden">
                <p className="font-semibold text-xs text-charcoal truncate">
                  {affiliateModalProduct.name}
                </p>
                <p className="text-[10px] text-warmgrey font-mono">
                  ASIN: {affiliateModalProduct.asin || 'None'}
                </p>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              {/* Direct Pin Button */}
              <a
                href={buildPinterestPinUrl({
                  url: typeof window !== 'undefined'
                    ? `${window.location.origin}/product/${affiliateModalProduct.slug}`
                    : `${getSiteBaseUrl()}/product/${affiliateModalProduct.slug}`,
                  media: affiliateModalProduct.image_url,
                  description: `${affiliateModalProduct.name} — ${affiliateModalProduct.editorial_note}`,
                })}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-[#E60023] text-purewhite rounded-sm font-semibold hover:bg-[#c9001f] transition-colors"
              >
                <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                  <path d="M12 0C5.373 0 0 5.372 0 12c0 5.084 3.163 9.426 7.627 11.174-.105-.949-.2-2.405.042-3.441.218-.937 1.407-5.965 1.407-5.965s-.359-.719-.359-1.782c0-1.668.967-2.914 2.171-2.914 1.023 0 1.518.769 1.518 1.69 0 1.029-.655 2.568-.994 3.995-.283 1.194.599 2.169 1.777 2.169 2.133 0 3.772-2.249 3.772-5.495 0-2.873-2.064-4.882-5.012-4.882-3.414 0-5.418 2.561-5.418 5.207 0 1.031.397 2.138.893 2.738.098.119.112.224.083.345-.09.375-.291 1.199-.334 1.365-.053.225-.172.271-.401.165-1.495-.69-2.433-2.878-2.433-4.646 0-3.776 2.748-7.252 7.92-7.252 4.158 0 7.392 2.967 7.392 6.923 0 4.135-2.607 7.462-6.233 7.462-1.214 0-2.354-.629-2.758-1.379l-.749 2.848c-.269 1.045-1.004 2.352-1.498 3.146 1.123.345 2.306.535 3.538.535 6.627 0 12-5.373 12-12 0-6.628-5.373-12-12-12z" />
                </svg>
                <span>Pin Directly to Pinterest</span>
              </a>

              {/* Copy Amazon Affiliate Link */}
              <button
                type="button"
                onClick={() => handleCopyLink(affiliateModalProduct.amazon_affiliate_url)}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-ivory border border-softborder text-charcoal rounded-sm font-medium hover:bg-ivory-200 transition-colors"
              >
                {copiedLink ? <Check className="w-4 h-4 text-sage" /> : <Copy className="w-4 h-4" />}
                <span>{copiedLink ? 'Affiliate Link Copied!' : 'Copy Exact Amazon Link'}</span>
              </button>

              {/* Copy Pinterest SEO Caption */}
              <button
                type="button"
                onClick={() => handleCopyCaption(affiliateModalProduct)}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-ivory border border-softborder text-charcoal rounded-sm font-medium hover:bg-ivory-200 transition-colors"
              >
                {copiedCaption ? <Check className="w-4 h-4 text-sage" /> : <Copy className="w-4 h-4" />}
                <span>{copiedCaption ? 'Caption & Tags Copied!' : 'Copy Pin Caption & Tags'}</span>
              </button>

              {/* Live Pinterest Pin URL Management */}
              <div className="p-3 bg-ivory-50 rounded-sm border border-softborder space-y-2">
                <label className="block text-[11px] uppercase tracking-wider font-semibold text-charcoal">
                  Live Pinterest Pin URL (for Customer &ldquo;Show in Pin&rdquo;)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={singlePinUrlInput}
                    onChange={(e) => setSinglePinUrlInput(e.target.value)}
                    placeholder="https://www.pinterest.com/pin/1234567890/"
                    className="flex-1 bg-purewhite border border-softborder focus:border-charcoal focus:outline-none px-2.5 py-1.5 rounded-sm text-xs text-charcoal font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleSaveSinglePinUrl}
                    disabled={savingSinglePin}
                    className="px-3 py-1.5 bg-charcoal text-purewhite rounded-sm text-[11px] font-semibold hover:bg-charcoal/90 transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    {savingSinglePin ? 'Saving...' : 'Save Pin URL'}
                  </button>
                </div>
                {affiliateModalProduct.pinterest_pin_url ? (
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-sage font-medium inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Active &ldquo;Show in Pin&rdquo; link saved
                    </span>
                    <a
                      href={affiliateModalProduct.pinterest_pin_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#E60023] font-semibold hover:underline inline-flex items-center gap-1"
                    >
                      <span>Show in Pin</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                ) : (
                  <p className="text-[10px] text-warmgrey">
                    Click &ldquo;Pin Directly to Pinterest&rdquo; above, publish it to your board, then paste its Pinterest Pin URL here.
                  </p>
                )}
              </div>

              {/* Direct Test Link */}
              <a
                href={affiliateModalProduct.amazon_affiliate_url}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full flex items-center justify-center gap-2 py-2 px-4 text-warmgrey hover:text-charcoal text-[11px] transition-colors"
              >
                <span>Test Amazon India Destination</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>
      )}
      {/* Bulk Publish All Products on Pinterest Modal */}
      {bulkPinModalOpen && (
        <div className="fixed inset-0 z-50 bg-charcoal/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-purewhite rounded-sm border border-softborder shadow-elevated max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-start justify-between p-5 border-b border-softborder bg-ivory-50">
              <div className="space-y-1">
                <h3 className="font-editorial text-xl font-medium text-charcoal">
                  Publish All Products on Pinterest ({bulkPinItems.length} Published)
                </h3>
                <p className="text-xs text-charcoal/70">
                  {bulkPinConnected
                    ? 'Your Pinterest Business account is connected.'
                    : 'Pinterest OAuth API is waiting for app approval. Create each Pin directly on Pinterest below and paste its live Pin URL so customer “Show in Pin” buttons open your Pins directly.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkPinModalOpen(false)}
                aria-label="Close bulk Pin modal"
                className="text-warmgrey hover:text-charcoal p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              {/* Fallback HOMELY Pinterest Profile / Board URL */}
              <div className="p-4 bg-ivory-50 border border-softborder rounded-sm space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-charcoal uppercase tracking-wider">
                    HOMELY Pinterest Profile or Board URL (Fallback for Show in Pin)
                  </label>
                  <Link
                    href="/admin/automation"
                    className="text-[11px] text-terracotta font-semibold hover:underline"
                  >
                    Connect Pinterest API in Automation Center &rarr;
                  </Link>
                </div>
                <input
                  type="url"
                  value={bulkProfileInput}
                  onChange={(e) => setBulkProfileInput(e.target.value)}
                  placeholder="https://www.pinterest.com/yourhomelyboard/"
                  className="w-full bg-purewhite border border-softborder focus:border-charcoal focus:outline-none px-3 py-2 rounded-sm text-xs text-charcoal font-mono"
                />
                <p className="text-[11px] text-warmgrey">
                  Any product without an individual Pin URL below will link its &ldquo;Show in Pin&rdquo; button here instead.
                </p>
              </div>

              {/* Per-Product Pinterest Composer + Live URL Table */}
              <div className="space-y-3">
                {bulkPinItems.map((item, idx) => (
                  <div
                    key={item.productId}
                    className="p-3.5 bg-purewhite border border-softborder rounded-sm flex flex-col sm:flex-row sm:items-center gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0 sm:w-64 flex-shrink-0">
                      <div className="relative w-12 h-12 rounded overflow-hidden border border-softborder bg-ivory-50 flex-shrink-0">
                        {item.imageUrl ? (
                          <Image
                            src={item.imageUrl}
                            alt={item.name}
                            fill
                            sizes="48px"
                            className="object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-warmgrey">
                            <ImageOff className="w-4 h-4" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-charcoal truncate">{item.name}</p>
                        <p className="text-[10px] text-warmgrey truncate">/{item.slug}</p>
                      </div>
                    </div>

                    <div className="flex-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <input
                        type="url"
                        value={item.pinUrl}
                        onChange={(e) => {
                          const next = e.target.value;
                          setBulkPinItems((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? { ...row, pinUrl: next } : row
                            )
                          );
                        }}
                        placeholder="Paste live https://www.pinterest.com/pin/... URL"
                        className="flex-1 bg-ivory-50 border border-softborder focus:border-charcoal focus:outline-none px-2.5 py-2 rounded-sm text-xs text-charcoal font-mono"
                      />
                      <a
                        href={item.createPinUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#E60023] text-white rounded-sm text-[11px] font-semibold hover:bg-[#ad081b] transition-colors whitespace-nowrap"
                      >
                        <span>Pin on Pinterest</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-4 border-t border-softborder bg-ivory-50 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setBulkPinModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-charcoal border border-softborder rounded-sm bg-purewhite hover:bg-ivory-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveBulkPinLinks}
                disabled={savingPinLinks}
                className="inline-flex items-center gap-1.5 px-5 py-2 bg-charcoal text-purewhite text-xs font-semibold uppercase tracking-wider rounded-sm hover:bg-charcoal/90 disabled:opacity-60"
              >
                {savingPinLinks && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{savingPinLinks ? 'Saving Pin Links...' : 'Save All Pin Links'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
