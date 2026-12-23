'use strict';
const $ = (id) => document.getElementById(id), PER = 25;
const el = (t, props = {}, ...kids) => { const e = Object.assign(document.createElement(t), props); e.append(...kids.filter(Boolean)); return e; };
const link = (p, text) => el('a', { href: p.url, textContent: text, rel: 'noopener noreferrer nofollow', target: '_blank' });
const noImg = () => { try { return localStorage.getItem('noimg') === '1'; } catch { return false; } };
const img = (src) => src && !noImg() && el('img', { src, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' });
const code = document.documentElement.lang, main = !location.pathname.replace(/index\.html$/, '').endsWith(`/top/${code}/`);
const [tagline, theme, updated, skip, search, all, videosT, loading, none, unavailable, platformsT, platformT, serversT, activeT, statsT, imageT, allLangs] = (I18N[code] || Object.values(I18N)[0]).split('|');
for (const [id, t] of [['tagline', tagline], ['theme', theme], ['vh', videosT], ['sum', platformsT], ['statsLabel', statsT]]) $(id).textContent = t;
document.querySelector('.skip').textContent = skip; $('q').placeholder = search; $('q').ariaLabel = search; $('feed').firstElementChild.textContent = loading;
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
const [likesT, sharesT, repliesT, viewsT, scoreT, sortT, newestT, hourT, inTopT, noDataT, rulesT] = (I18N2[code] || Object.values(I18N2)[0]).split('|');
const [savedT, compactT, reportT, howT, trT, origT, autoT, noTrT, featT, popT, newT, addT, allVT, anyT] = (I18N3[code] || Object.values(I18N3)[0]).split('|');
$('rules').textContent = rulesT; $('sortLabel').textContent = sortT;
const perHour = (p) => p.score / Math.max((Date.parse(data.generatedAt) - Date.parse(p.date)) / 36e5, 1);
const SORTS = { score: [scoreT, (p) => p.score], date: [newestT, (p) => Date.parse(p.date)], hour: [hourT, perHour],
  likes: [likesT, (p) => p.m?.[0] || 0], shares: [sharesT, (p) => p.m?.[1] || 0], replies: [repliesT, (p) => p.m?.[2] || 0], views: [viewsT, (p) => p.m?.[3] || 0] };
$('sort').replaceChildren(...Object.entries(SORTS).map(([k, [t]]) => new Option(t, k)));
if (SORTS[store('sort')]) $('sort').value = store('sort');
let rankOf = new Map();
SORTS.rise = [(X[code] || X.en)[7], (p) => p.rise || 0];
$('sort').add(new Option(SORTS.rise[0], 'rise'));
if (store('sort') === 'rise') $('sort').value = 'rise';
const why = (p) => {
  const [l = 0, s = 0, r = 0, v = 0] = p.m || [];
  if (!p.score) return `${inTopT}: ${noDataT}`;
  const parts = v ? [`${v} ${viewsT}`, `5×${l} ${likesT}`] : [`${l} ${likesT}`, s && `2×${s} ${sharesT}`, `${r} ${repliesT}`];
  return `${inTopT} ${rankOf.has(p) ? `#${rankOf.get(p)} · ` : ''}${scoreT} ${p.score} = ${parts.filter(Boolean).join(' + ')} · ${Math.round(perHour(p) * 10) / 10} ${hourT}`;
};
const reason = (p) => el('div', { className: 'why', textContent: why(p) });
let data, platform = '', page = 0, newVideos = [];
if (store('theme')) document.documentElement.dataset.theme = store('theme');
$('theme').onclick = () => {
  const d = document.documentElement, dark = d.dataset.theme ? d.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches;
  d.dataset.theme = dark ? 'light' : 'dark'; store('theme', d.dataset.theme);
};
const head = (p) => p.title || (p.text.length > 90 ? p.text.slice(0, 90) + '…' : p.text) || imageT;
// imagini doar de pe servere cu moderare cunoscută; lista se completează manual
const TRUSTED = new Set(('mastodon.social mstdn.social mas.to mastodon.online fosstodon.org hachyderm.io chaos.social social.tchncs.de mastodon.nl piaille.fr mastodon.uno masto.es mastodonsweden.se troet.cafe mastodon.cl pixelfed.social lemmy.world feddit.org '
  + 'framatube.org video.blender.org tilvids.com peertube.tv tube.tchncs.de diode.zone urbanists.video spectra.video makertube.net tube.kockatoo.org video.hardlimit.com peertube.uno').split(' '));
const safe = (p) => (TRUSTED.has(p.server) ? p : { ...p, image: '' });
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
  el('div', { className: 'body' }, el('div', { className: 'row' }, badge(p), isNew(p) && el('span', { className: 'isnew', textContent: T[2] }), save(p)), meta(p),
    el('div', { className: 'words', lang: p.lang || code, dir: 'auto' }, el('h3', {}, tx(link(p, head(p)))), p.title && p.text && tx(el('p', { textContent: p.text }))), others(p), reason(p), report(p)));
// cardul cu limba textului, pentru traducere
const from = (p, node) => { if (p.lang) node.dataset.from = p.lang; return node; };
// 1 … 4 5 6 … 20
const pager = (pages) => {
  const show = [...new Set([0, page - 1, page, page + 1, pages - 1])].filter((i) => i >= 0 && i < pages).sort((a, b) => a - b);
  return show.flatMap((i, k) => [k && i - show[k - 1] > 1 ? el('span', { textContent: '…' }) : null,
    el('button', { type: 'button', textContent: i + 1, ariaPressed: String(i === page), onclick: () => { page = i; render(); scrollTo(0, 0); } })]).filter(Boolean);
};
// zona video de sus: unul mare și o listă din care alegi (fără derulare automată)
let featSort = 'score', featUrl = '', featTag = '', featAuthor = '';
const again = () => { featUrl = ''; featured(true); translate(); };
function featured(show) {
  let box = $('featured');
  if (!box) { box = el('section', { id: 'featured', ariaLabel: featT }); $('feed').before(box); }
  const key = SORTS[featSort][1];
  const videos = data.posts.filter((p) => ok(p) && p.platform === 'PeerTube' && p.video && p.image);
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
// Left column: six videos at a time, from different categories, rotating by itself.
const ROT = 6;
let rotList = [], rotAt = 0, rotStop = matchMedia('(prefers-reduced-motion: reduce)').matches;
function mix(list) {
  const groups = new Map();
  for (const p of list) { const k = p.category || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
  const out = [], cols = [...groups.values()];
  for (let i = 0; out.length < list.length; i++) for (const g of cols) if (g[i]) out.push(g[i]);
  return out;
}
function showVideos() {
  const n = rotList.length;
  rotAt = n ? ((rotAt % n) + n) % n : 0;
  $('videos').replaceChildren(...Array.from({ length: Math.min(ROT, n) }, (_, k) => rotList[(rotAt + k) % n]).map((p) => el('div', { className: 'video' }, el('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer nofollow', className: 'play', ariaLabel: head(p) }, img(p.image)), link(p, head(p)), meta(p), p.category && el('div', { className: 'cat', textContent: p.category }), report(p))));
  let nav = $('rot');
  if (!nav) {
    const b = (text, label, fn) => el('button', { type: 'button', textContent: text, ariaLabel: label, title: label, onclick: fn });
    nav = el('div', { id: 'rot' }, b('‹', 'Înapoi / Previous', () => step(-ROT)), b('', 'Pauză / Pause', () => { rotStop = !rotStop; showVideos(); translate(); }), b('›', 'Înainte / Next', () => step(ROT)));
    $('videos').before(nav);
  }
  nav.hidden = n <= ROT;
  nav.children[1].textContent = rotStop ? '▶' : '❚❚';
  nav.children[1].ariaPressed = String(rotStop);
}
function step(d) { rotAt += d; showVideos(); translate(); }
setInterval(() => {
  const box = $('videoBox');
  if (rotStop || document.hidden || rotList.length <= ROT || box.matches(':hover') || box.contains(document.activeElement)) return;
  $('videos').classList.add('out');
  setTimeout(() => { step(ROT); $('videos').classList.remove('out'); }, 450);
}, 12000);
const thumb = (src) => { const i = img(src); if (i) i.onerror = () => i.remove(); return i; };
// postările din Top pe categorii, după etichete și cuvinte din titlu (ordinea = CATS)
const CATS_RE = [
  'news|politi[cq]\\w*|știri|actualit\\w*|nachrichten|election\\w*|government|guvern\\w*|trump|parliament|government\\w*|president|minist\\w*|police|war|guerre|krieg|guerra|wahl\\w*|gouvernement|gobierno|governo|regierung|polic\\w*|europe\\w*|ukrain\\w*|worldnews',
  'tech\\w*|linux|software|opensource|fediverse|programming|computer\\w*|internet|privacy|datenschutz|android|ai|ki|ia|technology|apple|google|microsoft|github|gitlab|selfhosted|programmerhumor|mastodon|lemmy|peertube|hardware|cyber\\w*|informatique|logiciel\\w*',
  'science\\w*|știință|wissenschaft|space|astronom\\w*|physics|research|climate|climat\\w*|health|mathematic\\w*|scien\\w*|astro\\w*|nasa|univers\\w*|climate\\w*|klima|santé|salud|gesundheit|medicine|biology',
  'nature|natur|animals?|cats?|dogs?|birds?|squirrels?|garden\\w*|wildlife|plants?|flowers?|caturday|pets?|tree|forest|mountain|snow|sunset|sunrise|winter|bloomscrolling|chien|katze|hund|gato|perro|aww|birding|naturephotography|natură|pisic\\w*|câine|câini',
  'art|artwork|drawing|painting|illustration|photo\\w*|foto\\w*|desen\\w*|dessin|kunst|arte|artist\\w*|mastoart|sketch|photography|fotografie|artă|knitting|craft\\w*',
  'music|musique|musik|muzică|música|song|album|concert|band|musica|musicsky|vinyl|rock|jazz|metal|nowplaying',
  'film|films|movies?|cinema|tv|television|series|trailer|video\\w*|série|serie|kino|movie\\w*|anime|netflix|documentary|documentaire',
  'gaming|games?|gamedev|indiedev|videogiochi|jocuri|spiele|jeux|steam|nintendo|playstation|xbox|minecraft|pcgaming|games\\w*|rpg|dnd',
  'books?|literatur\\w*|reading|culture|cultura|history|istorie|poetry|writing|comics?|livre\\w*|libro\\w*|buch|bücher|bookstodon|cărți|carte|literature|philosoph\\w*|museum',
  'food|cooking|recipes?|cuisine|patisserie|bread|coffee|foodporn|vegan|kitchen|essen|cocina|mâncare|rețet\\w*',
  'travel\\w*|trip|journey|voyage|reisen|călător\\w*|vacation|holiday\\w*|bahn|vanlife',
  'sports?|football|soccer|cycling|running|yoga|chess|hiking|bike|cycliste|fußball|fotbal|olympi\\w*|nba|nfl',
  'humou?r|funny|memes?|jokes?|satire|foksuk|comicstrips|lol|humor\\w*|shitpost\\w*|linuxmemes|lustig|drôle',
  'activism|society|education|rights|justice|christmas|crăciun|noel|noël|navidad|weihnacht\\w*|xmas|lgbt\\w*|feminis\\w*|antiwork|school|solidar\\w*',
].map((w) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${w})(?![\\p{L}\\p{N}])`, 'iu'));
const catOf = (p) => {
  const tags = [...(p.tags || []), /^(Lemmy|PieFed|Mbin)$/.test(p.platform) ? p.author : ''].join(' '), title = (p.title || (p.text || '').slice(0, 160)).replace(/https?:\/\/\S+/g, '');
  const i = [tags, title].flatMap((s) => CATS_RE.map((r) => r.test(s))).indexOf(true);
  return i < 0 ? CATS_RE.length : i % CATS_RE.length;
};
function topics(list) {
  const names = CATS[code] || CATS.en, groups = names.slice(1).map(() => []);
  for (const p of [...list].sort((a, b) => b.score - a.score)) groups[catOf(p)].push(p);
  const row = (p) => el('div', { className: 'topic' }, p.image && el('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer nofollow', ariaLabel: head(p) }, thumb(p.image)),
    el('div', {}, link(p, head(p)), el('small', { textContent: p.server })));
  $('ch').textContent = names[0];
  $('topics').replaceChildren(...groups.flatMap((g, i) => (g.length ? [el('h3', { textContent: `${names[i + 1]} (${g.length})` }), ...g.slice(0, 4).map(row),
    g.length > 4 && el('details', {}, el('summary', { textContent: `+${g.length - 4}` }), ...g.slice(4).map(row))].filter(Boolean) : [])));
}
// filtru personal: postările care conțin aceste cuvinte nu se afișează (doar în acest browser)
const T = X[code] || X.en;
let muted = [];
const setMuted = (v) => {
  muted = v.toLowerCase().split(',').map((w) => w.trim()).filter(Boolean).map((w) => {
    const e = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}]/u.test(w) ? e : `(?<![\\p{L}\\p{N}])${e}(?![\\p{L}\\p{N}])`, 'u');
  });
};
setMuted(store('mute') || '');
const ok = (p) => { const s = `${p.title} ${p.text} ${p.author} ${(p.tags || []).join(' ')}`.toLowerCase(); return !muted.some((r) => r.test(s)); };
const visit = (store('visit') || '').split('|').map(Number);
const since = Date.now() - (visit[0] || 0) > 18e5 ? visit[0] || 0 : visit[1] || 0;
store('visit', `${Date.now()}|${since}`);
const isNew = (p) => since > 0 && Date.parse(p.date) > since;
let listed = [];
function listen() {
  if (!('speechSynthesis' in window)) return;
  let on = false;
  const b = el('button', { type: 'button', className: 'listen', textContent: `🔊 ${T[4]}`, ariaPressed: 'false' });
  const set = (v) => { on = v; b.ariaPressed = String(v); b.textContent = v ? `⏹ ${T[5]}` : `🔊 ${T[4]}`; };
  b.onclick = () => {
    speechSynthesis.cancel();
    if (on) return set(false);
    set(true);
    const list = listed.slice(0, 10);
    list.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(head(p).replace(/https?:\/\/\S+/g, ''));
      u.lang = p.lang || code;
      if (i === list.length - 1) u.onend = () => set(false);
      speechSynthesis.speak(u);
    });
  };
  addEventListener('pagehide', () => speechSynthesis.cancel());
  $('view').before(b);
}
const words = (p) => new Set((p.title || p.text || '').toLowerCase().replace(/https?:\/\/\S+/g, '').match(/[\p{L}\p{N}]{3,}/gu) || []);
const extLink = (p) => ((p.text || '').match(/https?:\/\/[^\s<>"]+\/[^\s<>"]{8,}/) || [''])[0].replace(/[?#].*|[.,)…]+$/g, '');
const same = new Map(); // url → grupul de postări despre același subiect
function cluster(list) {
  const groups = [];
  for (const p of [...list].sort((a, b) => b.score - a.score)) {
    const w = words(p), l = extLink(p);
    let g = groups.find((x) => {
      if (l && x.l === l) return true;
      if (w.size < 5 || x.w.size < 5) return false;
      const n = [...w].filter((k) => x.w.has(k)).length;
      return n / (w.size + x.w.size - n) >= 0.6;
    });
    if (!g) groups.push(g = { w, l, items: [] });
    g.items.push(p); same.set(p.url, g);
  }
}
// din fiecare grup rămâne prima postare din listă
const once = (list) => { const seen = new Set(); return list.filter((p) => { const g = same.get(p.url) || p; return !seen.has(g) && seen.add(g); }); };
function others(p) {
  const rest = (same.get(p.url)?.items || []).filter((x) => x.url !== p.url);
  return rest.length ? el('details', { className: 'others' }, el('summary', { textContent: T[6].replace('{n}', rest.length) }),
    ...rest.map((x) => el('div', {}, link(x, `${x.server}: ${head(x)}`)))) : null;
}
let mine = new Set((store('mine') || '').split(',').filter(Boolean).map(Number));
function myTop() {
  const names = (CATS[code] || CATS.en).slice(1, -1);
  $('view').before(el('details', { className: 'mine' }, el('summary', { textContent: `⭐ ${T[8]}` }), el('p', { textContent: T[9] }),
    ...names.map((n, i) => {
      const c = el('input', { type: 'checkbox', checked: mine.has(i), onchange: () => { if (c.checked) mine.add(i); else mine.delete(i); store('mine', [...mine].join(',')); page = 0; render(); } });
      return el('label', {}, c, ` ${n}`);
    })));
}
const day = new URLSearchParams(location.search).get('zi') || '';
async function archive() {
  try {
    const days = await (await fetch(`${main ? '' : '../'}archive/index.json`, { cache: 'no-cache' })).json();
    const sel = el('select', { ariaLabel: T[10] }, new Option(`${T[10]}: ${T[11]}`, ''), ...days.map((d) => new Option(`${T[10]}: ${new Date(d).toLocaleDateString(code, { day: 'numeric', month: 'long' })}`, d)));
    sel.value = day; sel.onchange = () => location.assign(sel.value ? `?zi=${sel.value}` : location.pathname);
    $('view').before(sel);
  } catch {}
}
// modul ziar: prima pagină, apoi câte o pagină pe categorie (ca modul TV, dar de citit)
function newspaper() {
  const posts = once(data.posts.filter(ok)).sort((a, b) => b.score - a.score);
  if (!posts.length) return;
  const names = CATS[code] || CATS.en;
  const pages = [['', posts.slice(0, 13)], ...names.slice(1).map((n, i) => [n, posts.filter((p) => catOf(p) === i).slice(0, 12)]).filter(([, l]) => l.length)];
  let n = 0;
  const box = el('dialog', { className: 'paper', ariaLabel: T[12] }), sheet = el('div', { className: 'sheet' }), section = el('p', { className: 'section' });
  const story = (p, i) => from(p, el('article', { className: i ? '' : 'lead' }, el('div', { className: 'words', lang: p.lang || code, dir: 'auto' }, el('h3', {}, tx(link(p, head(p)))),
    p.image && el('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer nofollow', tabIndex: -1, ariaHidden: 'true' }, thumb(p.image)),
    p.title && p.text && tx(el('p', { textContent: p.text }))), el('small', { textContent: [p.author, p.server, ago(p.date)].filter(Boolean).join(' · ') })));
  const show = (d) => {
    n = (n + d + pages.length) % pages.length;
    const [name, list] = pages[n];
    section.textContent = `${name || 'Top'} · ${n + 1}/${pages.length}`;
    sheet.replaceChildren(...list.map(story)); box.scrollTop = 0; translate();
  };
  const b = (text, label, fn) => el('button', { type: 'button', textContent: text, ariaLabel: label, title: label, onclick: fn });
  box.append(el('div', { className: 'tools2' }, b('‹', '‹', () => show(-1)), b('›', '›', () => show(1)), b(`🖨 ${T[13]}`, T[13], () => print()), b('✕', '✕', () => box.close())),
    el('header', {}, el('h2', { textContent: 'Fediverse News' }), el('p', { textContent: new Date(data.generatedAt).toLocaleDateString(code, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) }), section), sheet);
  box.onkeydown = (e) => { if (e.key === 'ArrowLeft') show(-1); if (e.key === 'ArrowRight') show(1); };
  box.onclose = () => { box.remove(); if (newsPage) location.assign(location.pathname.replace(/news\/.*$/, '')); };
  document.body.append(box); box.showModal(); show(0);
}
const newsPage = /\/top\/news\/(index\.html)?$/.test(location.pathname);
function extras() {
  $('view').before(el('button', { type: 'button', className: 'zbtn', textContent: `📰 ${T[12]}`, onclick: newspaper }));
  archive();
  myTop();
  listen();
  const input = el('input', { type: 'search', value: store('mute') || '', placeholder: T[1], ariaLabel: T[0], title: T[1],
    onchange: () => { store('mute', input.value); setMuted(input.value); page = 0; render(); } });
  $('view').before(el('details', { className: 'mute' }, el('summary', { textContent: `🚫 ${T[0]}` }), input));
}
function render() {
  const q = $('q').value.trim().toLowerCase();
  const onlySaved = $('saved').ariaPressed === 'true';
  const found = (onlySaved ? [...saved] : data.posts).filter((p) => ok(p) && (!platform || p.platform === platform)
    && (!q || `${p.title} ${p.text} ${p.author} ${p.server} ${(p.tags || []).join(' ')}`.toLowerCase().includes(q)));
  const key = SORTS[$('sort').value][1];
  found.sort((a, b) => (mine.size ? mine.has(catOf(b)) - mine.has(catOf(a)) : 0) || key(b) - key(a));
  if (!onlySaved) found.splice(0, found.length, ...once(found));
  listed = found.slice(page * PER);
  // coloana din stânga: videoclipuri noi din toate categoriile (videos.json); altfel cele din Top
  const videos = newVideos.length ? newVideos : data.posts.filter((p) => p.platform === 'PeerTube' && p.video && p.image).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  $('videoBox').hidden = !videos.length;
  rotList = mix(videos.filter(ok));
  showVideos();
  topics(data.posts.filter((p) => ok(p) && (!platform || p.platform === platform)));
  const pages = Math.ceil(found.length / PER);
  page = Math.min(page, Math.max(pages - 1, 0));
  $('feed').replaceChildren(...found.slice(page * PER, (page + 1) * PER).map((p) => from(p, card(p))));
  if (!found.length) $('feed').append(el('p', { textContent: none }));
  $('pages').replaceChildren(...(pages > 1 ? pager(pages) : []));
  const fresh = found.filter(isNew).length;
  $('rules').textContent = (fresh ? `✨ ${T[3].replace('{n}', fresh)}. ` : '') + rulesT;
  for (const box of document.querySelectorAll('.translated')) box.classList.remove('translated');
  featured(!platform || platform === 'PeerTube' ? !q && !onlySaved && !page : false);
  translate();
  // filtrele rămân în adresă, ca să poată fi trimise
  history.replaceState(null, '', location.pathname + location.search + (platform || q ? '#' + new URLSearchParams({ ...(platform && { p: platform }), ...(q && { q }) }) : ''));
  for (const b of $('nav').children) b.ariaPressed = String(b.value === platform);
}
(async () => {
  try { data = await (await fetch(/^\d{4}-\d\d-\d\d$/.test(day) ? `${main ? '' : '../'}archive/${day}.json` : 'data.json', { cache: 'no-cache' })).json(); }
  catch { $('feed').textContent = unavailable; return; }
  if (day && !main) data.posts = data.posts.filter((p) => p.lang === code);
  data.posts = data.posts.map(safe);
  cluster(data.posts);
  fetch(`${main ? '' : '../'}videos.json`, { cache: 'no-cache' }).then((r) => r.json()).then((v) => { newVideos = v.map(safe).filter((p) => p.image && /^https:/.test(p.url)); render(); }).catch(() => {});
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
  extras();
  rankOf = new Map([...data.posts].sort((a, b) => b.score - a.score).map((p, i) => [p, i + 1]));
  $('sort').onchange = () => { store('sort', $('sort').value); page = 0; render(); };
  $('q').oninput = () => { page = 0; render(); };
  // uneltele rar folosite stau într-un singur meniu, ca bara să rămână scurtă
  const panel = el('div', { className: 'panel' }), more = el('details', { className: 'morebox' }, el('summary', { textContent: '⋯', ariaLabel: '⋯' }), panel);
  document.querySelector('.tools').append(more);
  const off = el('input', { type: 'checkbox', checked: noImg(), onchange: () => { store('noimg', off.checked ? '1' : ''); location.reload(); } });
  panel.append(el('label', {}, off, ` 🖼️ ✕ ${imageT}`));
  panel.append(...document.querySelectorAll('.tools > #translate, .tools > select[aria-label]:not(#sort), .tools > .listen, .tools > .mine, .tools > .mute, .tools > #view'));
  document.addEventListener('click', (e) => { if (more.open && e.target.isConnected && !more.contains(e.target)) more.open = false; });
  render();
  if (newsPage) newspaper();
})();
