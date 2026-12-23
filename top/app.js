'use strict';
const $ = (id) => document.getElementById(id), PER = 25;
const el = (t, props = {}, ...kids) => { const e = Object.assign(document.createElement(t), props); e.append(...kids.filter(Boolean)); return e; };
const link = (p, text) => el('a', { href: p.url, textContent: text, rel: 'noopener noreferrer nofollow', target: '_blank' });
const img = (src) => src && el('img', { src, alt: '', loading: 'lazy' });
const code = document.documentElement.lang, main = !location.pathname.replace(/index\.html$/, '').endsWith(`/top/${code}/`);
const [tagline, theme, updated, skip, search, all, videosT, loading, none, unavailable, platformsT, platformT, serversT, activeT, statsT, imageT, allLangs] = (I18N[code] || I18N.en).split('|');
for (const [id, t] of [['tagline', tagline], ['theme', theme], ['vh', videosT], ['sum', platformsT], ['statsLabel', statsT]]) $(id).textContent = t;
document.querySelector('.skip').textContent = skip; $('q').placeholder = search; $('q').ariaLabel = search; $('feed').firstElementChild.textContent = loading;
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
const [likesT, sharesT, repliesT, viewsT, scoreT, sortT, newestT, hourT, inTopT, noDataT, rulesT] = (I18N2[code] || I18N2.en).split('|');
$('rules').textContent = rulesT; $('sortLabel').textContent = sortT;
const perHour = (p) => p.score / Math.max((Date.parse(data.generatedAt) - Date.parse(p.date)) / 36e5, 1);
const SORTS = { score: [scoreT, (p) => p.score], date: [newestT, (p) => Date.parse(p.date)], hour: [hourT, perHour],
  likes: [likesT, (p) => p.m?.[0] || 0], shares: [sharesT, (p) => p.m?.[1] || 0], replies: [repliesT, (p) => p.m?.[2] || 0], views: [viewsT, (p) => p.m?.[3] || 0] };
$('sort').replaceChildren(...Object.entries(SORTS).map(([k, [t]]) => new Option(t, k)));
if (SORTS[store('sort')]) $('sort').value = store('sort');
let rankOf = new Map();
const why = (p) => {
  const [l = 0, s = 0, r = 0, v = 0] = p.m || [];
  if (!p.score) return `${inTopT}: ${noDataT}`;
  const parts = v ? [`${v} ${viewsT}`, `5×${l} ${likesT}`] : [`${l} ${likesT}`, s && `2×${s} ${sharesT}`, `${r} ${repliesT}`];
  return `${inTopT} #${rankOf.get(p)} · ${scoreT} ${p.score} = ${parts.filter(Boolean).join(' + ')} · ${Math.round(perHour(p) * 10) / 10} ${hourT.toLowerCase()}`;
};
const reason = (p) => el('div', { className: 'why', textContent: why(p) });
let data, platform = '', page = 0;
if (store('theme')) document.documentElement.dataset.theme = store('theme');
$('theme').onclick = () => {
  const d = document.documentElement, dark = d.dataset.theme ? d.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches;
  d.dataset.theme = dark ? 'light' : 'dark'; store('theme', d.dataset.theme);
};
const head = (p) => p.title || (p.text.length > 90 ? p.text.slice(0, 90) + '…' : p.text) || imageT;
const meta = (p) => el('div', { className: 'meta', textContent: [p.platform, p.author, p.server, new Date(p.date).toLocaleDateString(code)].filter(Boolean).join(' · ') });
function render() {
  const q = $('q').value.trim().toLowerCase();
  const found = data.posts.filter((p) => (!platform || p.platform === platform) && (!q || `${p.title} ${p.text} ${p.author} ${p.tags.join(' ')}`.toLowerCase().includes(q)));
  const key = SORTS[$('sort').value][1];
  found.sort((a, b) => key(b) - key(a));
  const videos = found.filter((p) => p.video && p.image).slice(0, 8);
  $('videoBox').hidden = !videos.length || page > 0;
  $('videos').replaceChildren(...videos.map((p) => el('div', {}, img(p.image), link(p, head(p)), meta(p), reason(p))));
  const pages = Math.ceil(found.length / PER);
  page = Math.min(page, Math.max(pages - 1, 0));
  $('feed').replaceChildren(...found.slice(page * PER, (page + 1) * PER).map((p) => el('article', {}, el('div', {},
    meta(p), el('h3', {}, link(p, head(p))), p.title && p.text && el('p', { textContent: p.text }), reason(p)), img(p.image))));
  if (!found.length) $('feed').append(el('p', { textContent: none }));
  $('pages').replaceChildren(...Array.from({ length: pages > 1 ? pages : 0 }, (_, i) =>
    el('button', { textContent: i + 1, ariaPressed: String(i === page), onclick: () => { page = i; render(); scrollTo(0, 0); } })));
  for (const b of $('nav').children) b.ariaPressed = String(b.value === platform);
}
(async () => {
  try { data = await (await fetch('data.json', { cache: 'no-cache' })).json(); }
  catch { $('feed').textContent = unavailable; return; }
  $('updated').textContent = `${updated}: ${new Date(data.generatedAt).toLocaleString(code)}`;
  const count = (a) => a.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());
  const platforms = count(data.posts.map((p) => p.platform));
  $('nav').replaceChildren(...[['', data.posts.length], ...[...platforms].sort((a, b) => b[1] - a[1])].map(([k, n]) =>
    el('button', { value: k, textContent: `${k || all} (${n})`, onclick: () => { platform = k; page = 0; render(); } })));
  const name = (c) => { try { return new Intl.DisplayNames([c], { type: 'language' }).of(c); } catch { return c; } };
  const base = main ? '' : '../';
  $('langs').replaceChildren(el('a', { href: base || './', textContent: allLangs, ariaCurrent: main ? 'page' : 'false' }),
    ...data.langs.map((c) => el('a', { href: `${base}${c}/`, textContent: name(c), lang: c, ariaCurrent: !main && c === code ? 'page' : 'false' })));
  $('tags').replaceChildren(...[...count(data.posts.flatMap((p) => p.tags))].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([t]) =>
    el('button', { textContent: '#' + t, onclick: () => { $('q').value = t; page = 0; render(); } })));
  $('stats').replaceChildren(el('tr', {}, ...[platformT, serversT, activeT].map((t) => el('th', { textContent: t }))),
    ...data.software.map((s) => el('tr', {}, ...[s.name, s.servers.toLocaleString(code), s.mau.toLocaleString(code)].map((t) => el('td', { textContent: t })))));
  rankOf = new Map([...data.posts].sort((a, b) => b.score - a.score).map((p, i) => [p, i + 1]));
  $('sort').onchange = () => { store('sort', $('sort').value); page = 0; render(); };
  $('q').oninput = () => { page = 0; render(); };
  render();
})();
