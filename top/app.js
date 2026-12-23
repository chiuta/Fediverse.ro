'use strict';
const $ = (id) => document.getElementById(id), PER = 25;
const el = (t, props = {}, ...kids) => { const e = Object.assign(document.createElement(t), props); e.append(...kids.filter(Boolean)); return e; };
const link = (p, text) => el('a', { href: p.url, textContent: text, rel: 'noopener noreferrer nofollow', target: '_blank' });
const img = (src) => src && el('img', { src, alt: '', loading: 'lazy' });
const code = document.documentElement.lang, main = !location.pathname.replace(/index\.html$/, '').endsWith(`/top/${code}/`);
const [tagline, theme, updated, skip, search, all, videosT, loading, none, unavailable, platformsT, platformT, serversT, activeT, statsT, imageT, allLangs] = (I18N[code] || Object.values(I18N)[0]).split('|');
for (const [id, t] of [['tagline', tagline], ['theme', theme], ['vh', videosT], ['sum', platformsT], ['statsLabel', statsT]]) $(id).textContent = t;
document.querySelector('.skip').textContent = skip; $('q').placeholder = search; $('q').ariaLabel = search; $('feed').firstElementChild.textContent = loading;
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
const [likesT, sharesT, repliesT, viewsT, scoreT, sortT, newestT, hourT, inTopT, noDataT, rulesT] = (I18N2[code] || Object.values(I18N2)[0]).split('|');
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
  return `${inTopT} ${rankOf.has(p) ? `#${rankOf.get(p)} · ` : ''}${scoreT} ${p.score} = ${parts.filter(Boolean).join(' + ')} · ${Math.round(perHour(p) * 10) / 10} ${hourT}`;
};
const reason = (p) => el('div', { className: 'why', textContent: why(p) });
let data, platform = '', page = 0;
if (store('theme')) document.documentElement.dataset.theme = store('theme');
$('theme').onclick = () => {
  const d = document.documentElement, dark = d.dataset.theme ? d.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches;
  d.dataset.theme = dark ? 'light' : 'dark'; store('theme', d.dataset.theme);
};
const head = (p) => p.title || (p.text.length > 90 ? p.text.slice(0, 90) + '…' : p.text) || imageT;
const [savedT, compactT] = ({ ro: ['Salvate', 'Vizualizare compactă'], de: ['Gespeichert', 'Kompakte Ansicht'], fr: ['Enregistrés', 'Vue compacte'], es: ['Guardados', 'Vista compacta'], it: ['Salvati', 'Vista compatta'], pt: ['Guardados', 'Vista compacta'], ja: ['保存済み', 'コンパクト表示'], zh: ['已收藏', '紧凑视图'], ko: ['저장됨', '간단히 보기'] })[code] || ['Saved', 'Compact view'];
// imagini doar de pe servere cu moderare cunoscută; lista se completează manual
const TRUSTED = new Set(('mastodon.social mstdn.social mas.to mastodon.online fosstodon.org hachyderm.io chaos.social social.tchncs.de mastodon.nl piaille.fr mastodon.uno masto.es mastodonsweden.se troet.cafe mastodon.cl pixelfed.social lemmy.world feddit.org '
  + 'framatube.org video.blender.org tilvids.com peertube.tv tube.tchncs.de diode.zone urbanists.video spectra.video makertube.net tube.kockatoo.org video.hardlimit.com peertube.uno').split(' '));
const safe = (p) => (TRUSTED.has(p.server) ? p : { ...p, image: '' });
const [reportT, howT] = ({ ro: ['Raportează', 'Cum alegem'], de: ['Melden', 'So wählen wir aus'], fr: ['Signaler', 'Notre sélection'], es: ['Denunciar', 'Cómo elegimos'], it: ['Segnala', 'Come scegliamo'], pt: ['Denunciar', 'Como escolhemos'] })[code] || ['Report', 'How we choose'];
const report = (p) => el('a', { className: 'report', textContent: `⚑ ${reportT}`, href: `mailto:alexio@trom.tf?subject=${encodeURIComponent('Raportare Fediverse.ro')}&body=${encodeURIComponent(p.url + '\n\n')}` });
let saved = [];
try { saved = JSON.parse(store('saved') || '[]').filter((p) => p && /^https:/.test(p.url)).slice(0, 200).map(safe); } catch {}
const isSaved = (p) => saved.some((x) => x.url === p.url);
const ago = (d) => {
  const m = (Date.parse(d) - Date.now()) / 6e4, f = new Intl.RelativeTimeFormat(code, { numeric: 'auto' });
  return m > -60 ? f.format(Math.round(m), 'minute') : m > -1440 ? f.format(Math.round(m / 60), 'hour') : f.format(Math.round(m / 1440), 'day');
};
const badge = (p) => el('button', { type: 'button', className: `badge b-${p.platform.toLowerCase().replace(/[^a-z]/g, '')}`, textContent: p.platform,
  onclick: () => { platform = p.platform; page = 0; render(); scrollTo(0, 0); } });
const save = (p) => el('button', { type: 'button', className: 'star', textContent: isSaved(p) ? '★' : '☆', title: savedT, ariaLabel: savedT, ariaPressed: String(isSaved(p)),
  onclick: () => { saved = isSaved(p) ? saved.filter((x) => x.url !== p.url) : [p, ...saved].slice(0, 200); store('saved', JSON.stringify(saved)); render(); } });
const meta = (p) => el('div', { className: 'meta' }, el('time', { dateTime: p.date, title: new Date(p.date).toLocaleString(code), textContent: ago(p.date) }),
  el('span', { textContent: [p.author, p.server].filter(Boolean).join(' · ') }));
// traducere în limba aleasă, cu traducătorul din browser (pe dispozitiv: textul nu pleacă nicăieri)
const canTranslate = 'Translator' in self;
const [trT, origT, autoT, noTrT] = ({ ro: ['Traducere', 'texte originale', 'Tradus automat', 'Traducerea în pagină merge doar în Chrome sau Edge pe calculator. Aici folosește „Traducere pagină” din meniul browserului.'],
  de: ['Übersetzung', 'Originaltexte', 'Automatisch übersetzt', 'Die Übersetzung auf der Seite funktioniert nur in Chrome oder Edge am Computer. Nutze hier die Übersetzungsfunktion des Browsers.'],
  fr: ['Traduction', 'textes originaux', 'Traduit automatiquement', 'La traduction intégrée ne fonctionne que dans Chrome ou Edge sur ordinateur. Utilisez ici la traduction de votre navigateur.'],
  es: ['Traducción', 'textos originales', 'Traducido automáticamente', 'La traducción integrada solo funciona en Chrome o Edge de escritorio. Aquí usa la traducción del navegador.'],
  it: ['Traduzione', 'testi originali', 'Tradotto automaticamente', 'La traduzione integrata funziona solo in Chrome o Edge su computer. Qui usa la traduzione del browser.'] })[code]
  || ['Translation', 'original texts', 'Machine translated', 'In-page translation only works in desktop Chrome or Edge. Here, use your browser’s “Translate page”.'];
let target = canTranslate ? store('translate') || '' : '';
const engines = new Map(), done = new Map();
const engine = (from, to) => {
  const k = `${from}>${to}`;
  if (!engines.has(k)) {
    const e = Translator.create({ sourceLanguage: from, targetLanguage: to });
    e.catch(() => engines.delete(k)); // fără model sau fără clic: se reîncearcă la următoarea afișare
    engines.set(k, e);
  }
  return engines.get(k);
};
let run = 0;
async function translate() {
  const mine = ++run, to = target;
  if (!to) return;
  for (const box of document.querySelectorAll('[data-from]')) {
    const from = box.dataset.from === 'nb' ? 'no' : box.dataset.from;
    if (from === to) continue;
    for (const n of box.querySelectorAll('.tx')) {
      const original = n.textContent, k = `${to}|${original}`;
      try {
        if (!done.has(k)) done.set(k, await (await engine(from, to)).translate(original));
      } catch { continue; }
      if (mine !== run) return; // pagina s-a schimbat între timp
      n.textContent = done.get(k); n.title = original; n.lang = to; box.classList.add('translated');
    }
  }
}
const tx = (node) => (node.classList.add('tx'), node);
const card = (p) => el('article', {}, p.image && el('a', { href: p.url, className: 'cover', target: '_blank', rel: 'noopener noreferrer nofollow', tabIndex: -1, ariaHidden: 'true' }, img(p.image)),
  el('div', { className: 'body' }, el('div', { className: 'row' }, badge(p), save(p)), meta(p),
    el('div', { className: 'words', lang: p.lang || code, dir: 'auto' }, el('h3', {}, tx(link(p, head(p)))), p.title && p.text && tx(el('p', { textContent: p.text }))), reason(p), report(p)));
// cardul cu limba textului, pentru traducere
const from = (p, node) => { if (p.lang) node.dataset.from = p.lang; return node; };
// 1 … 4 5 6 … 20
const pager = (pages) => {
  const show = [...new Set([0, page - 1, page, page + 1, pages - 1])].filter((i) => i >= 0 && i < pages).sort((a, b) => a - b);
  return show.flatMap((i, k) => [k && i - show[k - 1] > 1 ? el('span', { textContent: '…' }) : null,
    el('button', { type: 'button', textContent: i + 1, ariaPressed: String(i === page), onclick: () => { page = i; render(); scrollTo(0, 0); } })]).filter(Boolean);
};
// zona video de sus: unul mare și o listă din care alegi (fără derulare automată)
const [featT, popT, newT, addT] = ({ ro: ['Video recomandate', 'Populare', 'Noi', 'Propune un video'], de: ['Empfohlene Videos', 'Beliebt', 'Neu', 'Video vorschlagen'],
  fr: ['Vidéos à la une', 'Populaires', 'Récentes', 'Proposer une vidéo'], es: ['Vídeos destacados', 'Populares', 'Nuevos', 'Proponer un vídeo'],
  it: ['Video in evidenza', 'Popolari', 'Nuovi', 'Proponi un video'] })[code] || ['Featured videos', 'Popular', 'New', 'Suggest a video'];
let featSort = 'score', featUrl = '', featTag = '', featAuthor = '';
const [allVT, anyT] = ({ ro: ['Toate videoclipurile', 'Toate'], de: ['Alle Videos', 'Alle'], fr: ['Toutes les vidéos', 'Toutes'], es: ['Todos los vídeos', 'Todos'], it: ['Tutti i video', 'Tutti'] })[code] || ['All videos', 'All'];
const again = () => { featUrl = ''; featured(true); translate(); };
function featured(show) {
  let box = $('featured');
  if (!box) { box = el('section', { id: 'featured', ariaLabel: featT }); $('feed').before(box); }
  const key = SORTS[featSort][1];
  const videos = data.posts.filter((p) => p.platform === 'PeerTube' && p.video && p.image);
  const counts = new Map();
  for (const p of videos) for (const t of p.tags || []) counts.set(t, (counts.get(t) || 0) + 1);
  const list = videos.filter((p) => (!featTag || (p.tags || []).includes(featTag)) && (!featAuthor || p.author === featAuthor)).sort((a, b) => key(b) - key(a)).slice(0, 5);
  box.hidden = !show || !list.length;
  if (box.hidden) return;
  const cur = list.find((p) => p.url === featUrl) || list[0];
  const tab = (k, text) => el('button', { type: 'button', textContent: text, ariaPressed: String(featSort === k), onclick: () => { featSort = k; again(); } });
  const chip = (text, on, click) => el('button', { type: 'button', textContent: text, ariaPressed: String(on), onclick: () => { click(); again(); } });
  box.replaceChildren(
    el('div', { className: 'fhead' }, el('h2', { textContent: featT }), tab('score', popT), tab('date', newT),
      el('a', { textContent: `＋ ${addT}`, href: `mailto:alexio@trom.tf?subject=${encodeURIComponent('Video pentru Fediverse.ro')}` }),
      el('a', { textContent: 'RSS', href: `${main ? '' : '../'}video.xml`, target: '_blank', rel: 'noopener' })),
    el('div', { className: 'cats', hidden: !counts.size }, chip(anyT, !featTag && !featAuthor, () => { featTag = ''; featAuthor = ''; }),
      ...[...counts].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t]) => chip(`#${t}`, featTag === t, () => { featTag = t; featAuthor = ''; }))),
    from(cur, el('div', { className: 'fmain' }, el('a', { href: cur.url, target: '_blank', rel: 'noopener noreferrer nofollow', className: 'play', ariaLabel: head(cur) }, img(cur.image)),
      el('div', { className: 'words', lang: cur.lang || code }, el('h3', {}, tx(link(cur, head(cur))))), meta(cur), cur.author && chip(`▶ ${cur.author}`, featAuthor === cur.author, () => { featAuthor = featAuthor ? '' : cur.author; featTag = ''; }), report(cur))),
    el('div', { className: 'flist' }, ...list.map((p) => el('button', { type: 'button', ariaPressed: String(p === cur), title: head(p), ariaLabel: head(p),
      onclick: () => { featUrl = p.url; featured(true); translate(); } }, img(p.image)))),
    el('button', { type: 'button', className: 'allv', textContent: `${allVT} (${videos.length}) →`, onclick: () => { platform = 'PeerTube'; page = 0; render(); $('feed').scrollIntoView(); } }));
}
function render() {
  const q = $('q').value.trim().toLowerCase();
  const onlySaved = $('saved').ariaPressed === 'true';
  const found = (onlySaved ? [...saved] : data.posts).filter((p) => (!platform || p.platform === platform)
    && (!q || `${p.title} ${p.text} ${p.author} ${p.server} ${(p.tags || []).join(' ')}`.toLowerCase().includes(q)));
  const key = SORTS[$('sort').value][1];
  found.sort((a, b) => key(b) - key(a));
  const videos = data.posts.filter((p) => p.video && p.image && (!platform || p.platform === platform)).sort((a, b) => b.score - a.score).slice(0, 8);
  $('videoBox').hidden = !videos.length;
  $('videos').replaceChildren(...videos.map((p) => el('div', { className: 'video' }, el('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer nofollow', className: 'play', ariaLabel: head(p) }, img(p.image)), link(p, head(p)), meta(p), report(p))));
  const pages = Math.ceil(found.length / PER);
  page = Math.min(page, Math.max(pages - 1, 0));
  $('feed').replaceChildren(...found.slice(page * PER, (page + 1) * PER).map((p) => from(p, card(p))));
  if (!found.length) $('feed').append(el('p', { textContent: none }));
  $('pages').replaceChildren(...(pages > 1 ? pager(pages) : []));
  for (const box of document.querySelectorAll('.translated')) box.classList.remove('translated');
  featured(!platform || platform === 'PeerTube' ? !q && !onlySaved && !page : false);
  translate();
  // filtrele rămân în adresă, ca să poată fi trimise
  history.replaceState(null, '', location.pathname + (platform || q ? '#' + new URLSearchParams({ ...(platform && { p: platform }), ...(q && { q }) }) : ''));
  for (const b of $('nav').children) b.ariaPressed = String(b.value === platform);
}
(async () => {
  try { data = await (await fetch('data.json', { cache: 'no-cache' })).json(); }
  catch { $('feed').textContent = unavailable; return; }
  data.posts = data.posts.map(safe);
  $('updated').textContent = `${updated}: ${new Date(data.generatedAt).toLocaleString(code)}`;
  const count = (a) => a.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());
  const platforms = count(data.posts.map((p) => p.platform));
  $('nav').replaceChildren(...[['', data.posts.length], ...[...platforms].sort((a, b) => b[1] - a[1])].map(([k, n]) =>
    el('button', { value: k, textContent: `${k || all} (${n})`, onclick: () => { platform = k; page = 0; render(); } })));
  const name = (c) => { try { return new Intl.DisplayNames([c], { type: 'language' }).of(c); } catch { return c; } };
  const base = main ? '' : '../';
  document.querySelector('footer').append(el('p', {}, el('a', { href: `${base}cum-alegem.html`, target: '_blank', rel: 'noopener', textContent: howT })));
  $('langs').replaceChildren(el('a', { href: base || './', textContent: allLangs, ariaCurrent: main ? 'page' : 'false' }),
    ...data.langs.map((c) => el('a', { href: `${base}${c}/`, textContent: name(c), lang: c, ariaCurrent: !main && c === code ? 'page' : 'false' })));
  const sel = el('select', { id: 'translate', ariaLabel: trT }, new Option(`${trT}: ${origT}`, ''),
    ...[...new Set([code, ...data.langs])].map((c) => new Option(`${trT}: ${name(c)}`, c === 'nb' ? 'no' : c)));
  sel.value = target;
  sel.onchange = () => {
    if (!canTranslate) { sel.value = ''; $('rules').textContent = noTrT; return; }
    target = sel.value; store('translate', target);
    // modelele se descarcă doar în urma unui clic: se cer acum pentru limbile de pe pagină
    for (const f of new Set([...document.querySelectorAll('[data-from]')].map((b) => b.dataset.from))) if (target && f !== target) engine(f === 'nb' ? 'no' : f, target).catch(() => {});
    render();
  };
  $('sort').after(sel);
  const tags = [...count(data.posts.flatMap((p) => p.tags || []))].sort((a, b) => b[1] - a[1]).slice(0, 24);
  const max = tags[0]?.[1] || 1;
  $('tags').replaceChildren(...tags.sort((a, b) => a[0].localeCompare(b[0])).map(([t, n]) => {
    const b = el('button', { type: 'button', textContent: t, title: String(n), onclick: () => { $('q').value = t; page = 0; render(); } });
    b.style.fontSize = `${0.75 + 0.55 * (n / max)}rem`; return b;
  }));
  $('tags').parentElement.hidden = !tags.length;
  $('cats').replaceChildren(...[...platforms].sort((a, b) => b[1] - a[1]).map(([k, n]) => el('button', { type: 'button', className: `b-${k.toLowerCase()}`,
    onclick: () => { platform = k; page = 0; render(); scrollTo(0, 0); } }, el('small', { textContent: String(n) }), el('strong', { textContent: k }))));
  $('langNow').textContent = '🌐 ' + (main ? allLangs : name(code));
  $('today').textContent = new Date().toLocaleDateString(code, { day: 'numeric', month: 'long', year: 'numeric' });
  const compact = (on) => { document.body.classList.toggle('compact', on); $('view').ariaPressed = String(on); };
  compact(store('compact') === '1');
  $('view').title = $('view').ariaLabel = compactT; $('saved').title = $('saved').ariaLabel = savedT;
  $('view').onclick = () => { const on = $('view').ariaPressed !== 'true'; store('compact', on ? '1' : ''); compact(on); };
  $('saved').onclick = () => { $('saved').ariaPressed = String($('saved').ariaPressed !== 'true'); page = 0; render(); };
  const hash = new URLSearchParams(location.hash.slice(1));
  if (platforms.has(hash.get('p'))) platform = hash.get('p');
  $('q').value = hash.get('q') || '';
  document.addEventListener('keydown', (e) => { if (e.key === '/' && document.activeElement !== $('q')) { e.preventDefault(); $('q').focus(); } });
  $('stats').replaceChildren(el('tr', {}, ...[platformT, serversT, activeT].map((t) => el('th', { textContent: t }))),
    ...data.software.map((s) => el('tr', {}, ...[s.name, s.servers.toLocaleString(code), s.mau.toLocaleString(code)].map((t) => el('td', { textContent: t })))));
  rankOf = new Map([...data.posts].sort((a, b) => b.score - a.score).map((p, i) => [p, i + 1]));
  $('sort').onchange = () => { store('sort', $('sort').value); page = 0; render(); };
  $('q').oninput = () => { page = 0; render(); };
  render();
})();
