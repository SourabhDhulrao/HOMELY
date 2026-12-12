-- HOMELY Supabase PostgreSQL Database Schema
-- Run this in your Supabase SQL Editor to set up tables, columns, seed categories, and security policies

-- 1. Categories Table
CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  description TEXT,
  image_url TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Seed default categories so product foreign keys always succeed
INSERT INTO categories (id, name, slug, description, image_url, is_active) VALUES
  ('cat-1', 'Home Decor', 'home-decor', 'Earthy ceramics, warm lighting, and textured textiles that create quiet luxury and everyday serenity.', 'https://images.unsplash.com/photo-1583847268964-b28dc8f51f92?q=80&w=1200&auto=format&fit=crop', TRUE),
  ('cat-2', 'Kitchen Essentials', 'kitchen-essentials', 'Functional culinary tools, aesthetic glassware, and wooden accents crafted for joyful meal prep.', 'https://images.unsplash.com/photo-1556911220-e15b29be8c8f?q=80&w=1200&auto=format&fit=crop', TRUE),
  ('cat-3', 'Home Organization', 'home-organization', 'Clutter-calming modular bins, drawer inserts, and pantry jars designed to bring peace to daily routines.', 'https://images.unsplash.com/photo-1584622650111-993a426fbf0a?q=80&w=1200&auto=format&fit=crop', TRUE),
  ('cat-4', 'Small Space Solutions', 'small-space-solutions', 'Ingenious multi-use furniture and vertical organizers tailored for compact Indian urban apartments.', 'https://images.unsplash.com/photo-1513694203232-719a280e022f?q=80&w=1200&auto=format&fit=crop', TRUE),
  ('cat-5', 'Wall Decor', 'wall-decor', 'Textured canvas hangings, minimalist mirrors, and arch shelving that elevate plain walls.', 'https://images.unsplash.com/photo-1513519245088-0e12902e5a38?q=80&w=1200&auto=format&fit=crop', TRUE),
  ('cat-6', 'Lamps & Lighting', 'lamps-lighting', 'Warm ambient table lamps, pleated paper shades, and brass sconces that transform room moods.', 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?q=80&w=1200&auto=format&fit=crop', TRUE),
  ('cat-7', 'Wardrobe Organization', 'wardrobe-organization', 'Velvet non-slip hangers, saree storage covers, and honeycomb drawer dividers.', 'https://images.unsplash.com/photo-1558997519-83ea9252def8?q=80&w=1200&auto=format&fit=crop', TRUE),
  ('cat-8', 'Desk & Study', 'desk-organization', 'Felt desk pads, cable management trays, and wooden pen stands for focused work from home.', 'https://images.unsplash.com/photo-1497215728101-856f4ea42174?q=80&w=1200&auto=format&fit=crop', TRUE)
ON CONFLICT (id) DO NOTHING;

-- 2. Bulk Import History Tables
CREATE TABLE IF NOT EXISTS product_import_jobs (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  admin_user_id TEXT NOT NULL DEFAULT 'admin',
  import_method TEXT NOT NULL CHECK (import_method IN ('csv', 'xlsx', 'amazon_links')),
  original_filename TEXT,
  submission_hash TEXT,
  total_rows INTEGER NOT NULL DEFAULT 0,
  successful_rows INTEGER NOT NULL DEFAULT 0,
  failed_rows INTEGER NOT NULL DEFAULT 0,
  duplicate_rows INTEGER NOT NULL DEFAULT 0,
  review_rows INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'completed', 'partial', 'failed', 'cancelled')),
  summary JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

ALTER TABLE product_import_jobs ADD COLUMN IF NOT EXISTS submission_hash TEXT;
ALTER TABLE product_import_jobs ADD COLUMN IF NOT EXISTS review_rows INTEGER NOT NULL DEFAULT 0;
ALTER TABLE product_import_jobs ADD COLUMN IF NOT EXISTS summary JSONB DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS product_import_errors (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  import_job_id TEXT NOT NULL REFERENCES product_import_jobs(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL,
  source_value TEXT,
  error_message TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Products Table (reused single catalog table + automation/image provenance columns)
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  name TEXT NOT NULL DEFAULT '',
  slug TEXT UNIQUE NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  asin TEXT DEFAULT '',
  amazon_affiliate_url TEXT NOT NULL,
  image_url TEXT NOT NULL DEFAULT '',
  images JSONB DEFAULT '[]'::jsonb,
  image_alt TEXT NOT NULL DEFAULT '',
  image_source TEXT DEFAULT 'manual',
  image_license_info TEXT DEFAULT '',
  image_retrieval_status TEXT DEFAULT 'missing',
  allow_publish_without_image BOOLEAN DEFAULT FALSE,
  ai_description_generated BOOLEAN DEFAULT FALSE,
  editorial_note TEXT NOT NULL DEFAULT '',
  best_for TEXT NOT NULL DEFAULT '',
  editorial_label TEXT,
  specs JSONB DEFAULT '{}'::jsonb,
  featured BOOLEAN DEFAULT FALSE,
  is_published BOOLEAN DEFAULT TRUE,
  needs_review BOOLEAN DEFAULT FALSE,
  review_notes TEXT DEFAULT '',
  import_job_id TEXT REFERENCES product_import_jobs(id) ON DELETE SET NULL,
  source_type TEXT DEFAULT 'manual' CHECK (source_type IN ('manual', 'amazon_creators_api', 'csv_import', 'amazon_link_import')),
  price_amount NUMERIC(10, 2), -- Nullable when verified price is unavailable
  currency TEXT DEFAULT 'INR',
  price_last_updated TIMESTAMPTZ,
  amazon_data_last_updated TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Upgrade existing products table safely if created with older schema
ALTER TABLE products ADD COLUMN IF NOT EXISTS images JSONB DEFAULT '[]'::jsonb;
ALTER TABLE products ADD COLUMN IF NOT EXISTS editorial_label TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS specs JSONB DEFAULT '{}'::jsonb;
ALTER TABLE products ADD COLUMN IF NOT EXISTS needs_review BOOLEAN DEFAULT FALSE;
ALTER TABLE products ADD COLUMN IF NOT EXISTS review_notes TEXT DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS import_job_id TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS image_source TEXT DEFAULT 'manual';
ALTER TABLE products ADD COLUMN IF NOT EXISTS image_license_info TEXT DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS image_retrieval_status TEXT DEFAULT 'missing';
ALTER TABLE products ADD COLUMN IF NOT EXISTS allow_publish_without_image BOOLEAN DEFAULT FALSE;
ALTER TABLE products ADD COLUMN IF NOT EXISTS ai_description_generated BOOLEAN DEFAULT FALSE;
ALTER TABLE products ADD COLUMN IF NOT EXISTS pinterest_pin_url TEXT DEFAULT '';

ALTER TABLE products DROP CONSTRAINT IF EXISTS products_source_type_check;
ALTER TABLE products ADD CONSTRAINT products_source_type_check
  CHECK (source_type IN ('manual', 'amazon_creators_api', 'csv_import', 'amazon_link_import'));

-- 4. Automation Settings Table (singleton default row)
CREATE TABLE IF NOT EXISTS automation_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  auto_product_import_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  auto_pinterest_publish_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  publishing_schedule TEXT NOT NULL DEFAULT 'spaced_throughout_day',
  max_pins_per_day INTEGER NOT NULL DEFAULT 3 CHECK (max_pins_per_day >= 1 AND max_pins_per_day <= 3),
  require_manual_approval BOOLEAN NOT NULL DEFAULT TRUE,
  automation_paused BOOLEAN NOT NULL DEFAULT FALSE,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  default_pinterest_board_id TEXT,
  n8n_webhook_url TEXT,
  n8n_last_heartbeat_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO automation_settings (
  id,
  auto_product_import_enabled,
  auto_pinterest_publish_enabled,
  publishing_schedule,
  max_pins_per_day,
  require_manual_approval,
  automation_paused,
  timezone
) VALUES (
  'default',
  TRUE,
  FALSE,
  'spaced_throughout_day',
  3,
  TRUE,
  FALSE,
  'Asia/Kolkata'
) ON CONFLICT (id) DO NOTHING;

-- 5. Pinterest OAuth Connections & Boards
CREATE TABLE IF NOT EXISTS pinterest_connections (
  id TEXT PRIMARY KEY DEFAULT 'default',
  pinterest_user_id TEXT,
  username TEXT,
  account_type TEXT,
  access_token_encrypted TEXT NOT NULL,
  refresh_token_encrypted TEXT,
  token_expires_at TIMESTAMPTZ,
  refresh_token_expires_at TIMESTAMPTZ,
  scopes TEXT,
  status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'expired', 'disconnected', 'error')),
  connected_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pinterest_boards (
  id TEXT PRIMARY KEY,
  connection_id TEXT REFERENCES pinterest_connections(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  privacy TEXT DEFAULT 'PUBLIC',
  pin_count INTEGER DEFAULT 0,
  is_selected BOOLEAN DEFAULT FALSE,
  synced_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. Pinterest Pin Jobs (Approval Queue, Scheduling & Publishing Tracking)
CREATE TABLE IF NOT EXISTS pinterest_pin_jobs (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  board_id TEXT,
  pin_title TEXT NOT NULL,
  pin_description TEXT NOT NULL,
  image_url TEXT NOT NULL,
  destination_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('pending_approval', 'approved', 'scheduled', 'publishing', 'published', 'rejected', 'failed')),
  scheduled_for TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  pinterest_pin_id TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  last_error TEXT,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  dedupe_key TEXT UNIQUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. Automation Logs Table
CREATE TABLE IF NOT EXISTS automation_logs (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  event_type TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'system',
  status TEXT NOT NULL CHECK (status IN ('success', 'warning', 'error', 'info')),
  message TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  details JSONB DEFAULT '{}'::jsonb,
  retry_count INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 8. Articles (Journal/Blog) Table
CREATE TABLE IF NOT EXISTS articles (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  title TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  excerpt TEXT NOT NULL,
  content TEXT NOT NULL,
  cover_image TEXT NOT NULL,
  author TEXT DEFAULT 'HOMELY Editorial Team',
  published BOOLEAN DEFAULT TRUE,
  published_at TIMESTAMPTZ DEFAULT NOW(),
  read_time TEXT,
  tags JSONB DEFAULT '[]'::jsonb,
  featured_product_ids JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE articles ADD COLUMN IF NOT EXISTS read_time TEXT;
ALTER TABLE articles ADD COLUMN IF NOT EXISTS tags JSONB DEFAULT '[]'::jsonb;
ALTER TABLE articles ADD COLUMN IF NOT EXISTS featured_product_ids JSONB DEFAULT '[]'::jsonb;

-- 9. Newsletter Subscribers Table
CREATE TABLE IF NOT EXISTS newsletters (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  email TEXT UNIQUE NOT NULL,
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'unsubscribed')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 10. Indexes for fast filtering, duplicate detection, Pin scheduling & logs
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_published ON products(is_published);
CREATE INDEX IF NOT EXISTS idx_products_featured ON products(featured);
CREATE INDEX IF NOT EXISTS idx_products_price ON products(price_amount);
CREATE INDEX IF NOT EXISTS idx_products_asin ON products(asin);
CREATE INDEX IF NOT EXISTS idx_products_needs_review ON products(needs_review);
CREATE INDEX IF NOT EXISTS idx_products_import_job ON products(import_job_id);
CREATE INDEX IF NOT EXISTS idx_articles_published ON articles(published);
CREATE INDEX IF NOT EXISTS idx_import_jobs_created ON product_import_jobs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_import_jobs_hash ON product_import_jobs(submission_hash);
CREATE INDEX IF NOT EXISTS idx_import_errors_job ON product_import_errors(import_job_id);
CREATE INDEX IF NOT EXISTS idx_pinterest_jobs_status ON pinterest_pin_jobs(status);
CREATE INDEX IF NOT EXISTS idx_pinterest_jobs_scheduled ON pinterest_pin_jobs(scheduled_for);
CREATE INDEX IF NOT EXISTS idx_pinterest_jobs_published_at ON pinterest_pin_jobs(published_at);
CREATE INDEX IF NOT EXISTS idx_automation_logs_created ON automation_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_automation_logs_status ON automation_logs(status);

-- 11. Row Level Security (RLS)
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE newsletters ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_import_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_import_errors ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE pinterest_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE pinterest_boards ENABLE ROW LEVEL SECURITY;
ALTER TABLE pinterest_pin_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_logs ENABLE ROW LEVEL SECURITY;

-- Public read policies (storefront items only)
DROP POLICY IF EXISTS "Allow public read published products" ON products;
CREATE POLICY "Allow public read published products" ON products
  FOR SELECT USING (is_published = true);

DROP POLICY IF EXISTS "Allow public read categories" ON categories;
CREATE POLICY "Allow public read categories" ON categories
  FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS "Allow public read published articles" ON articles;
CREATE POLICY "Allow public read published articles" ON articles
  FOR SELECT USING (published = true);

-- Service role policies allow full admin/server CRUD operations only
DROP POLICY IF EXISTS "Allow service_role full access to products" ON products;
CREATE POLICY "Allow service_role full access to products" ON products
  FOR ALL USING (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow service_role full access to categories" ON categories;
CREATE POLICY "Allow service_role full access to categories" ON categories
  FOR ALL USING (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow service_role full access to articles" ON articles;
CREATE POLICY "Allow service_role full access to articles" ON articles
  FOR ALL USING (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow service_role full access to import jobs" ON product_import_jobs;
CREATE POLICY "Allow service_role full access to import jobs" ON product_import_jobs
  FOR ALL USING (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow service_role full access to import errors" ON product_import_errors;
CREATE POLICY "Allow service_role full access to import errors" ON product_import_errors
  FOR ALL USING (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow service_role full access to automation settings" ON automation_settings;
CREATE POLICY "Allow service_role full access to automation settings" ON automation_settings
  FOR ALL USING (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow service_role full access to pinterest connections" ON pinterest_connections;
CREATE POLICY "Allow service_role full access to pinterest connections" ON pinterest_connections
  FOR ALL USING (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow service_role full access to pinterest boards" ON pinterest_boards;
CREATE POLICY "Allow service_role full access to pinterest boards" ON pinterest_boards
  FOR ALL USING (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow service_role full access to pinterest pin jobs" ON pinterest_pin_jobs;
CREATE POLICY "Allow service_role full access to pinterest pin jobs" ON pinterest_pin_jobs
  FOR ALL USING (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow service_role full access to automation logs" ON automation_logs;
CREATE POLICY "Allow service_role full access to automation logs" ON automation_logs
  FOR ALL USING (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow public to insert newsletter" ON newsletters;
CREATE POLICY "Allow public to insert newsletter" ON newsletters
  FOR INSERT WITH CHECK (true);

-- 12. Explicit Role Grants (required in newer Supabase projects for API roles)
GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO postgres, service_role;
GRANT SELECT ON categories, products, articles TO anon, authenticated;
GRANT INSERT ON newsletters TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO postgres, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres, service_role;
