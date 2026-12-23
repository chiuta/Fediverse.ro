'use strict';
// Fediverse TV: plays the newest videos one after another. Nothing loads from a video server before the start click.
const $ = (id) => document.getElementById(id);
const ro = /^ro/i.test(navigator.language);
const T = ro ? { all: 'Toate', start: 'Pornește televizorul', auto: 'Trecere automată', none: 'Nimic de afișat.', note: 'Playerul se încarcă de pe serverul fiecărui clip, care îți poate vedea adresa IP. Pauza din player nu oprește cronometrul: folosește „Trecere automată”.' }
  : { all: 'All', start: 'Turn on the TV', auto: 'Auto next', none: 'Nothing to show.', note: "The player loads from each video's server, which can see your IP address. Pausing the player does not stop the timer: use “Auto next”." };
const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);
let videos = [], list = [], n = 0, cat = '', auto = true, on = false, timer = 0, turn = 0;

function info() {
  const v = list[n];
  $('title').textContent = v ? v.title : T.none;
  $('meta').textContent = v ? [v.author, v.server, v.category].filter(Boolean).join(' · ') : '';
  $('auto').textContent = `${T.auto} ${auto ? '✓' : '✗'}`;
  $('auto').setAttribute('aria-pressed', auto);
  $('queue').replaceChildren(...list.map((x, i) => {
    const b = el('button', { type: 'button', onclick: () => play(i) });
    b.append(el('img', { src: x.image, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' }), el('span', { textContent: x.title }));
    if (i === n) b.setAttribute('aria-current', 'true');
    const li = el('li'); li.append(b); return li;
  }));
}
// The duration comes from the video's server; without it there is no automatic change.
async function arm() {
  clearTimeout(timer);
  const v = list[n], mine = ++turn;
  if (!auto || !on || !v) return;
  try {
    const d = await (await fetch(`https://${v.server}/api/v1/videos/${encodeURIComponent(v.id)}`, { referrerPolicy: 'no-referrer' })).json();
    if (mine === turn && d.duration > 0) timer = setTimeout(() => play(n + 1), (d.duration + 8) * 1000);
  } catch { /* stays on this video until the viewer moves on */ }
}
function play(i) {
  if (!list.length) return;
  on = true; n = (i + list.length) % list.length;
  const v = list[n];
  const f = el('iframe', { src: `https://${v.server}/videos/embed/${encodeURIComponent(v.id)}?autoplay=1&p2p=0`, title: v.title, allow: 'autoplay; fullscreen', referrerPolicy: 'no-referrer' });
  f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-presentation');
  $('screen').replaceChildren(f);
  info(); arm();
}
function choose(c) {
  cat = c; list = videos.filter((v) => !c || v.category === c); n = 0;
  for (const b of $('cats').children) b.setAttribute('aria-pressed', b.dataset.c === c);
  if (on) play(0); else info();
}
$('note').textContent = T.note;
$('start').textContent = `▶ ${T.start}`;
$('start').onclick = () => play(n);
$('prev').onclick = () => play(n - 1);
$('next').onclick = () => play(n + 1);
$('auto').onclick = () => { auto = !auto; info(); arm(); };
$('full').onclick = () => $('screen').requestFullscreen?.();
addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') play(n + 1); else if (e.key === 'ArrowLeft') play(n - 1); });

fetch('../videos.json', { cache: 'no-cache' }).then((r) => r.json()).then((data) => {
  videos = data.filter((v) => /^https:\/\//.test(v.url) && /^[a-z0-9.-]+$/i.test(v.server)).map((v) => ({ ...v, id: v.url.split('/').pop() }));
  const cats = ['', ...[...new Set(videos.map((v) => v.category).filter(Boolean))].sort()];
  $('cats').replaceChildren(...cats.map((c) => { const b = el('button', { type: 'button', textContent: c || T.all, onclick: () => choose(c) }); b.dataset.c = c; return b; }));
  choose('');
}).catch(() => info());
