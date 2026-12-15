-- AeroSign D1 SQLite Schema (Zero-Cost, Ephemeral Storage)

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  download_token TEXT NOT NULL,
  status TEXT NOT NULL,          -- pending_upload | queued | downloading | patching | signing | uploading | ready | failed
  progress INTEGER NOT NULL DEFAULT 0,
  stage_message TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL,     -- upload | url
  source_url TEXT,
  upload_parts INTEGER NOT NULL DEFAULT 0,
  gh_release_id INTEGER,
  gh_release_tag TEXT,
  signed_asset_id INTEGER,
  icon_asset_id INTEGER,
  app_name TEXT,
  bundle_id TEXT,
  bundle_version TEXT,
  file_size INTEGER,
  error_message TEXT,
  client_ip_hash TEXT NOT NULL,
  duration_sec INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_jobs_ip_created ON jobs (client_ip_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_jobs_expires ON jobs (expires_at);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs (status);

-- Zero-knowledge encrypted credential envelopes (AES-256-GCM + RSA-OAEP-4096)
-- Deleted atomically on first read by GitHub Actions runner!
CREATE TABLE IF NOT EXISTS job_secrets (
  job_id TEXT PRIMARY KEY,
  envelope_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_job_secrets_expires ON job_secrets (expires_at);

-- Monthly GitHub Actions minutes circuit breaker (Free tier = 2000 mins/month)
CREATE TABLE IF NOT EXISTS monthly_usage (
  month TEXT PRIMARY KEY,        -- YYYY-MM
  total_seconds INTEGER NOT NULL DEFAULT 0,
  job_count INTEGER NOT NULL DEFAULT 0
);
