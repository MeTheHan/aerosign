export interface PublicConfig {
  configured: boolean;
  signingPublicKey: string;
  turnstileSiteKey: string;
  maxIpaSizeMb: number;
  chunkSizeMb: number;
  jobTtlMinutes: number;
  quota: {
    usedMinutes: number;
    limitMinutes: number;
    remainingPercent: number;
    exhausted: boolean;
  };
}

export interface OcspResponse {
  status: 'good' | 'revoked' | 'unknown';
  revokedAt?: string;
  ocspUrl: string;
  issuerUsed: string;
  checkedAt: string;
  detail?: string;
}

export interface JobStatusResponse {
  id: string;
  status:
    | 'pending_upload'
    | 'queued'
    | 'downloading'
    | 'patching'
    | 'signing'
    | 'uploading'
    | 'ready'
    | 'failed';
  progress: number;
  stageMessage: string;
  appName: string | null;
  bundleId: string | null;
  bundleVersion: string | null;
  fileSize: number | null;
  errorMessage: string | null;
  durationSec: number | null;
  expiresAt: number;
  install: {
    itmsUrl: string;
    manifestUrl: string;
    downloadUrl: string;
    iconUrl: string | null;
  } | null;
}

async function parseApiJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchPublicConfig(): Promise<PublicConfig> {
  const res = await fetch('/api/config');
  return parseApiJson<PublicConfig>(res);
}

export async function checkCertOcspApi(payload: {
  serialHex: string;
  issuerCn?: string;
  issuerOrgUnit?: string;
  ocspUrl?: string;
}): Promise<OcspResponse> {
  const res = await fetch('/api/cert/ocsp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseApiJson<OcspResponse>(res);
}

export async function fetchRepoProxy(url: string): Promise<unknown> {
  const res = await fetch(`/api/repo/fetch?url=${encodeURIComponent(url)}`);
  return parseApiJson<unknown>(res);
}

export async function createSigningJob(payload: {
  sourceType: 'upload' | 'url';
  sourceUrl?: string;
  encryptedEnvelope: string;
  appName?: string;
  bundleId?: string;
  bundleVersion?: string;
  fileSize?: number;
  uploadParts?: number;
  turnstileToken?: string;
}): Promise<{ jobId: string; token: string; status: string; expiresAt: number }> {
  const res = await fetch('/api/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseApiJson(res);
}

export async function uploadIpaChunks(
  jobId: string,
  token: string,
  file: File,
  chunkSizeMb: number,
  onProgress: (partNum: number, totalParts: number, pct: number) => void
): Promise<void> {
  const chunkSize = chunkSizeMb * 1024 * 1024;
  const totalParts = Math.max(1, Math.ceil(file.size / chunkSize));

  for (let i = 0; i < totalParts; i++) {
    const start = i * chunkSize;
    const end = Math.min(file.size, start + chunkSize);
    const blob = file.slice(start, end);

    onProgress(i + 1, totalParts, Math.round((i / totalParts) * 100));

    const res = await fetch(`/api/jobs/${jobId}/upload-part/${i}`, {
      method: 'PUT',
      headers: {
        'X-Job-Token': token,
        'Content-Type': 'application/octet-stream',
      },
      body: blob,
    });
    await parseApiJson(res);
  }

  onProgress(totalParts, totalParts, 100);
}

export async function uploadExtraAsset(
  jobId: string,
  token: string,
  kind: 'icon' | 'dylib' | 'deb',
  file: File
): Promise<void> {
  const res = await fetch(`/api/jobs/${jobId}/upload-extra/${kind}`, {
    method: 'PUT',
    headers: {
      'X-Job-Token': token,
      'Content-Type': 'application/octet-stream',
    },
    body: file,
  });
  await parseApiJson(res);
}

export async function startSigningJob(jobId: string, token: string): Promise<void> {
  const res = await fetch(`/api/jobs/${jobId}/start`, {
    method: 'POST',
    headers: { 'X-Job-Token': token },
  });
  await parseApiJson(res);
}

export async function pollJobStatus(jobId: string, token: string): Promise<JobStatusResponse> {
  const res = await fetch(`/api/jobs/${jobId}?token=${encodeURIComponent(token)}`);
  return parseApiJson<JobStatusResponse>(res);
}
