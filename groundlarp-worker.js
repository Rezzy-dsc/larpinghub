// GroundLarp key Worker, with /site/* routes for the DailyLarps website.
//
// Paste your current Worker code where marked below. Change its `export default {`
// to `const legacy = {` and keep everything else. Keep any `export class` lines
// (Durable Objects) at the top level.
//
// Bindings and secrets (set in the Cloudflare dashboard, never in the website):
//   ADMIN_SECRET  secret     admin code. Use a NEW value, the old one was pasted in chat.
//   VIP_CODE      secret     VIP code, e.g. "VIP 10"
//   SITE_FILES    R2 bucket  holds GroundLarp-VIP-v7.apk and GroundLarp-Owner-v8.apk
//   SITE_ORIGIN   plain var  optional, e.g. https://rezzy-dsc.github.io (defaults to *)

const VIP_FILE = 'GroundLarp-VIP-v7.apk';
const OWNER_FILE = 'GroundLarp-Owner-v8.apk';
const enc = new TextEncoder();

// Compare without stopping early, so timing does not reveal how much of a code matched.
function safeEqual(a, b) {
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function roleFor(code, env) {
  if (!code) return null;
  if (env.ADMIN_SECRET && safeEqual(code, env.ADMIN_SECRET)) return 'admin';
  if (env.VIP_CODE && safeEqual(code, env.VIP_CODE)) return 'vip';
  return null;
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

async function apk(env, file) {
  const obj = await env.SITE_FILES.get(file);
  if (!obj) return json({ ok: false, reason: 'missing_file' }, 404);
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
    const role = roleFor(String(body.code || '').trim(), env);
    return role ? json({ ok: true, role }) : json({ ok: false, reason: 'wrong_code' }, 401);
  }
  if (pathname === '/site/vip-apk' && request.method === 'GET') {
    return roleFor(code, env) ? apk(env, VIP_FILE) : json({ ok: false, reason: 'wrong_code' }, 401);
  }
  if (pathname === '/site/owner-apk' && request.method === 'GET') {
    return roleFor(code, env) === 'admin' ? apk(env, OWNER_FILE) : json({ ok: false, reason: 'wrong_code' }, 401);
  }
  return json({ ok: false, reason: 'not_found' }, 404);
}

function corsHeaders(env) {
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
const legacy = {
  async fetch() {
    return new Response('not found', { status: 404 });
  },
};
// ---- END OF EXISTING WORKER CODE ----

export default {
  async fetch(request, env, ctx) {
    const cors = corsHeaders(env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const { pathname } = new URL(request.url);
    const res = pathname.startsWith('/site/')
      ? await siteRoute(request, env)
      : await legacy.fetch(request, env, ctx);

    const out = new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers });
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },
};
