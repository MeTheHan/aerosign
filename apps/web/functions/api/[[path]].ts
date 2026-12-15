interface ServiceFetcher {
  fetch(request: Request): Promise<Response>;
}

interface PagesContext {
  request: Request;
  env: {
    API_WORKER: ServiceFetcher;
  };
}

/**
 * In-process Cloudflare Service Binding bridge (<0.1ms, $0).
 * Preserves https://aerosign.pages.dev as the canonical origin for OTA manifests,
 * UDID callbacks, and Same-Origin CSRF checks while sharing 100% of Worker secrets & D1.
 */
export async function onRequest(context: PagesContext): Promise<Response> {
  return context.env.API_WORKER.fetch(context.request);
}
