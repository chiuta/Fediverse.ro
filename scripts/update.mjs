// Run by the scheduled workflow: node scripts/update.mjs  → writes data.json at the repo root.
import { writeFile, readFile, rename } from 'node:fs/promises';
import { collect } from '../feed.mjs';

const file = new URL('../data.json', import.meta.url);
const tmp = new URL('../data.json.tmp', import.meta.url);
let prev = null;
try { prev = JSON.parse(await readFile(file, 'utf8')); } catch {}

let data;
try {
  // previously working hosts are re-checked every run and forgotten only after several failed runs in a row
  data = await collect({ prev, prevHosts: (prev?.instances || []).map((i) => i.host) });
} catch (e) {
  console.error('Collection failed; keeping the previous data.json:', e);
  process.exit(0);
}
// Never replace good data with an empty result (e.g. a temporary outage of the whole network).
if (!data.newest?.length && !data.instances?.length) {
  console.error('Nothing collected; keeping the previous data.json.', data.errors);
  process.exit(0);
}
// A partial outage must not wipe the page: keep the previous lists when this run found far less than before.
const keepIfThin = (k, min) => {
  const old = Array.isArray(prev?.[k]) ? prev[k] : [], cur = Array.isArray(data[k]) ? data[k] : null;
  if (cur && old.length >= min && cur.length < old.length * 0.3) { data[k] = old; (data.errors ||= []).push(`kept previous ${k} (this run found ${cur.length})`); }
};
keepIfThin('newest', 10); keepIfThin('popular', 6); keepIfThin('videos', 5);
if (!data.newest?.length) data.newest = prev?.newest || [];
if (!data.popular?.length) data.popular = prev?.popular || [];

const out = JSON.stringify(data, null, 1) + '\n';
if (out.length > 8e6) { console.error('Output unexpectedly large; not writing.'); process.exit(0); }
await writeFile(tmp, out);
await rename(tmp, file);   // atomic: a crash cannot leave a half-written data.json
const errs = data.errors || [];
console.log(`instances=${data.instances.length} newest=${data.newest.length} popular=${data.popular.length} errors=${errs.length}`);
if (data.discovery) console.log('discovery', JSON.stringify(data.discovery));
if (errs.length) console.log(errs.join('\n'));
