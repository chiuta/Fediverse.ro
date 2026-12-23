// Verifică paginile înainte de publicare: semnăturile CSP ale scripturilor, sintaxa JS și fișierele JSON.
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const errors = [];
const files = readdirSync('.', { recursive: true }).filter((f) => !/(^|\/)(\.git|node_modules)\//.test(f));
for (const f of files.filter((f) => f.endsWith('.html'))) {
  const html = readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
  const csp = html.match(/script-src ([^;"]*)/)?.[1];
  if (!csp || csp.includes("'unsafe-inline'")) continue;
  for (const [, attrs, body] of html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (attrs.includes('ld+json')) continue;
    const hash = `'sha256-${createHash('sha256').update(body).digest('base64')}'`;
    if (!csp.includes(hash)) errors.push(`${f}: scriptul inline ar fi blocat, lipsește ${hash}`);
  }
}
for (const f of files.filter((f) => /\.m?js$/.test(f))) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { errors.push(`${f}: ${String(e.stderr).slice(0, 300)}`); }
}
for (const f of files.filter((f) => f.endsWith('.json'))) {
  try { JSON.parse(readFileSync(f, 'utf8')); } catch (e) { errors.push(`${f}: ${e.message}`); }
}
console.log(errors.join('\n') || 'OK');
process.exit(errors.length ? 1 : 0);
