// feed.mjs — Fediverse.ro collector. Finds working Romanian Fediverse instances (any software) and Romanian-language posts.
// Used both by the 6-hourly GitHub Action (scripts/update.mjs) and, as a live fallback, by the page itself.
// ---- shared helpers (no dependencies; Node >= 24 and modern browsers) ----
const IS_NODE = typeof window === 'undefined';

// Network policy (exported so tests can tune it): bounded body size, bounded retries, global deadline.
export const NET = { retries: 2, backoffMs: 700, maxBytes: 4_000_000, maxRedirects: 3, deadline: 0, now: () => Date.now() };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A host we are willing to contact: a public-looking DNS name (no IP literals, ports, userinfo, localhost/internal suffixes).
export function isPublicHost(h) {
  h = String(h || '').trim().toLowerCase().replace(/\.$/, '');
  if (!h || h.length > 253 || !h.includes('.')) return false;
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(h)) return false;
  const tld = h.slice(h.lastIndexOf('.') + 1);
  if (!/^([a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(tld)) return false;   // numeric TLD ⇒ IPv4 literal
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|test|invalid|example|onion)$/.test(h)) return false;
  return true;
}
export function cleanHost(h) { h = String(h || '').trim().toLowerCase().replace(/\.$/, ''); return isPublicHost(h) ? h : ''; }
export function hostOf(u) { try { return new URL(u).host.toLowerCase(); } catch { return ''; } }

// http(s) URL without credentials, with a public host, of sane length
export function safeUrl(u, httpsOnly = false) {
  try {
    const s = String(u ?? ''); if (!s || s.length > 2000) return '';
    const x = new URL(s);
    if (!(x.protocol === 'https:' || (!httpsOnly && x.protocol === 'http:'))) return '';
    if (x.username || x.password || !isPublicHost(x.hostname)) return '';
    return x.href;
  } catch { return ''; }
}

// Remove control characters, bidi overrides/isolates, zero-width and tag characters, lone surrogates; clip by code points
const BAD = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB\u{E0000}-\u{E007F}]/gu;
export function cleanText(s, max = 500) {
  s = String(s ?? '').slice(0, max * 4 + 16).replace(BAD, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
  const a = Array.from(s); return (a.length > max ? a.slice(0, max).join('') : s).trim();
}
// counters: finite, non-negative, bounded (a hostile server cannot buy the top of the popular list)
export function num(x, max = 100000) { const n = typeof x === 'number' ? x : typeof x === 'string' && /^\d{1,12}$/.test(x) ? +x : 0; return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 0), max) : 0; }
// timestamps: ISO string or null (invalid, in the future, or older than ~13 months)
export function isoDate(x, now = NET.now()) {
  if (typeof x !== 'string' && typeof x !== 'number') return null;
  let v = x;
  if (typeof v === 'string') { v = v.trim(); if (/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(v)) v = v.replace(' ', 'T') + 'Z'; }
  const t = typeof v === 'number' ? v : Date.parse(v);
  if (!Number.isFinite(t) || t > now + 10 * 60e3 || t < now - 400 * 864e5) return null;
  return new Date(t).toISOString();
}

async function readBody(r, maxBytes) {
  const len = +r.headers?.get?.('content-length');
  if (len > maxBytes) throw Object.assign(new Error('too large'), { noRetry: true });
  if (!r.body?.getReader) return r.json();   // minimal fetch implementations
  const rd = r.body.getReader(), parts = []; let n = 0;
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    n += value.length; if (n > maxBytes) { try { await rd.cancel(); } catch {} throw Object.assign(new Error('too large'), { noRetry: true }); }
    parts.push(value);
  }
  const buf = new Uint8Array(n); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
  return JSON.parse(new TextDecoder().decode(buf));
}

async function request(url, init, timeout, o = {}) {
  const retries = o.retries ?? NET.retries, maxBytes = o.maxBytes ?? NET.maxBytes;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      if (NET.deadline && NET.now() > NET.deadline) throw Object.assign(new Error('deadline'), { noRetry: true });
      let u = String(url), method = init.method || 'GET', body = init.body, hops = 0, r;
      for (;;) {
        const x = new URL(u);
        if (x.protocol !== 'https:' || x.username || x.password || (x.port && x.port !== '443') || !isPublicHost(x.hostname))
          throw Object.assign(new Error('blocked url ' + x.host), { noRetry: true });
        r = await fetch(u, { ...init, method, body, redirect: IS_NODE ? 'manual' : 'follow', signal: AbortSignal.timeout(timeout) });
        if (IS_NODE && [301, 302, 303, 307, 308].includes(r.status) && r.headers?.get?.('location')) {
          if (++hops > NET.maxRedirects) throw Object.assign(new Error('too many redirects'), { noRetry: true });
          u = new URL(r.headers.get('location'), u).href;
          if (r.status !== 307 && r.status !== 308) { method = 'GET'; body = undefined; }
          continue;
        }
        break;
      }
      if (!r.ok) {
        const e = new Error(r.status + ' ' + url);
        if (r.status === 429 || r.status >= 500) { e.retryAfter = Math.min(8000, (+r.headers?.get?.('retry-after') || 0) * 1000); }
        else e.noRetry = true;
        throw e;
      }
      return await readBody(r, maxBytes);
    } catch (e) {
      lastErr = e;
      if (e.noRetry || e.name === 'TimeoutError' || e.name === 'AbortError' || e instanceof SyntaxError || attempt === retries) break;
      await sleep(e.retryAfter || NET.backoffMs * 2 ** attempt);
    }
  }
  throw lastErr;
}

export function getJSON(url, timeout = 12000, o = {}) {
  const headers = { accept: 'application/json' };
  if (IS_NODE) headers['user-agent'] = 'RO-portal/1.0 (+https://github.com/chiuta)';
  return request(url, { headers }, timeout, o);
}
export function postJSON(url, body, timeout = 12000, o = {}) {
  const headers = { accept: 'application/json', 'content-type': 'application/json' };
  if (IS_NODE) headers['user-agent'] = 'RO-portal/1.0 (+https://github.com/chiuta)';
  return request(url, { method: 'POST', headers, body: JSON.stringify(body) }, timeout, o);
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

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
export function htmlToText(html) {
  return String(html ?? '').slice(0, 20000)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (m, e) => ENT[e])
    .replace(/&#(\d{1,7});/g, (m, n) => { try { return String.fromCodePoint(+n); } catch { return ''; } })
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, n) => { try { return String.fromCodePoint(parseInt(n, 16)); } catch { return ''; } })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
// Markdown (Lemmy/Mbin bodies) → plain text
export function mdToText(md) {
  return htmlToText(String(md ?? '').slice(0, 20000)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '').replace(/^\s{0,3}>\s?/gm, '').replace(/(\*\*|__|~~|`{1,3})/g, ''));
}

// ---------- Romanian-language detection from text (declared language tags are unreliable) ----------
const STOP = {
  ro: 'și si sau este e sunt nu da dar care pentru din cu pe la un o unei unui unor ale al ai am are avem aveți au vă va vor ne se le lui lor său sale mai foarte acest această aceasta aceste acum azi ce cum când cand unde fost fi fie fiind nici deja doar chiar tot toate toți către catre spre prin după dupa până pana înainte inainte între intre despre fără fara într intr cât cat câte cate așa asa însă insa ci dacă daca decât decat poate pot putem vrea vreau sunteți suntem eu tu el ea noi voi ei ele meu mea tău ta lui noastră noastra voastră mele tale nostru vostru românia romania român română romani românesc romanesc românește romaneste dublat subtitrat ro lei ziua zile zi an ani luni săptămâna saptamana anul cei cea cel aceea acela iunie iulie ianuarie februarie martie aprilie septembrie octombrie noiembrie decembrie ati aveti faceti gasit gasi gasit parere incepatori incepe pas-cu-pas sa ca ar ma te mi ti ii cat cum ce ai vreti vrei avea face fac stiu stim vedeti vezi citeste citit scris unde azi maine ieri acum atunci deci totusi totuși oricum fiindca deoarece pentru ca cand dupa inainte imediat romana romanesc marți marti miercuri joi vineri sâmbătă sambata duminică duminica',
  en: 'the of and to in is that it for on with as was be by this are or from at an have has had not but they you we he she his her their our my your its which what when where who how why will would can could should may might do does did been being were am than then there here also just only more most very about into over after before out up down off all any some no yes if so because while these those them him us me one two new like get got make made see time year today video watch live',
  fr: 'le la les un une des du de et est en que qui dans pour pas sur au aux avec ce cette ces son sa ses il elle ils elles nous vous je tu on ne se mais ou où donc car plus très être avoir fait fait faire comme tout tous aussi sans sous entre par mon ma mes notre votre leur leurs quand comment pourquoi bien déjà encore',
  es: 'el la los las un una unos unas de del y en que es por con para no se su sus al lo como más pero sí ya o este esta estos estas ese esa muy también todo todos hay ser está están fue han ha he nos les me te mi tu entre sobre sin desde cuando donde quien porque así',
  it: 'il lo la i gli le un uno una di del della dei delle e è che in per con non si su da al alla ai come più ma anche o questo questa questi quello quella sono ha hanno essere molto tutto tutti nel nella nei sul sulla quando dove chi perché così già ancora',
  pt: 'o a os as um uma uns de do da dos das e é que em para por com não se seu sua seus suas ao aos como mais mas também ou este esta isso esse essa muito todo todos tem têm ser está estão foi já nos nas na no pelo pela quando onde quem porque então ainda',
  de: 'der die das den dem des ein eine einen einem einer und ist in zu mit von für auf nicht sich auch es an als bei aus nach wie wir sie er ich du ihr sind war wird werden hat haben kann oder aber noch nur über unter schon sehr wenn dann diese dieser dieses im am zum zur um durch gegen ohne',
  hu: 'a az egy és is nem hogy de ez azt van volt meg már még csak vagy mint el ki be fel le át rá ha mert vagyok vagyunk vannak lesz nagyon minden ami aki ahol amikor hanem szerint után előtt között alatt felett mellett kell lehet tudom magyar',
  tr: 'bir bu ve de da ile için ne çok daha en gibi var yok ama ben sen biz siz onlar olarak olan olduğu kadar sonra önce her hiç şey mi mı mu mü değil evet hayır neden nasıl nerede kim ise ki ya veya',
  nl: 'de het een en van in is dat op te voor met niet zijn aan er maar om ook als bij dan nog wel naar uit door over zo hij zij wij jullie ik je dit deze die dat wat wie waar hoe waarom',
  pl: 'i w z na do się nie to jest że o jak ale po co tak za od czy już tylko dla przez przed pod nad być był była było są będzie bardzo jeszcze który która które ten ta te tego tym',
  cs: 'a v ve se na je to že s z do pro jako ale po co tak od už jen před pod nad být byl byla bylo jsou bude velmi ještě který která které ten ta tento tato',
  eo: 'la kaj de en estas al por kun ne ĉi ĝi li ŝi ni vi ili mi tio tiu kiu kio kiel kial kie kiam ankaŭ sed aŭ ĉar nur jam tre pli plej ĉiu ĉio multe iu io ĉe sur sub inter dum antaŭ post pri el da ol',
  la: 'et in est non ad cum ut qui quae quod sed ab ex de per pro sunt esse erat sit atque aut vel nec etiam enim autem tamen quoque iam nunc hic haec hoc ille illa illud ipse ubi cur quomodo',
  sq: 'dhe në një të për me nga që është janë nuk si por ose ky kjo këta këto ai ajo ata ato unë ti ne ju kam ka kemi keni kanë shumë gjithë ishte do',
};
const ROSUF = /(ului|ilor|elor|arii|ării|ească|ești|ește|iunea|iunii|tății|tatii|ității|ațiile|atiile|ește)$/u;
const WORDS = new Map();
for (const [l, s] of Object.entries(STOP)) for (const w of new Set(s.split(/\s+/).filter(Boolean))) { const a = WORDS.get(w) || []; a.push(l); WORDS.set(w, a); }
const NONLATIN = /[Ͱ-ϿЀ-ԯ԰-֏֐-׿؀-ۿ܀-ࣿऀ-෿฀-໿က-႟Ⴀ-ჿᄀ-ᇿ぀-ヿ㐀-䶿一-鿿가-힯]/gu;
const CHARS = [
  ['ro', /[ăȘșȚț]/gu, 2.2], ['ro', /[Ţţ]/gu, 2.2], ['ro', /[Şş]/gu, 0.8], ['tr', /[Şş]/gu, 1.2], ['ro', /[âî]/giu, 0.6],
  ['fr', /[éèêëçàùœ]/giu, 0.8], ['es', /[ñ¿¡]/gu, 2], ['pt', /[ãõ]/giu, 1.5], ['de', /[ßäöü]/giu, 1], ['hu', /[őű]/giu, 3],
  ['tr', /[ğıİ]/gu, 3], ['pl', /[łąężśćńź]/giu, 2.5], ['cs', /[řěůťďň]/giu, 2.5], ['eo', /[ĉĝĥĵŝŭ]/giu, 3], ['sq', /ë/giu, 0.8],
];

export function detectLang(input) {
  let s = String(input || '').normalize('NFC')
    .replace(/https?:\/\/\S+/gi, ' ').replace(/\b[\w.-]+@[\w.-]+\.\w+\b/g, ' ').replace(/@\w+/g, ' ').replace(/[#_]/g, ' ');
  const letters = (s.match(/\p{L}/gu) || []).length;
  if (!letters) return { ro: false, lang: '', n: 0, conf: 0 };
  const nl = (s.match(NONLATIN) || []).length;
  if (nl / letters > 0.25) return { ro: false, lang: 'non-latin', n: letters, conf: 1 };
  const toks = s.toLowerCase().match(/\p{L}+/gu) || [];
  const sc = {};
  for (const t of toks) { const a = WORDS.get(t); if (a) for (const l of a) sc[l] = (sc[l] || 0) + 1 / a.length; }
  for (const [l, re, w] of CHARS) { const c = (s.match(re) || []).length; if (c) sc[l] = (sc[l] || 0) + Math.min(c, 4) * w; }
  let suf = 0; for (const t of toks) if (t.length >= 6 && ROSUF.test(t)) suf++;
  if (suf) sc.ro = (sc.ro || 0) + Math.min(suf, 3) * 0.8;
  const n = toks.length, ro = sc.ro || 0;
  let best = '', bv = 0;
  for (const [l, v] of Object.entries(sc)) if (l !== 'ro' && v > bv) { best = l; bv = v; }
  const need = n <= 3 ? 1.5 : n <= 8 ? 2 : 3;
  const yes = ro >= need && ro >= (ro >= 3 ? 1.2 : 1.5) * bv && (n < 6 || ro / n >= 0.1);
  return { ro: yes, lang: yes ? 'ro' : (bv > 0 ? best : ''), n, conf: Math.round((ro - bv) * 10) / 10, ro_score: Math.round(ro * 10) / 10, other: Math.round(bv * 10) / 10 };
}
// text has no linguistic evidence at all (names, numbers, emoji…): caller may fall back to host/declared-language priors
export const unscorable = (r) => !r.ro && r.n <= 5 && (r.lang === '' || r.lang === undefined) && r.lang !== 'non-latin';
// accept a text: strictly Romanian, or (declared Romanian AND from a host that is demonstrably Romanian) with weak-but-uncontradicted evidence
export function acceptRo(r, declared, trusted) {
  if (r.ro) return true;
  if (!declared || !trusted || r.lang === 'non-latin') return false;
  return unscorable(r) || (r.ro_score >= 0.9 && r.ro_score >= r.other);
}
export const isRomanian = (text) => detectLang(text).ro;
// hosts whose own content proves they are Romanian: >=2 strictly-Romanian items and >=40% of their sample
export function trustedHosts(items, getHost, getRo) {
  const st = new Map();
  for (const it of items) { const h = getHost(it); if (!h) continue; const x = st.get(h) || { ro: 0, n: 0 }; x.n++; if (getRo(it)) x.ro++; st.set(h, x); }
  const out = new Set(); for (const [h, x] of st) if (x.ro >= 2 && x.ro / x.n >= 0.4) out.add(h);
  return { trusted: out, stats: st };
}


export const CONFIG = {
  lang: 'ro',
  joinMastodon: 'https://api.joinmastodon.org',
  // Romanian instances that are always listed while they answer.
  seeds: ['mstdn.ro', 'social.5th.ro', 'feddit.ro', 'peertube.ro'],
  // Hosts seen in earlier runs: only candidates (checked every run, listed under the normal rules).
  bootstrap: ['social.edist.ro', 'mstdn.ikebuku.ro', 'activitypub.ro', 'member.ro', 'social.hodos.ro', 'mastodon.proquality.ro', 'misskey.potp.ro', 'calendar.layerze.ro', 'lemmy.minecloud.ro', 'friendica.minecloud.ro', 'pleroma.minecloud.ro'],
  // Servers whose public peer lists we scan for Romanian (.ro) hosts running ANY Fediverse software.
  peerSources: ['mstdn.ro', 'social.5th.ro', 'social.edist.ro', 'mastodon.proquality.ro', 'mastodon.social', 'mastodon.online', 'mstdn.social', 'fosstodon.org'],
  lemmyPeerSources: ['feddit.ro'],
  misskeySources: ['misskey.io', 'misskey.potp.ro'],     // federation/instances?host=.ro
  extraLists: ['https://data.lemmyverse.net/data/instance.min.json'],   // any JSON list that mentions hosts; only .ro hosts are kept
  peerTubeDirectory: 'https://instances.joinpeertube.org/api/v1/instances?count=100&healthy=true&search=.ro',
  tagHosts: ['mastodon.social', 'mastodon.online'],
  tags: ['romania', 'bucuresti', 'limbaromana'],
  newestCount: 30,
  popularCount: 15,
  perPlatformMin: 3,       // every platform that has Romanian content is represented in each list
  perAuthor: 2, perHostNewest: 8, perHostPopular: 5,
  popularDays: [2, 7, 30],
  maxInstances: 120,
  maxPeers: 200000,
  maxFails: 3,             // a known host is forgotten only after this many consecutive failed runs
  budgetMs: 14 * 60e3,     // whole collection must finish within this time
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

const arr = (x, max = 500) => (Array.isArray(x) ? x.slice(0, max) : []);
const str = (x, max = 120) => cleanText(typeof x === 'string' || typeof x === 'number' ? x : '', max);
const swName = (x) => String(typeof x === 'string' ? x : '').toLowerCase().replace(/[^a-z0-9._* -]/g, '').slice(0, 40);

async function nodeInfo(host) {
  const tryHrefs = [];
  try {
    const wk = await getJSON(`https://${host}/.well-known/nodeinfo`, 8000);
    const links = arr(wk.links, 20).map((l) => (typeof l?.href === 'string' ? l.href : '')).filter(Boolean);
    const good = links.filter((h) => { const x = hostOf(h); return x === host || x.endsWith('.' + host) || host.endsWith('.' + x); });   // same site only
    tryHrefs.push(...good.sort((a, b) => (/2\.[01]$/.test(b) ? 1 : 0) - (/2\.[01]$/.test(a) ? 1 : 0)));
  } catch {}
  for (const p of ['/nodeinfo/2.1', '/nodeinfo/2.0', '/nodeinfo/2.0.json']) tryHrefs.push(`https://${host}${p}`);
  let lastErr = new Error('nodeinfo');
  for (const href of new Set(tryHrefs)) {
    try {
      const j = await getJSON(href, 8000);
      const name = swName(j?.software?.name);
      if (!name) throw new Error('nodeinfo: no software');
      return {
        name, version: cleanText(j.software?.version, 30),
        users: [j.usage?.users?.activeMonth, j.usage?.users?.activeHalfyear, j.usage?.users?.total].map((v) => (Number.isFinite(+v) && v !== null ? num(v, 1e9) : null)).find((v) => v !== null) ?? null,
        open: typeof j.openRegistrations === 'boolean' ? j.openRegistrations : undefined,
      };
    } catch (e) { lastErr = e; }
  }
  // last resort: a Mastodon-compatible API without NodeInfo
  try {
    const j = await getJSON(`https://${host}/api/v1/instance`, 8000);
    if (j && typeof j === 'object' && (j.uri || j.domain) && j.version) return { name: 'mastodon', version: cleanText(j.version, 30), users: null, open: undefined };
  } catch {}
  throw lastErr;
}

async function checkInstance(host) {
  const ni = await nodeInfo(host);
  const family = FAMILY[ni.name] || 'other';
  let title = host, signup = ni.open === true ? 'open' : ni.open === false ? 'closed' : '';
  try {
    if (family === 'mastodon') {
      const j = await getJSON(`https://${host}/api/v2/instance`, 8000).catch(() => getJSON(`https://${host}/api/v1/instance`, 8000));
      title = str(j.title, 80) || host;
      const r = j.registrations;
      if (r && typeof r === 'object') signup = r.enabled ? (r.approval_required ? 'approval' : 'open') : 'closed';
      else if (typeof r === 'boolean') signup = r ? (j.approval_required ? 'approval' : 'open') : 'closed';
    } else if (family === 'lemmy') {
      const j = await lemmyApi(host, '/site', 8000);
      title = str(j.site_view?.site?.name, 80) || host;
      const m = j.site_view?.local_site?.registration_mode;
      signup = m === 'Open' ? 'open' : m === 'RequireApplication' ? 'approval' : 'closed';
    } else if (family === 'peertube') {
      const j = await getJSON(`https://${host}/api/v1/config`, 8000);
      title = str(j.instance?.name, 80) || host;
      signup = j.signup?.allowed ? (j.signup?.requiresApproval ? 'approval' : 'open') : 'closed';
    } else if (family === 'misskey') {
      const j = await postJSON(`https://${host}/api/meta`, { detail: false }, 8000);
      title = str(j.name, 80) || host;
    }
  } catch {}
  return { host, name: title, software: pretty(ni.name), family, version: ni.version, users: ni.users, signup, up: true, url: `https://${host}/` };
}

// Lemmy 0.19 serves /api/v3; newer releases /api/v4 — try both
async function lemmyApi(host, path, timeout = 10000) {
  try { return await getJSON(`https://${host}/api/v3${path}`, timeout); }
  catch (e) { try { return await getJSON(`https://${host}/api/v4${path}`, timeout); } catch { throw e; } }
}

function mkPost(platform, o, via) {
  const url = safeUrl(o.url); if (!url) return null;
  const createdAt = isoDate(o.createdAt); if (!createdAt) return null;
  const img = o.image ? safeUrl(o.image, true) : '';
  return {
    id: cleanText(o.id || url, 300) || url, platform, url, createdAt, title: cleanText(o.title, 200),
    text: cleanText(o.text, 500),
    author: { name: cleanText(o.name, 80), acct: cleanText(String(o.acct ?? '').replace(/\s+/g, ''), 120), avatar: safeUrl(o.avatar, true), url: safeUrl(o.authorUrl) },
    favs: num(o.favs), boosts: num(o.boosts), replies: num(o.replies),
    declared: o.declared === undefined ? null : o.declared, host: hostOf(url), via: via || hostOf(url),
    image: img ? { url: img, alt: cleanText(o.alt, 200) } : null,
  };
}

const isRoTag = (l) => typeof l === 'string' && /^ro([-_]|$)/i.test(l);

function fromMastodon(s, via, platform) {
  if (!s || typeof s !== 'object' || s.reblog || s.in_reply_to_id || s.sensitive || s.spoiler_text) return null;
  if (s.visibility && s.visibility !== 'public') return null;
  if (s.account?.bot) return null;
  const text = htmlToText(s.content);
  if (cleanText(text, 600).length < 12) return null;
  const declared = s.language ? isRoTag(s.language) : null;
  const a = s.account || {};
  const accts = String(a.acct ?? '');
  const acct = accts.includes('@') ? accts : `${accts}@${via}`;
  const img = arr(s.media_attachments, 10).find((m) => m?.type === 'image' && safeUrl(m.preview_url, true));
  return mkPost(platform, {
    id: s.uri, url: s.url || s.uri, createdAt: s.created_at, text, name: a.display_name || a.username, acct,
    avatar: a.avatar_static || a.avatar, authorUrl: a.url, favs: s.favourites_count, boosts: s.reblogs_count, replies: s.replies_count,
    image: img?.preview_url, alt: img?.description, declared,
  }, via);
}

function fromMisskey(n, via) {
  if (!n || typeof n !== 'object' || n.renoteId || n.replyId || n.cw || n.visibility !== 'public' || n.user?.isBot) return null;
  const text = cleanText(n.text, 600);
  if (text.length < 12) return null;
  const u = n.user || {};
  const uh = cleanHost(u.host);
  const acct = `${str(u.username, 60)}@${uh || via}`;
  const f = arr(n.files, 10).find((x) => String(x?.type || '').startsWith('image/') && !x.isSensitive);
  const rx = Object.values(n.reactions && typeof n.reactions === 'object' ? n.reactions : {}).slice(0, 200).reduce((a, b) => a + num(b), 0);
  return mkPost('Misskey', {
    id: `misskey:${via}:${str(n.id, 40)}`, url: n.url || n.uri || `https://${via}/notes/${encodeURIComponent(str(n.id, 40))}`, createdAt: n.createdAt, text,
    name: u.name || u.username, acct, avatar: u.avatarUrl, favs: rx, boosts: n.renoteCount, replies: n.repliesCount,
    image: f?.thumbnailUrl || f?.url, alt: f?.comment,
  }, via);
}

function fromLemmy(pv, via, langId) {
  const p = pv?.post; if (!p || typeof p !== 'object' || p.removed || p.deleted || p.nsfw || pv.community?.nsfw) return null;
  if (langId != null && p.language_id !== langId) return null;
  const c = pv.creator || {}, comm = pv.community || {}, cnt = pv.counts || {};
  const post = mkPost('Lemmy', {
    id: p.ap_id, url: p.ap_id, createdAt: p.published, title: p.name, text: mdToText(p.body),
    name: c.display_name || c.name, acct: `${str(c.name, 60)}@${cleanHost(hostOf(c.actor_id)) || via}`,
    avatar: c.avatar, authorUrl: c.actor_id, favs: cnt.upvotes ?? p.upvotes ?? p.score, replies: cnt.comments ?? p.comments,
    image: p.thumbnail_url, declared: langId != null ? true : null,
  }, via);
  if (post) post.community = cleanText(comm.title || comm.name, 80);
  return post;
}

function fromMbin(e, via) {
  if (!e || typeof e !== 'object' || e.isAdult || !isRoTag(e.lang)) return null;
  const u = e.user || {};
  return mkPost('Mbin', {
    id: e.apId || e.url, url: e.apId || `https://${via}/m/${encodeURIComponent(str(e.magazine?.name, 60))}/t/${encodeURIComponent(str(e.entryId, 20))}`, createdAt: e.createdAt,
    title: e.title, text: mdToText(e.body), name: u.name, acct: `${str(u.username || u.name, 60)}@${via}`,
    avatar: u.avatar?.storageUrl, favs: e.favourites, boosts: e.uv, replies: e.numComments, image: e.image?.storageUrl, declared: true,
  }, via);
}

const under = (base, p) => (typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') ? base + p : '');
function fromPeerTube(v, via) {
  if (!v || typeof v !== 'object' || v.nsfw || v.language?.id !== CONFIG.lang) return null;
  const base = `https://${via}`, tags = arr(v.tags, 10).filter((x) => typeof x === 'string');
  const sid = str(v.shortUUID, 40); if (!/^[A-Za-z0-9]+$/.test(sid)) return null;
  const ch = v.channel || {};
  return mkPost('PeerTube', {
    id: `${base}/w/${sid}`, url: `${base}/w/${sid}`, createdAt: v.publishedAt, title: v.name,
    text: `${htmlToText(v.description || '')} ${tags.map((x) => '#' + x.replace(/\s+/g, '')).join(' ')}`.trim(), name: ch.displayName || v.account?.displayName,
    acct: `${str(ch.name || v.account?.name, 60)}@${cleanHost(ch.host) || via}`, avatar: under(base, ch.avatars?.[0]?.path),
    favs: v.likes, replies: v.comments, boosts: Math.round(num(v.views, 1e8) / 50), image: under(base, v.thumbnailPath), declared: true,
  }, via);
}

const score = (p) => p.favs + 2 * p.boosts + p.replies;

async function jobsFor(inst) {
  const h = inst.host, out = [];
  const cap = (list, fn) => arr(list, 200).map(fn);
  if (inst.family === 'mastodon') {
    for (const p of ['/api/v1/timelines/public?local=true&limit=40', '/api/v1/timelines/public?remote=true&limit=40', '/api/v1/trends/statuses?limit=20'])
      out.push(async () => cap(await getJSON(`https://${h}${p}`, 10000), (s) => fromMastodon(s, h, inst.software)));
  } else if (inst.family === 'misskey') {
    out.push(async () => cap(await postJSON(`https://${h}/api/notes/local-timeline`, { limit: 40, withFiles: false }, 10000), (n) => fromMisskey(n, h)));
  } else if (inst.family === 'lemmy') {
    out.push(async () => {
      const site = await lemmyApi(h, '/site');
      const langId = arr(site.all_languages, 300).find((l) => l?.code === CONFIG.lang)?.id ?? null;
      const rs = [];
      for (const s of ['New', 'TopDay', 'TopWeek', 'TopMonth']) {
        try { rs.push(...cap((await lemmyApi(h, `/post/list?type_=Local&sort=${s}&limit=40`)).posts, (pv) => fromLemmy(pv, h, langId))); } catch (e) { if (!rs.length) throw e; }
      }
      return rs;
    });
  } else if (inst.family === 'mbin') {
    out.push(async () => cap((await getJSON(`https://${h}/api/entries?sort=newest&perPage=40&lang=ro`, 10000)).items, (e) => fromMbin(e, h)));
  } else if (inst.family === 'peertube') {
    out.push(async () => cap((await getJSON(`https://${h}/api/v1/videos?languageOneOf=ro&nsfw=false&sort=-publishedAt&count=25&isLocal=true`, 10000)).data, (v) => fromPeerTube(v, h)));
    out.push(async () => cap((await getJSON(`https://${h}/api/v1/videos?languageOneOf=ro&nsfw=false&sort=-trending&count=15&isLocal=true`, 10000)).data, (v) => fromPeerTube(v, h)));
  }
  return out;
}

// per-platform normalised popularity: raw engagement is not comparable across platforms (Lemmy votes vs. Mastodon favourites)
function normalisePopularity(items) {
  const g = new Map();
  for (const p of items) { const l = g.get(p.platform) || []; l.push(p); g.set(p.platform, l); }
  for (const l of g.values()) {
    l.sort((a, b) => score(b) - score(a));
    l.forEach((p, i) => { p.ns = 0.5 * ((l.length - i) / l.length) + 0.5 * Math.min(1, Math.log10(1 + score(p)) / 3); });
  }
}

// pick `n` posts by `cmp`: every platform present gets >= `min` posts, and no author/host can flood the list
function pickDiverse(items, n, cmp, min, perAuthor, perHost) {
  const ca = new Map(), ch = new Map();
  const sorted = [...items].sort(cmp).filter((p) => {
    const ka = (p.author.acct || p.author.url || p.id).toLowerCase(), kh = p.host;
    const a = (ca.get(ka) || 0) + 1, h = (ch.get(kh) || 0) + 1;
    if (a > perAuthor || h > perHost) return false;
    ca.set(ka, a); ch.set(kh, h); return true;
  });
  const chosen = new Set(), byP = new Map();
  for (const p of sorted) { const l = byP.get(p.platform) || []; l.push(p); byP.set(p.platform, l); }
  const q = Math.min(min, Math.max(1, Math.floor(n / Math.max(byP.size, 1))));
  for (const l of byP.values()) l.slice(0, q).forEach((p) => chosen.add(p));
  for (const p of sorted) { if (chosen.size >= n) break; chosen.add(p); }
  return [...chosen].sort(cmp).slice(0, n);
}

// hosts mentioned in any JSON: keep only the .ro ones
function extractRoHosts(j, out = new Set(), depth = 0, seen = { n: 0 }) {
  if (depth > 6 || seen.n++ > 400000) return out;
  if (typeof j === 'string') { const h = cleanHost(j.replace(/^https?:\/\//i, '').split(/[\/?#]/)[0]); if (h.endsWith('.ro')) out.add(h); }
  else if (Array.isArray(j)) for (const x of j) extractRoHosts(x, out, depth + 1, seen);
  else if (j && typeof j === 'object') for (const k of ['domain', 'host', 'url', 'name', 'instance', 'domains', 'instances', 'data', 'items', 'servers', 'federated_instances', 'linked']) if (k in j) extractRoHosts(j[k], out, depth + 1, seen);
  return out;
}

export async function collect(opts = {}) {
  const errors = [], now = Date.now(), nowIso = new Date(now).toISOString();
  const live = typeof window !== 'undefined';          // browser fallback: smaller budget
  NET.deadline = now + (opts.budgetMs ?? (live ? 45e3 : CONFIG.budgetMs));
  const maxInstances = live ? 30 : CONFIG.maxInstances;
  const err = (m) => { if (errors.length < 60) errors.push(String(m).slice(0, 200)); };
  try {
  // previous state: instances shown + hosts to keep re-checking
  const prev = opts.prev || null;
  const known = new Map();       // host -> { lastSeen, fails, software }
  for (const [h, v] of Object.entries(prev?.knownHosts || {})) { const x = cleanHost(h); if (x && v && num(v.fails, 99) < CONFIG.maxFails) known.set(x, { lastSeen: typeof v.lastSeen === 'string' ? v.lastSeen : '', fails: num(v.fails, 99), software: str(v.software, 30) }); }
  const prevInst = new Map();
  for (const i of arr(prev?.instances, 500)) { const x = cleanHost(i?.host); if (x) { prevInst.set(x, i); if (!known.has(x)) known.set(x, { lastSeen: prev.generatedAt || '', fails: 0, software: str(i.software, 30) }); } }
  for (const h of opts.prevHosts || []) { const x = cleanHost(h); if (x && !known.has(x)) known.set(x, { lastSeen: '', fails: 0, software: '' }); }

  // 1) discover candidate hosts: seeds, known hosts, joinmastodon, .ro hosts in peer lists, directories
  const cand = new Set(), viaDir = new Set();
  const add = (h, dir) => { const x = cleanHost(h); if (x && !cand.has(x)) { cand.add(x); if (dir) viaDir.add(x); } };
  CONFIG.seeds.forEach((h) => add(h));
  for (const h of known.keys()) add(h);
  CONFIG.bootstrap.forEach((h) => add(h));
  const roOnly = (h) => cleanHost(h).endsWith('.ro');
  const sources = [
    ['joinmastodon', async () => {
      let ok = false;
      for (const p of ['/servers?language=ro', '/v1/servers?language=ro', '/servers?language=ro&category=general', '/servers?country=RO']) {
        try { const j = await getJSON(CONFIG.joinMastodon + p, 15000); arr(j, 1000).forEach((s) => add(s?.domain)); ok = true; } catch (e) { err('joinmastodon' + p + ': ' + e.message); }
      }
      if (!ok) throw new Error('joinmastodon: all paths failed');
    }],
    ...CONFIG.peerSources.map((h) => [`peers ${h}`, async () => { arr(await getJSON(`https://${h}/api/v1/instance/peers`, 30000, { maxBytes: 40e6, retries: 1 }), CONFIG.maxPeers).filter((x) => typeof x === 'string' && roOnly(x)).forEach((x) => add(x)); }]),
    ...CONFIG.lemmyPeerSources.map((h) => [`lemmy peers ${h}`, async () => { const j = await lemmyApi(h, '/federated_instances', 20000); arr(j.federated_instances?.linked, 100000).forEach((i) => { if (roOnly(i?.domain)) add(i.domain); }); }]),
    ...CONFIG.misskeySources.map((h) => [`misskey ${h}`, async () => { for (const x of extractRoHosts(await postJSON(`https://${h}/api/federation/instances`, { host: '.ro', limit: 100 }, 20000, { maxBytes: 10e6 }))) add(x); }]),
    ...CONFIG.extraLists.map((u) => [`list ${hostOf(u)}`, async () => { for (const x of extractRoHosts(await getJSON(u, 30000, { maxBytes: 60e6, retries: 1 }))) add(x); }]),
    ['peertube directory', async () => { arr((await getJSON(CONFIG.peerTubeDirectory, 20000)).data, 1000).forEach((i) => add(i?.host, true)); }],
  ];
  const nOk = { n: 0 };
  await pool(sources, 6, async ([name, fn]) => { try { await fn(); nOk.n++; } catch (e) { err('discovery ' + name + ': ' + e.message); } });

  const check = async (host) => { try { return { ok: true, i: await checkInstance(host) }; } catch (e) { return { ok: false, host, e: e.message }; } };
  const list = [...cand].slice(0, maxInstances);
  const checked = (await pool(list, 10, check)).filter(Boolean);
  const instances = [], newKnown = new Map(known);
  let failedChecks = 0;
  for (const r of checked) {
    if (r.ok) { instances.push(r.i); newKnown.set(r.i.host, { lastSeen: nowIso, fails: 0, software: r.i.software }); }
    else {
      failedChecks++;
      const k = known.get(r.host);
      if (k) {   // known host that failed this run: keep it (shown as before) until it has failed maxFails runs in a row
        const fails = k.fails + 1;
        if (fails >= CONFIG.maxFails) newKnown.delete(r.host); else { newKnown.set(r.host, { ...k, fails }); if (prevInst.has(r.host)) instances.push({ ...prevInst.get(r.host), stale: true, fails }); }
      }
      if (failedChecks <= 12) err(`check ${r.host}: ${r.e}`);
    }
  }
  instances.sort((a, b) => num(b.users, 1e9) - num(a.users, 1e9));

  // 2) posts from every platform we can read
  const raw = [];
  const gather = async (insts, extraJobs = []) => {
    const jobs = [];
    for (const i of insts) if (!i.stale) jobs.push(...await jobsFor(i));
    jobs.push(...extraJobs);
    for (const r of await pool(jobs, 10, (j) => j())) if (r) raw.push(...r.filter(Boolean));
  };
  await gather(instances, CONFIG.tagHosts.flatMap((h) => CONFIG.tags.map((t) => async () => arr(await getJSON(`https://${h}/api/v1/timelines/tag/${encodeURIComponent(t)}?limit=40`, 10000), 200).map((s) => fromMastodon(s, h, 'Mastodon')))));

  // 2b) discovery from content: .ro hosts that authored Romanian posts but were not known yet
  const have = new Set(instances.map((i) => i.host));
  const extra = [...new Set(raw.filter((p) => p.host.endsWith('.ro') && !have.has(p.host) && detectLang(`${p.title}. ${p.text}`).ro).map((p) => p.host))].slice(0, 20);
  if (extra.length) {
    const more = (await pool(extra, 8, check)).filter((r) => r?.ok).map((r) => r.i);
    for (const i of more) { instances.push(i); newKnown.set(i.host, { lastSeen: nowIso, fails: 0, software: i.software }); }
    await gather(more);
  }

  // language verification: declared language tags (and .ro domains) are unreliable, so every post is also judged by its own text
  const seen = new Set();
  const all = raw.filter((p) => !seen.has(p.id) && seen.add(p.id));
  for (const p of all) p.r = detectLang(`${p.title || ''}. ${p.text || ''}`);
  // a host earns trust only through content it serves itself (a hostile server cannot vouch for someone else's domain)
  const own = (p) => p.host === p.via;
  const { trusted } = trustedHosts(all, (p) => (own(p) ? p.host : ''), (p) => p.r.ro);
  const keep = (p) => p.declared !== false && acceptRo(p.r, p.declared === true, own(p) && (trusted.has(p.host) || p.host.endsWith('.ro')));
  const ok = all.filter(keep);
  const rejected = all.length - ok.length;
  const verified = new Map();
  for (const p of ok) if (own(p)) verified.set(p.host, (verified.get(p.host) || 0) + 1);
  const dupKey = (p) => (p.title + p.text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 80);
  const seenT = new Set();
  const uniq = ok.filter((p) => { const k = dupKey(p); if (!k || seenT.has(k)) return false; seenT.add(k); return true; });

  const shown = instances.filter((i) => !/relay/i.test(i.software) && !/^relay/.test(i.host) && (
    i.stale || CONFIG.seeds.includes(i.host) || (verified.get(i.host) || 0) >= (viaDir.has(i.host) && !i.host.endsWith('.ro') ? 3 : 1)
    || (i.host.endsWith('.ro') && !viaDir.has(i.host) && num(i.users, 1e9) > 0)));
  for (const i of shown) { if (!i.stale) i.roPosts = verified.get(i.host) || 0; }

  const byNew = (a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? -1 : 1);
  const newest = pickDiverse(uniq, CONFIG.newestCount, byNew, CONFIG.perPlatformMin, CONFIG.perAuthor, CONFIG.perHostNewest);
  normalisePopularity(uniq);
  const byPop = (a, b) => b.ns - a.ns || byNew(a, b);
  let popular = [], popularDays = CONFIG.popularDays[0];
  for (const d of CONFIG.popularDays) {
    popularDays = d;
    popular = pickDiverse(uniq.filter((p) => now - Date.parse(p.createdAt) <= d * 864e5 && score(p) > 0), CONFIG.popularCount, byPop, CONFIG.perPlatformMin, CONFIG.perAuthor, CONFIG.perHostPopular);
    if (popular.length >= 8) break;
  }
  const tc = new Map();
  for (const p of uniq) for (const m of new Set((p.text + ' ' + p.title).toLowerCase().match(/#[\p{L}\p{N}_]{3,40}/gu) || [])) tc.set(m.slice(1), (tc.get(m.slice(1)) || 0) + 1);
  const tags = [...tc.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 24);
  const videos = uniq.filter((p) => p.platform === 'PeerTube').sort(byNew).slice(0, 12);
  const postCounts = Object.create(null);
  for (const p of uniq) postCounts[p.platform] = (postCounts[p.platform] || 0) + 1;
  const strip = (p) => { delete p.r; delete p.declared; delete p.ns; delete p.via; return p; };
  [...newest, ...popular, ...videos].forEach(strip);
  const platforms = Object.create(null);
  for (const i of shown) platforms[i.software] = (platforms[i.software] || 0) + 1;

  // forget hosts that are not on the list any more only through the fail counter; cap the registry
  const knownHosts = Object.fromEntries([...newKnown.entries()].sort((a, b) => (b[1].lastSeen < a[1].lastSeen ? -1 : 1)).slice(0, 400));
  const discovery = { candidates: list.length, checked: checked.length, up: instances.length - instances.filter((i) => i.stale).length, failed: failedChecks, sourcesOk: nOk.n, sources: sources.length, posts: all.length };
  return { schema: 3, generatedAt: nowIso, lang: CONFIG.lang, popularDays, platforms: { ...platforms }, postCounts: { ...postCounts }, tags, videos, instances: shown, knownHosts, discovery, rejected, newest, popular, errors };
  } finally { NET.deadline = 0; }
}
