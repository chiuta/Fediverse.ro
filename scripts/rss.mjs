// Flux RSS cu videoclipurile PeerTube din Top → top/video.xml
import { writeFile } from 'node:fs/promises';

const esc = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export async function writeVideoFeed(posts) {
  const items = posts.filter((p) => p.platform === 'PeerTube' && p.video).sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 50)
    .map((p) => `<item><title>${esc(p.title || p.text.slice(0, 90))}</title><link>${esc(p.url)}</link><guid>${esc(p.url)}</guid><pubDate>${new Date(p.date).toUTCString()}</pubDate>${(p.tags || []).map((t) => `<category>${esc(t)}</category>`).join('')}<description>${esc([p.author, p.server].filter(Boolean).join(' · '))}</description></item>`);
  await writeFile(new URL('../top/video.xml', import.meta.url), `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>Fediverse.ro — video</title><link>https://fediverse.ro/top/</link><description>Videoclipuri PeerTube alese automat</description>\n${items.join('\n')}\n</channel></rss>\n`);
}
