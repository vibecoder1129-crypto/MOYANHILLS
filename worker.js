/* MOYEN HILLS on Cloudflare: the drop page (password gate).
 * ---------------------------------------------------------------------------
 * Everything else is plain files in dist/. This small script only runs for pages, and only
 * matters while the drop page is ON (admin page → "Drop page"):
 *  - Visitors without the pass are sent to /drop, where they type the password.
 *  - The password is checked by the database (supabase/drop.sql), never in the browser.
 *  - A right password gets a pass cookie (mh_drop, 30 days) and the whole shop opens.
 * Always open, even while the drop page is on: the admin page, Account (sign-in and password
 * links), Terms, Privacy, Cancel an order, and every image, font, style and script.
 * If the database can't be reached, the shop stays open (better than locking everyone out).
 */

const COOKIE = 'mh_drop';
const PASS_DAYS = 30;
const STATE_SECONDS = 15; // how long a "drop page on/off" answer is reused; changes show within ~15 s
const ALWAYS_OPEN = new Set(['/admin', '/account', '/terms', '/privacy', '/withdraw', '/robots.txt', '/sitemap.xml']);

let memo = { at: 0, value: null };

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

function readCookie(request, name) {
  const all = request.headers.get('cookie') || '';
  for (const part of all.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

function rpc(env, name, body) {
  const headers = { apikey: env.SUPABASE_KEY, authorization: `Bearer ${env.SUPABASE_KEY}` };
  if (!body) {
    return fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, { headers, cf: { cacheTtl: STATE_SECONDS, cacheEverything: true } });
  }
  return fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
}

/* Is the drop page on, and the hash of the current pass. null = unknown (database not reached). */
async function gateState(env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_KEY) return null;
  if (memo.value && Date.now() - memo.at < STATE_SECONDS * 1000) return memo.value;
  try {
    const res = await rpc(env, 'drop_gate_state');
    if (!res.ok) throw new Error(`drop_gate_state ${res.status}`);
    const data = await res.json();
    memo = { at: Date.now(), value: { on: data?.on === true, h: String(data?.h || '') } };
    return memo.value;
  } catch (err) {
    console.error('drop page: state not read, shop stays open', err);
    return memo.value; // the last answer we had, or null
  }
}

async function hasPass(request, state) {
  const pass = readCookie(request, COOKIE);
  return !!pass && pass.length <= 128 && (await sha256(pass)) === state.h;
}

/* Only same-site paths, so /drop?next= can't send anyone to another website */
function safeNext(value) {
  const next = String(value || '/');
  return next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') && !next.startsWith('/drop') ? next : '/';
}

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });

function redirect(to, status = 302) {
  return new Response(null, { status, headers: { location: to, 'cache-control': 'no-store' } });
}

/* Pages change with the cookie while the drop page is on: never keep them in a shared cache */
function privatePage(res) {
  const out = new Response(res.body, res);
  out.headers.set('cache-control', 'private, no-store');
  return out;
}

/* POST /drop: check the password */
async function enter(request, env, url) {
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return json({ ok: false }, 403);
  let password = '';
  try {
    const type = request.headers.get('content-type') || '';
    if (type.includes('application/json')) password = String((await request.json())?.password ?? '');
    else password = String((await request.formData()).get('password') ?? '');
  } catch { /* empty */ }
  if (!password.trim() || password.length > 200) return json({ ok: false });
  if (!env.SUPABASE_URL || !env.SUPABASE_KEY) return json({ ok: false, error: 'busy' }, 503);
  const ip = request.headers.get('cf-connecting-ip') || '';
  const client = (await sha256(`mh-drop|${ip}`)).slice(0, 32);
  let data;
  try {
    const res = await rpc(env, 'drop_gate_enter', { p_password: password, p_client: client });
    if (!res.ok) throw new Error(`drop_gate_enter ${res.status}`);
    data = await res.json();
  } catch (err) {
    console.error('drop page: password not checked', err);
    return json({ ok: false, error: 'busy' }, 503);
  }
  if (data?.slow) return json({ ok: false, slow: true }, 429);
  if (!data?.ok || !data.pass) return json({ ok: false }); // wrong password (200, so browsers don't log an error)
  const cookie = `${COOKIE}=${data.pass}; Path=/; Max-Age=${PASS_DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;
  memo = { at: 0, value: null }; // read the state fresh next time
  return json({ ok: true }, 200, { 'set-cookie': cookie });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\.html$/, '').replace(/(.)\/+$/, '$1') || '/';

    if (path === '/drop') {
      if (request.method === 'POST') return enter(request, env, url);
      const state = await gateState(env);
      const preview = url.searchParams.has('preview');
      // Drop page off (or already through it): straight to the shop
      if (!preview && (!state?.on || (await hasPass(request, state)))) return redirect(safeNext(url.searchParams.get('next')));
      const page = await env.ASSETS.fetch(new Request(new URL('/drop', url), request));
      const out = privatePage(page);
      out.headers.set('x-robots-tag', 'noindex');
      return out;
    }

    // Files (anything with an extension other than .html) and the always-open pages
    const isPage = !/\.[a-z0-9]+$/i.test(url.pathname) || url.pathname.endsWith('.html');
    if (!isPage || ALWAYS_OPEN.has(path) || (request.method !== 'GET' && request.method !== 'HEAD')) {
      return env.ASSETS.fetch(request);
    }

    const state = await gateState(env);
    if (!state?.on) return env.ASSETS.fetch(request);
    if (await hasPass(request, state)) return privatePage(await env.ASSETS.fetch(request));
    return redirect(`/drop?next=${encodeURIComponent(url.pathname + url.search)}`);
  },
};
