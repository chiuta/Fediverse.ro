// Videoclipuri noi din toate categoriile → top/videos.json (numai serverele PeerTube alese manual)
import { writeFile } from 'node:fs/promises';
import { getJSON, pool, cleanText, safeUrl, isoDate } from '../feed.mjs';
import { isClean } from '../filter.mjs';

const HOSTS = ['framatube.org', 'video.blender.org', 'tilvids.com', 'peertube.tv', 'tube.tchncs.de', 'diode.zone', 'urbanists.video', 'spectra.video', 'makertube.net', 'tube.kockatoo.org', 'video.hardlimit.com', 'peertube.uno'];
const all = [];
await pool(HOSTS, 4, async (h) => {
  try {
    const r = await getJSON(`https://${h}/api/v1/videos?sort=-publishedAt&count=100&nsfw=false&isLocal=true`, 45000, { retries: 2 });
    for (const v of r.data || []) {
      if (v.nsfw || v.isLive) continue;
      const url = safeUrl(v.url, true), date = isoDate(v.publishedAt), image = v.thumbnailPath && safeUrl(`https://${h}${v.thumbnailPath}`, true);
      const p = { url, date, image, title: cleanText(v.name, 160), text: cleanText(v.truncatedDescription, 320), author: cleanText(v.channel?.displayName, 80), server: h,
        tags: (v.tags || []).map((t) => cleanText(t, 30).toLowerCase()), category: v.category?.id ? cleanText(v.category.label, 40) : '' };
      if (url && date && image && isClean(p)) all.push(p);
    }
  } catch (e) { console.error(h, e.message); }
});
// pe rând din fiecare categorie, de la cele mai noi; cel mult 3 de la același autor
const groups = new Map(), per = new Map();
for (const { text, tags, ...p } of all.sort((a, b) => Date.parse(b.date) - Date.parse(a.date))) {
  const k = `${p.server}|${p.author}`;
  if ((per.get(k) || 0) >= 3) continue;
  per.set(k, (per.get(k) || 0) + 1);
  (groups.get(p.category) || groups.set(p.category, []).get(p.category)).push(p);
}
const out = [];
for (let i = 0; out.length < 120 && [...groups.values()].some((g) => g[i]); i++) for (const g of groups.values()) if (g[i] && out.length < 120) out.push(g[i]);
console.log(`videos: ${out.length}, categorii: ${groups.size}`);
if (out.length >= 20) await writeFile(new URL('../top/videos.json', import.meta.url), JSON.stringify(out) + '\n');
