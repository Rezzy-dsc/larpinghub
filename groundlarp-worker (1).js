// GroundLarp key Worker, with /site/* routes for the DailyLarps website.
//
// Paste your current Worker code where marked below. Change its `export default {`
// to `const legacyWorker = {` and keep everything else. Keep any `export class` lines
// (Durable Objects) at the top level.
//
// Every top-level name in this file starts with `site` or `legacy`, so it cannot clash
// with names in your existing code.
//
// Bindings and secrets (set in the Cloudflare dashboard, never in the website):
//   ADMIN_SECRET  secret     admin code. Use a NEW value, the old one was pasted in chat.
//   VIP_CODE      secret     VIP code, e.g. "VIP 10"
//   SITE_FILES    R2 bucket  holds GroundLarp-VIP-v7.apk and GroundLarp-Owner-v8.apk
//   SITE_ORIGIN   plain var  optional, e.g. https://rezzy-dsc.github.io (defaults to *)

const SITE_VIP_FILE = 'GroundLarp-VIP-v7.apk';
const SITE_OWNER_FILE = 'GroundLarp-Owner-v8.apk';
const siteEnc = new TextEncoder();

// Compare without stopping early, so timing does not reveal how much of a code matched.
function siteSafeEqual(a, b) {
  const x = siteEnc.encode(a), y = siteEnc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function siteRoleFor(code, env) {
  if (!code) return null;
  if (env.ADMIN_SECRET && siteSafeEqual(code, env.ADMIN_SECRET)) return 'admin';
  if (env.VIP_CODE && siteSafeEqual(code, env.VIP_CODE)) return 'vip';
  return null;
}

function siteJson(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

async function siteApk(env, file) {
  const obj = await env.SITE_FILES.get(file);
  if (!obj) return siteJson({ ok: false, reason: 'missing_file' }, 404);
  return new Response(obj.body, {
    headers: {
      'content-type': 'application/vnd.android.package-archive',
      'content-disposition': `attachment; filename="${file}"`,
      'content-length': String(obj.size),
      'cache-control': 'no-store',
    },
  });
}

async function siteRoute(request, env) {
  const { pathname } = new URL(request.url);
  const code = (request.headers.get('x-site-code') || '').trim();

  if (pathname === '/site/login' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const role = siteRoleFor(String(body.code || '').trim(), env);
    return role ? siteJson({ ok: true, role }) : siteJson({ ok: false, reason: 'wrong_code' }, 401);
  }
  if (pathname === '/site/vip-apk' && request.method === 'GET') {
    return siteRoleFor(code, env) ? siteApk(env, SITE_VIP_FILE) : siteJson({ ok: false, reason: 'wrong_code' }, 401);
  }
  if (pathname === '/site/owner-apk' && request.method === 'GET') {
    return siteRoleFor(code, env) === 'admin' ? siteApk(env, SITE_OWNER_FILE) : siteJson({ ok: false, reason: 'wrong_code' }, 401);
  }
  return siteJson({ ok: false, reason: 'not_found' }, 404);
}

function siteCorsHeaders(env) {
  return {
    'access-control-allow-origin': env.SITE_ORIGIN || '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type, x-admin-secret, x-site-code',
    'access-control-expose-headers': 'content-disposition',
    'access-control-max-age': '86400',
  };
}

// ---- YOUR EXISTING WORKER CODE GOES HERE ----
// Replace this stub with your current code (see the note at the top).
const legacyWorker = {
  async fetch() {
    return new Response('not found', { status: 404 });
  },
};
// ---- END OF EXISTING WORKER CODE ----

export default {
  async fetch(request, env, ctx) {
    const cors = siteCorsHeaders(env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const { pathname } = new URL(request.url);
    const res = pathname.startsWith('/site/')
      ? await siteRoute(request, env)
      : await legacyWorker.fetch(request, env, ctx);

    const out = new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers });
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },
};
