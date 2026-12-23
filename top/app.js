'use strict';
const $ = (id) => document.getElementById(id), PER = 25;
const el = (t, props = {}, ...kids) => { const e = Object.assign(document.createElement(t), props); e.append(...kids.filter(Boolean)); return e; };
const link = (p, text) => el('a', { href: p.url, textContent: text, rel: 'noopener noreferrer nofollow', target: '_blank' });
const img = (src) => src && el('img', { src, alt: '', loading: 'lazy' });
let data, platform = '', page = 0;
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
if (store('theme')) document.documentElement.dataset.theme = store('theme');
$('theme').onclick = () => {
  const d = document.documentElement, dark = d.dataset.theme ? d.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches;
  d.dataset.theme = dark ? 'light' : 'dark'; store('theme', d.dataset.theme);
};
const head = (p) => p.title || (p.text.length > 90 ? p.text.slice(0, 90) + '…' : p.text) || 'Imagine';
const meta = (p) => el('div', { className: 'meta', textContent: [p.platform, p.author, p.server, new Date(p.date).toLocaleDateString('ro-RO')].filter(Boolean).join(' · ') });
function render() {
  const q = $('q').value.trim().toLowerCase(), lang = $('lang').value;
  const found = data.posts.filter((p) => (!platform || p.platform === platform) && (!lang || p.lang === lang)
    && (!q || `${p.title} ${p.text} ${p.author} ${p.tags.join(' ')}`.toLowerCase().includes(q)));
  const videos = found.filter((p) => p.video && p.image).sort((a, b) => b.score - a.score).slice(0, 8);
  $('videoBox').hidden = !videos.length || page > 0;
  $('videos').replaceChildren(...videos.map((p) => el('div', {}, img(p.image), link(p, head(p)), meta(p))));
  const pages = Math.ceil(found.length / PER);
  page = Math.min(page, Math.max(pages - 1, 0));
  $('feed').replaceChildren(...found.slice(page * PER, (page + 1) * PER).map((p) => el('article', {}, el('div', {},
    meta(p), el('h3', {}, link(p, head(p))), p.title && p.text && el('p', { textContent: p.text })), img(p.image))));
  if (!found.length) $('feed').append(el('p', { textContent: 'Niciun rezultat.' }));
  $('pages').replaceChildren(...Array.from({ length: pages > 1 ? pages : 0 }, (_, i) =>
    el('button', { textContent: i + 1, ariaPressed: String(i === page), onclick: () => { page = i; render(); scrollTo(0, 0); } })));
  for (const b of $('nav').children) b.ariaPressed = String(b.value === platform);
}
(async () => {
  try { data = await (await fetch('data.json', { cache: 'no-cache' })).json(); }
  catch { $('feed').textContent = 'Datele nu sunt disponibile momentan.'; return; }
  $('updated').textContent = 'Actualizat: ' + new Date(data.generatedAt).toLocaleString('ro-RO');
  const count = (a) => a.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());
  const platforms = count(data.posts.map((p) => p.platform));
  $('nav').replaceChildren(...[['', data.posts.length], ...[...platforms].sort((a, b) => b[1] - a[1])].map(([k, n]) =>
    el('button', { value: k, textContent: `${k || 'Toate'} (${n})`, onclick: () => { platform = k; page = 0; render(); } })));
  const names = new Intl.DisplayNames(['ro'], { type: 'language' });
  const langName = (c) => { try { return names.of(c); } catch { return c; } };
  $('lang').replaceChildren(new Option('Toate limbile', ''), ...[...count(data.posts.map((p) => p.lang).filter((l) => /^[a-z]{2}$/.test(l)))]
    .sort((a, b) => b[1] - a[1]).map(([c, n]) => new Option(`${langName(c)} (${n})`, c)));
  $('tags').replaceChildren(...[...count(data.posts.flatMap((p) => p.tags))].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([t]) =>
    el('button', { textContent: '#' + t, onclick: () => { $('q').value = t; page = 0; render(); } })));
  $('stats').replaceChildren(el('tr', {}, ...['Platformă', 'Servere', 'Activi/lună'].map((t) => el('th', { textContent: t }))),
    ...data.software.map((s) => el('tr', {}, ...[s.name, s.servers.toLocaleString('ro-RO'), s.mau.toLocaleString('ro-RO')].map((t) => el('td', { textContent: t })))));
  $('q').oninput = $('lang').onchange = () => { page = 0; render(); };
  render();
})();
