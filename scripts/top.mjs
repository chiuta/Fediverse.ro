// Cel mai bun conținut public din Fediverse → top/data.json. Lista de servere: FediDB (https://fedidb.com).
import { readFile, writeFile, rename } from 'node:fs/promises';
import { getJSON, postJSON, pool, htmlToText, mdToText, cleanText, safeUrl, cleanHost, hostOf, isoDate, num } from '../feed.mjs';
import { langOf, writePages } from './pages.mjs';

const OUT = new URL('../top/data.json', import.meta.url);
const UA = { 'user-agent': 'RO-portal/1.0 (+https://github.com/chiuta)' };
const PAGES = 25, PER_LANG = 150, MIN_ITEMS = 12, MIN_SCORE = 5, MAX_AGE = 72 * 36e5;
// servere excluse: conținut pentru adulți sau ură
const BLOCK = /(nsfw|porn|hentai|lewd|xxx|sex|spinster|poa\.st|gleasonator|kiwifarms|tankie|pocketnet|baraag|pawoo)/i;
const errors = [];

async function servers() {
  const all = []; let url = 'https://api.fedidb.org/v1/servers?limit=40';
  for (let i = 0; i < PAGES && url; i++) {
    const j = await getJSON(url);
    for (const s of j.data || []) all.push({ host: cleanHost(s.domain), sw: s.software?.slug, mau: num(s.stats?.monthly_active_users, 1e8) });
    url = j.links?.next;
  }
  return all.filter((s) => s.host && s.sw && !BLOCK.test(s.host)).sort((a, b) => b.mau - a.mau);
}
async function stats() {
  const j = await getJSON('https://api.fedidb.org/v1/software');
  return j.map((s) => ({ name: cleanText(s.name, 40), servers: num(s.instance_count, 1e7), mau: num(s.monthly_active_users, 1e9) }))
    .filter((s) => s.servers).sort((a, b) => b.mau - a.mau).slice(0, 25);
}

const item = (o) => {
  const url = safeUrl(o.url, true), date = isoDate(o.date);
  const plain = String(o.text || '').replace(/\$\[[\w.=,-]+ /g, '').replace(/\]{2,}/g, '');
  const title = cleanText(o.title, 160), text = cleanText(plain, 320);
  if (!url || !date || !(title || text || o.image) || BLOCK.test(hostOf(url))) return null;
  return { url, date, title, text, author: cleanText(o.author, 80), server: o.server, image: safeUrl(o.image, true),
    tags: (o.tags || []).map((t) => cleanText(t, 30).toLowerCase()).filter(Boolean).slice(0, 5),
    lang: String(o.lang || '').slice(0, 2).toLowerCase(), video: !!o.video, score: num(o.score, 1e7) };
};
const list = (x) => (Array.isArray(x) ? x : []);

const mastodon = async (h) => list(await getJSON(`https://${h}/api/v1/trends/statuses?limit=40`))
  .filter((s) => !s.sensitive && !s.spoiler_text).map((s) => item({ url: s.url, date: s.created_at, text: htmlToText(s.content),
    author: s.account?.display_name || s.account?.username, server: h, lang: s.language, tags: list(s.tags).map((t) => t.name),
    image: s.media_attachments?.[0]?.preview_url || s.card?.image, video: s.media_attachments?.[0]?.type === 'video',
    score: num(s.favourites_count) + 2 * num(s.reblogs_count) + num(s.replies_count) }));
const pixelfed = async (h) => list(await getJSON(`https://${h}/api/pixelfed/v2/discover/posts/trending?range=daily`))
  .filter((s) => !s.sensitive && !s.spoiler_text).map((s) => item({ url: s.url, date: s.created_at, text: s.content_text || htmlToText(s.content),
    author: s.account?.username, server: h, image: s.media_attachments?.[0]?.preview_url,
    score: num(s.favourites_count) + 2 * num(s.reblogs_count) + num(s.reply_count) }));
const misskey = async (h) => list(await postJSON(`https://${h}/api/notes/featured`, { limit: 30 }))
  .filter((n) => !n.cw && !list(n.files).some((f) => f.isSensitive)).map((n) => item({ url: `https://${h}/notes/${n.id}`, date: n.createdAt,
    text: n.text, author: n.user?.name || n.user?.username, server: h, image: n.files?.[0]?.thumbnailUrl, tags: n.tags,
    score: Object.values(n.reactions || {}).reduce((a, b) => a + num(b), 0) + 2 * num(n.renoteCount) + num(n.repliesCount) }));
const threads = (path) => async (h) => list((await getJSON(`https://${h}${path}`)).posts)
  .filter((p) => !p.post?.nsfw && !p.community?.nsfw && !p.post?.removed && !p.post?.deleted)
  .map((p) => item({ url: p.post.ap_id, date: p.post.published, title: p.post.name || p.post.title, text: mdToText(p.post.body),
    author: p.community?.name, server: h, image: p.post.thumbnail_url, score: num(p.counts?.score) + num(p.counts?.comments) }));
const mbin = async (h) => list((await getJSON(`https://${h}/api/entries?sort=top&time=1d&perPage=30`)).items)
  .filter((e) => !e.isAdult).map((e) => item({ url: e.apId || `https://${h}/m/${e.magazine?.name}/t/${e.entryId}`, date: e.createdAt,
    title: e.title, text: mdToText(e.body), author: e.magazine?.name, server: h, score: num(e.favourites) + num(e.uv) + num(e.numComments) }));
const peertube = async (h) => list((await getJSON(`https://${h}/api/v1/videos?sort=-publishedAt&count=30&nsfw=false&isLocal=true`)).data)
  .filter((v) => !v.nsfw).map((v) => item({ url: v.url, date: v.publishedAt, title: v.name, text: v.truncatedDescription,
    author: v.channel?.displayName, server: h, lang: v.language?.id, tags: v.tags, video: true,
    image: v.thumbnailPath && `https://${h}${v.thumbnailPath}`, score: num(v.views) + 5 * num(v.likes) }));
const writefreely = async () => {
  const r = await fetch('https://read.write.as/feed/', { headers: UA, signal: AbortSignal.timeout(20000) });
  const xml = (await r.text()).slice(0, 2e6);
  const tag = (s, t) => (s.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1] || '').replace(/^<!\[CDATA\[|\]\]>$/g, '');
  return xml.split('<item>').slice(1, 40).map((s) => item({ url: tag(s, 'link'), date: tag(s, 'pubDate'), title: htmlToText(tag(s, 'title')),
    text: htmlToText(tag(s, 'description')), server: 'read.write.as' }));
};

// platformă: [slug-uri FediDB, câte servere, funcție, servere de rezervă]
const SRC = {
  Mastodon: [['mastodon', 'hometown'], 150, mastodon, ['mastodon.social']],
  Pixelfed: [['pixelfed'], 30, pixelfed, ['pixelfed.social']],
  Lemmy: [['lemmy'], 8, threads('/api/v3/post/list?sort=TopDay&type_=Local&limit=30'), ['lemmy.world']],
  PieFed: [['piefed'], 4, threads('/api/alpha/post/list?sort=TopDay&type_=Local&limit=30'), ['piefed.social']],
  Mbin: [['mbin', 'kbin'], 4, mbin, ['fedia.io']],
  // PeerTube: doar servere alese manual; „trending” de pe servere necunoscute aduce multă propagandă
  PeerTube: [[], 12, peertube, ['framatube.org', 'video.blender.org', 'tilvids.com', 'peertube.tv', 'tube.tchncs.de', 'diode.zone', 'urbanists.video', 'spectra.video', 'makertube.net', 'tube.kockatoo.org', 'video.hardlimit.com', 'peertube.uno']],
  Misskey: [['misskey', 'sharkey'], 40, misskey, ['misskey.io']],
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
const posts = [], counts = {};
const jobs = Object.entries(SRC);
jobs.push(['WriteFreely', [[], 1, writefreely, ['read.write.as']]]);
await Promise.all(jobs.map(async ([name, [slugs, n, fn, fallback]]) => {
  const hosts = [...new Set([...fallback, ...all.filter((s) => slugs.includes(s.sw)).map((s) => s.host)])].slice(0, n);
  let ok = 0;
  const res = await pool(hosts, 6, async (h) => { const r = await fn(h); ok++; return r; });
  const got = res.filter(Boolean).flat().filter(Boolean)
    .map((i) => ({ ...i, platform: name, lang: langOf(`${i.title} ${i.text}`, i.lang) }));
  posts.push(...got); counts[name] = { queried: hosts.length, answered: ok, posts: got.length };
}));
console.log(counts, errors);
if (posts.length < 50) { console.error('Too little collected; keeping previous top/data.json.'); process.exit(0); }
let software = prev?.software || []; try { software = await stats(); } catch (e) { errors.push('FediDB software: ' + e.message); }

// o listă pentru fiecare limbă; pagina apare doar dacă are destule postări apreciate
const byLang = {};
for (const p of posts) if (p.lang) (byLang[p.lang] ||= []).push(p);
// româna: și postările adunate de pagina principală (fără prag de aprecieri)
try {
  const ro = JSON.parse(await readFile(new URL('../data.json', import.meta.url), 'utf8'));
  for (const x of [...(ro.popular || []), ...(ro.newest || [])]) {
    const i = item({ url: x.url, date: x.createdAt, title: x.title, text: x.text, author: x.author?.name, server: x.host, image: x.image?.url, score: num(x.favs) + 2 * num(x.boosts) + num(x.replies) });
    if (i) (byLang.ro ||= []).push({ ...i, platform: x.platform, lang: 'ro', date: i.date });
  }
} catch {}
const newestFirst = (a) => a.sort((x, y) => y.date.localeCompare(x.date));
const lists = {};
for (const [l, items] of Object.entries(byLang)) {
  const liked = l === 'ro' ? items : items.filter((p) => p.score >= MIN_SCORE);
  const top = l === 'ro' ? [...new Map(liked.map((p) => [p.url, p])).values()].slice(0, PER_LANG) : rank(liked);
  if (top.length >= MIN_ITEMS) lists[l] = newestFirst(top);
}
let old = prev?.langs || [];
const langs = [...new Set([...Object.keys(lists), ...old])].sort((a, b) => (lists[b]?.length || 0) - (lists[a]?.length || 0));
const generatedAt = new Date().toISOString();
const save = async (path, list) => {
  const u = new URL(path, import.meta.url);
  await writeFile(new URL(u.href + '.tmp'), JSON.stringify({ generatedAt, langs, counts, software, posts: list, errors }) + '\n');
  await rename(new URL(u.href + '.tmp'), u);
};
await writePages(langs);
// limbile rămase sub prag își păstrează lista anterioară
for (const [l, list] of Object.entries(lists)) await save(`../top/${l}/data.json`, list);
await save('../top/data.json', newestFirst(Object.values(lists).flatMap((l) => rank(l).slice(0, 40))));
console.log(Object.fromEntries(Object.entries(lists).map(([l, x]) => [l, x.length])));
