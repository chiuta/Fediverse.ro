// feed.mjs — Fediverse.ro collector. Finds working Romanian Fediverse instances and Romanian-language posts.
// Used both by the daily GitHub Action (scripts/update.mjs) and, as a live fallback, by the page itself.
// ---- shared helpers (no dependencies; Node >= 24 and modern browsers) ----
const IS_NODE = typeof window === 'undefined';

export async function getJSON(url, timeout = 12000) {
  const headers = { accept: 'application/json' };
  if (IS_NODE) headers['user-agent'] = 'RO-portal/1.0 (+https://github.com/chiuta)';
  const r = await fetch(url, { signal: AbortSignal.timeout(timeout), headers });
  if (!r.ok) throw new Error(r.status + ' ' + url);
  return r.json();
}

export function hostOf(u) { try { return new URL(u).host.toLowerCase(); } catch { return ''; } }
export function safeUrl(u) {
  try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : ''; } catch { return ''; }
}
export function cleanHost(h) {
  h = String(h || '').trim().toLowerCase();
  return /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(h) && h.includes('.') ? h : '';
}

export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      try { out[k] = await fn(items[k], k); } catch { out[k] = null; }
    }
  }));
  return out;
}

export function htmlToText(html) {
  const ent = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (m, e) => ent[e])
    .replace(/&#(\d+);/g, (m, n) => { try { return String.fromCodePoint(+n); } catch { return ''; } })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}


export const CONFIG = {
  lang: 'ro',
  joinMastodon: 'https://api.joinmastodon.org',
  // Romanian instances known to us (checked every run; only the ones that answer are shown).
  seeds: [
    { host: 'mstdn.ro', software: 'mastodon' },
    { host: 'social.5th.ro', software: 'mastodon' },
    { host: 'feddit.ro', software: 'lemmy' },
  ],
  tagHosts: ['mastodon.social', 'mastodon.online'],
  tags: ['romania', 'bucuresti', 'limbaromana'],
  newestCount: 24,
  popularCount: 12,
  popularDays: [2, 7],
  maxInstances: 30,
};

const MASTO_TIMEOUT = 10000;

async function checkMastodon(host) {
  let j;
  try {
    j = await getJSON(`https://${host}/api/v2/instance`, 8000);
    return {
      host, name: String(j.title || host).slice(0, 80), software: 'Mastodon', version: j.version || '',
      users: j.usage?.users?.active_month ?? null,
      signup: j.registrations?.enabled ? (j.registrations?.approval_required ? 'approval' : 'open') : 'closed',
      up: true, url: `https://${host}/`,
    };
  } catch {
    j = await getJSON(`https://${host}/api/v1/instance`, 8000);
    return {
      host, name: String(j.title || host).slice(0, 80), software: 'Mastodon', version: j.version || '',
      users: null,
      signup: j.registrations ? (j.approval_required ? 'approval' : 'open') : 'closed',
      up: true, url: `https://${host}/`,
    };
  }
}

async function checkLemmy(host) {
  const j = await getJSON(`https://${host}/api/v3/site`, 8000);
  const s = j.site_view?.site, c = j.site_view?.counts, mode = j.site_view?.local_site?.registration_mode;
  return {
    host, name: String(s?.name || host).slice(0, 80), software: 'Lemmy', version: j.version || '',
    users: c?.users_active_month ?? null,
    signup: mode === 'Open' ? 'open' : mode === 'RequireApplication' ? 'approval' : 'closed',
    up: true, url: `https://${host}/`,
  };
}

function normStatus(s, via) {
  if (!s || s.reblog || s.in_reply_to_id || s.sensitive || s.spoiler_text) return null;
  if (s.visibility && s.visibility !== 'public') return null;
  if (s.language !== CONFIG.lang || s.account?.bot) return null;
  const text = htmlToText(s.content);
  if (text.length < 12) return null;
  const url = safeUrl(s.url || s.uri);
  if (!url) return null;
  const a = s.account || {};
  const acct = String(a.acct || '').includes('@') ? a.acct : `${a.acct}@${via}`;
  const img = (s.media_attachments || []).find((m) => m.type === 'image' && safeUrl(m.preview_url));
  return {
    id: s.uri || url, url, createdAt: s.created_at, text: text.slice(0, 500),
    author: { name: String(a.display_name || a.username || '').slice(0, 80), acct: acct.slice(0, 120), avatar: safeUrl(a.avatar_static || a.avatar), url: safeUrl(a.url) },
    favs: s.favourites_count | 0, boosts: s.reblogs_count | 0, replies: s.replies_count | 0,
    image: img ? { url: safeUrl(img.preview_url), alt: String(img.description || '').slice(0, 200) } : null,
  };
}

async function fetchStatuses(host, path) {
  const j = await getJSON(`https://${host}${path}`, MASTO_TIMEOUT);
  return (Array.isArray(j) ? j : []).map((s) => normStatus(s, host)).filter(Boolean);
}

const score = (p) => p.favs + 2 * p.boosts + p.replies;

export async function collect(opts = {}) {
  const errors = [];
  const now = Date.now();

  // 1) instances: seeds + joinmastodon directory (Romanian-language servers)
  const cand = new Map(CONFIG.seeds.map((s) => [s.host, s.software]));
  for (const path of ['/v1/servers?language=ro', '/servers?language=ro']) {
    try {
      const j = await getJSON(CONFIG.joinMastodon + path, 15000);
      for (const s of Array.isArray(j) ? j : []) { const h = cleanHost(s.domain); if (h && !cand.has(h)) cand.set(h, 'mastodon'); }
      break;
    } catch (e) { errors.push('joinmastodon: ' + e.message); }
  }
  const list = [...cand.entries()].slice(0, CONFIG.maxInstances);
  const checked = (await pool(list, 6, ([h, sw]) => (sw === 'lemmy' ? checkLemmy(h) : checkMastodon(h)))).filter(Boolean);
  const instances = checked.sort((a, b) => (b.users | 0) - (a.users | 0));
  const mastodons = instances.filter((i) => i.software === 'Mastodon').map((i) => i.host);

  // 2) posts in Romanian: local + federated timelines and trends of the working instances, plus a few hashtags
  const jobs = [];
  for (const h of mastodons) {
    jobs.push(fetchStatuses(h, '/api/v1/timelines/public?local=true&limit=40'));
    jobs.push(fetchStatuses(h, '/api/v1/timelines/public?remote=true&limit=40'));
    jobs.push(fetchStatuses(h, '/api/v1/trends/statuses?limit=20'));
  }
  for (const h of CONFIG.tagHosts) for (const t of CONFIG.tags) jobs.push(fetchStatuses(h, `/api/v1/timelines/tag/${t}?limit=40`));
  const res = await pool(jobs, 8, (j) => j);
  const seen = new Set();
  const all = res.filter(Boolean).flat().filter((p) => !seen.has(p.id) && seen.add(p.id));

  const newest = [...all].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, CONFIG.newestCount);
  let popular = [], popularDays = CONFIG.popularDays[0];
  for (const d of CONFIG.popularDays) {
    popularDays = d;
    popular = all.filter((p) => now - new Date(p.createdAt) <= d * 864e5 && score(p) > 0).sort((a, b) => score(b) - score(a)).slice(0, CONFIG.popularCount);
    if (popular.length >= 6) break;
  }
  return { schema: 1, generatedAt: new Date(now).toISOString(), lang: CONFIG.lang, popularDays, instances, newest, popular, errors };
}
