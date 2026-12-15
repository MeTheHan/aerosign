export type JobStatus =
  | 'pending_upload'
  | 'queued'
  | 'downloading'
  | 'patching'
  | 'signing'
  | 'uploading'
  | 'ready'
  | 'failed';

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;

  // Vars (wrangler.toml)
  GITHUB_OWNER: string;
  GITHUB_REPO: string;
  GITHUB_WORKFLOW_FILE: string;
  SIGNING_PUBLIC_KEY: string;
  TURNSTILE_SITE_KEY: string;
  MAX_IPA_SIZE_MB: string;
  MAX_JOBS_PER_IP_HOUR: string;
  MAX_CONCURRENT_JOBS_PER_IP: string;
  MAX_GLOBAL_CONCURRENT_JOBS?: string;
  MAX_GLOBAL_DAILY_JOBS?: string;
  MONTHLY_MINUTES_LIMIT: string;
  JOB_TTL_MINUTES: string;

  // Secrets (wrangler secret put ...)
  GITHUB_TOKEN: string;
  CALLBACK_WEBHOOK_SECRET: string;
  TURNSTILE_SECRET_KEY?: string;
}

export interface JobRow {
  id: string;
  download_token: string;
  status: JobStatus;
  progress: number;
  stage_message: string;
  source_type: 'upload' | 'url';
  source_url: string | null;
  upload_parts: number;
  gh_release_id: number | null;
  gh_release_tag: string | null;
  signed_asset_id: number | null;
  icon_asset_id: number | null;
  app_name: string | null;
  bundle_id: string | null;
  bundle_version: string | null;
  file_size: number | null;
  error_message: string | null;
  client_ip_hash: string;
  duration_sec: number | null;
  created_at: number;
  updated_at: number;
  expires_at: number;
}
