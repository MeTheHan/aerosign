import { Hono } from 'hono';
import type { Env } from './types';
import { jobsApp } from './routes/jobs';
import { toolsApp } from './routes/tools';
import { runScheduledCleanup } from './cron';

const app = new Hono<{ Bindings: Env }>();

/**
 * Lightweight edge rate limiter for public tool endpoints (OCSP / Repo Proxy)
 * using Cloudflare Cache API (costs ZERO D1 writes!).
 */
async function checkEdgeBurstLimit(
  req: Request,
  bucket: string,
  maxPerMinute: number
): Promise<boolean> {
  try {
    const ip =
      req.headers.get('CF-Connecting-IP') ||
      req.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
      'local';
    const minuteWindow = Math.floor(Date.now() / 60_000);
    const cacheKey = new Request(`https://rate-limit.internal/${bucket}/${ip}/${minuteWindow}`);
    const cache = caches.default;
    const existing = await cache.match(cacheKey);
    const currentCount = existing ? Number(await existing.text()) : 0;

    if (currentCount >= maxPerMinute) {
      return false;
    }

    await cache.put(
      cacheKey,
      new Response(String(currentCount + 1), {
        headers: { 'Cache-Control': 'public, max-age=65' },
      })
    );
    return true;
  } catch {
    return true;
  }
}

// Baseline security headers + Same-Origin CSRF guard on browser-initiated mutations
app.use('/api/*', async (c, next) => {
  const path = new URL(c.req.url).pathname;

  // Same-Origin check on browser mutations (excluding iOS UDID POST & HMAC runner callbacks)
  if (
    (c.req.method === 'POST' || c.req.method === 'PUT') &&
    !path.endsWith('/callback') &&
    !path.startsWith('/api/udid/')
  ) {
    const origin = c.req.header('Origin');
    const reqOrigin = new URL(c.req.url).origin;
    if (origin && origin !== reqOrigin) {
      return c.json({ error: 'Cross-origin request blocked.' }, 403);
    }
  }

  // Edge burst rate limit on OCSP & Repo proxy (max 30 req/min per IP)
  if (path === '/api/cert/ocsp' || path === '/api/repo/fetch') {
    const allowed = await checkEdgeBurstLimit(c.req.raw, path, 30);
    if (!allowed) {
      return c.json({ error: 'Too many requests. Please slow down.' }, 429);
    }
  }

  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
});

app.get('/api/health', (c) => c.json({ ok: true, service: 'aerosign', timestamp: Date.now() }));

app.route('/api', jobsApp);
app.route('/api', toolsApp);

app.onError((err, c) => {
  console.error(JSON.stringify({ event: 'worker_error', message: err.message }));
  return c.json({ error: 'Internal server error.' }, 500);
});

// Serve React PWA static assets for all non-API routes
app.all('*', async (c) => {
  return c.env.ASSETS.fetch(c.req.raw);
});

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runScheduledCleanup(env));
  },
};
