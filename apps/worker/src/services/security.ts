import type { Env } from '../types';

export function generateSecureToken(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashClientIp(ip: string, salt: string): Promise<string> {
  return sha256Hex(`${salt}:ip:${ip}`);
}

/**
 * Constant-time HMAC-SHA256 verification using Web Crypto subtle.verify.
 */
export async function verifyHmacSignature(
  secret: string,
  payload: string,
  signatureHex: string | undefined | null
): Promise<boolean> {
  if (!secret || !signatureHex) return false;
  const cleaned = signatureHex.replace(/^sha256=/i, '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleaned)) return false;

  const sigBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    sigBytes[i] = parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );

  return crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(payload));
}

export async function verifyTurnstileToken(
  env: Env,
  token: string | undefined,
  clientIp: string
): Promise<{ ok: boolean; error?: string }> {
  // If Turnstile is not configured, allow seamlessly (e.g. dev or simple private deployments)
  if (!env.TURNSTILE_SECRET_KEY) {
    return { ok: true };
  }
  if (!token) {
    return { ok: false, error: 'Bot verification required.' };
  }

  const form = new URLSearchParams();
  form.set('secret', env.TURNSTILE_SECRET_KEY);
  form.set('response', token);
  if (clientIp && clientIp !== 'unknown') {
    form.set('remoteip', clientIp);
  }

  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: form,
  });

  if (!res.ok) {
    return { ok: false, error: 'Turnstile verification service error.' };
  }
  const data = (await res.json()) as { success?: boolean };
  return data.success ? { ok: true } : { ok: false, error: 'Bot verification failed.' };
}

/**
 * Strict SSRF protection for user-supplied Repo or IPA URLs.
 */
export function assertSafePublicHttpsUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS URLs are allowed.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials in URL are not allowed.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.startsWith('[') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)
  ) {
    throw new Error('Private or local network URLs are blocked.');
  }

  if (!host.includes('.')) {
    throw new Error('Hostname must be a public domain.');
  }

  return parsed;
}
