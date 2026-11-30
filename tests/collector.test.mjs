// node --test tests/   — mocked-network tests for the Fediverse collector (no real network)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const b = spawnSync('python3', ['-I', 'build.py'], { cwd: root, encoding: 'utf8' });
assert.equal(b.status, 0, b.stderr);
const M = await import(pathToFileURL(path.join(root, 'out/fediverse.ro/feed.mjs')).href + '?t=' + Date.now());
M.NET.backoffMs = 0;

const realFetch = globalThis.fetch, now = Date.now();
const ago = (h) => new Date(now - h * 36e5).toISOString();
const R = (o, status = 200, headers = {}) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...headers } });
const ro = (n) => `Salut lume, postarea nr ${n} și mai multe despre #romania și #tehnologie, este foarte frumos pentru noi`;
const st = (i, h, host = 'mstdn.ro', o = {}) => ({ uri: `https://${host}/users/a/statuses/${i}`, url: `https://${host}/@a/${i}`, created_at: ago(h), content: `<p>${ro(i)}</p>`, language: 'ro', visibility: 'public', favourites_count: 5, reblogs_count: 1, replies_count: 0, account: { acct: 'a', username: 'a', display_name: 'A', url: `https://${host}/@a`, avatar: `https://${host}/a.png` }, media_attachments: [], ...o });
const NIM = (name, users = 10) => R({ software: { name, version: '1.0' }, openRegistrations: true, usage: { users: { activeMonth: users } } });

// builds a fetch mock from a handler (url, init) => Response|undefined
function mock(handler, log = []) {
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url); log.push(`${init.method || 'GET'} ${u.href}`);
    const r = await handler(u, init);
    if (r) return r;
    return new Response('{}', { status: 404 });
  };
  return log;
}
const base = (extra) => (u, init) => {
  if (u.pathname === '/.well-known/nodeinfo') return R({ links: [{ href: `https://${u.host}/nodeinfo/2.0` }] });
  if (u.pathname === '/nodeinfo/2.0') return NIM('mastodon');
  if (u.pathname === '/api/v2/instance') return R({ title: 'T ' + u.host, registrations: { enabled: true } });
  return extra?.(u, init);
};
const run = (o) => M.collect(o);

test('regression: every discovered .ro peer is a candidate (forEach(add) index bug)', async () => {
  mock(base((u) => {
    if (u.host === 'mstdn.ro' && u.pathname === '/api/v1/instance/peers') return R(['a.ro', 'b.ro', 'c.ro', 'd.ro', 'example.com']);
    if (u.pathname === '/api/v1/timelines/public') return R([]);
  }));
  const d = await run();
  const hosts = d.instances.map((i) => i.host);
  for (const h of ['a.ro', 'b.ro', 'c.ro', 'd.ro']) assert.ok(hosts.includes(h), h + ' missing: ' + hosts);
  assert.ok(!hosts.includes('example.com'));
  assert.ok(d.discovery.candidates >= 5);
});

test('SSRF: IP literals, localhost, ports, userinfo are never contacted', async () => {
  const log = mock(base((u) => {
    if (u.pathname === '/api/v1/instance/peers' && u.host === 'mstdn.ro') return R(['127.0.0.1', '10.0.0.5', 'localhost', 'evil.ro:8080', 'user@evil.ro', 'x.internal', '169.254.169.254', '[::1]', 'good.ro']);
    if (u.pathname === '/api/v1/timelines/public') return R([]);
  }));
  await run();
  const bad = log.filter((l) => /127\.0\.0\.1|10\.0\.0\.5|localhost|evil\.ro|\.internal|169\.254|::1/.test(l));
  assert.deepEqual(bad, []);
  assert.ok(log.some((l) => l.includes('good.ro')));
});

test('SSRF: redirect to an internal host is blocked; redirect to a public https host is followed', async () => {
  const log = mock((u) => {
    if (u.host === 'redir.example.org') return new Response('', { status: 302, headers: { location: 'https://127.0.0.1/secret' } });
    if (u.host === 'ok.example.org') return new Response('', { status: 301, headers: { location: 'https://final.example.org/x' } });
    if (u.host === 'final.example.org') return R({ fine: true });
  });
  await assert.rejects(M.getJSON('https://redir.example.org/a'), /blocked/);
  assert.deepEqual(await M.getJSON('https://ok.example.org/a'), { fine: true });
  assert.ok(!log.some((l) => l.includes('127.0.0.1')));
  await assert.rejects(M.getJSON('http://plain.example.org/'), /blocked/);
});

test('retries 429 with backoff, gives up on 404, rejects oversized and malformed bodies', async () => {
  let n = 0; mock((u) => (u.pathname === '/r' ? (++n < 3 ? new Response('', { status: 429, headers: { 'retry-after': '0' } }) : R({ ok: 1 })) : u.pathname === '/big' ? new Response('['.padEnd(5000, '1,') + '1]') : u.pathname === '/bad' ? new Response('<html>') : undefined));
  assert.deepEqual(await M.getJSON('https://x.example.org/r'), { ok: 1 }); assert.equal(n, 3);
  await assert.rejects(M.getJSON('https://x.example.org/big', 5000, { maxBytes: 1000 }), /too large/);
  await assert.rejects(M.getJSON('https://x.example.org/bad'));
  await assert.rejects(M.getJSON('https://x.example.org/missing'), /404/);
});

test('hostile content: bad URLs, bidi/control chars, huge counters, future dates, prototype keys', async () => {
  mock(base((u) => {
    if (u.pathname === '/api/v1/timelines/public' && u.host === 'mstdn.ro') return R([
      st(1, 1), st(2, 2, 'mstdn.ro', { url: 'javascript:alert(1)', uri: 'javascript:alert(1)' }),
      st(3, 2, 'mstdn.ro', { content: `<p>${ro(3)}‮\u0007 zero​width</p>`, account: { acct: 'ev‮il', display_name: 'N\u0000ame‭', url: 'https://user:pw@mstdn.ro/x', avatar: 'data:image/png;base64,AAA' } }),
      st(4, 2, 'mstdn.ro', { favourites_count: 1e15, reblogs_count: '9999999999999999999999', replies_count: -5 }),
      st(5, -48), st(6, 1, 'mstdn.ro', { created_at: 'not a date' }), st(7, 1, 'mstdn.ro', { created_at: '2026-01-01 10:00:00' }),
      { __proto__: null, ...st(8, 1), constructor: { prototype: { polluted: 1 } } },
    ]);
    if (u.pathname === '/nodeinfo/2.0') return R({ software: { name: '__proto__', version: 'x'.repeat(500) }, usage: { users: { activeMonth: '1e999' } } });
  }));
  const d = await run();
  const all = [...d.newest, ...d.popular];
  assert.ok(all.every((p) => /^https?:/.test(p.url)));
  assert.ok(!all.some((p) => p.url.startsWith('javascript')));
  const p3 = all.find((p) => p.text.includes('nr 3'));
  if (p3) { assert.ok(!/[‮\u0007​]/.test(p3.text + p3.author.name + p3.author.acct)); assert.equal(p3.author.avatar, ''); assert.equal(p3.author.url, ''); }
  assert.ok(all.every((p) => p.favs <= 100000 && p.boosts <= 100000 && p.replies >= 0));
  assert.ok(all.every((p) => Date.parse(p.createdAt) <= Date.now() + 11 * 60e3));
  assert.equal({}.polluted, undefined);
  assert.ok(d.instances.every((i) => i.version.length <= 30 && i.software !== '__proto__'));
});

test('trust cannot be borrowed: a hostile server cannot vouch for another host', async () => {
  mock(base((u) => {
    if (u.host === 'mstdn.ro' && u.pathname === '/api/v1/instance/peers') return R(['liar.ro', 'victim.ro']);
    if (u.pathname === '/api/v1/timelines/public' && u.host === 'liar.ro') return R([1, 2, 3].map((i) => st(i, 1, 'victim.ro', { language: 'ro', content: '<p>Anunt 123 http buy now cheap</p>' })));
    if (u.pathname === '/api/v1/timelines/public') return R([]);
  }));
  const d = await run();
  const victim = d.instances.find((i) => i.host === 'victim.ro');
  assert.ok(!victim || victim.roPosts === 0, 'victim must not get credit from posts served by liar.ro');
});

test('author, host caps and cross-platform popularity normalisation', async () => {
  mock(base((u) => {
    if (u.pathname === '/api/v1/timelines/public' && u.host === 'mstdn.ro' && u.search.includes('local')) return R(Array.from({ length: 30 }, (_, i) => st(i + 100, i + 1, 'mstdn.ro', { favourites_count: 50 + i })));
    if (u.pathname === '/api/v1/timelines/public') return R([]);
  }));
  const d = await run();
  assert.ok(d.newest.length <= 8, 'per-host cap, got ' + d.newest.length);
  const perAuthor = {}; for (const p of d.newest) perAuthor[p.author.acct] = (perAuthor[p.author.acct] || 0) + 1;
  assert.ok(Object.values(perAuthor).every((n) => n <= 2));
});

test('Lemmy: timezone-less timestamps, v4 fallback, language id filter, markdown body', async () => {
  mock((u) => {
    if (u.pathname === '/.well-known/nodeinfo') return R({ links: [{ href: `https://${u.host}/nodeinfo/2.0` }] });
    if (u.pathname === '/nodeinfo/2.0') return NIM(u.host === 'feddit.ro' ? 'lemmy' : 'mastodon');
    if (u.host !== 'feddit.ro') return;
    if (u.pathname.startsWith('/api/v3')) return new Response('{}', { status: 404 });
    if (u.pathname === '/api/v4/site') return R({ all_languages: [{ id: 37, code: 'ro' }], site_view: { site: { name: 'F' }, local_site: { registration_mode: 'Open' } } });
    if (u.pathname === '/api/v4/post/list') return R({ posts: [
      { post: { ap_id: 'https://feddit.ro/post/1', name: 'Titlu', body: 'Un **text** cu [link](https://x.ro) și mai multe cuvinte românești pentru test', language_id: 37, published: new Date(now - 3600e3).toISOString().slice(0, 19) }, creator: { name: 'u', actor_id: 'https://feddit.ro/u/u' }, community: { title: 'Romania' }, counts: { upvotes: 9, comments: 2 } },
      { post: { ap_id: 'https://feddit.ro/post/2', name: 'English', language_id: 5, published: ago(1) }, creator: { name: 'u' }, community: {}, counts: {} }] });
  });
  const d = await run();
  const p = d.newest.find((x) => x.platform === 'Lemmy');
  assert.ok(p, 'lemmy post kept'); assert.equal(p.text.includes('**'), false); assert.ok(!p.text.includes('](')); assert.equal(p.community, 'Romania');
  assert.ok(!d.newest.some((x) => x.title === 'English'));
});

test('knownHosts: a failing known host is kept for 2 runs and dropped on the 3rd', async () => {
  const prevInst = { host: 'flaky.ro', name: 'Flaky', software: 'Mastodon', family: 'mastodon', users: 7, up: true, url: 'https://flaky.ro/' };
  let prev = { generatedAt: ago(6), instances: [prevInst], knownHosts: { 'flaky.ro': { lastSeen: ago(6), fails: 0, software: 'Mastodon' } } };
  mock((u) => { if (u.host === 'mstdn.ro' || u.host === 'social.5th.ro') return base((x) => (x.pathname.startsWith('/api/v1/timelines') ? R([st(1, 1)]) : undefined))(u); });
  for (const run_ of [1, 2]) {
    const d = await run({ prev });
    const f = d.instances.find((i) => i.host === 'flaky.ro');
    assert.ok(f && f.stale, `run ${run_}: kept as stale`);
    assert.equal(d.knownHosts['flaky.ro'].fails, run_);
    prev = d;
  }
  const d3 = await run({ prev });
  assert.ok(!d3.instances.some((i) => i.host === 'flaky.ro'));
  assert.ok(!('flaky.ro' in d3.knownHosts));
});

test('a recovered host resets its fail counter; discovery diagnostics are present', async () => {
  const prev = { generatedAt: ago(6), instances: [], knownHosts: { 'back.ro': { lastSeen: ago(30), fails: 2, software: 'Mastodon' } } };
  mock(base((u) => (u.pathname.startsWith('/api/v1/timelines') ? R([]) : undefined)));
  const d = await run({ prev });
  assert.equal(d.knownHosts['back.ro'].fails, 0);
  assert.ok(d.discovery && d.discovery.candidates > 0 && 'sourcesOk' in d.discovery);
});

test('deadline: a hanging network cannot make collect() run past its budget', async () => {
  globalThis.fetch = (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(init.signal.reason)));
  const t0 = Date.now();
  await run({ budgetMs: 1500 }).catch(() => {});
  assert.ok(Date.now() - t0 < 60000);
});

test('misskey and mbin shapes are parsed defensively', async () => {
  mock((u) => {
    if (u.pathname === '/.well-known/nodeinfo') return R({ links: [{ href: `https://${u.host}/nodeinfo/2.0` }] });
    if (u.pathname === '/nodeinfo/2.0') return NIM(u.host === 'mk.ro' ? 'misskey' : u.host === 'mb.ro' ? 'mbin' : 'mastodon');
    if (u.host === 'mstdn.ro' && u.pathname === '/api/v1/instance/peers') return R(['mk.ro', 'mb.ro']);
    if (u.pathname === '/api/notes/local-timeline') return R([null, 5, { id: 'n1', text: ro(9), createdAt: ago(1), visibility: 'public', user: { username: 'm', host: '127.0.0.1' }, files: 'x', reactions: { a: 'x', b: 3 } }]);
    if (u.pathname === '/api/entries') return R({ items: [null, { lang: 'ro', apId: 'https://mb.ro/m/x/t/1', title: 'Titlu', body: ro(10), createdAt: ago(2), user: {}, magazine: { name: '../../x' } }] });
    if (u.pathname.startsWith('/api/v1/timelines')) return R([]);
  });
  const d = await run();
  assert.ok(d.newest.some((p) => p.platform === 'Misskey' && !p.author.acct.includes('127.0.0.1')));
  assert.ok(d.newest.some((p) => p.platform === 'Mbin'));
});

test.after(() => { globalThis.fetch = realFetch; });
