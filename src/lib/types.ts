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
  image_source?: string; // 'manual' | 'amazon_creators_api' | 'csv_import' | 'uploaded' | 'none'
  image_license_info?: string;
  image_retrieval_status?: 'verified' | 'missing' | 'pending_review' | 'disallowed';
  allow_publish_without_image?: boolean;
  ai_description_generated?: boolean;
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
  pinterest_pin_url?: string; // Live published Pinterest Pin URL (https://www.pinterest.com/pin/...)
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

/* =========================================================================
   AUTOMATION CENTER, PINTEREST & N8N TYPES
========================================================================= */

export type PublishingScheduleMode = 'spaced_throughout_day';

export interface AutomationSettings {
  id: string;
  auto_product_import_enabled: boolean;
  auto_pinterest_publish_enabled: boolean;
  publishing_schedule: PublishingScheduleMode;
  max_pins_per_day: number; // Strictly capped at 3
  require_manual_approval: boolean;
  automation_paused: boolean;
  timezone: string; // 'Asia/Kolkata'
  default_pinterest_board_id: string | null;
  n8n_webhook_url: string | null;
  n8n_last_heartbeat_at: string | null;
  updated_at: string;
}

export interface PinterestConnection {
  id: string;
  pinterest_user_id: string | null;
  username: string | null;
  account_type: string | null;
  access_token_encrypted: string;
  refresh_token_encrypted: string | null;
  token_expires_at: string | null;
  refresh_token_expires_at: string | null;
  scopes: string | null;
  status: 'connected' | 'expired' | 'disconnected' | 'error';
  connected_at: string;
  updated_at: string;
}

export interface PublicPinterestConnectionStatus {
  configured: boolean;
  connected: boolean;
  status: 'not_configured' | 'connected' | 'expired' | 'disconnected' | 'error';
  pinterest_user_id: string | null;
  username: string | null;
  account_type: string | null;
  token_expires_at: string | null;
  scopes: string | null;
  connected_at: string | null;
}

export interface PinterestBoard {
  id: string;
  connection_id: string;
  name: string;
  description: string;
  privacy: string;
  pin_count: number;
  is_selected: boolean;
  synced_at: string;
}

export type PinterestPinJobStatus =
  | 'pending_approval'
  | 'approved'
  | 'scheduled'
  | 'publishing'
  | 'published'
  | 'rejected'
  | 'failed';

export interface PinterestPinJob {
  id: string;
  product_id: string;
  product_name?: string;
  product_slug?: string;
  board_id: string | null;
  board_name?: string | null;
  pin_title: string;
  pin_description: string;
  image_url: string;
  destination_url: string;
  status: PinterestPinJobStatus;
  scheduled_for: string | null;
  published_at: string | null;
  pinterest_pin_id: string | null;
  retry_count: number;
  max_retries: number;
  last_error: string | null;
  approved_by: string | null;
  approved_at: string | null;
  dedupe_key: string;
  created_at: string;
  updated_at: string;
}

export interface AutomationLog {
  id: string;
  event_type: string;
  source: string;
  status: 'success' | 'warning' | 'error' | 'info';
  message: string;
  entity_type?: string | null;
  entity_id?: string | null;
  details?: Record<string, any>;
  retry_count?: number;
  created_at: string;
}

