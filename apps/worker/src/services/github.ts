import type { Env } from '../types';

const GH_API = 'https://api.github.com';

function ghHeaders(env: Env, extra: Record<string, string> = {}): HeadersInit {
  return {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'AeroSign-Worker/1.0',
    ...extra,
  };
}

export interface GitHubReleaseInfo {
  id: number;
  tag_name: string;
  upload_url: string;
}

/**
 * Creates a temporary prerelease in the private repo to store chunked input IPAs
 * and the signed output IPA (supports up to 2 GB per file with ZERO credit card!).
 */
export async function createJobRelease(env: Env, jobId: string): Promise<GitHubReleaseInfo> {
  const tagName = `job-${jobId}`;
  const res = await fetch(`${GH_API}/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/releases`, {
    method: 'POST',
    headers: ghHeaders(env, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      tag_name: tagName,
      name: `Ephemeral Job ${jobId.slice(0, 8)}`,
      body: 'Auto-generated ephemeral signing job release. Automatically deleted after TTL.',
      draft: false,
      prerelease: true,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub createRelease failed (${res.status}): ${errText.slice(0, 300)}`);
  }

  return (await res.json()) as GitHubReleaseInfo;
}

/**
 * Streams an upload chunk directly to GitHub Release Assets without buffering in Worker memory.
 */
export async function uploadReleaseAssetStream(
  env: Env,
  releaseId: number,
  assetName: string,
  body: ReadableStream<Uint8Array> | ArrayBuffer,
  contentLength: number,
  contentType = 'application/octet-stream'
): Promise<{ id: number; name: string; size: number }> {
  const uploadUrl = `https://uploads.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/releases/${releaseId}/assets?name=${encodeURIComponent(assetName)}`;

  const res = await fetch(uploadUrl, {
    method: 'POST',
    headers: ghHeaders(env, {
      'Content-Type': contentType,
      'Content-Length': String(contentLength),
    }),
    body,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub uploadAsset failed (${res.status}): ${errText.slice(0, 300)}`);
  }

  return (await res.json()) as { id: number; name: string; size: number };
}

/**
 * Triggers the private GitHub Actions signing workflow.
 * Security: ONLY non-sensitive IDs are passed in workflow_dispatch inputs!
 */
export async function triggerSigningWorkflow(
  env: Env,
  jobId: string,
  callbackBaseUrl: string
): Promise<void> {
  const url = `${GH_API}/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions/workflows/${encodeURIComponent(env.GITHUB_WORKFLOW_FILE)}/dispatches`;

  const res = await fetch(url, {
    method: 'POST',
    headers: ghHeaders(env, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      ref: 'main',
      inputs: {
        job_id: jobId,
        callback_base_url: callbackBaseUrl,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub workflow_dispatch failed (${res.status}): ${errText.slice(0, 300)}`);
  }
}

/**
 * Resolves a private GitHub Release asset to its temporary signed CDN URL and streams it
 * with full HTTP Range support (required by iOS itunesstored for reliable OTA installation).
 */
export async function streamReleaseAsset(
  env: Env,
  assetId: number,
  rangeHeader: string | null,
  method: 'GET' | 'HEAD',
  fallbackContentType: string,
  downloadFilename?: string
): Promise<Response> {
  const assetApiUrl = `${GH_API}/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/releases/assets/${assetId}`;

  // Step 1: Ask GitHub API for the short-lived S3/CDN redirect URL without following it
  const metaRes = await fetch(assetApiUrl, {
    method: 'GET',
    headers: ghHeaders(env, { Accept: 'application/octet-stream' }),
    redirect: 'manual',
  });

  const signedUrl = metaRes.headers.get('Location');
  if (!signedUrl || (metaRes.status !== 302 && metaRes.status !== 301)) {
    return new Response('Signed asset no longer available.', { status: 404 });
  }

  // Step 2: Stream from GitHub's CDN with Range forwarding (Zero buffering in Worker RAM!)
  const upstreamHeaders = new Headers();
  if (rangeHeader) {
    upstreamHeaders.set('Range', rangeHeader);
  }

  const upstreamRes = await fetch(signedUrl, {
    method,
    headers: upstreamHeaders,
  });

  const outHeaders = new Headers();
  outHeaders.set('Content-Type', fallbackContentType);
  outHeaders.set('Accept-Ranges', 'bytes');
  outHeaders.set('Cache-Control', 'private, max-age=600');

  const contentLength = upstreamRes.headers.get('Content-Length');
  if (contentLength) outHeaders.set('Content-Length', contentLength);

  const contentRange = upstreamRes.headers.get('Content-Range');
  if (contentRange) outHeaders.set('Content-Range', contentRange);

  if (downloadFilename) {
    outHeaders.set('Content-Disposition', `attachment; filename="${downloadFilename}"`);
  }

  return new Response(method === 'HEAD' ? null : upstreamRes.body, {
    status: upstreamRes.status,
    headers: outHeaders,
  });
}

/**
 * Deletes an ephemeral GitHub Release and its associated Git tag.
 */
export async function deleteJobRelease(
  env: Env,
  releaseId: number | null,
  releaseTag: string | null
): Promise<void> {
  if (releaseId) {
    await fetch(`${GH_API}/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/releases/${releaseId}`, {
      method: 'DELETE',
      headers: ghHeaders(env),
    }).catch(() => {});
  }
  if (releaseTag) {
    await fetch(
      `${GH_API}/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/git/refs/tags/${encodeURIComponent(releaseTag)}`,
      {
        method: 'DELETE',
        headers: ghHeaders(env),
      }
    ).catch(() => {});
  }
}
