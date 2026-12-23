// Generează top/<limbă>/index.html din top/index.html și stabilește limba fiecărei postări.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { detectLang } from '../feed.mjs';

const KNOWN = new Set('ca cs de en eo es fr hu it la nl pl pt ro sq tr'.split(' '));
export function langOf(text, declared) {
  const t = text.replace(/https?:\/\/\S+|[@#][^\s]+|:\w+:/g, ' ');
  const n = (re) => (t.match(re) || []).length, letters = n(/\p{L}/gu);
  if (!letters) return '';
  if (n(/[\p{sc=Hiragana}\p{sc=Katakana}]/gu) > 1) return 'ja';
  for (const [code, re] of [['ko', /\p{sc=Hangul}/gu], ['zh', /\p{sc=Han}/gu], ['el', /\p{sc=Greek}/gu], ['he', /\p{sc=Hebrew}/gu], ['hy', /\p{sc=Armenian}/gu], ['ka', /\p{sc=Georgian}/gu], ['th', /\p{sc=Thai}/gu]])
    if (n(re) / letters > 0.4) return code;
  if (n(/\p{sc=Cyrillic}/gu) / letters > 0.4) return ['ru', 'uk', 'bg', 'sr', 'be', 'mk'].includes(declared) ? declared : /[іїєґ]/i.test(t) ? 'uk' : 'ru';
  if (n(/\p{sc=Arabic}/gu) / letters > 0.4) return ['ar', 'fa', 'ur'].includes(declared) ? declared : /[پچژگ]/.test(t) ? 'fa' : 'ar';
  const d = detectLang(t);
  if (d.n >= 6 && d.lang && d.lang !== 'non-latin' && (!declared || KNOWN.has(declared))) return d.lang;
  return /^[a-z]{2}$/.test(declared) && !['ja', 'zh', 'ko', 'ru', 'ar'].includes(declared) ? declared : '';
}

export async function writePages(langs) {
  const tpl = await readFile(new URL('../top/index.html', import.meta.url), 'utf8');
  await mkdir(new URL('../top/news/', import.meta.url), { recursive: true });
  await writeFile(new URL('../top/news/index.html', import.meta.url), tpl
    .replace("base-uri 'none'", "base-uri 'self'")
    .replace('<meta charset="utf-8">', '<meta charset="utf-8"><base href="../">')
    .replace('<title>Top Fediverse', '<title>Fediverse News')
    .replace('href="#feed"', 'href="news/#feed"'));
  for (const l of langs) {
    if (!/^[a-z]{2}$/.test(l)) continue;
    const dir = new URL(`../top/${l}/`, import.meta.url);
    await mkdir(dir, { recursive: true });
    await writeFile(new URL('index.html', dir), tpl
      .replace('<html lang="ro">', `<html lang="${l}"${['ar', 'fa', 'he', 'ur'].includes(l) ? ' dir="rtl"' : ''}>`)
      .replace('<title>Top Fediverse', `<title>Top Fediverse (${new Intl.DisplayNames([l], { type: 'language' }).of(l)})`)
      .replace('href="style.css"', 'href="../style.css"').replace('src="i18n/ro.js"', `src="../i18n/${existsSync(new URL(`../top/i18n/${l}.js`, import.meta.url)) ? l : 'en'}.js"`).replace('src="app.js"', 'src="../app.js"').replace('src="extra.js"', 'src="../extra.js"').replace('src="categories.js"', 'src="../categories.js"')
      .replace('href="../apple-touch-icon.png"', 'href="../../apple-touch-icon.png"').replace('href="../">Fediverse.ro', 'href="../../">Fediverse.ro'));
  }
}
