// feed.mjs — Fediverse.ro collector. Finds working Romanian Fediverse instances (any software) and Romanian-language posts.
// Used both by the 6-hourly GitHub Action (scripts/update.mjs) and, as a live fallback, by the page itself.
// ---- shared helpers (no dependencies; Node >= 24 and modern browsers) ----
const IS_NODE = typeof window === 'undefined';

export async function getJSON(url, timeout = 12000) {
  const headers = { accept: 'application/json' };
  if (IS_NODE) headers['user-agent'] = 'RO-portal/1.0 (+https://github.com/chiuta)';
  const r = await fetch(url, { signal: AbortSignal.timeout(timeout), headers });
  if (!r.ok) throw new Error(r.status + ' ' + url);
  return r.json();
}

export async function postJSON(url, body, timeout = 12000) {
  const headers = { accept: 'application/json', 'content-type': 'application/json' };
  if (IS_NODE) headers['user-agent'] = 'RO-portal/1.0 (+https://github.com/chiuta)';
  const r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(timeout), headers, body: JSON.stringify(body) });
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
  seeds: ['mstdn.ro', 'social.5th.ro', 'feddit.ro', 'peertube.ro'],
  // Big servers whose public peer lists we scan for Romanian (.ro) hosts running ANY Fediverse software.
  peerSources: ['mstdn.ro', 'mastodon.social', 'mastodon.online'],
  lemmyPeerSources: ['feddit.ro'],
  peerTubeDirectory: 'https://instances.joinpeertube.org/api/v1/instances?count=100&healthy=true&search=.ro',
  tagHosts: ['mastodon.social', 'mastodon.online'],
  tags: ['romania', 'bucuresti', 'limbaromana'],
  newestCount: 30,
  popularCount: 15,
  perPlatformMin: 3,       // every platform that has Romanian content is represented in each list
  popularDays: [2, 7, 30],
  maxInstances: 120,
  maxPeers: 60000,
};

// NodeInfo software name → how we read content from it
const FAMILY = {
  mastodon: 'mastodon', hometown: 'mastodon', glitch: 'mastodon', 'glitch-soc': 'mastodon', pleroma: 'mastodon', akkoma: 'mastodon',
  gotosocial: 'mastodon', friendica: 'mastodon', pixelfed: 'mastodon', 'hollo': 'mastodon', 'sharkey': 'misskey',
  misskey: 'misskey', firefish: 'misskey', calckey: 'misskey', iceshrimp: 'misskey', cherrypick: 'misskey',
  lemmy: 'lemmy', piefed: 'lemmy', mbin: 'mbin', kbin: 'mbin', peertube: 'peertube',
};
const LABEL = {
  mastodon: 'Mastodon', pleroma: 'Pleroma', akkoma: 'Akkoma', gotosocial: 'GoToSocial', friendica: 'Friendica', pixelfed: 'Pixelfed',
  misskey: 'Misskey', firefish: 'Firefish', calckey: 'Calckey', iceshrimp: 'Iceshrimp', sharkey: 'Sharkey', lemmy: 'Lemmy', mbin: 'Mbin',
  kbin: 'kbin', peertube: 'PeerTube', funkwhale: 'Funkwhale', bookwyrm: 'BookWyrm', writefreely: 'WriteFreely', hubzilla: 'Hubzilla',
  wordpress: 'WordPress', ghost: 'Ghost', castopod: 'Castopod', bonfire: 'Bonfire', gnusocial: 'GNU social', diaspora: 'diaspora*',
  matrix: 'Matrix', lemmyverse: 'Lemmy', loops: 'Loops', mobilizon: 'Mobilizon', owncast: 'Owncast', nextcloud: 'Nextcloud',
};
const pretty = (n) => LABEL[n] || (n ? n[0].toUpperCase() + n.slice(1) : 'Fediverse');

async function nodeInfo(host) {
  const wk = await getJSON(`https://${host}/.well-known/nodeinfo`, 8000);
  const links = (wk.links || []).map((l) => l.href).filter(Boolean);
  const href = links.find((h) => /2\.[01]$/.test(h)) || links[links.length - 1];
  if (!href || hostOf(href) !== host) throw new Error('nodeinfo');
  const j = await getJSON(href, 8000);
  const name = String(j.software?.name || '').toLowerCase();
  return {
    name, version: String(j.software?.version || '').slice(0, 30),
    users: j.usage?.users?.activeMonth ?? j.usage?.users?.activeHalfyear ?? null,
    open: j.openRegistrations,
  };
}

async function checkInstance(host) {
  const ni = await nodeInfo(host);
  const family = FAMILY[ni.name] || 'other';
  let title = host, signup = ni.open === true ? 'open' : ni.open === false ? 'closed' : '';
  try {
    if (family === 'mastodon') {
      const j = await getJSON(`https://${host}/api/v2/instance`, 8000).catch(() => getJSON(`https://${host}/api/v1/instance`, 8000));
      title = j.title || host;
      const r = j.registrations;
      if (r && typeof r === 'object') signup = r.enabled ? (r.approval_required ? 'approval' : 'open') : 'closed';
      else if (typeof r === 'boolean') signup = r ? (j.approval_required ? 'approval' : 'open') : 'closed';
    } else if (family === 'lemmy') {
      const j = await getJSON(`https://${host}/api/v3/site`, 8000);
      title = j.site_view?.site?.name || host;
      const m = j.site_view?.local_site?.registration_mode;
      signup = m === 'Open' ? 'open' : m === 'RequireApplication' ? 'approval' : 'closed';
    } else if (family === 'peertube') {
      const j = await getJSON(`https://${host}/api/v1/config`, 8000);
      title = j.instance?.name || host;
      signup = j.signup?.allowed ? (j.signup?.requiresApproval ? 'approval' : 'open') : 'closed';
    } else if (family === 'misskey') {
      const j = await postJSON(`https://${host}/api/meta`, { detail: false }, 8000);
      title = j.name || host;
    }
  } catch {}
  return {
    host, name: String(title).slice(0, 80), software: pretty(ni.name), family, version: ni.version,
    users: ni.users, signup, up: true, url: `https://${host}/`,
  };
}

// ---- Romanian-language heuristic (only used when a post has no language tag at all) ----
const roLooks = (s) => /[ăâîșțşţ]/i.test(s) && (s.match(/\b(și|este|sunt|pentru|care|într|dar|nu|mai|din|cu|pe|la|un|o)\b/gi) || []).length >= 3;

function mkPost(platform, o) {
  const url = safeUrl(o.url); if (!url) return null;
  return {
    id: o.id || url, platform, url, createdAt: o.createdAt, title: o.title ? String(o.title).slice(0, 200) : '',
    text: String(o.text || '').slice(0, 500),
    author: { name: String(o.name || '').slice(0, 80), acct: String(o.acct || '').slice(0, 120), avatar: safeUrl(o.avatar), url: safeUrl(o.authorUrl) },
    favs: o.favs | 0, boosts: o.boosts | 0, replies: o.replies | 0,
    image: o.image ? { url: safeUrl(o.image), alt: String(o.alt || '').slice(0, 200) } : null,
  };
}

function fromMastodon(s, via, platform, roHost) {
  if (!s || s.reblog || s.in_reply_to_id || s.sensitive || s.spoiler_text) return null;
  if (s.visibility && s.visibility !== 'public') return null;
  if (s.account?.bot) return null;
  const text = htmlToText(s.content);
  if (text.length < 12) return null;
  const lang = s.language;
  if (lang ? lang !== CONFIG.lang : !(roHost && roLooks(text))) return null;
  const a = s.account || {};
  const acct = String(a.acct || '').includes('@') ? a.acct : `${a.acct}@${via}`;
  const img = (s.media_attachments || []).find((m) => m.type === 'image' && safeUrl(m.preview_url));
  return mkPost(platform, {
    id: s.uri, url: s.url || s.uri, createdAt: s.created_at, text, name: a.display_name || a.username, acct,
    avatar: a.avatar_static || a.avatar, authorUrl: a.url, favs: s.favourites_count, boosts: s.reblogs_count, replies: s.replies_count,
    image: img?.preview_url, alt: img?.description,
  });
}

function fromMisskey(n, via) {
  if (!n || n.renoteId || n.replyId || n.cw || n.visibility !== 'public' || n.user?.isBot) return null;
  const text = String(n.text || '').trim();
  if (text.length < 12 || !roLooks(text)) return null;
  const u = n.user || {};
  const acct = `${u.username}@${u.host || via}`;
  const f = (n.files || []).find((x) => String(x.type || '').startsWith('image/') && !x.isSensitive);
  const rx = Object.values(n.reactions || {}).reduce((a, b) => a + b, 0);
  return mkPost('Misskey', {
    id: `misskey:${via}:${n.id}`, url: n.url || n.uri || `https://${via}/notes/${n.id}`, createdAt: n.createdAt, text,
    name: u.name || u.username, acct, avatar: u.avatarUrl, favs: rx, boosts: n.renoteCount, replies: n.repliesCount,
    image: f?.thumbnailUrl || f?.url, alt: f?.comment,
  });
}

function fromLemmy(pv, via, langId, roHost) {
  const p = pv.post; if (!p || p.removed || p.deleted || p.nsfw || pv.community?.nsfw) return null;
  if (langId != null ? p.language_id !== langId : !roHost) return null;
  const c = pv.creator || {}, comm = pv.community || {};
  const post = mkPost('Lemmy', {
    id: p.ap_id, url: p.ap_id, createdAt: String(p.published).endsWith('Z') ? p.published : p.published + 'Z', title: p.name,
    text: htmlToText(p.body || ''), name: c.display_name || c.name, acct: `${c.name}@${hostOf(c.actor_id) || via}`,
    avatar: c.avatar, authorUrl: c.actor_id, favs: pv.counts?.upvotes, replies: pv.counts?.comments, image: p.thumbnail_url,
  });
  if (post) post.community = String(comm.title || comm.name || '').slice(0, 80);
  return post;
}

function fromMbin(e, via) {
  if (!e || e.isAdult || e.lang !== CONFIG.lang) return null;
  const u = e.user || {};
  return mkPost('Mbin', {
    id: e.apId || e.url, url: e.apId || `https://${via}/m/${e.magazine?.name}/t/${e.entryId}`, createdAt: e.createdAt,
    title: e.title, text: htmlToText(e.body || ''), name: u.name, acct: `${u.username || u.name}@${via}`,
    avatar: u.avatar?.storageUrl, favs: e.favourites, boosts: e.uv, replies: e.numComments, image: e.image?.storageUrl,
  });
}

function fromPeerTube(v, via) {
  if (!v || v.nsfw || v.language?.id !== CONFIG.lang) return null;
  const base = `https://${via}`;
  return mkPost('PeerTube', {
    id: v.url || `${base}/w/${v.shortUUID}`, url: `${base}/w/${v.shortUUID}`, createdAt: v.publishedAt, title: v.name,
    text: v.description || '', name: v.channel?.displayName || v.account?.displayName,
    acct: `${v.channel?.name || v.account?.name}@${v.channel?.host || via}`, avatar: v.channel?.avatars?.[0]?.path && base + v.channel.avatars[0].path,
    favs: v.likes, replies: v.comments, boosts: v.views ? Math.round(v.views / 50) : 0, image: v.thumbnailPath && base + v.thumbnailPath,
  });
}

const arr = (x) => (Array.isArray(x) ? x : []);
const score = (p) => p.favs + 2 * p.boosts + p.replies;

async function jobsFor(inst) {
  const h = inst.host, roHost = h.endsWith('.ro') || CONFIG.seeds.includes(h);
  const out = [];
  if (inst.family === 'mastodon') {
    for (const p of ['/api/v1/timelines/public?local=true&limit=40', '/api/v1/timelines/public?remote=true&limit=40', '/api/v1/trends/statuses?limit=20'])
      out.push(async () => arr(await getJSON(`https://${h}${p}`, 10000)).map((s) => fromMastodon(s, h, inst.software, roHost)));
  } else if (inst.family === 'misskey') {
    out.push(async () => arr(await postJSON(`https://${h}/api/notes/local-timeline`, { limit: 40, withFiles: false }, 10000)).map((n) => fromMisskey(n, h)));
  } else if (inst.family === 'lemmy') {
    out.push(async () => {
      const site = await getJSON(`https://${h}/api/v3/site`, 10000);
      const langId = arr(site.all_languages).find((l) => l.code === CONFIG.lang)?.id ?? null;
      const rs = [];
      for (const s of ['New', 'TopDay', 'TopWeek', 'TopMonth']) {
        const j = await getJSON(`https://${h}/api/v3/post/list?type_=Local&sort=${s}&limit=40`, 10000);
        rs.push(...arr(j.posts).map((pv) => fromLemmy(pv, h, langId, roHost)));
      }
      return rs;
    });
  } else if (inst.family === 'mbin') {
    out.push(async () => arr((await getJSON(`https://${h}/api/entries?sort=newest&perPage=40&lang=ro`, 10000)).items).map((e) => fromMbin(e, h)));
  } else if (inst.family === 'peertube') {
    out.push(async () => arr((await getJSON(`https://${h}/api/v1/videos?languageOneOf=ro&nsfw=false&sort=-publishedAt&count=25&isLocal=true`, 10000)).data).map((v) => fromPeerTube(v, h)));
    out.push(async () => arr((await getJSON(`https://${h}/api/v1/videos?languageOneOf=ro&nsfw=false&sort=-trending&count=15&isLocal=true`, 10000)).data).map((v) => fromPeerTube(v, h)));
  }
  return out;
}

// pick `n` posts by `cmp`, making sure every platform present is represented by at least `min` posts
function pickDiverse(items, n, cmp, min) {
  const sorted = [...items].sort(cmp), chosen = new Set(), byP = new Map();
  for (const p of sorted) { const l = byP.get(p.platform) || []; l.push(p); byP.set(p.platform, l); }
  const platforms = [...byP.keys()], q = Math.min(min, Math.max(1, Math.floor(n / Math.max(platforms.length, 1))));
  for (const l of byP.values()) l.slice(0, q).forEach((p) => chosen.add(p));
  for (const p of sorted) { if (chosen.size >= n) break; chosen.add(p); }
  return [...chosen].sort(cmp).slice(0, n);
}

export async function collect(opts = {}) {
  const errors = [], now = Date.now();

  // 1) discover candidate hosts: seeds, joinmastodon, .ro hosts in peer lists, PeerTube directory
  const cand = new Set(CONFIG.seeds);
  const add = (h) => { h = cleanHost(h); if (h && !cand.has(h)) cand.add(h); };
  const found = await pool([
    async () => { for (const p of ['/v1/servers?language=ro', '/servers?language=ro']) { try { arr(await getJSON(CONFIG.joinMastodon + p, 15000)).forEach((s) => add(s.domain)); return; } catch (e) { errors.push('joinmastodon: ' + e.message); } } },
    ...CONFIG.peerSources.map((h) => async () => { arr(await getJSON(`https://${h}/api/v1/instance/peers`, 25000)).slice(0, CONFIG.maxPeers).filter((x) => typeof x === 'string' && x.toLowerCase().endsWith('.ro')).forEach(add); }),
    ...CONFIG.lemmyPeerSources.map((h) => async () => { const j = await getJSON(`https://${h}/api/v3/federated_instances`, 20000); arr(j.federated_instances?.linked).forEach((i) => { if (String(i.domain).toLowerCase().endsWith('.ro')) add(i.domain); }); }),
    async () => { const j = await getJSON(CONFIG.peerTubeDirectory, 20000); arr(j.data).forEach((i) => add(i.host)); },
  ], 5, (f) => f());
  void found;

  const list = [...cand].slice(0, CONFIG.maxInstances);
  const instances = (await pool(list, 10, checkInstance)).filter(Boolean).sort((a, b) => (b.users | 0) - (a.users | 0));

  // 2) Romanian posts from every platform we can read
  const jobs = [];
  for (const i of instances) jobs.push(...(await jobsFor(i)));
  for (const h of CONFIG.tagHosts) for (const t of CONFIG.tags)
    jobs.push(async () => arr(await getJSON(`https://${h}/api/v1/timelines/tag/${t}?limit=40`, 10000)).map((s) => fromMastodon(s, h, 'Mastodon', false)));
  const res = await pool(jobs, 10, (j) => j());
  const seen = new Set();
  const all = res.filter(Boolean).flat().filter((p) => p && !seen.has(p.id) && seen.add(p.id));

  const byNew = (a, b) => new Date(b.createdAt) - new Date(a.createdAt);
  const byPop = (a, b) => score(b) - score(a);
  const newest = pickDiverse(all, CONFIG.newestCount, byNew, CONFIG.perPlatformMin);
  let popular = [], popularDays = CONFIG.popularDays[0];
  for (const d of CONFIG.popularDays) {
    popularDays = d;
    const pool_ = all.filter((p) => now - new Date(p.createdAt) <= d * 864e5 && score(p) > 0);
    popular = pickDiverse(pool_, CONFIG.popularCount, byPop, CONFIG.perPlatformMin);
    if (popular.length >= 8) break;
  }
  const tc = new Map();
  for (const p of all) for (const m of new Set((p.text + ' ' + p.title).toLowerCase().match(/#[\p{L}\p{N}_]{3,40}/gu) || [])) tc.set(m.slice(1), (tc.get(m.slice(1)) || 0) + 1);
  const tags = [...tc.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 24);
  const videos = all.filter((p) => p.platform === 'PeerTube').sort(byNew).slice(0, 12);
  const postCounts = {};
  for (const p of all) postCounts[p.platform] = (postCounts[p.platform] || 0) + 1;
  const platforms = {};
  for (const i of instances) platforms[i.software] = (platforms[i.software] || 0) + 1;
  return { schema: 2, generatedAt: new Date(now).toISOString(), lang: CONFIG.lang, popularDays, platforms, postCounts, tags, videos, instances, newest, popular, errors };
}
