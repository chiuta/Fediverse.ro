// verificări pentru filtru: ce trebuie respins și ce trebuie să treacă
import { rejectReason, optedOut } from '../filter.mjs';
const pad = ' and this is a perfectly normal long sentence about the weather today';
const bad = ['p0rn video', 's e x y pictures', 'pоrn video', 'Meriti sa mori', 'all of them should be exterminated', 'Buy followers cheap', 'Z-Library official: z-lib.id', 'free crypto airdrop'];
const good = ['Windows 11 and 10 releases', 'Version 1.4.5 of the mp3 player', 'A B testing results', 'Z-Library court case explained by journalists'];
const fail = [...bad.filter((t) => !rejectReason({ title: t + pad })), ...good.filter((t) => rejectReason({ title: t + pad }))];
if (!optedOut({ noindex: true }) || !optedOut({ note: '<p>#<span>nobot</span></p>' }) || optedOut({ discoverable: true })) fail.push('optedOut');
if (fail.length) { console.error('Eșuate:', fail); process.exit(1); }
console.log('OK');
