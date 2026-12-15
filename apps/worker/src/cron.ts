import type { Env } from './types';
import { deleteJobRelease } from './services/github';

/**
 * Automated zero-maintenance cleaner running every 15 minutes via Cloudflare Cron Trigger:
 * 1. Deletes expired GitHub Releases & Git tags (default TTL 45 min, abandoned uploads 20 min).
 * 2. Purges expired encrypted secrets from D1.
 * 3. Prunes D1 job rows older than 24 hours so SQLite stays tiny permanently.
 */
export async function runScheduledCleanup(env: Env): Promise<void> {
  const now = Date.now();
  const abandonedCutoff = now - 20 * 60_000;
  const archiveCutoff = now - 24 * 3600_000;

  // 1. Delete expired secrets immediately
  await env.DB.prepare('DELETE FROM job_secrets WHERE expires_at < ?').bind(now).run();

  // 2. Find jobs whose GitHub Release should be purged
  const expiredJobs = await env.DB.prepare(
    `SELECT id, gh_release_id, gh_release_tag
     FROM jobs
     WHERE (gh_release_id IS NOT NULL OR gh_release_tag IS NOT NULL)
       AND (
         expires_at < ?
         OR (status = 'pending_upload' AND created_at < ?)
       )
     LIMIT 30`
  )
    .bind(now, abandonedCutoff)
    .all<{ id: string; gh_release_id: number | null; gh_release_tag: string | null }>();

  for (const job of expiredJobs.results || []) {
    await deleteJobRelease(env, job.gh_release_id, job.gh_release_tag);
    await env.DB.prepare(
      `UPDATE jobs
       SET gh_release_id = NULL,
           gh_release_tag = NULL,
           signed_asset_id = NULL,
           icon_asset_id = NULL,
           status = CASE WHEN status = 'pending_upload' THEN 'failed' ELSE status END,
           error_message = CASE WHEN status = 'pending_upload' THEN 'Upload timed out.' ELSE error_message END,
           updated_at = ?
       WHERE id = ?`
    )
      .bind(now, job.id)
      .run();
  }

  // 3. Remove job history older than 24h
  await env.DB.prepare('DELETE FROM jobs WHERE created_at < ?').bind(archiveCutoff).run();
}
