// MOYEN HILLS is closed (Dec 2026). The shop domain shows a short "closed" page;
// the full site stays viewable on the workers.dev address as a portfolio demo.
// To reopen the shop: delete this file, remove "main" and "run_worker_first" from wrangler.jsonc.
import CLOSED_HTML from './closed/index.html';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname.endsWith('moyenhillsofficial.com')) {
      if (url.pathname === '/robots.txt') {
        return new Response('User-agent: *\nDisallow: /\n', { headers: { 'Content-Type': 'text/plain' } });
      }
      if (url.pathname === '/logo.png' || url.pathname.startsWith('/fonts/') || url.pathname === '/images/logo.png' || url.pathname === '/images/favicon.png') {
        return env.ASSETS.fetch(request);
      }
      return new Response(CLOSED_HTML, {
        status: 503,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Retry-After': '86400',
          'X-Robots-Tag': 'noindex',
          'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'DENY',
          'Referrer-Policy': 'strict-origin-when-cross-origin',
          'Content-Security-Policy': "default-src 'none'; img-src 'self'; font-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        },
      });
    }
    return env.ASSETS.fetch(request);
  },
};
