import { Hono } from 'hono';
import type { Env, JobRow, JobStatus } from '../types';
import {
  assertSafePublicHttpsUrl,
  generateSecureToken,
  hashClientIp,
  verifyHmacSignature,
  verifyTurnstileToken,
} from '../services/security';
import {
  createJobRelease,
  deleteJobRelease,
  streamReleaseAsset,
  triggerSigningWorkflow,
  uploadReleaseAssetStream,
} from '../services/github';
import { buildInstallManifestPlist } from '../services/plist';

const jobsApp = new Hono<{ Bindings: Env }>();

function getClientIp(req: Request): string {
  return (
    req.headers.get('CF-Connecting-IP') ||
    req.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

function currentMonthKey(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/**
 * Public frontend bootstrap configuration (no secrets exposed).
 */
jobsApp.get('/config', async (c) => {
  const env = c.env;
  const month = currentMonthKey();
  const limitMins = Number(env.MONTHLY_MINUTES_LIMIT || '1900');

  let usedSeconds = 0;
  try {
    const row = await env.DB.prepare('SELECT total_seconds FROM monthly_usage WHERE month = ?')
      .bind(month)
      .first<{ total_seconds: number }>();
    usedSeconds = row?.total_seconds ?? 0;
  } catch {
    // Table may not be migrated yet in fresh dev setup
  }

  const usedMins = Math.round(usedSeconds / 60);
  const remainingPct = Math.max(0, Math.min(100, Math.round(((limitMins - usedMins) / limitMins) * 100)));
  const publicKey = (env.SIGNING_PUBLIC_KEY || '').replace(/\\n/g, '\n').trim();

  return c.json({
    configured: Boolean(publicKey && env.GITHUB_OWNER && env.GITHUB_REPO && env.GITHUB_TOKEN),
    signingPublicKey: publicKey,
    turnstileSiteKey: env.TURNSTILE_SITE_KEY || '',
    maxIpaSizeMb: Number(env.MAX_IPA_SIZE_MB || '1536'),
    chunkSizeMb: 40,
    jobTtlMinutes: Number(env.JOB_TTL_MINUTES || '45'),
    quota: {
      usedMinutes: usedMins,
      limitMinutes: limitMins,
      remainingPercent: remainingPct,
      exhausted: usedMins >= limitMins,
    },
  });
});

/**
 * Step 1: Create a signing job, enforce limits, store zero-knowledge encrypted envelope,
 * and allocate an ephemeral GitHub Release for input chunks / signed output.
 */
jobsApp.post('/jobs', async (c) => {
  const env = c.env;
  const clientIp = getClientIp(c.req.raw);

  const body = (await c.req.json().catch(() => null)) as {
    sourceType?: 'upload' | 'url';
    sourceUrl?: string;
    encryptedEnvelope?: string;
    appName?: string;
    bundleId?: string;
    bundleVersion?: string;
    fileSize?: number;
    uploadParts?: number;
    turnstileToken?: string;
  } | null;

  if (!body) {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }

  // 1. Verify Turnstile bot check (if enabled)
  const turnstile = await verifyTurnstileToken(env, body.turnstileToken, clientIp);
  if (!turnstile.ok) {
    return c.json({ error: turnstile.error || 'Bot check failed.' }, 403);
  }

  // 2. Validate source & encrypted credential envelope
  if (body.sourceType !== 'upload' && body.sourceType !== 'url') {
    return c.json({ error: 'sourceType must be "upload" or "url".' }, 400);
  }

  let validatedUrl: string | null = null;
  if (body.sourceType === 'url') {
    if (!body.sourceUrl) {
      return c.json({ error: 'sourceUrl is required when sourceType is "url".' }, 400);
    }
    try {
      validatedUrl = assertSafePublicHttpsUrl(body.sourceUrl).toString();
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Invalid sourceUrl.' }, 400);
    }
  }

  if (!body.encryptedEnvelope || typeof body.encryptedEnvelope !== 'string') {
    return c.json({ error: 'Missing encrypted credential envelope.' }, 400);
  }
  if (body.encryptedEnvelope.length > 512_000) {
    return c.json({ error: 'Encrypted credential envelope is too large.' }, 400);
  }

  const maxBytes = Number(env.MAX_IPA_SIZE_MB || '1536') * 1024 * 1024;
  if (body.fileSize && body.fileSize > maxBytes) {
    return c.json({ error: `IPA exceeds maximum size of ${env.MAX_IPA_SIZE_MB || '1536'} MB.` }, 413);
  }

  // 3. Enforce monthly GitHub Actions circuit breaker
  const month = currentMonthKey();
  const limitMins = Number(env.MONTHLY_MINUTES_LIMIT || '1900');
  const usage = await env.DB.prepare('SELECT total_seconds FROM monthly_usage WHERE month = ?')
    .bind(month)
    .first<{ total_seconds: number }>();
  if ((usage?.total_seconds ?? 0) >= limitMins * 60) {
    return c.json(
      { error: 'Monthly free signing quota reached. Quota resets automatically on the 1st of next month.' },
      429
    );
  }

  // 4. Enforce per-IP hourly rate limit & concurrency limit
  const now = Date.now();
  const oneHourAgo = now - 3600_000;
  const ipHash = await hashClientIp(clientIp, env.CALLBACK_WEBHOOK_SECRET || 'aerosign-salt');
  const maxPerHour = Number(env.MAX_JOBS_PER_IP_HOUR || '6');
  const maxConcurrent = Number(env.MAX_CONCURRENT_JOBS_PER_IP || '2');

  const rateStats = await env.DB.prepare(
    `SELECT
       COUNT(*) as hourly_count,
       SUM(CASE WHEN status IN ('pending_upload','queued','downloading','patching','signing','uploading') THEN 1 ELSE 0 END) as active_count
     FROM jobs
     WHERE client_ip_hash = ? AND created_at > ?`
  )
    .bind(ipHash, oneHourAgo)
    .first<{ hourly_count: number; active_count: number | null }>();

  if ((rateStats?.hourly_count ?? 0) >= maxPerHour) {
    return c.json({ error: `Hourly limit reached (${maxPerHour} signs/hour). Please try again shortly.` }, 429);
  }
  if ((rateStats?.active_count ?? 0) >= maxConcurrent) {
    return c.json({ error: `You already have ${maxConcurrent} active signing jobs in progress.` }, 429);
  }

  // 4b. Global anti-botnet circuit breakers (protects monthly 2,000-min GitHub Actions quota!)
  const maxGlobalConcurrent = Number(env.MAX_GLOBAL_CONCURRENT_JOBS || '8');
  const maxGlobalDaily = Number(env.MAX_GLOBAL_DAILY_JOBS || '80');
  const oneDayAgo = now - 24 * 3600_000;

  const globalStats = await env.DB.prepare(
    `SELECT
       COUNT(*) as daily_count,
       SUM(CASE WHEN status IN ('pending_upload','queued','downloading','patching','signing','uploading') THEN 1 ELSE 0 END) as active_count
     FROM jobs
     WHERE created_at > ?`
  )
    .bind(oneDayAgo)
    .first<{ daily_count: number; active_count: number | null }>();

  if ((globalStats?.active_count ?? 0) >= maxGlobalConcurrent) {
    return c.json(
      { error: 'Signing queue is currently busy. Please wait 1 minute and try again.' },
      429
    );
  }
  if ((globalStats?.daily_count ?? 0) >= maxGlobalDaily) {
    return c.json(
      { error: 'Daily free signing capacity reached. Resets automatically in a few hours.' },
      429
    );
  }

  // 5. Create ephemeral GitHub Release for this job
  const jobId = crypto.randomUUID();
  const downloadToken = generateSecureToken(24);
  const ttlMs = Number(env.JOB_TTL_MINUTES || '45') * 60_000;
  const expiresAt = now + ttlMs;
  const secretExpiresAt = now + 20 * 60_000;

  let releaseId: number | null = null;
  let releaseTag: string | null = null;
  try {
    const release = await createJobRelease(env, jobId);
    releaseId = release.id;
    releaseTag = release.tag_name;
  } catch (err) {
    return c.json(
      { error: `Failed to initialize ephemeral job storage: ${err instanceof Error ? err.message : 'GitHub API error'}` },
      502
    );
  }

  const initialStatus: JobStatus = body.sourceType === 'upload' ? 'pending_upload' : 'pending_upload';

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO jobs (
        id, download_token, status, progress, stage_message,
        source_type, source_url, upload_parts,
        gh_release_id, gh_release_tag,
        app_name, bundle_id, bundle_version, file_size,
        client_ip_hash, created_at, updated_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      jobId,
      downloadToken,
      initialStatus,
      5,
      'Preparing upload...',
      body.sourceType,
      validatedUrl,
      Math.max(0, Math.min(40, Math.floor(body.uploadParts || 0))),
      releaseId,
      releaseTag,
      body.appName?.slice(0, 120) || null,
      body.bundleId?.slice(0, 180) || null,
      body.bundleVersion?.slice(0, 40) || null,
      body.fileSize || null,
      ipHash,
      now,
      now,
      expiresAt
    ),
    env.DB.prepare(
      `INSERT INTO job_secrets (job_id, envelope_json, created_at, expires_at) VALUES (?, ?, ?, ?)`
    ).bind(jobId, body.encryptedEnvelope, now, secretExpiresAt),
  ]);

  return c.json({
    jobId,
    token: downloadToken,
    status: initialStatus,
    expiresAt,
  });
});

/**
 * Step 2a: Stream a local IPA chunk (<= 45 MB) directly to the job's ephemeral GitHub Release.
 */
jobsApp.put('/jobs/:id/upload-part/:partIndex', async (c) => {
  const env = c.env;
  const jobId = c.req.param('id');
  const partIndex = Number(c.req.param('partIndex'));
  const token = c.req.header('X-Job-Token');

  if (!Number.isInteger(partIndex) || partIndex < 0 || partIndex >= 40) {
    return c.json({ error: 'Invalid part index.' }, 400);
  }

  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(jobId).first<JobRow>();
  if (!job || !token || job.download_token !== token) {
    return c.json({ error: 'Unauthorized or job not found.' }, 403);
  }
  if (job.status !== 'pending_upload' || !job.gh_release_id) {
    return c.json({ error: 'Job is not accepting uploads.' }, 409);
  }

  const contentLength = Number(c.req.header('Content-Length') || '0');
  if (!contentLength || contentLength > 50 * 1024 * 1024) {
    return c.json({ error: 'Invalid chunk size (max 50 MB per chunk).' }, 413);
  }
  if (!c.req.raw.body) {
    return c.json({ error: 'Empty chunk body.' }, 400);
  }

  const partName = `input.ipa.part${String(partIndex).padStart(3, '0')}`;
  try {
    const asset = await uploadReleaseAssetStream(
      env,
      job.gh_release_id,
      partName,
      c.req.raw.body,
      contentLength
    );
    return c.json({ ok: true, partIndex, assetId: asset.id, size: asset.size });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Chunk upload failed.' }, 502);
  }
});

/**
 * Step 2b: Stream an optional extra file (custom icon PNG or .dylib/.deb tweak) to the job release.
 */
jobsApp.put('/jobs/:id/upload-extra/:kind', async (c) => {
  const env = c.env;
  const jobId = c.req.param('id');
  const kind = c.req.param('kind');
  const token = c.req.header('X-Job-Token');

  const allowedAssets: Record<string, string> = {
    icon: 'extra_icon.png',
    dylib: 'extra_tweak.dylib',
    deb: 'extra_tweak.deb',
  };
  const assetName = allowedAssets[kind];
  if (!assetName) {
    return c.json({ error: 'Unsupported extra asset kind.' }, 400);
  }

  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(jobId).first<JobRow>();
  if (!job || !token || job.download_token !== token) {
    return c.json({ error: 'Unauthorized or job not found.' }, 403);
  }
  if (job.status !== 'pending_upload' || !job.gh_release_id) {
    return c.json({ error: 'Job is not accepting uploads.' }, 409);
  }

  const contentLength = Number(c.req.header('Content-Length') || '0');
  if (!contentLength || contentLength > 45 * 1024 * 1024) {
    return c.json({ error: 'Extra file exceeds 45 MB limit.' }, 413);
  }
  if (!c.req.raw.body) {
    return c.json({ error: 'Empty file body.' }, 400);
  }

  try {
    const asset = await uploadReleaseAssetStream(
      env,
      job.gh_release_id,
      assetName,
      c.req.raw.body,
      contentLength
    );
    return c.json({ ok: true, assetName, assetId: asset.id, size: asset.size });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Extra asset upload failed.' }, 502);
  }
});

/**
 * Step 3: Trigger GitHub Actions workflow after all optional chunks/extras are uploaded.
 */
jobsApp.post('/jobs/:id/start', async (c) => {
  const env = c.env;
  const jobId = c.req.param('id');
  const token = c.req.header('X-Job-Token');

  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(jobId).first<JobRow>();
  if (!job || !token || job.download_token !== token) {
    return c.json({ error: 'Unauthorized or job not found.' }, 403);
  }
  if (job.status !== 'pending_upload') {
    return c.json({ error: `Job already started (status: ${job.status}).` }, 409);
  }

  const origin = new URL(c.req.url).origin;

  try {
    await triggerSigningWorkflow(env, jobId, origin);
  } catch (err) {
    await env.DB.prepare(
      `UPDATE jobs SET status = 'failed', error_message = ?, updated_at = ? WHERE id = ?`
    )
      .bind(err instanceof Error ? err.message : 'Failed to dispatch workflow.', Date.now(), jobId)
      .run();
    return c.json({ error: 'Failed to start signing worker.' }, 502);
  }

  await env.DB.prepare(
    `UPDATE jobs SET status = 'queued', progress = 10, stage_message = 'Queued on signing runner...', updated_at = ? WHERE id = ?`
  )
    .bind(Date.now(), jobId)
    .run();

  return c.json({ ok: true, jobId, status: 'queued' });
});

/**
 * Poll job status & get iOS itms-services:// install URL when ready.
 */
jobsApp.get('/jobs/:id', async (c) => {
  const env = c.env;
  const jobId = c.req.param('id');
  const token = c.req.header('X-Job-Token') || c.req.query('token');

  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(jobId).first<JobRow>();
  if (!job || !token || job.download_token !== token) {
    return c.json({ error: 'Job not found.' }, 404);
  }

  const origin = new URL(c.req.url).origin;
  const isExpired = Date.now() > job.expires_at;

  const manifestUrl = `${origin}/api/manifest/${job.id}/${job.download_token}.plist`;
  const itmsUrl = `itms-services://?action=download-manifest&url=${encodeURIComponent(manifestUrl)}`;
  const downloadUrl = `${origin}/api/download/${job.id}/${job.download_token}/app.ipa`;
  const iconUrl = job.icon_asset_id
    ? `${origin}/api/download/${job.id}/${job.download_token}/icon.png`
    : null;

  return c.json({
    id: job.id,
    status: isExpired && job.status === 'ready' ? 'failed' : job.status,
    progress: job.progress,
    stageMessage: job.stage_message,
    appName: job.app_name,
    bundleId: job.bundle_id,
    bundleVersion: job.bundle_version,
    fileSize: job.file_size,
    errorMessage: isExpired && job.status === 'ready' ? 'Signed IPA expired and was automatically deleted.' : job.error_message,
    durationSec: job.duration_sec,
    expiresAt: job.expires_at,
    install:
      job.status === 'ready' && !isExpired
        ? {
            itmsUrl,
            manifestUrl,
            downloadUrl,
            iconUrl,
          }
        : null,
  });
});

/**
 * Runner-only ONE-TIME read of the zero-knowledge encrypted credential envelope.
 * Atomically deletes the envelope from D1 immediately upon read!
 */
jobsApp.get('/jobs/:id/secret', async (c) => {
  const env = c.env;
  const jobId = c.req.param('id');
  const timestamp = c.req.header('X-Timestamp') || '';
  const signature = c.req.header('X-Signature-256');

  // Replay window: 5 minutes
  const tsNum = Number(timestamp);
  if (!tsNum || Math.abs(Date.now() / 1000 - tsNum) > 300) {
    return c.json({ error: 'Expired or invalid timestamp.' }, 401);
  }

  const valid = await verifyHmacSignature(
    env.CALLBACK_WEBHOOK_SECRET,
    `GET_SECRET:${jobId}:${timestamp}`,
    signature
  );
  if (!valid) {
    return c.json({ error: 'Invalid runner signature.' }, 401);
  }

  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(jobId).first<JobRow>();
  const secretRow = await env.DB.prepare(
    'SELECT envelope_json FROM job_secrets WHERE job_id = ? AND expires_at > ?'
  )
    .bind(jobId, Date.now())
    .first<{ envelope_json: string }>();

  if (!job || !secretRow) {
    return c.json({ error: 'Secret already consumed or expired.' }, 404);
  }

  // Immediately burn after reading!
  await env.DB.prepare('DELETE FROM job_secrets WHERE job_id = ?').bind(jobId).run();

  return c.json({
    jobId: job.id,
    sourceType: job.source_type,
    sourceUrl: job.source_url,
    uploadParts: job.upload_parts,
    ghReleaseId: job.gh_release_id,
    ghReleaseTag: job.gh_release_tag,
    maxIpaSizeMb: Number(env.MAX_IPA_SIZE_MB || '1536'),
    encryptedEnvelope: secretRow.envelope_json,
  });
});

/**
 * Runner-only HMAC-verified progress & completion callback.
 */
jobsApp.post('/jobs/:id/callback', async (c) => {
  const env = c.env;
  const jobId = c.req.param('id');
  const rawBody = await c.req.text();
  const signature = c.req.header('X-Signature-256');

  const valid = await verifyHmacSignature(env.CALLBACK_WEBHOOK_SECRET, rawBody, signature);
  if (!valid) {
    return c.json({ error: 'Invalid callback signature.' }, 401);
  }

  const payload = JSON.parse(rawBody) as {
    status: JobStatus;
    progress?: number;
    stageMessage?: string;
    signedAssetId?: number;
    iconAssetId?: number;
    appName?: string;
    bundleId?: string;
    bundleVersion?: string;
    fileSize?: number;
    errorMessage?: string;
    durationSec?: number;
  };

  const now = Date.now();
  const ttlMs = Number(env.JOB_TTL_MINUTES || '45') * 60_000;
  const newExpiresAt = payload.status === 'ready' ? now + ttlMs : undefined;

  await env.DB.prepare(
    `UPDATE jobs SET
      status = ?,
      progress = COALESCE(?, progress),
      stage_message = COALESCE(?, stage_message),
      signed_asset_id = COALESCE(?, signed_asset_id),
      icon_asset_id = COALESCE(?, icon_asset_id),
      app_name = COALESCE(?, app_name),
      bundle_id = COALESCE(?, bundle_id),
      bundle_version = COALESCE(?, bundle_version),
      file_size = COALESCE(?, file_size),
      error_message = COALESCE(?, error_message),
      duration_sec = COALESCE(?, duration_sec),
      expires_at = COALESCE(?, expires_at),
      updated_at = ?
     WHERE id = ?`
  )
    .bind(
      payload.status,
      payload.progress ?? null,
      payload.stageMessage ?? null,
      payload.signedAssetId ?? null,
      payload.iconAssetId ?? null,
      payload.appName ?? null,
      payload.bundleId ?? null,
      payload.bundleVersion ?? null,
      payload.fileSize ?? null,
      payload.errorMessage ?? null,
      payload.durationSec ?? null,
      newExpiresAt ?? null,
      now,
      jobId
    )
    .run();

  if (payload.durationSec && (payload.status === 'ready' || payload.status === 'failed')) {
    const month = currentMonthKey();
    await env.DB.prepare(
      `INSERT INTO monthly_usage (month, total_seconds, job_count)
       VALUES (?, ?, 1)
       ON CONFLICT(month) DO UPDATE SET
         total_seconds = total_seconds + excluded.total_seconds,
         job_count = job_count + 1`
    )
      .bind(month, Math.max(1, Math.round(payload.durationSec)))
      .run();
  }

  // If signing failed, clean up the ephemeral GitHub Release immediately
  if (payload.status === 'failed') {
    const job = await env.DB.prepare('SELECT gh_release_id, gh_release_tag FROM jobs WHERE id = ?')
      .bind(jobId)
      .first<{ gh_release_id: number | null; gh_release_tag: string | null }>();
    if (job) {
      c.executionCtx.waitUntil(deleteJobRelease(env, job.gh_release_id, job.gh_release_tag));
    }
  }

  return c.json({ ok: true });
});

/**
 * Dynamic Apple iOS OTA manifest.plist (HTTP 200, zero redirects, exact Bundle ID).
 */
jobsApp.get('/manifest/:id/:tokenPlist', async (c) => {
  const env = c.env;
  const jobId = c.req.param('id');
  const tokenPlist = c.req.param('tokenPlist');
  const token = tokenPlist.replace(/\.plist$/i, '');

  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(jobId).first<JobRow>();
  if (!job || job.download_token !== token || job.status !== 'ready' || Date.now() > job.expires_at) {
    return c.text('Manifest expired or not found.', 404);
  }

  const origin = new URL(c.req.url).origin;
  const ipaUrl = `${origin}/api/download/${job.id}/${job.download_token}/app.ipa`;
  const iconUrl = job.icon_asset_id
    ? `${origin}/api/download/${job.id}/${job.download_token}/icon.png`
    : null;

  const plistXml = buildInstallManifestPlist({
    ipaUrl,
    iconUrl,
    bundleId: job.bundle_id || 'com.aerosign.app',
    bundleVersion: job.bundle_version || '1.0',
    appName: job.app_name || 'Signed App',
  });

  return new Response(plistXml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
});

/**
 * HTTP Range-capable stream of the signed .ipa for iOS itunesstored & direct downloads.
 */
jobsApp.on(['GET', 'HEAD'], '/download/:id/:token/app.ipa', async (c) => {
  const env = c.env;
  const jobId = c.req.param('id');
  const token = c.req.param('token');

  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(jobId).first<JobRow>();
  if (
    !job ||
    job.download_token !== token ||
    job.status !== 'ready' ||
    !job.signed_asset_id ||
    Date.now() > job.expires_at
  ) {
    return c.text('Signed IPA expired or not found.', 404);
  }

  const safeName = (job.app_name || 'AeroSign-App').replace(/[^a-zA-Z0-9._-]/g, '_') + '.ipa';
  return streamReleaseAsset(
    env,
    job.signed_asset_id,
    c.req.header('Range') || null,
    c.req.method === 'HEAD' ? 'HEAD' : 'GET',
    'application/octet-stream',
    safeName
  );
});

/**
 * Stream the decrushed standard PNG app icon for manifest.plist & UI display.
 */
jobsApp.on(['GET', 'HEAD'], '/download/:id/:token/icon.png', async (c) => {
  const env = c.env;
  const jobId = c.req.param('id');
  const token = c.req.param('token');

  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(jobId).first<JobRow>();
  if (
    !job ||
    job.download_token !== token ||
    job.status !== 'ready' ||
    !job.icon_asset_id ||
    Date.now() > job.expires_at
  ) {
    return c.text('Icon not found.', 404);
  }

  return streamReleaseAsset(
    env,
    job.icon_asset_id,
    null,
    c.req.method === 'HEAD' ? 'HEAD' : 'GET',
    'image/png'
  );
});

export { jobsApp };
