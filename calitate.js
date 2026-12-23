/* calitate.js — pagina/secțiunea „Calitate și securitate” (după modelul edart.fediverse.ro).
   Fără dependențe, fără cereri externe: citește quality.json de pe același domeniu și face verificări în direct în browser.
   Textele: română + engleză (celelalte limbi primesc engleza). Se montează în <div id="calitate-root" data-src="quality.json" data-sec=".well-known/security.txt">. */
(function () {
  'use strict';
  var roots = [].slice.call(document.querySelectorAll('#calitate-root,.calitate-root'));
  if (!roots.length) return;
  var T = {
    ro: {
      h: 'Calitate și securitate',
      intro: 'Indicatorii de performanță și de securitate ai acestui site: măsurători făcute la construire și verificări făcute chiar acum, în browserul tău.',
      hs: 'Scoruri Lighthouse', perf: 'Performanță', a11y: 'Accesibilitate', bp: 'Bune practici', seo: 'SEO',
      meas: 'Măsurat la', hp: 'Performanță în direct (această vizită)', hsec: 'Securitate verificată acum, în browserul tău', hm: 'Măsuri aplicate',
      wait: 'Se măsoară…', check: 'Se verifică…',
      ttfb: 'Timp până la primul octet', fcp: 'Prima afișare (FCP)', lcp: 'Cel mai mare element (LCP)', cls: 'Salturi de aspect (CLS)', load: 'Încărcare completă',
      xfer: 'Date transferate', xferv: 'KiB (fără cache; 0 înseamnă din memoria browserului)', xfern: 'din cache sau fără măsurare', reqs: 'Cereri de rețea',
      https: 'Conexiune criptată (HTTPS)', csp: 'Politică de securitate a conținutului (CSP)', cspOn: 'activă', cspOff: 'neactivă în această variantă',
      cspStrict: 'Scripturi: fără „unsafe-inline”', cspStrictOk: 'script-src fără „unsafe-inline” (doar cod de pe acest domeniu sau cu hash)', cspStrictNo: 'script-src permite „unsafe-inline”',
      ck: 'Cookie-uri', ckNone: 'niciunul', ckSome: 'găsite', ext: 'Scripturi și stiluri de la terți', extNone: 'niciunul (tot codul vine de pe acest domeniu)', extSome: 'externe',
      hosts: 'Gazde externe contactate', hostsNone: 'niciuna', hostsNote: '(imagini/inserări, la cerere)', ls: 'Date salvate local', lsNone: 'nimic', lsSome: 'setări (doar în browserul tău)',
      track: 'Urmărire și analiză', trackV: 'fără analiză, fără pixeli de urmărire, fără fingerprinting',
      rep: 'Raportare vulnerabilități', repV: 'e-mail', sec: 'security.txt', src: 'Cod sursă', srcV: 'GitHub'
    },
    en: {
      h: 'Quality and security',
      intro: 'Performance and security indicators for this site: measurements taken at build time and checks run right now, in your browser.',
      hs: 'Lighthouse scores', perf: 'Performance', a11y: 'Accessibility', bp: 'Best practices', seo: 'SEO',
      meas: 'Measured on', hp: 'Live performance (this visit)', hsec: 'Security checked now, in your browser', hm: 'Measures in place',
      wait: 'Measuring…', check: 'Checking…',
      ttfb: 'Time to first byte', fcp: 'First paint (FCP)', lcp: 'Largest element (LCP)', cls: 'Layout shifts (CLS)', load: 'Full load',
      xfer: 'Data transferred', xferv: 'KiB (uncached; 0 means served from browser cache)', xfern: 'from cache or not measurable', reqs: 'Network requests',
      https: 'Encrypted connection (HTTPS)', csp: 'Content Security Policy (CSP)', cspOn: 'active', cspOff: 'not active in this variant',
      cspStrict: 'Scripts: no “unsafe-inline”', cspStrictOk: 'script-src without “unsafe-inline” (only code from this domain or hashed)', cspStrictNo: 'script-src allows “unsafe-inline”',
      ck: 'Cookies', ckNone: 'none', ckSome: 'found', ext: 'Third-party scripts and styles', extNone: 'none (all code comes from this domain)', extSome: 'external',
      hosts: 'External hosts contacted', hostsNone: 'none', hostsNote: '(images/embeds, on demand)', ls: 'Data stored locally', lsNone: 'nothing', lsSome: 'settings (only in your browser)',
      track: 'Tracking and analytics', trackV: 'no analytics, no tracking pixels, no fingerprinting',
      rep: 'Vulnerability reporting', repV: 'e-mail', sec: 'security.txt', src: 'Source code', srcV: 'GitHub'
    }
  };
  var started = performance.now(), lcp = 0, cls = 0;
  try {
    new PerformanceObserver(function (l) { l.getEntries().forEach(function (e) { lcp = e.startTime; }); }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver(function (l) { l.getEntries().forEach(function (e) { if (!e.hadRecentInput) cls += e.value; }); }).observe({ type: 'layout-shift', buffered: true });
  } catch (e) { /* browser fără aceste intrări */ }

  roots.forEach(function (r, i) { mount(r, i); });
  function mount(root, idx) {
  var Q = null, timer = null;
  function lang() { var f = root.getAttribute('data-lang'); if (f === 'ro' || f === 'en') return f; return /^ro/i.test(document.documentElement.lang || 'ro') ? 'ro' : 'en'; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function svgEl(n, a) { var e = document.createElementNS('http://www.w3.org/2000/svg', n); for (var k in a) e.setAttribute(k, a[k]); return e; }
  function row(ok, label, val) {
    var li = el('li', ok === true ? 'ok' : ok === false ? 'no' : 'in');
    li.appendChild(el('span', null, label));
    li.appendChild(el('b', null, (ok === true ? '✓ ' : ok === false ? '✗ ' : 'ℹ ') + val));
    return li;
  }
  function ring(k, label, v) {
    var d = el('div', 'qs'), c = v >= 90 ? '#16a34a' : v >= 50 ? '#d97706' : '#dc2626';
    d.setAttribute('role', 'img'); d.setAttribute('aria-label', label + ': ' + v + '/100');
    var s = svgEl('svg', { viewBox: '0 0 36 36', 'aria-hidden': 'true' });
    s.appendChild(svgEl('circle', { cx: 18, cy: 18, r: 15.9, fill: 'none', stroke: '#8883', 'stroke-width': 3 }));
    s.appendChild(svgEl('circle', { cx: 18, cy: 18, r: 15.9, fill: 'none', stroke: c, 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-dasharray': v + ' 100', transform: 'rotate(-90 18 18)' }));
    d.appendChild(s); d.appendChild(el('b', null, String(v))); d.appendChild(el('span', null, label));
    return d;
  }
  function sect(id, h) { id = id + '-' + idx; var s = el('section'); s.setAttribute('aria-labelledby', id); var hh = el('h3', null, h); hh.id = id; s.appendChild(hh); return s; }
  function link(href, txt) { var a = el('a', null, txt); a.href = href; if (/^https?:/.test(href)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } return a; }

  function render() {
    var L = lang(), t = T[L], data = Q || {};
    root.textContent = '';
    root.appendChild(el('h2', null, t.h));
    root.appendChild(el('p', null, t.intro));
    if (data.scores) {
      var s1 = sect('qh1', t.hs), g = el('div', 'qscores');
      [['perf', t.perf], ['a11y', t.a11y], ['bp', t.bp], ['seo', t.seo]].forEach(function (k) { if (data.scores[k[0]] != null) g.appendChild(ring(k[0], k[1], data.scores[k[0]])); });
      s1.appendChild(g);
      var note = data.note && (data.note[L] || data.note.en || data.note.ro || (typeof data.note === 'string' ? data.note : ''));
      s1.appendChild(el('p', 'mut', t.meas + ' ' + data.date + ' · ' + data.tool + (note ? ' · ' + note : '')));
      root.appendChild(s1);
    }
    var s2 = sect('qh2', t.hp), u2 = el('ul', 'qlist'); u2.className += ' qperf'; u2.appendChild(el('li', null, t.wait)); s2.appendChild(u2); root.appendChild(s2);
    var s3 = sect('qh3', t.hsec), u3 = el('ul', 'qlist'); u3.className += ' qsec'; u3.appendChild(el('li', null, t.check)); s3.appendChild(u3); root.appendChild(s3);
    var ms = data.measures && (data.measures[L] || data.measures.en || data.measures.ro);
    var s4 = sect('qh4', t.hm), u4 = el('ul');
    (ms || []).forEach(function (m) { u4.appendChild(el('li', null, m)); });
    var rep = el('li', null, t.rep + ': '); rep.appendChild(link('mailto:alexio@trom.tf', 'alexio@trom.tf')); rep.appendChild(document.createTextNode(' · '));
    rep.appendChild(link(root.getAttribute('data-sec') || '.well-known/security.txt', t.sec));
    var repo = root.getAttribute('data-repo'); if (repo) { rep.appendChild(document.createTextNode(' · ')); rep.appendChild(link(repo, t.srcV)); }
    u4.appendChild(rep); s4.appendChild(u4); root.appendChild(s4);
    measure();
  }

  function measure() {
    var t = T[lang()], perf = root.querySelector('.qperf'), sec = root.querySelector('.qsec');
    if (!perf || !sec) return;
    clearTimeout(timer);
    timer = setTimeout(function () {
      var nav = performance.getEntriesByType('navigation')[0] || {}, res = performance.getEntriesByType('resource');
      var fcp = (performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime;
      var sz = res.reduce(function (a, r) { return a + (r.transferSize || 0); }, 0) + (nav.transferSize || 0);
      var s1 = function (ms) { return ms >= 1000 ? (ms / 1000).toFixed(2) + ' s' : Math.round(ms) + ' ms'; };
      perf.textContent = '';
      [
        row(nav.responseStart != null ? nav.responseStart < 800 : null, t.ttfb, nav.responseStart != null ? s1(nav.responseStart) : '—'),
        row(fcp ? fcp < 1800 : null, t.fcp, fcp ? s1(fcp) : '—'),
        row(lcp ? lcp < 2500 : null, t.lcp, lcp ? s1(lcp) : '—'),
        row(cls < 0.1, t.cls, cls.toFixed(3)),
        row(nav.loadEventEnd ? nav.loadEventEnd < 3000 : null, t.load, nav.loadEventEnd ? s1(nav.loadEventEnd) : '—'),
        row(null, t.xfer, sz ? (sz / 1024).toFixed(0) + ' ' + t.xferv : t.xfern),
        row(null, t.reqs, String(res.length + 1))
      ].forEach(function (r) { perf.appendChild(r); });
      var hosts = {}; res.forEach(function (r) { try { var h = new URL(r.name).host; if (h && h !== location.host) hosts[h] = 1; } catch (e) { } });
      var hl = Object.keys(hosts), ck = document.cookie ? document.cookie.split(';').length : 0, ls = 0;
      try { ls = localStorage.length; } catch (e) { }
      var m = document.querySelector('meta[http-equiv="Content-Security-Policy"]'), cspv = m ? m.getAttribute('content') || '' : '';
      var sm = /(?:^|;)\s*script-src([^;]*)/i.exec(cspv) || /(?:^|;)\s*default-src([^;]*)/i.exec(cspv), strict = !!sm && !/'unsafe-inline'/.test(sm[1]);
      var ext = [].slice.call(document.querySelectorAll('script[src],link[rel=stylesheet]')).filter(function (n) { try { return new URL(n.src || n.href, location.href).host !== location.host; } catch (e) { return false; } });
      sec.textContent = '';
      [
        row(location.protocol === 'https:' || location.hostname === 'localhost', t.https, location.protocol === 'https:' ? 'HTTPS' : location.protocol),
        row(!!m, t.csp, m ? t.cspOn : t.cspOff),
        m ? row(strict ? true : null, t.cspStrict, strict ? t.cspStrictOk : t.cspStrictNo) : null,
        row(ck === 0, t.ck, ck === 0 ? t.ckNone : ck + ' ' + t.ckSome),
        row(ext.length === 0, t.ext, ext.length === 0 ? t.extNone : ext.length + ' ' + t.extSome),
        row(null, t.hosts, hl.length ? hl.join(', ') + ' ' + t.hostsNote : t.hostsNone),
        row(null, t.ls, ls ? ls + ' ' + t.lsSome : t.lsNone),
        row(true, t.track, t.trackV)
      ].forEach(function (r) { if (r) sec.appendChild(r); });
    }, Math.max(100, 900 - (performance.now() - started)));
  }

  function init() {
    var inl = document.getElementById('calitate-data');
    if (inl) { try { Q = JSON.parse(inl.textContent || 'null'); } catch (e) { Q = null; } }
    render();
    var src = root.getAttribute('data-src');
    if (!Q && src !== null) fetch(src || 'quality.json', { credentials: 'omit' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (j) { Q = j; render(); } }).catch(function () { });
    if (!root.getAttribute('data-lang')) {
      document.addEventListener('langchange', render);
      try { new MutationObserver(function () { render(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] }); } catch (e) { }
    }
  }
  init();
  }
})();
