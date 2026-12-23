// Filtru „family friendly” și de calitate, pe reguli (fără AI). Folosit de feed.mjs și scripts/top.mjs.
// Verifică doar text, adrese și marcaje: NU poate verifica imaginile sau conținutul videoclipurilor.
const fold = (s) => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

// cuvinte întregi (fără diacritice); * la final = prefix
const WORDS = `
porn* porno* sex sexy sexual* nsfw nude nudes nudity naked hentai erotic* xxx onlyfans camgirl* escort* fetish* orgasm* masturb* blowjob* dildo* lewd boobs tits pussy cock penis vagina anal
fuck* motherfuck* shit* bullshit bitch* asshole* cunt* whore* slut* bastard* wtf stfu nigger* faggot* retard*
gore beheading* torture* suicide* rape raped rapist* murdered massacre*
cocaine heroin meth weed cannabis marijuana casino* gambling betting jackpot airdrop* giveaway*
pula pulii pizda* muie muist* fut futut futu-i futai* curva curve curvele coaie* cacat* rahat boule bulangiu* tarfa tarfe labagiu* sugi sugeti idiotule idiotii imbecil* cretin* jegos* nenorocit* dracului mortii
pornografie pornografic* sexuale dezbracat* viol violat violata violuri violator* sinucid* pariuri cazino droguri cocaina
ficken fick scheisse arschloch fotze hure nutte schlampe wichser nackt* sexuell* gluecksspiel
putain merde salope connard* encule baise porno nue nus sexuel*
puta putas mierda joder cono coño polla follar desnud* cabron* pendejo* gilipollas violacion
cazzo merda puttana troia stronz* vaffanculo coglion* nudo nudi scopare sesso
caralho porra buceta foda* fodase puta nudez sexo
kurwa* chuj* jebac* pierdol* seks*
kut neuken hoer klootzak
блять* бля хуй* пизд* ебать* ебан* сука порно* секс* голая
`.trim().split(/\s+/);
const EXACT = new Set(), PREFIX = [];
for (const w of WORDS) (w.endsWith('*') ? PREFIX.push(fold(w.slice(0, -1))) : EXACT.add(fold(w)));
const CJK = /ポルノ|セックス|エロ|おっぱい|ちんこ|まんこ|死ね|色情|裸照|做爱|性交|约炮|赌博|博彩|포르노|섹스|야동|씨발|좆|도박/u;

// surse dubioase (conspirații, propagandă, ferme de conținut, adult) și conturi de reclamă
const HOSTS = /(^|\.)(apolut\.net|samtripoli\.com|theplattform\.net|funfacts\.de|motoreitaliacarlonegri\.it|cif\.su|tankie\.tube|stiride\.top|europesays\.com|pubeurope\.com)$|porn|nsfw|hentai|xxx|casino/i;
const SPAM = /\b(advertorial|sponsored|buy now|order now|limited offer|free money|crypto signals?|cod de reducere|comanda acum|castiga bani|bani online)\b/;

// ocoliri uzuale: litere chirilice/grecești în cuvinte latine, cifre în loc de litere, litere spațiate
const ALIKE = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', х: 'x', у: 'y', і: 'i', ѕ: 's', ο: 'o', α: 'a', ε: 'e', ρ: 'p' };
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's' };
function disguised(f) {
  const out = [];
  for (const t of f.split(/[^\p{L}\p{N}]+/u)) {
    if (!/[a-z]/.test(t)) continue;
    const u = t.replace(/[аеорсхуіѕοαερ]/g, (c) => ALIKE[c]).replace(/(?<=[a-z])[01345]|[01345](?=[a-z])/g, (c) => LEET[c]);
    if (u !== t) out.push(u);
  }
  for (const [run] of f.matchAll(/(?<![\p{L}\p{N}])(?:[a-z0-9][ .*_-]){3,}[a-z0-9](?![\p{L}\p{N}])/gu)) out.push(run.replace(/[^a-z0-9]/g, '').replace(/[01345]/g, (c) => LEET[c]));
  return out;
}
const THREAT = /\b(meriti sa mori|du-te si spanzura|sa mori tu|omorati-i|kill yourself|kys|go die|you deserve to die|should be (exterminated|shot|gassed)|exterminate them|bring dich um|va te pendre|matate)\b/;
const SCAM = /z-?lib(rary)?\b.{0,40}(official|oficial|rasmiy|domain|domen)|z-lib\.[a-z]+|\b(buy|cheap) (real )?(followers|likes|views|accounts)\b|\bcumpara (urmaritori|aprecieri)\b/;
// autorul a cerut să nu fie indexat (noindex, „nu mă face descoperit”, #nobot)
export const optedOut = (a) => !!a && (a.noindex === true || a.discoverable === false || /#\s*(<[^>]*>)*no(bot|index)/i.test(a.note || ''));

// motivul respingerii sau '' dacă postarea e acceptată
export function rejectReason({ title = '', text = '', author = '', url = '', tags = [] }) {
  const all = `${title}\n${text}\n${tags.join(' ')}\n${author}`, f = fold(all);
  let host = ''; try { host = new URL(url).hostname; } catch {}
  const links = `${text} ${url}`.match(/https?:\/\/[^\s/]+/g) || [];
  if (HOSTS.test(host) || links.some((l) => HOSTS.test(l.replace(/^https?:\/\//, '')))) return 'sursă';
  const toks = f.replace(/https?:\/\/\S+/g, ' ').split(/[^\p{L}\p{N}]+/u);
  if ([...toks, ...disguised(f)].some((t) => EXACT.has(t) || PREFIX.some((p) => t.startsWith(p))) || CJK.test(all) || THREAT.test(f)) return 'limbaj sau temă nepotrivită';
  if (/🔞|🍆|🍑|💦/u.test(all)) return 'limbaj sau temă nepotrivită';
  if (SPAM.test(f) || SCAM.test(f)) return 'reclamă';
  const body = `${title} ${text}`.replace(/https?:\/\/\S+|[#@][^\s#@]+|:\w+:/g, ' ');
  const letters = body.match(/\p{L}/gu)?.length || 0, upper = body.match(/\p{Lu}/gu)?.length || 0;
  if (letters < (/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u.test(body) ? 10 : 25)) return 'prea puțin text';
  if (letters > 40 && upper / letters > 0.5) return 'majuscule excesive';
  if ((`${title} ${text}`.match(/#[\p{L}\p{N}_]+/gu)?.length || 0) > 8) return 'prea multe etichete';
  if ((body.match(/\p{Extended_Pictographic}/gu)?.length || 0) > 10 || /(\p{L})\1{5,}|[!?]{4,}/u.test(body)) return 'scriere neîngrijită';
  return '';
}
export const isClean = (p) => !rejectReason(p);
