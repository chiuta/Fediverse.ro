'use strict';
// Valuri: a Wave-style view over Fediverse threads, using the Mastodon client API. No server of its own.
const $ = s => document.querySelector(s);
const LANGS = ['ro', 'en', 'bg', 'crh', 'cs', 'de', 'el', 'eo', 'es', 'fr', 'hr', 'hu', 'hy', 'it', 'ja', 'ko', 'la', 'mk', 'pl', 'pt', 'rmy', 'ru', 'rue', 'sk', 'sq', 'sr', 'tr', 'uk', 'yi', 'zh'];
const T = {};
const pick = [new URLSearchParams(location.search).get('lang'), localStorage.getItem('v.lang'), ...navigator.languages.map(l => l.slice(0, 2))];
let lang = pick.find(l => LANGS.includes(l)) || 'ro';
const t = k => T[lang]?.[k] ?? T.en?.[k] ?? '';
async function useLang(l) {
  for (const c of ['en', l]) if (!T[c]) T[c] = await (await fetch(`i18n/${c}.json`)).json();
  lang = l;
}
// some codes have no date formatting in the browser
const locale = () => Intl.DateTimeFormat.supportedLocalesOf(lang).length ? lang : 'ro';
let auth = JSON.parse(localStorage.getItem('v.auth') || 'null'); // {host, token, me}
let wave = null; // {host, id, posts, demo}
let shown = 0, timer = null, playing = null, known = new Set(), drafting = false;

function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  Object.assign(n, props || {});
  n.append(...kids.filter(k => k != null && k !== false));
  return n;
}
const say = m => { $('#status').textContent = m || ''; };
const fail = e => say(t('err') + e.message);
const safeUrl = u => { try { const x = new URL(u); return x.protocol === 'https:' ? x.href : null; } catch { return null; } };

// Remote HTML is rebuilt from an allowlist: no attributes survive except a checked href.
const OK = new Set(['P', 'BR', 'A', 'SPAN', 'B', 'STRONG', 'I', 'EM', 'U', 'DEL', 'S', 'CODE', 'PRE', 'BLOCKQUOTE', 'UL', 'OL', 'LI']);
function clean(html) {
  const out = document.createDocumentFragment();
  (function walk(from, to) {
    for (const c of from.childNodes) {
      if (c.nodeType === 3) to.append(c.textContent);
      else if (c.nodeType === 1 && !/^(SCRIPT|STYLE|TEMPLATE|IFRAME)$/i.test(c.tagName)) {
        if (!OK.has(c.tagName)) { walk(c, to); continue; }
        const n = document.createElement(c.tagName);
        const href = c.tagName === 'A' && safeUrl(c.getAttribute('href'));
        if (href) Object.assign(n, { href, target: '_blank', rel: 'noopener noreferrer' });
        walk(c, n); to.append(n);
      }
    }
  })(new DOMParser().parseFromString(html || '', 'text/html').body, out);
  return out;
}

async function api(host, path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body) headers['Content-Type'] = 'application/json';
  const r = await fetch(`https://${host}${path}`, { method, headers, body: body && JSON.stringify(body), signal: method === 'GET' ? AbortSignal.timeout(8000) : undefined });
  if (!r.ok) throw new Error(`${host}: HTTP ${r.status}`);
  return r.json();
}
const mine = (path, o = {}) => api(auth.host, path, { ...o, token: auth.token });

// ---- sign in (OAuth with PKCE) ----
const redirect = () => location.origin + location.pathname;
const b64 = a => btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const SCOPES = 'read write:statuses';
async function login(input) {
  const host = input.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^.*@/, '');
  if (!/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(host)) throw new Error(input);
  const app = await api(host, '/api/v1/apps', { method: 'POST', body: { client_name: 'Valuri (fediverse.ro)', redirect_uris: redirect(), scopes: SCOPES, website: 'https://fediverse.ro/valuri/' } });
  const verifier = b64(crypto.getRandomValues(new Uint8Array(32)));
  const state = b64(crypto.getRandomValues(new Uint8Array(16)));
  const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  sessionStorage.setItem('v.oauth', JSON.stringify({ host, verifier, state, id: app.client_id, secret: app.client_secret }));
  location.assign(`https://${host}/oauth/authorize?` + new URLSearchParams({ response_type: 'code', client_id: app.client_id, redirect_uri: redirect(), scope: SCOPES, state, code_challenge: challenge, code_challenge_method: 'S256' }));
}
async function finishLogin() {
  const q = new URLSearchParams(location.search);
  if (!q.get('code')) return;
  const s = JSON.parse(sessionStorage.getItem('v.oauth') || 'null');
  history.replaceState(null, '', location.pathname);
  sessionStorage.removeItem('v.oauth');
  if (!s || s.state !== q.get('state')) return;
  const tok = await api(s.host, '/oauth/token', { method: 'POST', body: { grant_type: 'authorization_code', code: q.get('code'), client_id: s.id, client_secret: s.secret, redirect_uri: redirect(), code_verifier: s.verifier } });
  const me = await api(s.host, '/api/v1/accounts/verify_credentials', { token: tok.access_token });
  auth = { host: s.host, token: tok.access_token, id: s.id, secret: s.secret, me: { id: me.id, acct: me.username } };
  localStorage.setItem('v.auth', JSON.stringify(auth));
}
async function logout() {
  try { await api(auth.host, '/oauth/revoke', { method: 'POST', body: { client_id: auth.id, client_secret: auth.secret, token: auth.token } }); } catch {}
  localStorage.removeItem('v.auth');
  location.reload();
}

// ---- loading waves ----
async function thread(host, id, token) {
  const s = await api(host, `/api/v1/statuses/${encodeURIComponent(id)}`, { token });
  const c = await api(host, `/api/v1/statuses/${encodeURIComponent(id)}/context`, { token });
  const root = c.ancestors[0];
  if (root) return thread(host, root.id, token);
  return [s, ...c.descendants];
}
async function openWave(host, id) {
  demoRun++;
  say(t('loading'));
  const token = auth && auth.host === host ? auth.token : undefined;
  const posts = await thread(host, id, token);
  wave = { host, id: posts[0].id, posts, token };
  start();
}
async function openUrl(url) {
  const u = new URL(url);
  if (auth) {
    const r = await mine('/api/v2/search?' + new URLSearchParams({ q: url, type: 'statuses', resolve: 'true', limit: '1' }));
    if (r.statuses[0]) return openWave(auth.host, r.statuses[0].id);
  }
  const id = u.pathname.split('/').filter(Boolean).pop();
  if (u.protocol !== 'https:' || !id) throw new Error(url);
  return openWave(u.hostname, id);
}
function start() {
  stopPlay(); drafting = false;
  known = new Set(wave.posts.map(p => p.id));
  shown = wave.posts.length;
  note();
  render();
  clearInterval(timer);
  if (!wave.demo) timer = setInterval(refresh, 15000);
}
async function refresh() {
  if (document.hidden || drafting || playing || !wave || wave.demo) return;
  const w = wave;
  try {
    let posts = await thread(w.host, w.id, w.token);
    if (w.sample) posts = posts.filter(showable);
    if (w !== wave || drafting || playing) return;
    const stamp = a => a.map(p => p.id + (p.edited_at || '') + (p.poll ? p.poll.votes_count : '')).join();
    if (stamp(posts) === stamp(w.posts)) return;
    const atEnd = shown === w.posts.length;
    w.posts = posts;
    if (atEnd) shown = posts.length;
    render();
  } catch (e) { fail(e); }
}

// ---- rendering ----
const chrono = () => [...wave.posts].sort((a, b) => a.created_at.localeCompare(b.created_at));
function render() {
  const all = chrono(), visible = new Set(all.slice(0, shown).map(p => p.id));
  const kids = new Map();
  for (const p of all) {
    const key = known.has(p.in_reply_to_id) || wave.posts.some(x => x.id === p.in_reply_to_id) ? p.in_reply_to_id : (p.id === wave.id ? null : wave.id);
    kids.set(key, [...(kids.get(key) || []), p]);
  }
  const node = p => visible.has(p.id) && el('div', { className: 'blip' + (known.has(p.id) ? '' : ' fresh') },
    blip(p), el('div', { className: 'kids' }, ...(kids.get(p.id) || []).map(node)));
  $('#wave').replaceChildren(...(kids.get(null) || []).map(node).filter(Boolean));
  wave.posts.forEach(p => known.add(p.id));
  $('#bar').hidden = false;
  const people = new Map(all.slice(0, shown).map(p => [p.account.acct, p.account]));
  $('#people').replaceChildren(...[...people.values()].map(a => avatar(a)));
  $('#time').max = all.length; $('#time').value = shown;
  $('#pos').textContent = `${shown}/${all.length}`;
}
const avatar = a => {
  const src = safeUrl(a.avatar_static), o = { className: 'av', title: '@' + a.acct };
  return src ? el('img', { ...o, src, alt: '@' + a.acct }) : el('span', o, a.acct[0].toUpperCase());
};
function blip(p) {
  const content = el('div', { dir: 'auto' }); content.append(clean(p.content));
  const hidden = p.spoiler_text || p.sensitive;
  const media = el('div', { className: 'media' }, ...(p.media_attachments || []).map(m => {
    const src = safeUrl(m.preview_url), href = safeUrl(m.url);
    return href && el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, src ? el('img', { src, alt: m.description || '' }) : '📎');
  }));
  const main = [content, media, p.poll && poll(p)];
  const own = auth && wave.host === auth.host && p.account.id === auth.me.id;
  const link = safeUrl(p.url);
  const body = el('div', { className: 'body' },
    el('div', { className: 'meta' }, avatar(p.account), el('b', {}, p.account.display_name || p.account.acct), el('span', {}, '@' + p.account.acct),
      el('time', {}, new Date(p.created_at).toLocaleString(locale())),
      p.edited_at && el('button', { type: 'button', onclick: () => versions(p, content).catch(fail) }, `${t('edited')} · ${t('history')}`),
      link && el('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, '↗')),
    ...(hidden ? [el('details', {}, el('summary', {}, p.spoiler_text || t('warn')), ...main.filter(Boolean))] : main),
    el('div', { className: 'acts' },
      (auth || wave.demo) && el('button', { type: 'button', onclick: e => composer(e.target.closest('.body'), p, false) }, t('reply')),
      own && el('button', { type: 'button', onclick: e => composer(e.target.closest('.body'), p, true).catch(fail) }, t('edit'))));
  return body;
}
function poll(p) {
  const q = p.poll, open = auth && wave.host === auth.host && !q.voted && !q.expired;
  const f = el('div', {}, ...q.options.map((o, i) => el('div', {}, el('label', {},
    open && el('input', { type: q.multiple ? 'checkbox' : 'radio', name: 'p' + q.id, value: i, onchange: () => { drafting = true; } }),
    ` ${o.title}${o.votes_count != null ? ` · ${o.votes_count} ${t('votes')}` : ''}`))));
  if (open) f.append(el('button', { type: 'button', onclick: async () => {
    const choices = [...f.querySelectorAll('input:checked')].map(i => Number(i.value));
    if (!choices.length) return;
    try { p.poll = await mine(`/api/v1/polls/${q.id}/votes`, { method: 'POST', body: { choices } }); drafting = false; render(); } catch (e) { fail(e); }
  } }, t('vote')));
  return f;
}
async function versions(p, box) {
  const h = await api(wave.host, `/api/v1/statuses/${p.id}/history`, { token: wave.token });
  drafting = true;
  box.replaceChildren(...h.map(v => { const d = el('blockquote', {}, el('small', {}, new Date(v.created_at).toLocaleString(locale()))); d.append(clean(v.content)); return d; }));
}
async function composer(body, p, editing) {
  if (body.querySelector('.reply')) return;
  drafting = true; stopPlay();
  let text = '', source = null;
  if (editing) { source = await mine(`/api/v1/statuses/${p.id}/source`); text = source.text; }
  else {
    const who = [p.account.acct, ...(p.mentions || []).map(m => m.acct)].filter(a => !auth || a !== auth.me.acct);
    text = [...new Set(who)].map(a => '@' + a + ' ').join('');
  }
  const area = el('textarea', { rows: 3, value: text });
  const close = () => { f.remove(); drafting = false; };
  const f = el('form', { className: 'reply' }, area, el('div', { className: 'row' },
    el('button', { className: 'primary' }, t('send')), el('button', { type: 'button', onclick: close }, t('cancel'))),
    p.visibility === 'direct' && el('small', {}, t('note')));
  const key = crypto.randomUUID();
  f.onsubmit = async e => {
    e.preventDefault();
    const status = area.value.trim();
    if (!status) return;
    f.querySelector('.primary').disabled = true;
    try {
      if (wave.demo) wave.posts.push(demoPost(String(Date.now()), p.id, 'tu', status, new Date().toISOString()));
      else if (editing) {
        // keep attachments and warnings, which an edit would otherwise drop
        await mine(`/api/v1/statuses/${p.id}`, { method: 'PUT', body: { status, spoiler_text: source.spoiler_text, sensitive: p.sensitive, language: p.language, media_ids: p.media_attachments.map(m => m.id), ...(p.poll && { poll: { options: p.poll.options.map(o => o.title), multiple: p.poll.multiple, expires_in: Math.max(300, Math.round((new Date(p.poll.expires_at) - Date.now()) / 1000)) } }) } });
      } else {
        // replies sent from another server need that server's local id for the post
        let parent = p.id;
        if (wave.host !== auth.host) {
          const r = await mine('/api/v2/search?' + new URLSearchParams({ q: p.uri, type: 'statuses', resolve: 'true', limit: '1' }));
          if (!r.statuses[0]) throw new Error(p.uri);
          parent = r.statuses[0].id;
        }
        const r = await fetch(`https://${auth.host}/api/v1/statuses`, { method: 'POST', headers: { Authorization: 'Bearer ' + auth.token, 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify({ status, in_reply_to_id: parent, visibility: p.visibility, spoiler_text: p.spoiler_text || '' }) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
      }
      drafting = false;
      if (wave.demo) { shown = wave.posts.length; render(); } else { f.remove(); shown = wave.posts.length; await refresh(); }
    } catch (err) { fail(err); f.querySelector('.primary').disabled = false; }
  };
  body.append(f); area.focus();
}

// ---- playback ----
function stopPlay() { clearInterval(playing); playing = null; $('#play').textContent = '▶'; }
$('#play').onclick = () => {
  if (playing) return stopPlay();
  drafting = false;
  shown = 1; render();
  $('#play').textContent = '⏸';
  playing = setInterval(() => { if (shown >= wave.posts.length) return stopPlay(); shown++; known.delete(chrono()[shown - 1].id); render(); }, 1100);
};
$('#time').oninput = e => { stopPlay(); drafting = false; shown = Number(e.target.value); render(); };

// ---- demo ----
function demoPost(id, parent, who, text, at) {
  const p = document.createElement('p'); p.textContent = text;
  return { id, in_reply_to_id: parent, content: p.outerHTML, created_at: at, visibility: 'public', mentions: [], media_attachments: [], account: { id: who, acct: who, display_name: who } };
}
// Real public threads in the interface language, read live from public servers. Nothing is stored.
// [servers, hashtags]
const SOURCES = {
  ro: ['mstdn.ro mastodon.social', 'romania bucuresti'], en: ['mastodon.social', 'fediverse'], bg: ['mastodon.social', 'българия новини'], crh: ['mastodon.social', 'qirim crimeantatar'],
  cs: ['mastodonczech.cz mastodon.social', 'česko praha'], de: ['troet.cafe mastodon.social', 'deutschland'], el: ['mastodon.social', 'ελλάδα ελλαδα'], eo: ['esperanto.masto.host mastodon.social', 'esperanto'],
  es: ['masto.es mastodon.social', 'españa'], fr: ['piaille.fr mastodon.social', 'france'], hr: ['mastodon.social', 'hrvatska zagreb'], hu: ['mastodon.social', 'magyar magyarország'],
  hy: ['mastodon.social', 'հայաստան armenia'], it: ['mastodon.uno mastodon.social', 'italia'], ja: ['mstdn.jp mastodon.social', '日本'], ko: ['planet.moe mastodon.social', '한국'],
  la: ['mastodon.social', 'lingualatina latin'], mk: ['mastodon.social', 'македонија скопје'], pl: ['101010.pl pol.social mastodon.social', 'polska'], pt: ['masto.pt mastodon.social', 'portugal'],
  rmy: ['mastodon.social', 'romani romanes'], ru: ['mastodon.ml mastodon.social', 'россия'], rue: ['mastodon.social', 'rusyn русины'], sk: ['mastodon.social', 'slovensko'],
  sq: ['mastodon.social', 'shqip'], sr: ['mastodon.social', 'србија srbija'], tr: ['mastodon.social', 'türkiye'], uk: ['social.net.ua mastodon.social', 'україна'],
  yi: ['mastodon.social', 'yiddish ייִדיש'], zh: ['m.cmx.im mastodon.social', '中文']
};
// public, not flagged, and the author has not asked to be left out of indexing
const showable = p => p.visibility === 'public' && !p.sensitive && !p.spoiler_text && !p.account.noindex;
function note() {
  say(wave.demo ? (wave.fallback ? t('noPosts') + ' ' : '') + t('demoOn') : wave.sample ? t('live').replace('{host}', wave.host) : '');
}
async function demo() {
  const l = lang, run = ++demoRun;
  say(t('loading'));
  const [hosts, tags] = SOURCES[l].map(s => s.split(' '));
  const paths = ['/api/v1/trends/statuses?limit=40', '/api/v1/timelines/public?local=true&limit=40', ...tags.map(x => `/api/v1/timelines/tag/${encodeURIComponent(x)}?limit=40`)];
  const found = (await Promise.allSettled(hosts.flatMap(host => paths.map(async path => (await api(host, path)).map(p => ({ host, p }))))))
    .flatMap(r => r.value || [])
    .filter(({ p }) => showable(p) && !p.account.bot && !p.in_reply_to_id && (p.language || '').split('-')[0] === l)
    .sort((a, b) => Math.min(b.p.replies_count, 20) - Math.min(a.p.replies_count, 20) || b.p.created_at.localeCompare(a.p.created_at));
  for (const { host, p } of found.slice(0, 4)) {
    try {
      const posts = (await thread(host, p.id)).filter(showable);
      if (run !== demoRun) return;
      if (!posts.some(x => x.id === p.id)) continue;
      wave = { host, id: posts[0].id, posts, sample: true };
      return start();
    } catch {}
  }
  if (run === demoRun) invented();
}
let demoRun = 0;
function invented() {
  const at = m => new Date(Date.UTC(2027, 0, 9, 10, m)).toISOString();
  wave = { demo: true, fallback: true, id: '1', host: 'demo.invalid', posts: [
    demoPost('1', null, 'ana', 'Organizăm o întâlnire Fediverse în București. Unde și când?', at(0)),
    demoPost('2', '1', 'mihai', 'Propun o bibliotecă de cartier, sâmbătă.', at(4)),
    demoPost('3', '1', 'ioana', 'Pot aduce un proiector.', at(7)),
    demoPost('4', '2', 'ana', 'Sâmbătă e bine. De la ce oră?', at(9)),
    demoPost('5', '4', 'mihai', 'De la 11.', at(12)),
    demoPost('6', '3', 'ana', 'Super, ne trebuie pentru demonstrația Valuri.', at(15))
  ] };
  start();
}

// ---- page ----
function labels() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'yi' ? 'rtl' : 'ltr';
  $('#lang').value = lang;
  if (wave) note();
  document.querySelectorAll('[data-i]').forEach(n => { n.textContent = t(n.dataset.i); });
  document.querySelectorAll('[data-i-ph]').forEach(n => { n.placeholder = t(n.dataset.iPh); });
  if (auth) $('#who').replaceChildren(`@${auth.me.acct}@${auth.host} `, el('button', { type: 'button', onclick: logout }, t('logout')));
}
async function myList() {
  const [conv, home] = await Promise.all([mine('/api/v1/notifications?types[]=mention&limit=30'), mine(`/api/v1/accounts/${auth.me.id}/statuses?limit=30&exclude_reblogs=true`)]);
  const posts = [...conv.map(n => n.status).filter(Boolean), ...home].sort((a, b) => b.created_at.localeCompare(a.created_at));
  $('#list').replaceChildren(...posts.slice(0, 30).map(p => el('li', {}, el('button', { type: 'button', onclick: () => openWave(auth.host, p.id).catch(fail) },
    `@${p.account.acct}: ${clean(p.content).textContent.slice(0, 80)}`))));
}
const names = c => { try { const n = new Intl.DisplayNames([c], { type: 'language' }).of(c); return n === c ? c : `${n} (${c})`; } catch { return c; } };
$('#lang').append(...LANGS.map(c => el('option', { value: c }, names(c))));
$('#lang').onchange = async e => {
  try { await useLang(e.target.value); localStorage.setItem('v.lang', lang); labels(); if (wave?.sample || wave?.demo) await demo(); else if (wave) render(); } catch (err) { fail(err); }
};
$('#login').onsubmit = e => { e.preventDefault(); say(t('loading')); login($('#inst').value).catch(fail); };
$('#open').onsubmit = e => { e.preventDefault(); openUrl($('#url').value).catch(fail); };
$('#demo').onclick = demo;
$('#new').onsubmit = async e => {
  e.preventDefault();
  const options = $('#npoll').value.split(';').map(s => s.trim()).filter(Boolean);
  const btn = e.target.querySelector('.primary'); btn.disabled = true;
  try {
    const s = await mine('/api/v1/statuses', { method: 'POST', body: { status: $('#ntext').value, visibility: $('#nvis').value, ...(options.length > 1 && { poll: { options, expires_in: 604800 } }) } });
    e.target.reset();
    await openWave(auth.host, s.id);
    await myList();
  } catch (err) { fail(err); }
  btn.disabled = false;
};
(async () => {
  try { await useLang(lang); } catch (e) { fail(e); }
  try { await finishLogin(); } catch (e) { fail(e); }
  labels();
  if (auth) { $('#login').hidden = true; $('#new').hidden = false; myList().catch(fail); }
})();
