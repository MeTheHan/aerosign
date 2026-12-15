import { Hono } from 'hono';
import type { Env } from '../types';
import { checkAppleCertOcsp } from '../services/ocsp';
import { buildUdidMobileConfig, parseUdidCallbackPayload } from '../services/plist';
import { assertSafePublicHttpsUrl } from '../services/security';

const toolsApp = new Hono<{ Bindings: Env }>();

/**
 * Privacy-preserving live Apple OCSP Certificate Revocation Checker.
 * Receives ONLY public serialHex + issuer hints (never private keys!).
 */
toolsApp.post('/cert/ocsp', async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    serialHex?: string;
    issuerCn?: string;
    issuerOrgUnit?: string;
    ocspUrl?: string;
  } | null;

  if (!body?.serialHex) {
    return c.json({ error: 'serialHex is required.' }, 400);
  }

  try {
    const result = await checkAppleCertOcsp({
      serialHex: body.serialHex,
      issuerCn: body.issuerCn,
      issuerOrgUnit: body.issuerOrgUnit,
      ocspUrl: body.ocspUrl,
    });
    return c.json(result);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'OCSP query failed.' }, 400);
  }
});

/**
 * Serves an iOS Profile Service .mobileconfig to retrieve the iPhone's UDID.
 */
toolsApp.get('/udid/profile', (c) => {
  const url = new URL(c.req.url);
  const callbackUrl = `${url.origin}/api/udid/callback`;
  const xml = buildUdidMobileConfig(callbackUrl, url.hostname);

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-apple-aspen-config',
      'Content-Disposition': 'attachment; filename="AeroSign-UDID.mobileconfig"',
      'Cache-Control': 'no-store',
    },
  });
});

/**
 * iOS POSTs the CMS-signed device attributes here and expects a 301 redirect back to Safari.
 */
toolsApp.post('/udid/callback', async (c) => {
  const url = new URL(c.req.url);
  const rawBuffer = await c.req.arrayBuffer();
  const rawText = new TextDecoder('latin1').decode(rawBuffer);

  try {
    const info = parseUdidCallbackPayload(rawText);
    const params = new URLSearchParams({
      tab: 'udid',
      udid: info.udid,
      product: info.product,
      ios: info.version,
    });
    // iOS Settings strictly requires HTTP 301 Moved Permanently to open Safari
    return new Response(null, {
      status: 301,
      headers: {
        Location: `${url.origin}/?${params.toString()}`,
      },
    });
  } catch {
    return new Response(null, {
      status: 301,
      headers: {
        Location: `${url.origin}/?tab=udid&error=parse_failed`,
      },
    });
  }
});

/**
 * SSRF-protected, 15-minute cached CORS proxy for AltStore / ESign / Scarlet Repo JSONs.
 */
toolsApp.get('/repo/fetch', async (c) => {
  const rawUrl = c.req.query('url');
  if (!rawUrl) {
    return c.json({ error: 'Missing ?url= parameter.' }, 400);
  }

  let parsed: URL;
  try {
    parsed = assertSafePublicHttpsUrl(rawUrl);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Blocked URL.' }, 400);
  }

  try {
    const res = await fetch(parsed.toString(), {
      headers: {
        Accept: 'application/json, text/plain, */*',
        'User-Agent': 'AeroSign-RepoHub/1.0',
      },
      cf: {
        cacheTtl: 900,
        cacheEverything: true,
      },
    });

    if (!res.ok) {
      return c.json({ error: `Repo returned HTTP ${res.status}` }, 502);
    }

    const contentLength = Number(res.headers.get('Content-Length') || '0');
    if (contentLength > 5 * 1024 * 1024) {
      return c.json({ error: 'Repo JSON exceeds 5 MB limit.' }, 413);
    }

    const text = await res.text();
    if (text.length > 5 * 1024 * 1024) {
      return c.json({ error: 'Repo JSON exceeds 5 MB limit.' }, 413);
    }

    // Validate JSON before returning
    const parsedJson = JSON.parse(text);
    return c.json(parsedJson, 200, {
      'Cache-Control': 'public, max-age=300',
    });
  } catch (err) {
    return c.json(
      { error: `Could not fetch repo JSON: ${err instanceof Error ? err.message : 'Invalid JSON'}` },
      502
    );
  }
});

export { toolsApp };
