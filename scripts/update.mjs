// Run by the daily workflow: node scripts/update.mjs  → writes data.json at the repo root.
import { writeFile, readFile } from 'node:fs/promises';
import { collect } from '../feed.mjs';

const file = new URL('../data.json', import.meta.url);
let prev = null;
try { prev = JSON.parse(await readFile(file, 'utf8')); } catch {}
// previously working hosts are re-checked every run, so a flaky directory/peer-list fetch cannot make instances disappear
const data = await collect({ prevHosts: (prev?.instances || []).map((i) => i.host) });
// Never replace good data with an empty result (e.g. a temporary outage of the whole network).
if (!data.newest.length && !data.instances.length) {
  console.error('Nothing collected; keeping the previous data.json.', data.errors);
  process.exit(0);
}
let old = null;
try { old = JSON.parse(await readFile(file, 'utf8')); } catch {}
if (old && !data.newest.length) data.newest = old.newest || [];
if (old && !data.popular.length) data.popular = old.popular || [];
await writeFile(file, JSON.stringify(data, null, 1) + '\n');
console.log(`instances=${data.instances.length} newest=${data.newest.length} popular=${data.popular.length} errors=${data.errors.length}`);
if (data.errors.length) console.log(data.errors.join('\n'));
