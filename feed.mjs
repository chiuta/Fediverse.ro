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
    declared: o.declared === undefined ? null : o.declared, host: hostOf(url),
    image: o.image ? { url: safeUrl(o.image), alt: String(o.alt || '').slice(0, 200) } : null,
  };
}

function fromMastodon(s, via, platform, roHost) {
  if (!s || s.reblog || s.in_reply_to_id || s.sensitive || s.spoiler_text) return null;
  if (s.visibility && s.visibility !== 'public') return null;
  if (s.account?.bot) return null;
  const text = htmlToText(s.content);
  if (text.length < 12) return null;
  const declared = s.language ? s.language === CONFIG.lang : null;
  const a = s.account || {};
  const acct = String(a.acct || '').includes('@') ? a.acct : `${a.acct}@${via}`;
  const img = (s.media_attachments || []).find((m) => m.type === 'image' && safeUrl(m.preview_url));
  return mkPost(platform, {
    id: s.uri, url: s.url || s.uri, createdAt: s.created_at, text, name: a.display_name || a.username, acct,
    avatar: a.avatar_static || a.avatar, authorUrl: a.url, favs: s.favourites_count, boosts: s.reblogs_count, replies: s.replies_count,
    image: img?.preview_url, alt: img?.description, declared,
  });
}

function fromMisskey(n, via) {
  if (!n || n.renoteId || n.replyId || n.cw || n.visibility !== 'public' || n.user?.isBot) return null;
  const text = String(n.text || '').trim();
  if (text.length < 12) return null;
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
  if (langId != null && p.language_id !== langId) return null;
  const c = pv.creator || {}, comm = pv.community || {};
  const post = mkPost('Lemmy', {
    id: p.ap_id, url: p.ap_id, createdAt: String(p.published).endsWith('Z') ? p.published : p.published + 'Z', title: p.name,
    text: htmlToText(p.body || ''), name: c.display_name || c.name, acct: `${c.name}@${hostOf(c.actor_id) || via}`,
    avatar: c.avatar, authorUrl: c.actor_id, favs: pv.counts?.upvotes, replies: pv.counts?.comments, image: p.thumbnail_url, declared: langId != null ? true : null,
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
    avatar: u.avatar?.storageUrl, favs: e.favourites, boosts: e.uv, replies: e.numComments, image: e.image?.storageUrl, declared: true,
  });
}

function fromPeerTube(v, via) {
  if (!v || v.nsfw || v.language?.id !== CONFIG.lang) return null;
  const base = `https://${via}`;
  return mkPost('PeerTube', {
    id: v.url || `${base}/w/${v.shortUUID}`, url: `${base}/w/${v.shortUUID}`, createdAt: v.publishedAt, title: v.name,
    text: (v.tags || []).length ? `${v.description || ''} ${(v.tags || []).map((x) => '#' + x).join(' ')}`.trim() : (v.description || ''), name: v.channel?.displayName || v.account?.displayName,
    acct: `${v.channel?.name || v.account?.name}@${v.channel?.host || via}`, avatar: v.channel?.avatars?.[0]?.path && base + v.channel.avatars[0].path,
    favs: v.likes, replies: v.comments, boosts: v.views ? Math.round(v.views / 50) : 0, image: v.thumbnailPath && base + v.thumbnailPath, declared: true,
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
function pickDiverse(items, n, cmp, min, perAuthor = 2) {
  const cnt = new Map();
  const sorted = [...items].sort(cmp).filter((p) => { const k = p.author.acct || p.author.url || p.id; const c = (cnt.get(k) || 0) + 1; cnt.set(k, c); return c <= perAuthor; }), chosen = new Set(), byP = new Map();
  for (const p of sorted) { const l = byP.get(p.platform) || []; l.push(p); byP.set(p.platform, l); }
  const platforms = [...byP.keys()], q = Math.min(min, Math.max(1, Math.floor(n / Math.max(platforms.length, 1))));
  for (const l of byP.values()) l.slice(0, q).forEach((p) => chosen.add(p));
  for (const p of sorted) { if (chosen.size >= n) break; chosen.add(p); }
  return [...chosen].sort(cmp).slice(0, n);
}

export async function collect(opts = {}) {
  const errors = [], now = Date.now();

  // 1) discover candidate hosts: seeds, joinmastodon, .ro hosts in peer lists, PeerTube directory
  const cand = new Set(CONFIG.seeds), viaDir = new Set();
  const add = (h, dir) => { h = cleanHost(h); if (h && !cand.has(h)) { cand.add(h); if (dir) viaDir.add(h); } };
  (opts.prevHosts || []).forEach((h) => add(h));
  const T = (name, fn) => async () => { try { return await fn(); } catch (e) { errors.push(name + ': ' + e.message); } };
  const found = await pool([
    async () => { for (const p of ['/servers?language=ro', '/v1/servers?language=ro']) { try { arr(await getJSON(CONFIG.joinMastodon + p, 15000)).forEach((s) => add(s.domain)); return; } catch (e) { errors.push('joinmastodon: ' + e.message); } } },
    ...CONFIG.peerSources.map((h) => async () => { arr(await getJSON(`https://${h}/api/v1/instance/peers`, 25000)).slice(0, CONFIG.maxPeers).filter((x) => typeof x === 'string' && x.toLowerCase().endsWith('.ro')).forEach(add); }),
    ...CONFIG.lemmyPeerSources.map((h) => async () => { const j = await getJSON(`https://${h}/api/v3/federated_instances`, 20000); arr(j.federated_instances?.linked).forEach((i) => { if (String(i.domain).toLowerCase().endsWith('.ro')) add(i.domain); }); }),
    async () => { const j = await getJSON(CONFIG.peerTubeDirectory, 20000); arr(j.data).forEach((i) => add(i.host, true)); },
  ].map((fn, k) => T('discovery#' + k, fn)), 5, (f) => f());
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

  // language verification: declared language tags (and .ro domains) are unreliable, so every post is also judged by its own text
  for (const p of all) p.r = detectLang(`${p.title || ''}. ${p.text || ''}`);
  const { trusted } = trustedHosts(all, (p) => p.host, (p) => p.r.ro);
  const keep = (p) => p.declared !== false && acceptRo(p.r, p.declared === true, trusted.has(p.host) || p.host.endsWith('.ro'));
  const rejected = all.filter((p) => !keep(p)).length;
  const verified = new Map();
  const ok = all.filter(keep);
  for (const p of ok) verified.set(p.host, (verified.get(p.host) || 0) + 1);
  all.length = 0; all.push(...ok);
  const dupKey = (p) => (p.title + p.text).toLowerCase().replace(/\W+/g, '').slice(0, 80);
  const seenT = new Set(); const uniq = all.filter((p) => { const k = dupKey(p); if (!k || seenT.has(k)) return false; seenT.add(k); return true; });
  all.length = 0; all.push(...uniq);

  const shown = instances.filter((i) => !/relay/i.test(i.software) && !/relay/.test(i.host.split('.')[0]) && (
    CONFIG.seeds.includes(i.host) || (verified.get(i.host) || 0) >= (viaDir.has(i.host) && !i.host.endsWith('.ro') ? 3 : 1)
    || (i.host.endsWith('.ro') && !viaDir.has(i.host) && (i.users | 0) > 0)));
  for (const i of shown) i.roPosts = verified.get(i.host) || 0;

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
  for (const p of [...newest, ...popular]) { delete p.r; delete p.declared; }
  const platforms = {};
  for (const i of shown) platforms[i.software] = (platforms[i.software] || 0) + 1;
  return { schema: 2, generatedAt: new Date(now).toISOString(), lang: CONFIG.lang, popularDays, platforms, postCounts, tags, videos, instances: shown, rejected, newest, popular, errors };
}
