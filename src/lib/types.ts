export type Category = {
  id: string;
  name: string;
  slug: string;
  description: string;
  image_url: string;
  is_active: boolean;
  item_count?: number;
};

export type ProductSourceType =
  | 'manual'
  | 'amazon_creators_api'
  | 'csv_import'
  | 'amazon_link_import';

export type Product = {
  id: string;
  name: string;
  slug: string;
  description: string;
  category_id: string;
  category_name?: string;
  category_slug?: string;
  asin?: string;
  amazon_affiliate_url: string;
  image_url: string;
  images?: string[]; // Multiple product photos
  image_alt: string;
  editorial_note: string;
  best_for: string;
  featured: boolean;
  is_published: boolean;
  needs_review?: boolean;
  review_notes?: string;
  import_job_id?: string | null;
  source_type: ProductSourceType;
  price_amount: number | null; // Verified current price only, null if unverified
  currency: string;
  price_last_updated?: string | null;
  amazon_data_last_updated?: string | null;
  created_at: string;
  updated_at: string;
  editorial_label?: string; // e.g. "Editor's Pick", "Space Saver", "Under ₹499"
  specs?: Record<string, string>;
};

export type Article = {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string; // Markdown or HTML rich content
  cover_image: string;
  author: string;
  published: boolean;
  published_at: string;
  created_at: string;
  updated_at: string;
  read_time?: string;
  tags?: string[];
  featured_product_ids?: string[];
};

export type FilterOptions = {
  category?: string;
  priceRange?: 'under-299' | 'under-499' | 'under-999' | 'under-1499' | 'all';
  sortBy?: 'featured' | 'newest' | 'price-asc' | 'price-desc';
  searchQuery?: string;
  onlyFeatured?: boolean;
};

export type AmazonCreatorsApiCredentials = {
  clientId: string;
  clientSecret: string;
  version: string;
  partnerTag: string;
  marketplace: string;
};

export type AmazonSearchResultItem = {
  asin: string;
  title: string;
  imageUrl: string;
  detailPageUrl: string;
  affiliateUrl: string;
  price?: {
    amount: number;
    currency: string;
    displayAmount: string;
  } | null;
  features?: string[];
  browseNode?: string;
};

/* =========================================================================
   BULK PRODUCT IMPORT TYPES
========================================================================= */

export type ImportMethod = 'csv' | 'xlsx' | 'amazon_links';

export type DuplicateResolution = 'create' | 'skip' | 'update' | 'create_separate';

export type ImportRowStatus = 'valid' | 'needs_review' | 'duplicate' | 'invalid';

export type AffiliateValidationStatus =
  | 'valid'
  | 'missing_tag'
  | 'different_tag'
  | 'invalid_url'
  | 'unresolved_shortlink'
  | 'missing_url';

export interface DuplicateMatchInfo {
  id: string;
  name: string;
  slug: string;
  asin?: string;
  is_published: boolean;
  amazon_affiliate_url: string;
  image_url: string;
}

export interface BulkImportPreviewRow {
  rowNumber: number;
  sourceValue: string;
  product_name: string;
  description: string;
  rawCategory: string;
  category_id: string;
  category_name: string;
  category_confidence: 'exact' | 'mapped' | 'unmatched';
  image_url: string;
  image_alt: string;
  amazon_product_url: string;
  amazon_affiliate_url: string;
  asin: string;
  urlAsin: string;
  price_amount: number | null;
  rawPrice: string;
  editorial_note: string;
  best_for: string;
  featured: boolean;
  requested_publish: boolean;
  affiliateStatus: AffiliateValidationStatus;
  affiliateMessage: string;
  imageStatus: 'valid' | 'missing' | 'invalid_url';
  duplicateStatus: 'none' | 'existing_product' | 'in_file_duplicate' | 'existing_and_in_file';
  duplicateMatch?: DuplicateMatchInfo;
  duplicateRowNumbers?: number[];
  resolution: DuplicateResolution;
  selected: boolean;
  importStatus: ImportRowStatus;
  errors: string[];
  warnings: string[];
  reviewReasons: string[];
  redirectResolved?: boolean;
  resolvedUrl?: string;
}

export interface BulkImportSummary {
  totalRows: number;
  validRows: number;
  reviewRows: number;
  duplicateRows: number;
  invalidRows: number;
  missingImages: number;
  missingAffiliateUrls: number;
}

export interface ProductImportError {
  id: string;
  import_job_id: string;
  row_number: number;
  source_value: string;
  error_message: string;
  created_at: string;
}

export interface ProductImportJob {
  id: string;
  admin_user_id: string;
  import_method: ImportMethod;
  original_filename: string | null;
  submission_hash?: string | null;
  total_rows: number;
  successful_rows: number;
  failed_rows: number;
  duplicate_rows: number;
  review_rows: number;
  status: 'processing' | 'completed' | 'partial' | 'failed' | 'cancelled';
  summary?: Record<string, any>;
  created_at: string;
  completed_at: string | null;
  errors?: ProductImportError[];
}

export interface AmazonProductProvider {
  readonly providerName: string;
  isConfigured(): boolean;
  lookupByAsin(asin: string): Promise<Partial<Product> | null>;
}
