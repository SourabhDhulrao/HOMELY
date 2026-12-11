'use client';

import React, { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  UploadCloud,
  FileSpreadsheet,
  Link2,
  Download,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  CopyCheck,
  History,
  ClipboardCheck,
  ArrowLeft,
  Loader2,
  ExternalLink,
  ImageOff,
  Upload,
  RefreshCw,
  X,
  Eye,
  FileText,
  Sparkles,
} from 'lucide-react';
import {
  BulkImportPreviewRow,
  BulkImportSummary,
  Category,
  DuplicateResolution,
  ImportMethod,
  Product,
  ProductImportError,
  ProductImportJob,
} from '@/lib/types';
import { formatINR, isValidAmazonIndiaUrl } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { AffiliateNotice } from '@/components/ui/AffiliateNotice';

interface BulkImportClientProps {
  initialProducts: Product[];
  categories: Category[];
  initialJobs: ProductImportJob[];
  defaultPartnerTag: string;
  dbDiagnostic?: string;
}

type ActiveTab = 'csv' | 'links' | 'review' | 'history';

export function BulkImportClient({
  initialProducts,
  categories,
  initialJobs,
  defaultPartnerTag,
  dbDiagnostic,
}: BulkImportClientProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>('csv');
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [jobs, setJobs] = useState<ProductImportJob[]>(initialJobs);
  const [expectedPartnerTag, setExpectedPartnerTag] = useState(defaultPartnerTag);

  // CSV / XLSX state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const txtFileInputRef = useRef<HTMLInputElement>(null);
  const bulkImagesInputRef = useRef<HTMLInputElement>(null);
  const commitBannerRef = useRef<HTMLDivElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Amazon links paste state
  const [linksText, setLinksText] = useState('');
  const [resolveShortLinks, setResolveShortLinks] = useState(true);

  // Preview & commit state
  const [previewRows, setPreviewRows] = useState<BulkImportPreviewRow[]>([]);
  const [previewMethod, setPreviewMethod] = useState<ImportMethod>('csv');
  const [previewFilename, setPreviewFilename] = useState<string | null>(null);
  const [previewSummary, setPreviewSummary] = useState<BulkImportSummary | null>(null);
  const [submissionToken, setSubmissionToken] = useState<string>('');

  // Loading / feedback states
  const [parsing, setParsing] = useState(false);
  const [rechecking, setRechecking] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [progressMessage, setProgressMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedGrantSql, setCopiedGrantSql] = useState(false);

  const SUPABASE_GRANT_SQL = `GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO postgres, service_role;
GRANT SELECT ON categories, products, articles TO anon, authenticated;
GRANT INSERT ON newsletters TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO postgres, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres, service_role;`;

  const handleCopyGrantSql = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(SUPABASE_GRANT_SQL);
      setCopiedGrantSql(true);
      setTimeout(() => setCopiedGrantSql(false), 2500);
    }
  };

  // Uploaded pool of images for quick assignment
  const [uploadedImagePool, setUploadedImagePool] = useState<Array<{ url: string; name: string }>>([]);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [uploadingRowNumber, setUploadingRowNumber] = useState<number | null>(null);

  // Post-commit result
  const [commitResult, setCommitResult] = useState<{
    job: ProductImportJob;
    errors: ProductImportError[];
    duplicateSubmissionPrevented: boolean;
  } | null>(null);

  // Review & publish tab state
  const [reviewFilter, setReviewFilter] = useState<'all_drafts' | 'needs_review' | 'missing_image' | 'ready'>('all_drafts');
  const [selectedReviewIds, setSelectedReviewIds] = useState<string[]>([]);
  const [editingDraft, setEditingDraft] = useState<Product | null>(null);
  const [savingDraftEdit, setSavingDraftEdit] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishFeedback, setPublishFeedback] = useState<{
    message: string;
    skipped: Array<{ id: string; name: string; reason: string }>;
  } | null>(null);

  // Import history details modal
  const [selectedJobModal, setSelectedJobModal] = useState<ProductImportJob | null>(null);

  // Aggregate 7 KPI stats from jobs + products
  const dashboardStats = useMemo(() => {
    const totalImported = jobs.reduce((acc, j) => acc + (j.successful_rows || 0), 0);
    const successfulImports = totalImported;
    const duplicateDetected = jobs.reduce((acc, j) => acc + (j.duplicate_rows || 0), 0);
    const failedImports = jobs.reduce((acc, j) => acc + (j.failed_rows || 0), 0);
    const draftProducts = products.filter((p) => !p.is_published).length;
    const publishedProducts = products.filter((p) => p.is_published).length;
    const requiringReview = products.filter(
      (p) =>
        p.needs_review ||
        !p.is_published ||
        !p.image_url ||
        !p.name ||
        !p.amazon_affiliate_url
    ).length;

    return {
      totalImported,
      successfulImports,
      requiringReview,
      duplicateDetected,
      failedImports,
      draftProducts,
      publishedProducts,
    };
  }, [jobs, products]);

  // Live summary derived from current preview rows so counts reflect user edits immediately
  const livePreviewSummary = useMemo(() => {
    if (previewRows.length === 0) return previewSummary;
    return {
      totalRows: previewRows.length,
      validRows: previewRows.filter((r) => r.importStatus === 'valid').length,
      reviewRows: previewRows.filter((r) => r.importStatus === 'needs_review').length,
      duplicateRows: previewRows.filter((r) => r.duplicateStatus !== 'none').length,
      invalidRows: previewRows.filter((r) => r.importStatus === 'invalid').length,
      missingImages: previewRows.filter((r) => !r.image_url || !r.image_url.trim()).length,
      missingAffiliateUrls: previewRows.filter(
        (r) =>
          r.affiliateStatus === 'missing_url' ||
          r.affiliateStatus === 'missing_tag' ||
          r.affiliateStatus === 'invalid_url'
      ).length,
    };
  }, [previewRows, previewSummary]);

  // Drafts & pending review products
  const draftQueue = useMemo(() => {
    const base = products.filter((p) => !p.is_published || p.needs_review);
    if (reviewFilter === 'needs_review') {
      return base.filter((p) => p.needs_review || !p.name || !p.image_url);
    }
    if (reviewFilter === 'missing_image') {
      return base.filter((p) => !p.image_url);
    }
    if (reviewFilter === 'ready') {
      return base.filter(
        (p) =>
          !p.is_published &&
          Boolean(p.name && p.name.trim()) &&
          Boolean(p.category_id) &&
          Boolean(p.image_url || p.allow_publish_without_image) &&
          Boolean(p.amazon_affiliate_url && isValidAmazonIndiaUrl(p.amazon_affiliate_url))
      );
    }
    return base;
  }, [products, reviewFilter]);

  const refreshCatalogueAndHistory = async () => {
    const [prodRes, histRes] = await Promise.all([
      fetch('/api/products?admin=true'),
      fetch('/api/bulk-import/history'),
    ]);
    if (prodRes.ok) {
      const pData = await prodRes.json();
      if (Array.isArray(pData.products)) setProducts(pData.products);
    }
    if (histRes.ok) {
      const hData = await histRes.json();
      if (Array.isArray(hData.jobs)) setJobs(hData.jobs);
    }
  };

  /* -----------------------------------------------------------------------
     METHOD 1: CSV / XLSX PREVIEW
  ----------------------------------------------------------------------- */
  const handlePreviewSpreadsheet = async (fileToUse?: File) => {
    const file = fileToUse || selectedFile;
    if (!file) {
      setErrorMsg('Please select a .csv or .xlsx file first.');
      return;
    }

    setParsing(true);
    setErrorMsg('');
    setCommitResult(null);
    setProgressMessage(`Parsing ${file.name} and checking duplicates...`);

    try {
      const formData = new FormData();
      formData.append('mode', 'csv');
      formData.append('file', file);
      if (expectedPartnerTag.trim()) {
        formData.append('expectedPartnerTag', expectedPartnerTag.trim());
      }

      const res = await fetch('/api/bulk-import/preview', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to parse spreadsheet.');
        return;
      }

      setPreviewRows(data.rows || []);
      setPreviewMethod(data.importMethod || 'csv');
      setPreviewFilename(data.originalFilename || file.name);
      setPreviewSummary(data.summary || null);
      setSubmissionToken(`${Date.now()}-${Math.random().toString(36).substring(2, 8)}`);
    } catch {
      setErrorMsg('Network error while uploading spreadsheet for preview.');
    } finally {
      setParsing(false);
      setProgressMessage('');
    }
  };

  /* -----------------------------------------------------------------------
     METHOD 2: AMAZON LINKS PASTE / .TXT PREVIEW
  ----------------------------------------------------------------------- */
  const handleLoadTxtFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.txt') && !file.name.toLowerCase().endsWith('.csv')) {
      setErrorMsg('Please select a .txt or .csv file containing one Amazon URL per line.');
      return;
    }
    const text = await file.text();
    setLinksText((prev) => (prev.trim() ? `${prev.trim()}\n${text.trim()}` : text.trim()));
    setPreviewFilename(file.name);
  };

  const handlePreviewLinks = async () => {
    if (!linksText.trim()) {
      setErrorMsg('Please paste at least one Amazon India URL (one per line).');
      return;
    }

    setParsing(true);
    setErrorMsg('');
    setCommitResult(null);
    setProgressMessage(
      resolveShortLinks
        ? 'Validating Amazon links, resolving short links, and checking duplicates...'
        : 'Validating Amazon links and checking duplicates...'
    );

    try {
      const res = await fetch('/api/bulk-import/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'amazon_links',
          linksText,
          resolveShortLinks,
          expectedPartnerTag: expectedPartnerTag.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to process Amazon links.');
        return;
      }

      setPreviewRows(data.rows || []);
      setPreviewMethod('amazon_links');
      setPreviewFilename(previewFilename || 'pasted-amazon-links.txt');
      setPreviewSummary(data.summary || null);
      setSubmissionToken(`${Date.now()}-${Math.random().toString(36).substring(2, 8)}`);
    } catch {
      setErrorMsg('Network error while verifying Amazon links.');
    } finally {
      setParsing(false);
      setProgressMessage('');
    }
  };

  /* -----------------------------------------------------------------------
     PREVIEW EDITING, BULK IMAGE UPLOAD & RE-VALIDATION
  ----------------------------------------------------------------------- */
  const rotateSubmissionToken = () => {
    setSubmissionToken(`${Date.now()}-${Math.random().toString(36).substring(2, 8)}`);
  };

  const scrollFeedbackIntoView = () => {
    setTimeout(() => {
      commitBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const updatePreviewRow = (rowNumber: number, patch: Partial<BulkImportPreviewRow>) => {
    rotateSubmissionToken();
    setPreviewRows((prev) =>
      prev.map((row) => {
        if (row.rowNumber !== rowNumber) return row;
        const urlChanged =
          patch.amazon_affiliate_url !== undefined &&
          patch.amazon_affiliate_url !== row.amazon_affiliate_url;
        const editedContentField =
          patch.product_name !== undefined ||
          patch.description !== undefined ||
          patch.amazon_affiliate_url !== undefined ||
          patch.asin !== undefined ||
          patch.image_url !== undefined ||
          patch.price_amount !== undefined;

        const nextResolution = patch.resolution ?? row.resolution;
        const nextRow: BulkImportPreviewRow = {
          ...row,
          ...patch,
          ...(urlChanged
            ? {
                resolvedUrl: undefined,
                amazon_product_url: '',
              }
            : {}),
          ...(editedContentField && patch.errors === undefined
            ? {
                errors: [],
                importStatus: row.importStatus === 'invalid' ? 'needs_review' : row.importStatus,
                selected:
                  patch.selected !== undefined
                    ? patch.selected
                    : nextResolution !== 'skip'
                    ? true
                    : false,
              }
            : {}),
        };
        return nextRow;
      })
    );
  };

  const handleRecheckEdits = async () => {
    if (previewRows.length === 0) return;
    setRechecking(true);
    setErrorMsg('');

    try {
      const res = await fetch('/api/bulk-import/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'recheck',
          rows: previewRows,
          importMethod: previewMethod,
          expectedPartnerTag: expectedPartnerTag.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok && data.rows) {
        setPreviewRows(data.rows);
        setPreviewSummary(data.summary);
      } else {
        setErrorMsg(data.error || 'Failed to re-validate edits.');
      }
    } catch {
      setErrorMsg('Network error while re-validating rows.');
    } finally {
      setRechecking(false);
    }
  };

  const handleBulkImagesUpload = async (files: FileList) => {
    if (!files || files.length === 0) return;
    setUploadingImages(true);
    setErrorMsg('');

    try {
      const fd = new FormData();
      Array.from(files).forEach((f) => fd.append('files', f));
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (res.ok && Array.isArray(data.items)) {
        const added = data.items.map((item: any) => ({
          url: item.url,
          name: item.originalName || 'Uploaded image',
        }));
        setUploadedImagePool((prev) => [...added, ...prev]);
      } else {
        setErrorMsg(data.error || 'Failed to upload product images.');
      }
    } catch {
      setErrorMsg('Network error while uploading images.');
    } finally {
      setUploadingImages(false);
    }
  };

  const handleRowImageUpload = async (rowNumber: number, file: File) => {
    setUploadingRowNumber(rowNumber);
    setErrorMsg('');
    try {
      const fd = new FormData();
      fd.append('files', file);
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (res.ok && data.urls?.[0]) {
        const url = data.urls[0];
        updatePreviewRow(rowNumber, {
          image_url: url,
          imageStatus: 'valid',
        });
        setUploadedImagePool((prev) => [{ url, name: file.name }, ...prev]);
      } else {
        setErrorMsg(data.error || 'Image upload failed.');
      }
    } catch {
      setErrorMsg('Network error uploading row photo.');
    } finally {
      setUploadingRowNumber(null);
    }
  };

  /* -----------------------------------------------------------------------
     IMPORT COMMIT CONTROLS
  ----------------------------------------------------------------------- */
  const handleCommitImport = async (mode: 'selected' | 'all_valid') => {
    if (previewRows.length === 0 || committing) return;

    const rowsToSubmit =
      mode === 'all_valid'
        ? previewRows.map((r) => ({
            ...r,
            selected: r.errors.length === 0 && (r.duplicateStatus === 'none' || r.resolution !== 'skip'),
            resolution:
              r.duplicateStatus !== 'none' && r.resolution === 'skip'
                ? ('skip' as DuplicateResolution)
                : r.resolution,
          }))
        : previewRows;

    const chosenCount = rowsToSubmit.filter(
      (r) => r.selected && r.resolution !== 'skip' && r.errors.length === 0
    ).length;

    if (chosenCount === 0) {
      setErrorMsg(
        'No eligible rows selected to import. Check the boxes on valid rows or change Duplicate Handling from "Skip duplicate" to "Update existing" / "Import as separate".'
      );
      scrollFeedbackIntoView();
      return;
    }

    setCommitting(true);
    setErrorMsg('');
    setProgressMessage(`Importing ${chosenCount} products as drafts in controlled batches...`);

    try {
      const res = await fetch('/api/bulk-import/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rows: rowsToSubmit,
          importMethod: previewMethod,
          originalFilename:
            previewFilename || (previewMethod === 'amazon_links' ? 'pasted-amazon-links.txt' : null),
          submissionToken,
          expectedPartnerTag: expectedPartnerTag.trim() || undefined,
        }),
      });

      const rawText = await res.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = null;
      }

      if (!res.ok || !data) {
        setErrorMsg(
          data?.error ||
            `Import request failed (HTTP ${res.status}). If uploading large batches, please try again or check connection.`
        );
        scrollFeedbackIntoView();
        return;
      }

      const returnedErrors: ProductImportError[] = data.errors || [];
      setCommitResult({
        job: data.job,
        errors: returnedErrors,
        duplicateSubmissionPrevented: Boolean(data.duplicateSubmissionPrevented),
      });

      const importedCount = Number(data.job?.successful_rows || 0);
      if (importedCount > 0) {
        const failedRowNums = new Set(returnedErrors.map((e) => e.row_number));
        setPreviewRows((prev) => {
          const remaining = prev.filter((r) => {
            const submittedRow = rowsToSubmit.find((s) => s.rowNumber === r.rowNumber);
            const wasAttempted = Boolean(
              submittedRow && submittedRow.selected && submittedRow.resolution !== 'skip'
            );
            if (!wasAttempted) return true;
            return failedRowNums.has(r.rowNumber);
          });
          if (remaining.length === 0) {
            setPreviewSummary(null);
          }
          return remaining;
        });
      }

      rotateSubmissionToken();
      await refreshCatalogueAndHistory();
      scrollFeedbackIntoView();
    } catch {
      setErrorMsg('Network error during bulk import.');
      scrollFeedbackIntoView();
    } finally {
      setCommitting(false);
      setProgressMessage('');
    }
  };

  const handleCancelImport = () => {
    setPreviewRows([]);
    setPreviewSummary(null);
    setCommitResult(null);
    setErrorMsg('');
    setSelectedFile(null);
  };

  const handleSetAllDuplicates = (resolution: DuplicateResolution) => {
    rotateSubmissionToken();
    setPreviewRows((prev) =>
      prev.map((row) =>
        row.duplicateStatus !== 'none'
          ? {
              ...row,
              resolution,
              selected: resolution !== 'skip' && row.errors.length === 0,
            }
          : row
      )
    );
  };

  /* -----------------------------------------------------------------------
     BULK REVIEW & PUBLISH WORKFLOW
  ----------------------------------------------------------------------- */
  const handleSaveDraftEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDraft) return;
    setSavingDraftEdit(true);
    setErrorMsg('');

    try {
      const res = await fetch('/api/bulk-import/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_row',
          productUpdate: editingDraft,
          expectedPartnerTag: expectedPartnerTag.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to save draft changes.');
        return;
      }

      setProducts((prev) => prev.map((p) => (p.id === data.product.id ? data.product : p)));
      setEditingDraft(null);
    } catch {
      setErrorMsg('Network error saving draft.');
    } finally {
      setSavingDraftEdit(false);
    }
  };

  const handleUploadEditingDraftImage = async (file: File) => {
    if (!editingDraft) return;
    setUploadingImages(true);
    try {
      const fd = new FormData();
      fd.append('files', file);
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (res.ok && data.urls?.[0]) {
        setEditingDraft({ ...editingDraft, image_url: data.urls[0] });
      } else {
        setErrorMsg(data.error || 'Image upload failed.');
      }
    } catch {
      setErrorMsg('Network error uploading photo.');
    } finally {
      setUploadingImages(false);
    }
  };

  const handleBulkPublish = async (
    action: 'publish_selected' | 'publish_all_approved' | 'keep_draft'
  ) => {
    if (action !== 'publish_all_approved' && selectedReviewIds.length === 0) {
      setErrorMsg('Select at least one draft product first.');
      return;
    }

    setPublishing(true);
    setErrorMsg('');
    setPublishFeedback(null);

    try {
      const res = await fetch('/api/bulk-import/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          productIds: selectedReviewIds,
          expectedPartnerTag: expectedPartnerTag.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Bulk publish action failed.');
        return;
      }

      if (action === 'keep_draft') {
        setPublishFeedback({
          message: `Kept ${data.updated || 0} product(s) as Draft.`,
          skipped: [],
        });
      } else {
        setPublishFeedback({
          message: `Published ${data.publishedCount || 0} approved product(s) live to HOMELY.`,
          skipped: data.skipped || [],
        });
      }

      setSelectedReviewIds([]);
      await refreshCatalogueAndHistory();
    } catch {
      setErrorMsg('Network error during bulk publish.');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-softborder">
        <div>
          <Link
            href="/admin/products"
            className="inline-flex items-center gap-1 text-xs text-warmgrey hover:text-charcoal mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Products → Bulk Import</span>
          </Link>
          <h1 className="font-editorial text-3xl font-medium text-charcoal">
            Bulk Product Import Studio
          </h1>
          <p className="text-xs text-warmgrey mt-1">
            Import 50–500+ Amazon India finds via CSV/XLSX spreadsheets or multi-link batches, review drafts, and publish safely.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="bg-purewhite border border-softborder rounded-sm px-3 py-2 flex items-center gap-2">
            <label className="text-[10px] uppercase tracking-wider font-semibold text-warmgrey whitespace-nowrap">
              Associates Tag:
            </label>
            <input
              type="text"
              value={expectedPartnerTag}
              onChange={(e) => setExpectedPartnerTag(e.target.value)}
              placeholder="homelyindia-21"
              className="text-xs font-mono text-charcoal bg-transparent focus:outline-none w-32"
            />
          </div>

          <a
            href="/api/bulk-import/template"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-ivory-100 hover:bg-ivory-200 border border-softborder text-charcoal rounded-sm text-xs font-semibold transition-colors"
          >
            <Download className="w-4 h-4 text-terracotta" />
            <span>Sample CSV Template</span>
          </a>
        </div>
      </div>

      {/* 7-Metric Overview Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          { label: 'Total Imported', value: dashboardStats.totalImported, tone: 'text-charcoal' },
          { label: 'Successful', value: dashboardStats.successfulImports, tone: 'text-sage-700' },
          { label: 'Needs Review', value: dashboardStats.requiringReview, tone: 'text-amber-700' },
          { label: 'Duplicates', value: dashboardStats.duplicateDetected, tone: 'text-charcoal' },
          { label: 'Failed Imports', value: dashboardStats.failedImports, tone: 'text-terracotta' },
          { label: 'Drafts', value: dashboardStats.draftProducts, tone: 'text-warmgrey' },
          { label: 'Published', value: dashboardStats.publishedProducts, tone: 'text-sage-700' },
        ].map((stat) => (
          <div
            key={stat.label}
            className="bg-purewhite p-4 rounded-sm border border-softborder shadow-subtle"
          >
            <span className="text-[10px] uppercase tracking-wider text-warmgrey font-semibold block">
              {stat.label}
            </span>
            <p className={`font-editorial text-2xl font-semibold mt-1 ${stat.tone}`}>
              {stat.value}
            </p>
          </div>
        ))}
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-softborder pb-1">
        {[
          { id: 'csv', label: 'Upload CSV / Excel', icon: FileSpreadsheet },
          { id: 'links', label: 'Import Amazon Links', icon: Link2 },
          {
            id: 'review',
            label: `Bulk Review & Publish (${products.filter((p) => !p.is_published || p.needs_review).length})`,
            icon: ClipboardCheck,
          },
          { id: 'history', label: `Import History (${jobs.length})`, icon: History },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id as ActiveTab);
                setErrorMsg('');
              }}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs uppercase tracking-wider font-semibold rounded-t-sm border-b-2 transition-colors ${
                isActive
                  ? 'border-terracotta text-terracotta bg-purewhite'
                  : 'border-transparent text-warmgrey hover:text-charcoal hover:bg-ivory-100'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Database Setup Warning (only shown when Vercel/Supabase permissions need attention) */}
      {dbDiagnostic && (
        <div className="p-4 bg-terracotta-50 border border-terracotta-200 text-terracotta rounded-sm text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold">Supabase Permission Setup Needed Before Saving Products:</p>
              <p className="text-charcoal/85">{dbDiagnostic}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCopyGrantSql}
            className="px-3 py-1.5 bg-terracotta text-purewhite rounded-sm text-[11px] font-semibold hover:bg-terracotta-600 whitespace-nowrap self-start sm:self-center"
          >
            {copiedGrantSql ? 'Copied SQL!' : 'Copy Supabase GRANT SQL'}
          </button>
        </div>
      )}

      {/* Global Error / Progress Banners */}
      {errorMsg && (
        <div className="p-4 bg-terracotta-50 border border-terracotta-200 text-terracotta rounded-sm text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {progressMessage && (
        <div className="p-4 bg-sage-50 border border-sage-200 text-sage-800 rounded-sm text-xs flex items-center gap-2.5">
          <Loader2 className="w-4 h-4 animate-spin text-sage-700" />
          <span className="font-medium">{progressMessage}</span>
        </div>
      )}

      {/* ===================================================================
          TAB 1: CSV / EXCEL IMPORT
      =================================================================== */}
      {activeTab === 'csv' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-purewhite p-6 rounded-sm border border-softborder shadow-subtle space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-softborder">
              <div>
                <h2 className="font-editorial text-xl font-medium text-charcoal">
                  1. Upload CSV or Excel (.xlsx) Catalogue
                </h2>
                <p className="text-xs text-warmgrey mt-0.5">
                  Supports 500+ rows per upload (max 10MB). Formulas are never executed. All products import initially as Drafts.
                </p>
              </div>
              <a
                href="/api/bulk-import/template"
                className="text-xs text-terracotta font-semibold hover:underline inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Template</span>
              </a>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setSelectedFile(f);
                  handlePreviewSpreadsheet(f);
                }
              }}
              className="hidden"
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) {
                  setSelectedFile(f);
                  handlePreviewSpreadsheet(f);
                }
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-sm p-8 text-center cursor-pointer transition-colors ${
                isDragging
                  ? 'border-terracotta bg-terracotta-50/40'
                  : 'border-softborder hover:border-charcoal bg-ivory-50/70'
              }`}
            >
              <div className="flex flex-col items-center justify-center gap-2">
                <div className="w-11 h-11 rounded-full bg-purewhite border border-softborder flex items-center justify-center">
                  {parsing ? (
                    <Loader2 className="w-5 h-5 animate-spin text-terracotta" />
                  ) : (
                    <FileSpreadsheet className="w-5 h-5 text-terracotta" />
                  )}
                </div>
                <p className="text-sm font-semibold text-charcoal">
                  {selectedFile
                    ? `Selected: ${selectedFile.name} (${(selectedFile.size / 1024).toFixed(1)} KB)`
                    : 'Click to browse or drag & drop CSV / XLSX file'}
                </p>
                <p className="text-xs text-warmgrey">
                  Required columns: <code>product_name</code>, <code>category</code>, <code>amazon_affiliate_url</code>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-[11px] text-warmgrey">
                Columns supported: <code>product_name</code>, <code>description</code>, <code>category</code>, <code>image_url</code>, <code>image_alt</code>, <code>amazon_product_url</code>, <code>amazon_affiliate_url</code>, <code>asin</code>, <code>price_inr</code>, <code>editorial_note</code>, <code>best_for</code>, <code>featured</code>, <code>is_published</code>.
              </div>
              <Button
                type="button"
                variant="primary"
                disabled={parsing || !selectedFile}
                onClick={() => handlePreviewSpreadsheet()}
              >
                {parsing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                    <span>Validating...</span>
                  </>
                ) : (
                  <span>Parse & Preview Spreadsheet</span>
                )}
              </Button>
            </div>
          </div>

          {/* Bulk Image Upload Helper Card */}
          <div className="lg:col-span-4 bg-purewhite p-6 rounded-sm border border-softborder shadow-subtle space-y-4">
            <div className="pb-2 border-b border-softborder">
              <h3 className="font-editorial text-lg font-medium text-charcoal">
                Bulk Image Uploader
              </h3>
              <p className="text-[11px] text-warmgrey mt-0.5">
                Upload verified product photos to Supabase Storage, then attach them to matching rows below.
              </p>
            </div>

            <input
              ref={bulkImagesInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
              onChange={(e) => e.target.files && handleBulkImagesUpload(e.target.files)}
              className="hidden"
            />

            <button
              type="button"
              disabled={uploadingImages}
              onClick={() => bulkImagesInputRef.current?.click()}
              className="w-full py-3 px-4 border border-dashed border-softborder hover:border-charcoal bg-ivory-50 rounded-sm text-xs font-semibold text-charcoal flex items-center justify-center gap-2 transition-colors"
            >
              {uploadingImages ? (
                <Loader2 className="w-4 h-4 animate-spin text-terracotta" />
              ) : (
                <UploadCloud className="w-4 h-4 text-terracotta" />
              )}
              <span>{uploadingImages ? 'Uploading...' : 'Upload Multiple Product Photos'}</span>
            </button>

            {uploadedImagePool.length > 0 ? (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                <p className="text-[11px] text-warmgrey font-medium">
                  Uploaded ({uploadedImagePool.length}) — selectable in preview rows:
                </p>
                {uploadedImagePool.map((img, i) => (
                  <div
                    key={`${img.url}-${i}`}
                    className="flex items-center gap-2.5 p-1.5 bg-ivory-50 border border-softborder rounded-sm"
                  >
                    <div className="w-9 h-9 rounded-sm overflow-hidden bg-purewhite flex-shrink-0 border border-softborder">
                      <img src={img.url} alt={img.name} className="w-full h-full object-cover" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-medium text-charcoal truncate">{img.name}</p>
                      <p className="text-[10px] text-warmgrey font-mono truncate">{img.url}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-charcoal/65 leading-relaxed bg-ivory-50 p-3 rounded-sm border border-softborder">
                Missing images never fall back to random stock photos. Rows without photos show a neutral placeholder and stay flagged for review.
              </p>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 2: PASTE MULTIPLE AMAZON LINKS
      =================================================================== */}
      {activeTab === 'links' && (
        <div className="bg-purewhite p-6 rounded-sm border border-softborder shadow-subtle space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-softborder">
            <div>
              <h2 className="font-editorial text-xl font-medium text-charcoal">
                Paste Multiple Amazon Links
              </h2>
              <p className="text-xs text-warmgrey mt-0.5">
                Paste one Amazon India affiliate URL per line (supports <code>amazon.in/dp/...</code>, <code>amazon.in/gp/product/...</code>, <code>amzn.to/...</code>) or load a <code>.txt</code> file.
              </p>
            </div>

            <div>
              <input
                ref={txtFileInputRef}
                type="file"
                accept=".txt,.csv"
                onChange={handleLoadTxtFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => txtFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-ivory-100 hover:bg-ivory-200 border border-softborder text-charcoal rounded-sm text-xs font-semibold transition-colors"
              >
                <FileText className="w-3.5 h-3.5 text-terracotta" />
                <span>Load .txt File of Links</span>
              </button>
            </div>
          </div>

          <div>
            <textarea
              rows={8}
              value={linksText}
              onChange={(e) => setLinksText(e.target.value)}
              placeholder={`https://www.amazon.in/dp/B0FDWMDW1K?tag=${expectedPartnerTag}\nhttps://www.amazon.in/gp/product/B016BLSUQW?tag=${expectedPartnerTag}\nhttps://amzn.to/3ExampleShortLink`}
              className="w-full bg-ivory-50 border border-softborder focus:border-charcoal focus:outline-none text-charcoal text-xs font-mono p-4 rounded-sm"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <label className="inline-flex items-center gap-2 text-xs text-charcoal cursor-pointer">
              <input
                type="checkbox"
                checked={resolveShortLinks}
                onChange={(e) => setResolveShortLinks(e.target.checked)}
                className="w-4 h-4 rounded border-softborder text-terracotta"
              />
              <span>
                Resolve short links (<code>amzn.to</code> / <code>amzn.in</code>) on server to extract ASIN & verify Associates tracking ID
              </span>
            </label>

            <Button
              type="button"
              variant="primary"
              disabled={parsing || !linksText.trim()}
              onClick={handlePreviewLinks}
            >
              {parsing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                  <span>Verifying Links...</span>
                </>
              ) : (
                <span>Process & Preview Links</span>
              )}
            </Button>
          </div>

          <div className="p-3.5 bg-ivory-50 border border-softborder rounded-sm text-xs text-charcoal/80 space-y-1">
            <p className="font-semibold text-charcoal">Amazon Associates Compliance Rules:</p>
            <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
              <li>Ordinary Amazon URLs missing <code>?tag=...</code> are flagged for manual completion and are never auto-converted.</li>
              <li>Link-only imports create incomplete Draft products with blank titles, descriptions, prices, and images — never simulated data.</li>
            </ul>
          </div>
        </div>
      )}

      {/* ===================================================================
          IMPORT RESULT & FEEDBACK ANCHOR (AFTER COMMIT / ERRORS)
      =================================================================== */}
      <div ref={commitBannerRef}>
        {errorMsg && (activeTab === 'csv' || activeTab === 'links') && (
          <div className="mb-4 p-4 bg-terracotta-50 border border-terracotta-200 text-terracotta rounded-sm text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
        {commitResult && (
          <div
            className={`bg-purewhite p-6 rounded-sm border shadow-card space-y-4 ${
              commitResult.job.successful_rows > 0
                ? 'border-sage-200'
                : 'border-terracotta-200'
            }`}
          >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-softborder">
            <div className="flex items-center gap-2.5">
              {commitResult.job.successful_rows > 0 ? (
                <CheckCircle2 className="w-6 h-6 text-sage-700" />
              ) : (
                <AlertCircle className="w-6 h-6 text-terracotta" />
              )}
              <div>
                <h3 className="font-editorial text-xl font-medium text-charcoal">
                  {commitResult.duplicateSubmissionPrevented
                    ? 'Duplicate Submission Prevented'
                    : commitResult.job.successful_rows > 0
                    ? `Imported ${commitResult.job.successful_rows} Product(s) as Drafts`
                    : 'No Products Imported — Review Errors or Duplicates'}
                </h3>
                <p className="text-xs text-warmgrey">
                  Job ID: <code>{commitResult.job.id}</code> — Status: <strong className="uppercase">{commitResult.job.status}</strong>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {commitResult.errors.length > 0 && (
                <a
                  href={`/api/bulk-import/history?jobId=${commitResult.job.id}&format=csv`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-terracotta-50 text-terracotta border border-terracotta-200 rounded-sm text-xs font-semibold hover:bg-terracotta-100"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Error CSV ({commitResult.errors.length})</span>
                </a>
              )}
              <Button
                type="button"
                variant="primary"
                onClick={() => setActiveTab('review')}
              >
                <span>Review & Publish Drafts →</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div className="p-3 bg-ivory-50 rounded-sm border border-softborder">
              <span className="text-warmgrey block text-[10px] uppercase">Total Rows</span>
              <strong className="text-lg text-charcoal">{commitResult.job.total_rows}</strong>
            </div>
            <div className="p-3 bg-sage-50 rounded-sm border border-sage-200">
              <span className="text-sage-800 block text-[10px] uppercase">Imported</span>
              <strong className="text-lg text-sage-800">{commitResult.job.successful_rows}</strong>
            </div>
            <div className="p-3 bg-ivory-50 rounded-sm border border-softborder">
              <span className="text-warmgrey block text-[10px] uppercase">Duplicates</span>
              <strong className="text-lg text-charcoal">{commitResult.job.duplicate_rows}</strong>
            </div>
            <div className="p-3 bg-amber-50 rounded-sm border border-amber-200">
              <span className="text-amber-800 block text-[10px] uppercase">Needs Review</span>
              <strong className="text-lg text-amber-800">{commitResult.job.review_rows}</strong>
            </div>
            <div className="p-3 bg-ivory-50 rounded-sm border border-softborder">
              <span className="text-warmgrey block text-[10px] uppercase">Missing Images</span>
              <strong className="text-lg text-charcoal">
                {commitResult.job.summary?.missing_images ?? 0}
              </strong>
            </div>
            <div className="p-3 bg-terracotta-50 rounded-sm border border-terracotta-200">
              <span className="text-terracotta block text-[10px] uppercase">Failed Rows</span>
              <strong className="text-lg text-terracotta">{commitResult.job.failed_rows}</strong>
            </div>
          </div>

          {commitResult.errors.length > 0 && (
            <div className="bg-terracotta-50/40 border border-terracotta-200 rounded-sm p-3 max-h-64 overflow-y-auto space-y-2 text-xs">
              <p className="font-semibold text-terracotta">Row Errors & Explanations:</p>
              {commitResult.errors.map((err) => (
                <div key={err.id} className="text-[11px] text-charcoal/85">
                  <strong>Row #{err.row_number}:</strong> {err.error_message}{' '}
                  <span className="text-warmgrey font-mono">({err.source_value})</span>
                </div>
              ))}
              {commitResult.errors.some((e) =>
                e.error_message.toLowerCase().includes('permission denied')
              ) && (
                <div className="mt-2 p-3 bg-purewhite border border-terracotta-200 rounded-sm space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-charcoal">
                      Quick Fix: Copy & Run this SQL once in Supabase Dashboard → SQL Editor → Run:
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyGrantSql}
                      className="px-2.5 py-1 bg-terracotta text-purewhite rounded-sm text-[11px] font-semibold hover:bg-terracotta-600"
                    >
                      {copiedGrantSql ? 'Copied SQL!' : 'Copy Fix SQL'}
                    </button>
                  </div>
                  <pre className="text-[10px] font-mono bg-ivory-50 p-2 rounded border border-softborder overflow-x-auto text-charcoal">
                    {SUPABASE_GRANT_SQL}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
        )}
      </div>

      {/* ===================================================================
          PREVIEW & CONFIRMATION TABLE (ACTIVE FOR TAB 1 & TAB 2)
      =================================================================== */}
      {(activeTab === 'csv' || activeTab === 'links') && previewRows.length > 0 && (
        <div className="bg-purewhite rounded-sm border border-softborder shadow-card overflow-hidden">
          <div className="p-5 border-b border-softborder flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-ivory-50/70">
            <div>
              <h3 className="font-editorial text-xl font-medium text-charcoal">
                Import Preview & Confirmation ({previewRows.length} rows)
              </h3>
              {livePreviewSummary && (
                <div className="flex flex-wrap gap-2 mt-2 text-[11px]">
                  <span className="px-2 py-0.5 rounded bg-sage-100 text-sage-800 font-semibold">
                    Valid: {livePreviewSummary.validRows}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                    Needs Review: {livePreviewSummary.reviewRows}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-ivory-200 text-charcoal font-semibold">
                    Duplicates: {livePreviewSummary.duplicateRows}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-terracotta-100 text-terracotta font-semibold">
                    Invalid: {livePreviewSummary.invalidRows}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-purewhite border border-softborder text-charcoal">
                    Missing Images: {livePreviewSummary.missingImages}
                  </span>
                </div>
              )}
            </div>

            {/* Bulk Preview Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={rechecking}
                onClick={handleRecheckEdits}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-purewhite border border-softborder hover:border-charcoal text-charcoal rounded-sm text-xs font-semibold"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${rechecking ? 'animate-spin' : ''}`} />
                <span>Re-validate Edits</span>
              </button>

              <button
                type="button"
                onClick={() => handleSetAllDuplicates('skip')}
                className="px-3 py-2 bg-ivory-100 hover:bg-ivory-200 border border-softborder text-charcoal rounded-sm text-xs font-medium"
              >
                Skip Duplicates
              </button>

              <button
                type="button"
                onClick={() => handleSetAllDuplicates('update')}
                className="px-3 py-2 bg-ivory-100 hover:bg-ivory-200 border border-softborder text-charcoal rounded-sm text-xs font-medium"
              >
                Update Existing
              </button>

              <button
                type="button"
                onClick={handleCancelImport}
                className="px-3 py-2 text-xs text-warmgrey hover:text-terracotta font-medium"
              >
                Cancel Import
              </button>

              <Button
                type="button"
                variant="outline"
                disabled={committing}
                onClick={() => handleCommitImport('all_valid')}
              >
                Import All Valid
              </Button>

              <Button
                type="button"
                variant="primary"
                disabled={committing}
                onClick={() => handleCommitImport('selected')}
              >
                {committing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                    <span>Importing...</span>
                  </>
                ) : (
                  <span>
                    Import Selected ({previewRows.filter((r) => r.selected && r.errors.length === 0 && r.resolution !== 'skip').length})
                  </span>
                )}
              </Button>
            </div>
          </div>

          {/* Responsive Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-ivory-50 border-b border-softborder text-warmgrey uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="py-3 px-3">
                    <input
                      type="checkbox"
                      aria-label="Select all valid rows"
                      checked={
                        previewRows.length > 0 &&
                        previewRows.every((r) => r.errors.length > 0 || r.selected)
                      }
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setPreviewRows((prev) =>
                          prev.map((r) => ({
                            ...r,
                            selected: r.errors.length > 0 ? false : checked,
                          }))
                        );
                      }}
                    />
                  </th>
                  <th className="py-3 px-3">Row</th>
                  <th className="py-3 px-3 min-w-[200px]">Product Name</th>
                  <th className="py-3 px-3 min-w-[120px]">ASIN</th>
                  <th className="py-3 px-3 min-w-[155px]">Category</th>
                  <th className="py-3 px-3 min-w-[210px]">Affiliate URL & Check</th>
                  <th className="py-3 px-3 min-w-[190px]">Image Availability</th>
                  <th className="py-3 px-3 min-w-[95px]">Price (₹)</th>
                  <th className="py-3 px-3 min-w-[165px]">Duplicate Handling</th>
                  <th className="py-3 px-3 min-w-[180px]">Import Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-softborder/60">
                {previewRows.map((row) => (
                  <tr key={row.rowNumber} className="align-top hover:bg-ivory-50/40">
                    <td className="py-3 px-3 pt-4">
                      <input
                        type="checkbox"
                        disabled={row.errors.length > 0}
                        checked={row.selected}
                        onChange={(e) =>
                          updatePreviewRow(row.rowNumber, { selected: e.target.checked })
                        }
                      />
                    </td>

                    <td className="py-3 px-3 pt-4 font-mono text-warmgrey">#{row.rowNumber}</td>

                    {/* Editable Product Name */}
                    <td className="py-3 px-3">
                      <input
                        type="text"
                        value={row.product_name}
                        onChange={(e) =>
                          updatePreviewRow(row.rowNumber, { product_name: e.target.value })
                        }
                        placeholder={
                          previewMethod === 'amazon_links'
                            ? 'Enter product name'
                            : 'Required product title'
                        }
                        className="w-full bg-ivory-50 border border-softborder focus:border-charcoal px-2 py-1.5 rounded-sm text-xs text-charcoal font-medium"
                      />
                    </td>

                    {/* Editable ASIN */}
                    <td className="py-3 px-3">
                      <input
                        type="text"
                        value={row.asin}
                        onChange={(e) =>
                          updatePreviewRow(row.rowNumber, { asin: e.target.value.toUpperCase() })
                        }
                        placeholder="B0XXXXXXXX"
                        className="w-full bg-ivory-50 border border-softborder focus:border-charcoal px-2 py-1.5 rounded-sm text-xs font-mono uppercase text-charcoal"
                      />
                      {row.urlAsin && row.urlAsin !== row.asin && (
                        <p className="text-[10px] text-terracotta mt-1">
                          URL ASIN: {row.urlAsin}
                        </p>
                      )}
                    </td>

                    {/* Category Selector */}
                    <td className="py-3 px-3">
                      <select
                        value={row.category_id}
                        onChange={(e) => {
                          const cat = categories.find((c) => c.id === e.target.value);
                          updatePreviewRow(row.rowNumber, {
                            category_id: e.target.value,
                            category_name: cat?.name || row.category_name,
                            category_confidence: 'exact',
                          });
                        }}
                        className="w-full bg-ivory-50 border border-softborder px-2 py-1.5 rounded-sm text-xs text-charcoal"
                      >
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      <span className="text-[10px] text-warmgrey mt-1 block">
                        {row.rawCategory ? `File: "${row.rawCategory}" (${row.category_confidence})` : `Mapping: ${row.category_confidence}`}
                      </span>
                    </td>

                    {/* Affiliate URL & Validation Status */}
                    <td className="py-3 px-3 space-y-1.5">
                      <input
                        type="url"
                        value={row.amazon_affiliate_url}
                        onChange={(e) =>
                          updatePreviewRow(row.rowNumber, {
                            amazon_affiliate_url: e.target.value,
                          })
                        }
                        className="w-full bg-ivory-50 border border-softborder focus:border-charcoal px-2 py-1.5 rounded-sm text-[11px] font-mono text-charcoal"
                      />
                      <div className="flex items-center justify-between gap-1">
                        {row.affiliateStatus === 'valid' ? (
                          <span className="text-[10px] text-sage-700 font-semibold inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" /> Valid Affiliate Link
                          </span>
                        ) : row.affiliateStatus === 'missing_tag' ||
                          row.affiliateStatus === 'different_tag' ||
                          row.affiliateStatus === 'unresolved_shortlink' ? (
                          <span className="text-[10px] text-amber-700 font-semibold inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" /> {row.affiliateStatus.replace('_', ' ')}
                          </span>
                        ) : (
                          <span className="text-[10px] text-terracotta font-semibold inline-flex items-center gap-1">
                            <AlertCircle className="w-3 h-3" /> Invalid/Missing URL
                          </span>
                        )}

                        {row.amazon_affiliate_url && (
                          <a
                            href={row.amazon_affiliate_url}
                            target="_blank"
                            rel="noopener noreferrer nofollow"
                            className="text-[10px] text-terracotta hover:underline inline-flex items-center gap-0.5"
                          >
                            <span>Test</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                    </td>

                    {/* Image Availability & Inline Upload */}
                    <td className="py-3 px-3 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <div className="w-10 h-10 rounded-sm overflow-hidden border border-softborder bg-ivory-50 flex-shrink-0 flex items-center justify-center">
                          {row.image_url ? (
                            <img
                              src={row.image_url}
                              alt={row.product_name || 'Preview'}
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.opacity = '0.25';
                              }}
                            />
                          ) : (
                            <ImageOff className="w-4 h-4 text-warmgrey" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0 space-y-1">
                          <input
                            type="text"
                            value={row.image_url}
                            onChange={(e) =>
                              updatePreviewRow(row.rowNumber, {
                                image_url: e.target.value,
                                imageStatus: e.target.value.trim() ? 'valid' : 'missing',
                              })
                            }
                            placeholder="Image URL or upload"
                            className="w-full bg-ivory-50 border border-softborder px-2 py-1 rounded-sm text-[10px] text-charcoal"
                          />
                          <div className="flex items-center gap-1.5">
                            <label className="cursor-pointer text-[10px] text-terracotta font-semibold hover:underline inline-flex items-center gap-0.5">
                              <Upload className="w-2.5 h-2.5" />
                              <span>
                                {uploadingRowNumber === row.rowNumber ? 'Uploading...' : 'Upload'}
                              </span>
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp,image/avif"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) handleRowImageUpload(row.rowNumber, f);
                                }}
                              />
                            </label>
                            {uploadedImagePool.length > 0 && (
                              <select
                                value=""
                                onChange={(e) => {
                                  if (e.target.value) {
                                    updatePreviewRow(row.rowNumber, {
                                      image_url: e.target.value,
                                      imageStatus: 'valid',
                                    });
                                  }
                                }}
                                className="text-[10px] bg-ivory-100 border border-softborder rounded-sm px-1 py-0.5 max-w-[90px]"
                              >
                                <option value="">Assign photo...</option>
                                {uploadedImagePool.map((img, i) => (
                                  <option key={`${img.url}-${i}`} value={img.url}>
                                    {img.name}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Price INR */}
                    <td className="py-3 px-3">
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={row.price_amount ?? ''}
                        onChange={(e) => {
                          const v = e.target.value;
                          updatePreviewRow(row.rowNumber, {
                            price_amount: v === '' ? null : Number(v),
                            rawPrice: v,
                          });
                        }}
                        placeholder="—"
                        className="w-full bg-ivory-50 border border-softborder px-2 py-1.5 rounded-sm text-xs text-charcoal"
                      />
                    </td>

                    {/* Duplicate Status & Resolution */}
                    <td className="py-3 px-3 space-y-1">
                      {row.duplicateStatus === 'none' ? (
                        <span className="inline-block px-2 py-0.5 rounded bg-sage-50 text-sage-800 text-[10px] font-semibold">
                          Unique
                        </span>
                      ) : (
                        <>
                          <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                            {row.duplicateStatus === 'existing_product'
                              ? 'Exists in Catalog'
                              : row.duplicateStatus === 'in_file_duplicate'
                              ? 'Duplicate in Batch'
                              : 'Catalog + Batch Dup'}
                          </span>
                          <select
                            value={row.resolution}
                            onChange={(e) => {
                              const nextRes = e.target.value as DuplicateResolution;
                              updatePreviewRow(row.rowNumber, {
                                resolution: nextRes,
                                selected: nextRes !== 'skip' && row.errors.length === 0,
                              });
                            }}
                            className="w-full bg-ivory-50 border border-softborder px-2 py-1 rounded-sm text-[11px] text-charcoal mt-1"
                          >
                            <option value="skip">Skip duplicate</option>
                            {row.duplicateMatch && (
                              <option value="update">Update existing product</option>
                            )}
                            <option value="create_separate">Import as separate record</option>
                          </select>
                        </>
                      )}
                    </td>

                    {/* Import Status & Messages */}
                    <td className="py-3 px-3 space-y-1">
                      {row.importStatus === 'valid' && (
                        <span className="inline-block px-2 py-0.5 rounded bg-sage-100 text-sage-800 text-[10px] font-bold uppercase">
                          Ready (Draft)
                        </span>
                      )}
                      {row.importStatus === 'needs_review' && (
                        <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold uppercase">
                          Needs Review
                        </span>
                      )}
                      {row.importStatus === 'duplicate' && (
                        <span className="inline-block px-2 py-0.5 rounded bg-ivory-200 text-charcoal text-[10px] font-bold uppercase">
                          Duplicate
                        </span>
                      )}
                      {row.importStatus === 'invalid' && (
                        <span className="inline-block px-2 py-0.5 rounded bg-terracotta-100 text-terracotta text-[10px] font-bold uppercase">
                          Invalid
                        </span>
                      )}

                      {row.errors.map((err, i) => (
                        <p key={`e-${i}`} className="text-[10px] text-terracotta leading-snug">
                          • {err}
                        </p>
                      ))}
                      {row.reviewReasons.map((r, i) => (
                        <p key={`r-${i}`} className="text-[10px] text-amber-800 leading-snug">
                          • {r}
                        </p>
                      ))}
                      {row.warnings.map((w, i) => (
                        <p key={`w-${i}`} className="text-[10px] text-warmgrey leading-snug">
                          • {w}
                        </p>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Bottom Action Footer so users don't lose edits scrolling back up */}
          <div className="p-4 border-t border-softborder bg-ivory-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-[11px] text-charcoal/75">
              Imported products save safely as <strong>Drafts</strong> first — click{' '}
              <strong>Review & Publish Drafts</strong> after importing to push them live to your store.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={committing}
                onClick={() => handleCommitImport('all_valid')}
              >
                Import All Valid
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={committing}
                onClick={() => handleCommitImport('selected')}
              >
                {committing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                    <span>Importing...</span>
                  </>
                ) : (
                  <span>
                    Import Selected ({previewRows.filter((r) => r.selected && r.errors.length === 0 && r.resolution !== 'skip').length})
                  </span>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 3: BULK REVIEW & PUBLISH QUEUE
      =================================================================== */}
      {activeTab === 'review' && (
        <div className="space-y-5">
          {publishFeedback && (
            <div className="p-4 bg-sage-50 border border-sage-200 rounded-sm text-xs space-y-2">
              <p className="font-semibold text-sage-800">{publishFeedback.message}</p>
              {publishFeedback.skipped.length > 0 && (
                <div className="text-amber-800 space-y-1">
                  <p className="font-semibold">
                    Skipped {publishFeedback.skipped.length} incomplete/unverified product(s):
                  </p>
                  {publishFeedback.skipped.map((s) => (
                    <p key={s.id} className="text-[11px]">
                      • <strong>{s.name}:</strong> {s.reason}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="bg-purewhite p-4 rounded-sm border border-softborder shadow-subtle flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'all_drafts', label: 'All Drafts & Review' },
                { id: 'needs_review', label: 'Incomplete / Flagged' },
                { id: 'missing_image', label: 'Missing Photo' },
                { id: 'ready', label: 'Ready to Publish' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setReviewFilter(f.id as any)}
                  className={`px-3 py-1.5 rounded-sm text-xs font-semibold transition-colors ${
                    reviewFilter === f.id
                      ? 'bg-charcoal text-purewhite'
                      : 'bg-ivory-100 text-charcoal/80 hover:bg-ivory-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={publishing || selectedReviewIds.length === 0}
                onClick={() => handleBulkPublish('keep_draft')}
              >
                Keep as Draft
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={publishing || selectedReviewIds.length === 0}
                onClick={() => handleBulkPublish('publish_selected')}
              >
                Publish Selected ({selectedReviewIds.length})
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={publishing}
                onClick={() => handleBulkPublish('publish_all_approved')}
              >
                {publishing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                    <span>Publishing...</span>
                  </>
                ) : (
                  <>
                    <CopyCheck className="w-4 h-4 mr-1.5" />
                    <span>Publish All Approved</span>
                  </>
                )}
              </Button>
            </div>
          </div>

          <div className="bg-purewhite rounded-sm border border-softborder shadow-subtle overflow-hidden">
            {draftQueue.length === 0 ? (
              <div className="p-12 text-center space-y-2">
                <Sparkles className="w-8 h-8 text-sage mx-auto" />
                <h3 className="font-editorial text-xl text-charcoal">No drafts in this queue</h3>
                <p className="text-xs text-warmgrey">
                  Import new products via CSV/XLSX or Amazon Links to review and publish them here.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-ivory-50 border-b border-softborder text-warmgrey uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="py-3 px-3">
                        <input
                          type="checkbox"
                          aria-label="Select all drafts"
                          checked={
                            draftQueue.length > 0 &&
                            draftQueue.every((p) => selectedReviewIds.includes(p.id))
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedReviewIds(draftQueue.map((p) => p.id));
                            } else {
                              setSelectedReviewIds([]);
                            }
                          }}
                        />
                      </th>
                      <th className="py-3 px-3">Photo</th>
                      <th className="py-3 px-3">Product & ASIN</th>
                      <th className="py-3 px-3">Category</th>
                      <th className="py-3 px-3">Price</th>
                      <th className="py-3 px-3">Pre-Publish Verification</th>
                      <th className="py-3 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-softborder/60">
                    {draftQueue.map((prod) => {
                      const hasName = Boolean(prod.name && prod.name.trim());
                      const hasLink = Boolean(
                        prod.amazon_affiliate_url && isValidAmazonIndiaUrl(prod.amazon_affiliate_url)
                      );
                      const hasImage = Boolean(prod.image_url && prod.image_url.trim());
                      const isReady =
                        hasName &&
                        hasLink &&
                        Boolean(prod.category_id) &&
                        (hasImage || Boolean(prod.allow_publish_without_image));

                      return (
                        <tr key={prod.id} className="hover:bg-ivory-50/40">
                          <td className="py-3 px-3">
                            <input
                              type="checkbox"
                              checked={selectedReviewIds.includes(prod.id)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedReviewIds((prev) => [...prev, prod.id]);
                                } else {
                                  setSelectedReviewIds((prev) =>
                                    prev.filter((id) => id !== prod.id)
                                  );
                                }
                              }}
                            />
                          </td>

                          <td className="py-3 px-3">
                            <div className="w-12 h-12 rounded-sm overflow-hidden border border-softborder bg-ivory-50 flex items-center justify-center">
                              {hasImage ? (
                                <img
                                  src={prod.image_url}
                                  alt={prod.name || 'Draft'}
                                  className="w-full h-full object-cover"
                                  onError={(e) => {
                                    (e.currentTarget as HTMLImageElement).style.opacity = '0.25';
                                  }}
                                />
                              ) : (
                                <ImageOff className="w-4 h-4 text-warmgrey" />
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-3 max-w-xs">
                            {hasName ? (
                              <p className="font-semibold text-charcoal truncate">{prod.name}</p>
                            ) : (
                              <p className="font-semibold text-amber-800 italic">
                                Blank Draft — Needs Product Name
                              </p>
                            )}
                            <p className="text-[10px] text-warmgrey font-mono mt-0.5">
                              ASIN: {prod.asin || 'Unverified'} • Source: {prod.source_type}
                            </p>
                          </td>

                          <td className="py-3 px-3 text-charcoal/80">
                            {prod.category_name || 'Home Decor'}
                          </td>

                          <td className="py-3 px-3 font-medium text-charcoal">
                            {prod.price_amount ? formatINR(prod.price_amount) : 'Dynamic / Blank'}
                          </td>

                          <td className="py-3 px-3 space-y-1">
                            <div className="flex flex-wrap gap-1">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                  isReady
                                    ? 'bg-sage-100 text-sage-800'
                                    : 'bg-terracotta-100 text-terracotta'
                                }`}
                              >
                                {isReady ? 'Verified Core' : 'Incomplete'}
                              </span>
                              {!hasImage && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-amber-100 text-amber-800">
                                  Placeholder Photo
                                </span>
                              )}
                            </div>
                            {prod.review_notes && (
                              <p className="text-[10px] text-amber-800 max-w-xs line-clamp-2">
                                {prod.review_notes}
                              </p>
                            )}
                          </td>

                          <td className="py-3 px-3 text-right whitespace-nowrap space-x-2">
                            <button
                              type="button"
                              onClick={() => setEditingDraft({ ...prod })}
                              className="px-2.5 py-1.5 bg-ivory-100 hover:bg-ivory-200 border border-softborder text-charcoal rounded-sm text-[11px] font-semibold"
                            >
                              Quick Complete
                            </button>
                            <Link
                              href={`/admin/products/${prod.id}`}
                              className="px-2.5 py-1.5 bg-purewhite hover:bg-ivory-100 border border-softborder text-charcoal rounded-sm text-[11px] font-medium inline-block"
                            >
                              Full Edit
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <AffiliateNotice />
        </div>
      )}

      {/* ===================================================================
          TAB 4: IMPORT HISTORY
      =================================================================== */}
      {activeTab === 'history' && (
        <div className="bg-purewhite rounded-sm border border-softborder shadow-subtle overflow-hidden">
          <div className="p-5 border-b border-softborder flex items-center justify-between">
            <div>
              <h2 className="font-editorial text-xl font-medium text-charcoal">
                Import Job History
              </h2>
              <p className="text-xs text-warmgrey mt-0.5">
                Audit past CSV, XLSX, and Amazon Link batches and download CSV error reports.
              </p>
            </div>
            <button
              type="button"
              onClick={refreshCatalogueAndHistory}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-ivory-100 hover:bg-ivory-200 border border-softborder rounded-sm text-xs font-semibold text-charcoal"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>

          {jobs.length === 0 ? (
            <div className="p-12 text-center text-xs text-warmgrey">
              No bulk import jobs recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-ivory-50 border-b border-softborder text-warmgrey uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Method</th>
                    <th className="py-3 px-4">Source / Filename</th>
                    <th className="py-3 px-4 text-center">Processed</th>
                    <th className="py-3 px-4 text-center">Success</th>
                    <th className="py-3 px-4 text-center">Duplicates</th>
                    <th className="py-3 px-4 text-center">Failed</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Details & Report</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-softborder/60">
                  {jobs.map((job) => (
                    <tr key={job.id} className="hover:bg-ivory-50/40">
                      <td className="py-3 px-4 text-charcoal/80 whitespace-nowrap">
                        {new Date(job.created_at).toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 px-4 uppercase font-mono text-[11px] font-semibold">
                        {job.import_method}
                      </td>
                      <td className="py-3 px-4 text-charcoal max-w-xs truncate">
                        {job.original_filename || 'Pasted Amazon Links'}
                      </td>
                      <td className="py-3 px-4 text-center font-semibold">{job.total_rows}</td>
                      <td className="py-3 px-4 text-center font-semibold text-sage-700">
                        {job.successful_rows}
                      </td>
                      <td className="py-3 px-4 text-center text-charcoal/80">
                        {job.duplicate_rows}
                      </td>
                      <td className="py-3 px-4 text-center font-semibold text-terracotta">
                        {job.failed_rows}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            job.status === 'completed'
                              ? 'bg-sage-100 text-sage-800'
                              : job.status === 'partial'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-terracotta-100 text-terracotta'
                          }`}
                        >
                          {job.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => setSelectedJobModal(job)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-ivory-100 hover:bg-ivory-200 border border-softborder rounded-sm text-[11px] font-semibold text-charcoal"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Details</span>
                        </button>
                        {(job.failed_rows > 0 || (job.errors && job.errors.length > 0)) && (
                          <a
                            href={`/api/bulk-import/history?jobId=${job.id}&format=csv`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-terracotta-50 hover:bg-terracotta-100 border border-terracotta-200 rounded-sm text-[11px] font-semibold text-terracotta"
                          >
                            <Download className="w-3 h-3" />
                            <span>Errors CSV</span>
                          </a>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================
          QUICK EDIT DRAFT MODAL
      =================================================================== */}
      {editingDraft && (
        <div className="fixed inset-0 z-50 bg-charcoal/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveDraftEdit}
            className="bg-purewhite rounded-sm border border-softborder shadow-elevated max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-softborder">
              <h3 className="font-editorial text-xl font-medium text-charcoal">
                Complete Draft Details
              </h3>
              <button
                type="button"
                onClick={() => setEditingDraft(null)}
                className="text-warmgrey hover:text-charcoal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold uppercase tracking-wider mb-1">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  value={editingDraft.name}
                  onChange={(e) => setEditingDraft({ ...editingDraft, name: e.target.value })}
                  className="w-full bg-ivory-50 border border-softborder p-2.5 rounded-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold uppercase tracking-wider mb-1">
                    Category *
                  </label>
                  <select
                    value={editingDraft.category_id}
                    onChange={(e) =>
                      setEditingDraft({ ...editingDraft, category_id: e.target.value })
                    }
                    className="w-full bg-ivory-50 border border-softborder p-2.5 rounded-sm"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold uppercase tracking-wider mb-1">
                    Verified Price (INR ₹)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={editingDraft.price_amount ?? ''}
                    onChange={(e) =>
                      setEditingDraft({
                        ...editingDraft,
                        price_amount: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                    placeholder="Leave empty if unverified"
                    className="w-full bg-ivory-50 border border-softborder p-2.5 rounded-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold uppercase tracking-wider mb-1">
                    ASIN
                  </label>
                  <input
                    type="text"
                    value={editingDraft.asin || ''}
                    onChange={(e) =>
                      setEditingDraft({
                        ...editingDraft,
                        asin: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-full bg-ivory-50 border border-softborder p-2.5 rounded-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold uppercase tracking-wider mb-1">
                    Upload Exact Photo
                  </label>
                  <label className="w-full flex items-center justify-center gap-1.5 bg-ivory-100 hover:bg-ivory-200 border border-softborder p-2.5 rounded-sm cursor-pointer font-semibold">
                    <Upload className="w-3.5 h-3.5 text-terracotta" />
                    <span>{uploadingImages ? 'Uploading...' : 'Choose Image File'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleUploadEditingDraftImage(f);
                      }}
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="block font-semibold uppercase tracking-wider mb-1">
                  Image URL
                </label>
                <input
                  type="text"
                  value={editingDraft.image_url}
                  onChange={(e) =>
                    setEditingDraft({ ...editingDraft, image_url: e.target.value })
                  }
                  placeholder="https://... or /uploads/..."
                  className="w-full bg-ivory-50 border border-softborder p-2.5 rounded-sm font-mono text-[11px]"
                />
              </div>

              <div>
                <label className="block font-semibold uppercase tracking-wider mb-1">
                  Amazon Affiliate URL *
                </label>
                <input
                  type="url"
                  required
                  value={editingDraft.amazon_affiliate_url}
                  onChange={(e) =>
                    setEditingDraft({
                      ...editingDraft,
                      amazon_affiliate_url: e.target.value,
                    })
                  }
                  className="w-full bg-ivory-50 border border-softborder p-2.5 rounded-sm font-mono text-[11px]"
                />
              </div>

              <div>
                <label className="block font-semibold uppercase tracking-wider mb-1">
                  Description
                </label>
                <textarea
                  rows={3}
                  value={editingDraft.description}
                  onChange={(e) =>
                    setEditingDraft({ ...editingDraft, description: e.target.value })
                  }
                  className="w-full bg-ivory-50 border border-softborder p-2.5 rounded-sm"
                />
              </div>

              {!editingDraft.image_url && (
                <label className="flex items-start gap-2 p-2.5 bg-amber-50 border border-amber-200 rounded-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingDraft.allow_publish_without_image)}
                    onChange={(e) =>
                      setEditingDraft({
                        ...editingDraft,
                        allow_publish_without_image: e.target.checked,
                      })
                    }
                    className="mt-0.5"
                  />
                  <span className="text-[11px] text-amber-900">
                    Explicitly allow publishing this product without a product photo (placeholder will be shown).
                  </span>
                </label>
              )}
            </div>

            <div className="pt-3 border-t border-softborder flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingDraft(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={savingDraftEdit}>
                {savingDraftEdit ? 'Saving...' : 'Save Draft Updates'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================
          IMPORT JOB DETAILS MODAL
      =================================================================== */}
      {selectedJobModal && (
        <div className="fixed inset-0 z-50 bg-charcoal/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-purewhite rounded-sm border border-softborder shadow-elevated max-w-2xl w-full p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-softborder">
              <div>
                <h3 className="font-editorial text-xl font-medium text-charcoal">
                  Import Job Details
                </h3>
                <p className="text-[11px] text-warmgrey font-mono">{selectedJobModal.id}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedJobModal(null)}
                className="text-warmgrey hover:text-charcoal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-2.5 bg-ivory-50 rounded-sm border border-softborder">
                <span className="text-[10px] text-warmgrey uppercase block">Method</span>
                <strong className="uppercase">{selectedJobModal.import_method}</strong>
              </div>
              <div className="p-2.5 bg-sage-50 rounded-sm border border-sage-200">
                <span className="text-[10px] text-sage-800 uppercase block">Success</span>
                <strong className="text-sage-800">{selectedJobModal.successful_rows}</strong>
              </div>
              <div className="p-2.5 bg-ivory-50 rounded-sm border border-softborder">
                <span className="text-[10px] text-warmgrey uppercase block">Duplicates</span>
                <strong>{selectedJobModal.duplicate_rows}</strong>
              </div>
              <div className="p-2.5 bg-terracotta-50 rounded-sm border border-terracotta-200">
                <span className="text-[10px] text-terracotta uppercase block">Failed</span>
                <strong className="text-terracotta">{selectedJobModal.failed_rows}</strong>
              </div>
            </div>

            {selectedJobModal.errors && selectedJobModal.errors.length > 0 ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-charcoal">
                    Logged Row Errors ({selectedJobModal.errors.length})
                  </h4>
                  <a
                    href={`/api/bulk-import/history?jobId=${selectedJobModal.id}&format=csv`}
                    className="text-xs text-terracotta font-semibold hover:underline inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download CSV Report</span>
                  </a>
                </div>
                <div className="border border-softborder rounded-sm divide-y divide-softborder/60 max-h-60 overflow-y-auto text-xs">
                  {selectedJobModal.errors.map((e) => (
                    <div key={e.id} className="p-2.5">
                      <p className="font-semibold text-terracotta">
                        Row #{e.row_number}: {e.error_message}
                      </p>
                      <p className="text-[11px] text-warmgrey font-mono truncate mt-0.5">
                        {e.source_value}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-sage-800 bg-sage-50 border border-sage-200 p-3 rounded-sm">
                Zero row errors logged for this import job.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
