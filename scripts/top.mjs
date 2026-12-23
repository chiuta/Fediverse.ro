// Cel mai bun conținut public din Fediverse → top/data.json. Lista de servere: FediDB (https://fedidb.com).
import { createHash } from 'node:crypto';
import { readFile, writeFile, rename, mkdir, readdir, unlink } from 'node:fs/promises';
import { NET, getJSON, postJSON, pool, htmlToText, mdToText, cleanText, safeUrl, cleanHost, hostOf, isoDate, num } from '../feed.mjs';
import { langOf, writePages } from './pages.mjs';
import { isClean, optedOut } from '../filter.mjs';
import { writeVideoFeed } from './rss.mjs';

const OUT = new URL('../top/data.json', import.meta.url);
const UA = { 'user-agent': 'RO-portal/1.0 (+https://github.com/chiuta)' };
const PAGES = 2000, PER_LANG = 100, MIN_ITEMS = 12, MIN_SCORE = 5, MAX_AGE = 72 * 36e5;
// servere excluse: conținut pentru adulți sau ură
const BLOCK = /(nsfw|porn|hentai|lewd|xxx|sex|spinster|poa\.st|gleasonator|kiwifarms|tankie|pocketnet|baraag|pawoo)/i;
const errors = [];
const DENY = JSON.parse(await readFile(new URL('../top/blocklist.json', import.meta.url), 'utf8'));
const denied = (p) => DENY.hosts.includes(p.server) || DENY.hosts.includes(hostOf(p.url)) || DENY.urls.includes(p.url) || DENY.authors.includes(`${p.author}@${p.server}`);
// servere mari, cu moderare cunoscută; celelalte vorbesc doar pentru ele și au scorul plafonat
const TRUSTED = new Set(('mastodon.social mstdn.social mas.to mastodon.online fosstodon.org hachyderm.io chaos.social social.tchncs.de mastodon.nl piaille.fr mastodon.uno masto.es mastodonsweden.se troet.cafe mastodon.cl pixelfed.social lemmy.world feddit.org '
  + 'framatube.org video.blender.org tilvids.com peertube.tv tube.tchncs.de diode.zone urbanists.video spectra.video makertube.net tube.kockatoo.org video.hardlimit.com peertube.uno').split(' '));
const MIN_MAU = 20, BIG_MAU = 1000, CAP = 200;

// toate serverele funcționale (văzute de FediDB în ultimele 7 zile)
async function servers() {
  const all = []; let url = 'https://api.fedidb.org/v1/servers?limit=40';
  for (let i = 0; i < PAGES && url; i++) {
    let j;
    try { j = await getJSON(url, 20000, { retries: 5 }); }
    catch (e) { errors.push(`FediDB page ${i}: ${e.message}`); break; }   // lista parțială e tot utilă
    for (const s of j.data || []) {
      if (s.last_seen_at && Date.now() - Date.parse(s.last_seen_at) > 7 * 864e5) continue;
      all.push({ host: cleanHost(s.domain), sw: s.software?.slug, mau: num(s.stats?.monthly_active_users, 1e8) });
    }
    url = j.links?.next;
    await new Promise((r) => setTimeout(r, 700));
  }
  const cache = new URL('../top/servers.json', import.meta.url);
  let old = []; try { old = JSON.parse(await readFile(cache, 'utf8')); } catch {}
  if (url) { const have = new Set(all.map((s) => s.host)); all.push(...old.filter((s) => !have.has(s.host))); }
  await writeFile(cache, JSON.stringify(all) + '\n');
  return all.filter((s) => s.host && s.sw && !BLOCK.test(s.host)).sort((a, b) => b.mau - a.mau);
}
// domenii suspendate public de servere mari (comparate prin amprenta SHA-256)
async function suspended() {
  const out = new Set();
  for (const h of ['mastodon.social', 'mstdn.social', 'mas.to']) {
    try { for (const b of await getJSON(`https://${h}/api/v1/instance/domain_blocks`)) if (b.severity === 'suspend') out.add(b.digest); }
    catch (e) { errors.push(`blocklist ${h}: ${e.message}`); }
  }
  return out;
}
const sha = (h) => createHash('sha256').update(h).digest('hex');
const isBlocked = (set, host) => host.split('.').slice(0, -1).some((_, i, a) => set.has(sha(host.split('.').slice(i).join('.'))));
async function stats() {
  const j = await getJSON('https://api.fedidb.org/v1/software');
  return j.map((s) => ({ name: cleanText(s.name, 40), servers: num(s.instance_count, 1e7), mau: num(s.monthly_active_users, 1e9) }))
    .filter((s) => s.servers).sort((a, b) => b.mau - a.mau).slice(0, 25);
}

// m = [aprecieri, redistribuiri, răspunsuri, vizualizări]; scorul se calculează din ele
const metrics = (m, byViews) => {
  const [likes, shares, replies, views] = [0, 1, 2, 3].map((i) => num(m?.[i], 1e7));
  return { m: [likes, shares, replies, views], score: Math.min(byViews ? views + 5 * likes : likes + 2 * shares + replies, 1e7) };
};
const item = (o) => {
  const url = safeUrl(o.url, true), date = isoDate(o.date);
  const plain = String(o.text || '').replace(/\$\[[\w.=,-]+ /g, '').replace(/\]{2,}/g, '');
  const title = cleanText(o.title, 160), text = cleanText(plain, 320);
  if (!url || !date || BLOCK.test(hostOf(url)) || !isClean({ title, text, url, author: o.author, tags: o.tags || [] })) return null;
  return { url, date, title, text, author: cleanText(o.author, 80), server: o.server, image: safeUrl(o.image, true),
    tags: (o.tags || []).map((t) => cleanText(t, 30).toLowerCase()).filter(Boolean).slice(0, 5),
    lang: String(o.lang || '').slice(0, 2).toLowerCase(), video: !!o.video, ...metrics(o.m, o.video && o.server !== undefined && o.views) };
};
const list = (x) => (Array.isArray(x) ? x : []);

const mastodon = async (h) => list(await getJSON(`https://${h}/api/v1/trends/statuses?limit=40`))
  .filter((s) => !s.sensitive && !s.spoiler_text && !optedOut(s.account)).map((s) => item({ url: s.url, date: s.created_at, text: htmlToText(s.content),
    author: s.account?.display_name || s.account?.username, server: h, lang: s.language, tags: list(s.tags).map((t) => t.name),
    image: s.media_attachments?.[0]?.preview_url || s.card?.image, video: s.media_attachments?.[0]?.type === 'video',
    m: [s.favourites_count, s.reblogs_count, s.replies_count] }));
const pixelfed = async (h) => list(await getJSON(`https://${h}/api/pixelfed/v2/discover/posts/trending?range=daily`))
  .filter((s) => !s.sensitive && !s.spoiler_text && !optedOut(s.account)).map((s) => item({ url: s.url, date: s.created_at, text: s.content_text || htmlToText(s.content),
    author: s.account?.username, server: h, image: s.media_attachments?.[0]?.preview_url,
    m: [s.favourites_count, s.reblogs_count, s.reply_count] }));
const misskey = async (h) => list(await postJSON(`https://${h}/api/notes/featured`, { limit: 30 }))
  .filter((n) => !n.cw && !list(n.files).some((f) => f.isSensitive)).map((n) => item({ url: `https://${h}/notes/${n.id}`, date: n.createdAt,
    text: n.text, author: n.user?.name || n.user?.username, server: h, image: n.files?.[0]?.thumbnailUrl, tags: n.tags,
    m: [Object.values(n.reactions || {}).reduce((a, b) => a + num(b), 0), n.renoteCount, n.repliesCount] }));
const threads = (path) => async (h) => list((await getJSON(`https://${h}${path}`)).posts)
  .filter((p) => !p.post?.nsfw && !p.community?.nsfw && !p.post?.removed && !p.post?.deleted)
  .map((p) => item({ url: p.post.ap_id, date: p.post.published, title: p.post.name || p.post.title, text: mdToText(p.post.body),
    author: p.community?.name, server: h, image: p.post.thumbnail_url, m: [p.counts?.score, 0, p.counts?.comments] }));
const mbin = async (h) => list((await getJSON(`https://${h}/api/entries?sort=top&time=1d&perPage=30`)).items)
  .filter((e) => !e.isAdult).map((e) => item({ url: e.apId || `https://${h}/m/${e.magazine?.name}/t/${e.entryId}`, date: e.createdAt,
    title: e.title, text: mdToText(e.body), author: e.magazine?.name, server: h, m: [num(e.favourites) + num(e.uv), 0, e.numComments] }));
const peertube = async (h) => list((await getJSON(`https://${h}/api/v1/videos?sort=-publishedAt&count=30&nsfw=false&isLocal=true`, 45000, { retries: 2 })).data)
  .filter((v) => !v.nsfw && !v.isLive).map((v) => item({ url: v.url, date: v.publishedAt, title: v.name, text: v.truncatedDescription,
    author: v.channel?.displayName, server: h, lang: v.language?.id, tags: [v.category?.id && v.category.label, ...(v.tags || [])].filter(Boolean), video: true,
    image: v.thumbnailPath && `https://${h}${v.thumbnailPath}`, views: true, m: [v.likes, 0, v.comments, v.views] }));
const writefreely = async () => {
  const r = await fetch('https://read.write.as/feed/', { headers: UA, signal: AbortSignal.timeout(20000) });
  const xml = (await r.text()).slice(0, 2e6);
  const tag = (s, t) => (s.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1] || '').replace(/^<!\[CDATA\[|\]\]>$/g, '');
  return xml.split('<item>').slice(1, 40).map((s) => item({ url: tag(s, 'link'), date: tag(s, 'pubDate'), title: htmlToText(tag(s, 'title')),
    text: htmlToText(tag(s, 'description')), server: 'read.write.as' }));
};

// platformă: [slug-uri FediDB, câte servere, funcție, servere de rezervă]
const SRC = {
  Mastodon: [['mastodon', 'hometown'], 2000, mastodon, ['mastodon.social']],
  Pixelfed: [['pixelfed'], 100, pixelfed, ['pixelfed.social']],
  Lemmy: [['lemmy'], 45, threads('/api/v3/post/list?sort=TopDay&type_=Local&limit=30'), ['lemmy.world']],
  PieFed: [['piefed'], 20, threads('/api/alpha/post/list?sort=TopDay&type_=Local&limit=30'), ['piefed.social']],
  Mbin: [['mbin', 'kbin'], 11, mbin, ['fedia.io']],
    // PeerTube: doar servere alese manual (calitate și conținut potrivit pentru familie)
  PeerTube: [[], 12, peertube, ['framatube.org', 'video.blender.org', 'tilvids.com', 'peertube.tv', 'tube.tchncs.de', 'diode.zone', 'urbanists.video', 'spectra.video', 'makertube.net', 'tube.kockatoo.org', 'video.hardlimit.com', 'peertube.uno']],
  Misskey: [['misskey', 'sharkey'], 400, misskey, ['misskey.io']],
};

export function rank(items, now = Date.now()) {
  const seen = new Set(), perServer = {}, perAuthor = {};
  return items.filter((i) => i && now - Date.parse(i.date) <= (i.video ? 14 * 864e5 : MAX_AGE)).sort((a, b) => b.score - a.score).filter((i) => {
    const a = `${i.server}|${i.author}`;
    if (seen.has(i.url) || (perAuthor[a] || 0) >= 2 || (perServer[i.server] || 0) >= (i.video ? 5 : 20)) return false;
    seen.add(i.url); perAuthor[a] = (perAuthor[a] || 0) + 1; perServer[i.server] = (perServer[i.server] || 0) + 1; return true;
  }).slice(0, PER_LANG);
}

let prev = null; try { prev = JSON.parse(await readFile(OUT, 'utf8')); } catch {}
let all = [];
try { all = await servers(); } catch (e) { errors.push('FediDB servers: ' + e.message); }
const blocked = await suspended();
all = all.filter((s) => !isBlocked(blocked, s.host));
console.log(`servers=${all.length} blocklist=${blocked.size}`);
NET.retries = 0;   // mii de servere: o singură încercare pe fiecare
const posts = [], counts = {};
const jobs = Object.entries(SRC);
jobs.push(['WriteFreely', [[], 1, writefreely, ['read.write.as']]]);
// platformele mici întâi, altfel cererile lor cad când rulează mii în paralel
const job = async ([name, [slugs, n, fn, fallback]]) => {
  const hosts = [...new Set([...fallback, ...all.filter((s) => slugs.includes(s.sw) && (name !== 'Lemmy' || s.mau >= MIN_MAU)).map((s) => s.host)])].slice(0, n);
  const mau = new Map(all.map((s) => [s.host, s.mau]));
  const vouch = (h, list) => (TRUSTED.has(h) || fallback.includes(h) || mau.get(h) >= BIG_MAU ? list : list.filter((i) => hostOf(i.url) === h).map((i) => ({ ...i, score: Math.min(i.score, CAP) })));
  let ok = 0;
  // se păstrează doar postările recente, ca memoria să rămână mică
  const res = await pool(hosts, 40, async (h) => { const r = await fn(h); ok++; return vouch(h, r.filter(Boolean)).filter((i) => i && Date.now() - Date.parse(i.date) <= (i.video ? 14 * 864e5 : MAX_AGE) && !isBlocked(blocked, hostOf(i.url))); });
  const uniq = new Map();
  for (const i of res.flatMap((r) => r || [])) if (!(uniq.get(i.url)?.score >= i.score)) uniq.set(i.url, i);
  const got = [...uniq.values()]
    .map((i) => ({ ...i, platform: name, lang: langOf(`${i.title} ${i.text}`, i.lang) }));
  posts.push(...got); counts[name] = { queried: hosts.length, answered: ok, posts: got.length };
};
const SMALL = ['PieFed', 'Mbin', 'WriteFreely'];
await Promise.all(jobs.filter(([n]) => SMALL.includes(n)).map(job));
await Promise.all(jobs.filter(([n]) => !SMALL.includes(n)).map(job));
const key = (p) => `${p.title} ${p.text}`.toLowerCase().replace(/[^\p{L}]+/gu, '').slice(0, 80);
const copies = new Map(); for (const p of posts) copies.set(key(p), (copies.get(key(p)) || 0) + 1);
posts.splice(0, posts.length, ...posts.filter((p) => !denied(p) && (key(p).length < 20 || copies.get(key(p)) < 3)));
console.log(counts, errors);
if (posts.length < 50 || !all.length) { console.error('Too little collected; keeping previous top/data.json.'); process.exit(0); }
let software = prev?.software || []; try { software = await stats(); } catch (e) { errors.push('FediDB software: ' + e.message); }

// o listă pentru fiecare limbă; pagina apare doar dacă are destule postări apreciate
const realLang = (l) => /^[a-z]{2}$/.test(l) && new Intl.DisplayNames(['en'], { type: 'language' }).of(l) !== l;
const byLang = {};
for (const p of posts) if (realLang(p.lang)) (byLang[p.lang] ||= []).push(p);
// româna: și postările adunate de pagina principală (fără prag de aprecieri)
try {
  const ro = JSON.parse(await readFile(new URL('../data.json', import.meta.url), 'utf8'));
  for (const x of [...(ro.popular || []), ...(ro.newest || [])]) {
    const i = item({ url: x.url, date: x.createdAt, title: x.title, text: x.text, author: x.author?.name, server: x.host, image: x.image?.url, m: [x.favs, x.boosts, x.replies] });
    if (i) (byLang.ro ||= []).push({ ...i, platform: x.platform, lang: 'ro', date: i.date });
  }
} catch {}
const roTags = ['mastodon.social', 'mastodon.online'].flatMap((h) => ['romania', 'românia', 'bucuresti', 'cluj', 'stiri'].map((t) => [h, t]));
await pool(roTags, 5, async ([h, t]) => {
  try {
    for (const s of await getJSON(`https://${h}/api/v1/timelines/tag/${encodeURIComponent(t)}?limit=40`)) {
      if (s.sensitive || s.spoiler_text || s.visibility !== 'public' || s.account?.bot || optedOut(s.account) || s.language !== 'ro' || Date.now() - Date.parse(s.created_at) > MAX_AGE) continue;
      const i = item({ url: s.url, date: s.created_at, text: htmlToText(s.content), author: s.account.display_name || s.account.username, server: hostOf(s.url), image: s.media_attachments?.[0]?.preview_url, tags: (s.tags || []).map((x) => x.name), m: [s.favourites_count, s.reblogs_count, s.replies_count] });
      if (i && !isBlocked(blocked, hostOf(i.url))) (byLang.ro ||= []).push({ ...i, platform: 'Mastodon', lang: 'ro' });
    }
  } catch (e) { console.error(h, t, e.message); }
});
const newestFirst = (a) => a.sort((x, y) => y.date.localeCompare(x.date));
const lists = {};
for (const [l, items] of Object.entries(byLang)) {
  // la limbile cu puține postări apreciate se arată tot ce există
  const liked = (l === 'ro' ? items : items.filter((p) => p.score >= MIN_SCORE)).filter((p) => !denied(p));
  const top = l === 'ro' ? [...new Map(liked.map((p) => [p.url, p])).values()].slice(0, PER_LANG) : rank(liked);
  if (top.length) lists[l] = newestFirst(top);
}
let old = (prev?.langs || []).filter(realLang);
const langs = [...new Set([...Object.keys(lists), ...old])].sort((a, b) => (lists[b]?.length || 0) - (lists[a]?.length || 0));
const generatedAt = new Date().toISOString();
// „în creștere”: puncte pe oră față de o referință veche de cel puțin o oră
const histUrl = new URL('../top/history.json', import.meta.url);
let hist = {}; try { hist = JSON.parse(await readFile(histUrl, 'utf8')); } catch {}
const next = {}, now = Date.parse(generatedAt);
const riseOf = (p) => {
  const ref = hist[p.url], hours = ref ? (now - ref[1]) / 36e5 : 0;
  next[p.url] = ref && hours < 5 ? ref : [p.score, now];
  return hours >= 1 ? Math.max(0, Math.round((p.score - ref[0]) / hours * 10) / 10) : 0;
};
const save = async (path, list) => {
  const u = new URL(path, import.meta.url);
  list = list.map((p) => ({ ...p, rise: riseOf(p) }));
  await writeFile(new URL(u.href + '.tmp'), JSON.stringify({ generatedAt, langs, counts, software, posts: list, errors }) + '\n');
  await rename(new URL(u.href + '.tmp'), u);
};
await writePages(langs);
// limbile rămase sub prag își păstrează lista anterioară
for (const l of langs) await save(`../top/${l}/data.json`, lists[l] || []);
await save('../top/data.json', newestFirst(Object.values(lists).flatMap((l) => rank(l).slice(0, 15))));
await mkdir(new URL('../top/archive/', import.meta.url), { recursive: true });
const dir = new URL('../top/archive/', import.meta.url), day = generatedAt.slice(0, 10);
const main = JSON.parse(await readFile(new URL('../top/data.json', import.meta.url), 'utf8'));
await writeFile(new URL(`${day}.json`, dir), JSON.stringify({ ...main, posts: [...main.posts].sort((a, b) => b.score - a.score) }) + '\n');
const days = (await readdir(dir)).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort().reverse();
for (const f of days.slice(30)) await unlink(new URL(f, dir));
await writeFile(new URL('index.json', dir), JSON.stringify(days.slice(0, 30).map((f) => f.slice(0, 10))) + '\n');
await writeFile(histUrl, JSON.stringify(next) + '\n');
await writeVideoFeed(Object.values(lists).flatMap((l) => rank(l)));
console.log(Object.fromEntries(Object.entries(lists).map(([l, x]) => [l, x.length])));
