// feed.mjs — Fediverse.ro collector. Finds working Romanian Fediverse instances (any software) and Romanian-language posts.
// Used both by the 6-hourly GitHub Action (scripts/update.mjs) and, as a live fallback, by the page itself.
import { isClean, optedOut } from './filter.mjs';

// ---- shared helpers (no dependencies; Node >= 24 and modern browsers) ----
const IS_NODE = typeof window === 'undefined';

// Network policy (exported so tests can tune it): bounded body size, bounded retries, global deadline.
export const NET = { retries: 2, backoffMs: 700, maxBytes: 4_000_000, maxRedirects: 3, deadline: 0, now: () => Date.now() };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A host we are willing to contact: a public-looking DNS name (no IP literals, ports, userinfo, localhost/internal suffixes).
export function isPublicHost(h) {
  h = String(h || '').trim().toLowerCase().replace(/\.$/, '');
  if (!h || h.length > 253 || !h.includes('.')) return false;
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(h)) return false;
  const tld = h.slice(h.lastIndexOf('.') + 1);
  if (!/^([a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(tld)) return false;   // numeric TLD ⇒ IPv4 literal
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|test|invalid|example|onion)$/.test(h)) return false;
  return true;
}
export function cleanHost(h) { h = String(h || '').trim().toLowerCase().replace(/\.$/, ''); return isPublicHost(h) ? h : ''; }
export function hostOf(u) { try { return new URL(u).host.toLowerCase(); } catch { return ''; } }

// http(s) URL without credentials, with a public host, of sane length
export function safeUrl(u, httpsOnly = false) {
  try {
    const s = String(u ?? ''); if (!s || s.length > 2000) return '';
    const x = new URL(s);
    if (!(x.protocol === 'https:' || (!httpsOnly && x.protocol === 'http:'))) return '';
    if (x.username || x.password || !isPublicHost(x.hostname)) return '';
    return x.href;
  } catch { return ''; }
}

// Remove control characters, bidi overrides/isolates, zero-width and tag characters, lone surrogates; clip by code points
const BAD = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB\u{E0000}-\u{E007F}]/gu;
export function cleanText(s, max = 500) {
  s = String(s ?? '').slice(0, max * 4 + 16).replace(BAD, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
  const a = Array.from(s); return (a.length > max ? a.slice(0, max).join('') : s).trim();
}
// counters: finite, non-negative, bounded (a hostile server cannot buy the top of the popular list)
export function num(x, max = 100000) { const n = typeof x === 'number' ? x : typeof x === 'string' && /^\d{1,12}$/.test(x) ? +x : 0; return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 0), max) : 0; }
// timestamps: ISO string or null (invalid, in the future, or older than ~13 months)
export function isoDate(x, now = NET.now()) {
  if (typeof x !== 'string' && typeof x !== 'number') return null;
  let v = x;
  if (typeof v === 'string') { v = v.trim(); if (/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(v)) v = v.replace(' ', 'T') + 'Z'; }
  const t = typeof v === 'number' ? v : Date.parse(v);
  if (!Number.isFinite(t) || t > now + 10 * 60e3 || t < now - 400 * 864e5) return null;
  return new Date(t).toISOString();
}

async function readBody(r, maxBytes) {
  const len = +r.headers?.get?.('content-length');
  if (len > maxBytes) throw Object.assign(new Error('too large'), { noRetry: true });
  if (!r.body?.getReader) return r.json();   // minimal fetch implementations
  const rd = r.body.getReader(), parts = []; let n = 0;
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    n += value.length; if (n > maxBytes) { try { await rd.cancel(); } catch {} throw Object.assign(new Error('too large'), { noRetry: true }); }
    parts.push(value);
  }
  const buf = new Uint8Array(n); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
  return JSON.parse(new TextDecoder().decode(buf));
}

async function request(url, init, timeout, o = {}) {
  const retries = o.retries ?? NET.retries, maxBytes = o.maxBytes ?? NET.maxBytes;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      if (NET.deadline && NET.now() > NET.deadline) throw Object.assign(new Error('deadline'), { noRetry: true });
      let u = String(url), method = init.method || 'GET', body = init.body, hops = 0, r;
      for (;;) {
        const x = new URL(u);
        if (x.protocol !== 'https:' || x.username || x.password || (x.port && x.port !== '443') || !isPublicHost(x.hostname))
          throw Object.assign(new Error('blocked url ' + x.host), { noRetry: true });
        r = await fetch(u, { ...init, method, body, redirect: IS_NODE ? 'manual' : 'follow', signal: AbortSignal.timeout(timeout) });
        if (IS_NODE && [301, 302, 303, 307, 308].includes(r.status) && r.headers?.get?.('location')) {
          if (++hops > NET.maxRedirects) throw Object.assign(new Error('too many redirects'), { noRetry: true });
          u = new URL(r.headers.get('location'), u).href;
          if (r.status !== 307 && r.status !== 308) { method = 'GET'; body = undefined; }
          continue;
        }
        break;
      }
      if (!r.ok) {
        const e = new Error(r.status + ' ' + url);
        if (r.status === 429 || r.status >= 500) { e.retryAfter = Math.min(8000, (+r.headers?.get?.('retry-after') || 0) * 1000); }
        else e.noRetry = true;
        throw e;
      }
      return await readBody(r, maxBytes);
    } catch (e) {
      lastErr = e;
      if (e.noRetry || e.name === 'TimeoutError' || e.name === 'AbortError' || e instanceof SyntaxError || attempt === retries) break;
      await sleep(e.retryAfter || NET.backoffMs * 2 ** attempt);
    }
  }
  throw lastErr;
}

export function getJSON(url, timeout = 12000, o = {}) {
  const headers = { accept: 'application/json' };
  if (IS_NODE) headers['user-agent'] = 'RO-portal/1.0 (+https://github.com/chiuta)';
  return request(url, { headers }, timeout, o);
}
export function postJSON(url, body, timeout = 12000, o = {}) {
  const headers = { accept: 'application/json', 'content-type': 'application/json' };
  if (IS_NODE) headers['user-agent'] = 'RO-portal/1.0 (+https://github.com/chiuta)';
  return request(url, { method: 'POST', headers, body: JSON.stringify(body) }, timeout, o);
}

export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      try { out[k] = await fn(items[k], k); } catch { out[k] = null; }
    }
  }));
  return out;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
export function htmlToText(html) {
  return String(html ?? '').slice(0, 20000)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (m, e) => ENT[e])
    .replace(/&#(\d{1,7});/g, (m, n) => { try { return String.fromCodePoint(+n); } catch { return ''; } })
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, n) => { try { return String.fromCodePoint(parseInt(n, 16)); } catch { return ''; } })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
// Markdown (Lemmy/Mbin bodies) → plain text
export function mdToText(md) {
  return htmlToText(String(md ?? '').slice(0, 20000)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '').replace(/^\s{0,3}>\s?/gm, '').replace(/(\*\*|__|~~|`{1,3})/g, ''));
}

// ---------- Romanian-language detection from text (declared language tags are unreliable) ----------
// Evidence per language = weighted function-word hits (diacritics folded, so "să"/"sa" are one word) + character-trigram profile
// coverage + script/diacritic hints. Linear time; input is capped. Romanian is accepted only if it clearly beats every other language.
const TRI_K = 0.9;
const NEED_S = 1.5;
const NEED_M = 2.0;
const NEED_L = 3.0;
const RATIO_LO = 1.5;
const RATIO_HI = 1.2;
const SHARE = 0.1;
const TRI_MIN_T = 12;
const TRI_GATE = 0.7;
const SOFT_MIN = 0.9;
const SOFT_RATIO = 1.0;
const STOP = {
  ro: 'și si sau este e sunt nu da dar care pentru din cu pe la un o unei unui unor ale al ai am are avem aveți au vă va vor ne se le lui lor său sale mai foarte acest această aceasta aceste acum azi ce cum când cand unde fost fi fie fiind nici deja doar chiar tot toate toți către catre spre prin după dupa până pana înainte inainte între intre despre fără fara într intr cât cat câte cate așa asa însă insa ci dacă daca decât decat poate pot putem vrea vreau sunteți suntem eu tu el ea noi voi ei ele meu mea tău ta lui noastră noastra voastră mele tale nostru vostru românia romania român română romani românesc romanesc românește romaneste dublat subtitrat ro lei ziua zile zi an ani luni săptămâna saptamana anul cei cea cel aceea acela iunie iulie ianuarie februarie martie aprilie septembrie octombrie noiembrie decembrie ati aveti faceti gasit gasi gasit parere incepatori incepe pas-cu-pas sa ca ar ma te mi ti ii cat cum ce ai vreti vrei avea face fac stiu stim vedeti vezi citeste citit scris unde azi maine ieri acum atunci deci totusi totuși oricum fiindca deoarece pentru ca cand dupa inainte imediat romana romanesc marți marti miercuri joi vineri sâmbătă sambata duminică duminica',
  en: 'the of and to in is that it for on with as was be by this are or from at an have has had not but they you we he she his her their our my your its which what when where who how why will would can could should may might do does did been being were am than then there here also just only more most very about into over after before out up down off all any some no yes if so because while these those them him us me one two new like get got make made see time year today video watch live',
  fr: 'le la les un une des du de et est en que qui dans pour pas sur au aux avec ce cette ces son sa ses il elle ils elles nous vous je tu on ne se mais ou où donc car plus très être avoir fait fait faire comme tout tous aussi sans sous entre par mon ma mes notre votre leur leurs quand comment pourquoi bien déjà encore',
  es: 'el la los las un una unos unas de del y en que es por con para no se su sus al lo como más pero sí ya o este esta estos estas ese esa muy también todo todos hay ser está están fue han ha he nos les me te mi tu entre sobre sin desde cuando donde quien porque así',
  it: 'il lo la i gli le un uno una di del della dei delle e è che in per con non si su da al alla ai come più ma anche o questo questa questi quello quella sono ha hanno essere molto tutto tutti nel nella nei sul sulla quando dove chi perché così già ancora',
  pt: 'o a os as um uma uns de do da dos das e é que em para por com não se seu sua seus suas ao aos como mais mas também ou este esta isso esse essa muito todo todos tem têm ser está estão foi já nos nas na no pelo pela quando onde quem porque então ainda',
  de: 'der die das den dem des ein eine einen einem einer und ist in zu mit von für auf nicht sich auch es an als bei aus nach wie wir sie er ich du ihr sind war wird werden hat haben kann oder aber noch nur über unter schon sehr wenn dann diese dieser dieses im am zum zur um durch gegen ohne',
  hu: 'a az egy és is nem hogy de ez azt van volt meg már még csak vagy mint el ki be fel le át rá ha mert vagyok vagyunk vannak lesz nagyon minden ami aki ahol amikor hanem szerint után előtt között alatt felett mellett kell lehet tudom magyar',
  tr: 'bir bu ve de da ile için ne çok daha en gibi var yok ama ben sen biz siz onlar olarak olan olduğu kadar sonra önce her hiç şey mi mı mu mü değil evet hayır neden nasıl nerede kim ise ki ya veya',
  nl: 'de het een en van in is dat op te voor met niet zijn aan er maar om ook als bij dan nog wel naar uit door over zo hij zij wij jullie ik je dit deze die dat wat wie waar hoe waarom',
  pl: 'i w z na do się nie to jest że o jak ale po co tak za od czy już tylko dla przez przed pod nad być był była było są będzie bardzo jeszcze który która które ten ta te tego tym',
  cs: 'a v ve se na je to že s z do pro jako ale po co tak od už jen před pod nad být byl byla bylo jsou bude velmi ještě který která které ten ta tento tato',
  eo: 'la kaj de en estas al por kun ne ĉi ĝi li ŝi ni vi ili mi tio tiu kiu kio kiel kial kie kiam ankaŭ sed aŭ ĉar nur jam tre pli plej ĉiu ĉio multe iu io ĉe sur sub inter dum antaŭ post pri el da ol',
  la: 'et in est non ad cum ut qui quae quod sed ab ex de per pro sunt esse erat sit atque aut vel nec etiam enim autem tamen quoque iam nunc hic haec hoc ille illa illud ipse ubi cur quomodo',
  sq: 'dhe në një të për me nga që është janë nuk si por ose ky kjo këta këto ai ajo ata ato unë ti ne ju kam ka kemi keni kanë shumë gjithë ishte do',
};
const TRI_RAW = {
  ca: 'es_ _de _la de_ la_ ar_ ent _a_ re_ _i_ _el _va _co _es _se ls_ _l_ tre men _al _qu que ue_ nt_ els _re ir_ ntr ns_ _me ia_ at_ res el_ an_ al_ er_ _pr _en les des en_ _un tar io_ esp com dor _ll ita ant _po tra per ra_ nen _le ans _te va_ nit pro est enc un_ _no _ca cio ure na_ sa_ pre vai aig ig_ ts_ van ca_ _pe ele _in nic gra ran ven _mo emp _an _fe ta_ nca ou_ str _ma man aci tat cia orm rmi mir it_ ana nar eta ard iu_ qui rib ui_ _ta or_ _si _am amb mb_ _di una _av avi via _mi tan ble le_ reu uni nir _pl pla lac _ce cen rar ini ici ave cor orr rre _pa ara ade _gr _ex exp ica ist ori rie ies _fa mol olt tem cal air _to tot _aj aju jud uda eni ime ome sta eri ria car nou di_ ost on_ ect ste tes _ad _do _ni evi tel _ab aba ban _d_ lli um_ tal all lle ret da_ ado _ri _tr ons iba rei _ve _bo sc_ rou mil _ar arr rri egi si_ ten nci ins nst seg egu gur eu_ alg lgu gun',
  cs: '_se sta _na _st _a_ li_ na_ im_ _po _pr ost ze_ ate ele ce_ se_ lav ti_ ek_ _de tar pri _do ani ci_ _ze _ro _je te_ vet je_ _sp spa _ob tel _ve nic sli avn vni nim ame est sti _os osl sla _za zac tek _me mez ezi zi_ ank si_ _vy _z_ ros pod ova sem em_ va_ ste uje _ne dos pan it_ et_ red ji_ at_ _ho odi din ne_ _te ho_ lid di_ eji _le oby byv yva vat le_ ves esn sni ice ses esl _hl hla nam mes _ab aby by_ avi vil ili aca cat _ja jar ara ra_ det eti pob obi bih iha hal aly ly_ tan nky ky_ zat ati tim imc mco co_ ars rsi vyp ypr pra rav ave vel eli rib ibe beh ehy hy_ _da dav vny nyc ych ch_ dob ob_ aro ta_ ode dek eko kov val al_ _vs vse _kd kdo do_ pom omo moh ohl hli _s_ _or org rga gan niz iza aci _ak akc kce _sl lib ibi bil il_ ris ist rok ok_ _bu bud ude de_ ava jes ets tsi _no nov stu tud udi die ie_ _uk uka kaz azu zuj ned edo tat nku ku_ _mu muz uze _ov ovl vli',
  de: 'en_ er_ _de ie_ _da die ich den cht ach _di sch und ein ten nd_ das _zu der che hen _un _ei _be ver _si _ve mme ier her ren as_ sie lte ch_ nn_ zu_ nde _st ere ss_ st_ ine chl _ko tig gen sen ht_ es_ ers amm em_ zen ntr tra len _um um_ ruh _fe ann wis sta _al alt ter _ge on_ te_ all ion tun fen ass _im im_ nac chs _ne neu stu hla laf nge hti hle nen ben men sse nic lie omm ner des fes sam sic _au dem _ze ent egi _fr fru eie ran _zw zwi isc and _wa ahr hre ges chi hte _vo _er erz rge ger rme mei ste dan bei gan nis ati tio nst tal ung geh _ha rac _na hst rde eue igt _sc ang gel is_ kon nze hig eit it_ ige _ka kan _fa feh ehl wac _bi _pr pro afe _me vie nsc _wi _ni me_ ins _se ric ig_ uss _ak akt _an wal ien in_ ler _fl kom _pi ick bew ewo woh ohn hne _do dor orf rfe rsa mel elt auf uf_ ral ale _pl pla lat atz tz_ beg gin inn uhl hli lin ing ngs gs_ fei ern rn_ _ki kin',
  en: '_th the he_ _an nd_ and ng_ ed_ ing _to to_ re_ _be er_ es_ for _yo you en_ at_ ts_ _fo in_ ent are tha hat _co on_ is_ _in _a_ _re _wa _is _wi rs_ ver _ha our ers _st all _ma or_ eve ou_ _on _ar an_ sta ly_ st_ _we _of _wh _ne est _ca com _se ll_ le_ _pr _no _fi _it ve_ _so ill ate te_ of_ one not ow_ rea ion ay_ it_ as_ ave her wee ld_ _fr _lo _ev ne_ nt_ _do ot_ use ur_ ome kin ce_ thi wit ith th_ al_ een ple pro ear _la can ry_ end _ho now _de et_ tur me_ _al ter ut_ _go ere ral old rom om_ who ad_ _he _wo _sh ack ty_ men hou ore _li ns_ _as _us ke_ _ba se_ ist _su _mu _sa lea lly tio _le _i_ _da _mo ice hin ead art hav pen red _sp _ch bet etw tal ls_ sto fro ong ho_ mis ext ew_ ws_ _ab ght any do_ _pa get mak ake _mi its res ove wil cat ch_ _if if_ ati hem _te ast day ste out tes ee_ was _vi age ath _ce cen tra ele nin hil twe tor rie ies han ery hel elp _or ven',
  eo: '_la la_ oj_ as_ is_ aj_ on_ _ka au_ kaj nte _in ant _de de_ ven _pl est ome ro_ ent kom _pr _ci _ma mo_ _en nto _vi _su _po _ko men int _ho ont _an ank pro _ke ke_ _re ndo en_ toj go_ _ku sur ur_ ntr tra sti ti_ enc noj ter er_ _du dum um_ tis sto ioj jn_ nta tau _ki _ve _es ran ova do_ ko_ dor orm vas oro res _se te_ cia umo sta mal ci_ io_ _lo gan vil lag ago kun eni _ce cen ra_ pla aco co_ por or_ _fe fes pri inf ano udo doj pli li_ hom omo moj kon ojn lon str _da iuj _he hel elp _ev rom sis non to_ os_ nko nda da_ _no _mo mon ras _do pov flu gi_ _fa kul ulo loj rek eko end _al ple kre esk rmi hor iti _te ono tig igo taj _ne ias kra rok ast ver ero le_ ia_ _bo _kr rka ena nas _au no_ alv fun el_ egi ins nst kci cio nci vi_ _pe pon unu ond log oga ila unv nve nis lac nco con rin tem emp mpo po_ nfa fan kur uri ris _bu bud _ag aga gaj _ra rak ako nti _hi his ist tor',
  es: '_de de_ os_ es_ as_ _la el_ _el _co _y_ la_ ent que _lo _en ue_ en_ ar_ ien los nte _se on_ _qu no_ do_ tra un_ _un te_ or_ ra_ _pr io_ ia_ las est _po des _ha tes pue _re com re_ _a_ sta _es _pe ant se_ _pa con aba cio to_ pro ion por _pu ntr ues res ta_ and ede esp dor ado ndo abi lo_ an_ _to tod _an ran _nu nue _su uen _ca aci ida dad _si _no _ac rio er_ _tr _vi sca _di go_ na_ hab par ara rar era cor orr tos ras _ma ore nta ace _mu _al gra odo ano mas str ued tar ad_ cia rec _ho hor ora _te _sa lla gur ro_ egu rab baj jo_ qui nsa ana per ert ier ero ron cen ele mie ima ver tre ori ria ias hac muc uch _ti tie emp po_ eci dos zar ome _fi eri nde uev _fa eno ect _me pac ali tas end ult sie tal men ido _in ins nst ala lar rta cer seg rid equ rro ajo ina vie ble ene _bu esc nes enc nci can mpr man sal ici pen _le ten le_ pre ya_ ita tan uni nie _pl pla _ce al_ omi enz',
  fr: 'es_ _le _de nt_ de_ ent les le_ re_ _et que er_ ue_ et_ ur_ _qu _re _la la_ ant _en _co te_ eur _po our _pr ne_ ez_ se_ _su _a_ is_ _pe ien _ma us_ _l_ pro _un on_ _pa _se ont tre res ous men ite _vo ts_ pou ns_ des eme lle _av ntr ire _to tou com che nts _vi ill son ce_ cou _au qui _ai it_ uve omm ati ion ure ier sse vou rs_ en_ _di _es est _so sur tra ete ut_ _on eta pen ens _d_ mai eve ven nne enc nde une _no man mme peu nce par ava eau _sa ave un_ sui vie _ch urs dis _si pos uis _ce nte end con tai oir aut ide ise ene nee ee_ ait and ouv il_ _me tio rec _do heu uit pas ere ard vez jou ive _fa iqu ons out au_ st_ ema ais me_ der _je je_ ose _li tan _pl ace _fe ter tal dan ist air ux_ ui_ aid ser cha ain ine cor ore gra ran nou vel nqu eil ste tes ir_ _he ele _be rde rer rre _jo _in ins nst sta don in_ are os_ hie _tr vai riv lem nes ass seu ute ech pre si_ mat ues',
  hu: '_a_ ek_ _me gy_ _az meg ak_ az_ ok_ sze tek en_ _ho hog ogy vas _ke et_ ott tt_ es_ egy lte _fo epe sz_ kez tet _ko koz egi ese ont nde nek ny_ _es _eg nt_ alu _os oss ssz ter ere ren unn nne nep lje jek _ta ava asz ete gye yer eke dek ozo zot aro _mi ben _id seb _re reg _to rte mes elt olg szo te_ seg end eny zer ert ore eg_ _le esz any _sz _al alv lva ron tja at_ ent kep ege sza zak ker _ja jak _fe udj dja jan nak kan _or lef _el an_ fol oly _cs sen omb _pe ped edi dig ig_ ezn ide _fa fal lu_ _la lak ako koi oi_ zeg gyu yul ult fot ote egu gun pel elj tav ezd zde det _gy rek kek _bo bod ode _fu fut utk tka kar roz ozt zta tak mik iko ozb zbe ido dos ose ebb bbe bek gi_ tor ort ten ene net ket sel _po pol lga gar arm rme est ste er_ egk gko kos osz zon nte min ind den enk nki kin ine _ak aki ki_ _se git ite ett dez ezv zve ven egs gsz erv rve vez eze zes ebe gig ige',
  it: 're_ to_ no_ _e_ _di di_ le_ are ent la_ ra_ _pr _co _il il_ _un lla ato ta_ ti_ _le che _pe _su ita _de per _in ro_ _ch he_ _la ne_ te_ _si _so ell tra con tti un_ gli li_ ono za_ io_ ima tor sta _se ett _no on_ tan son _ri er_ _l_ era _i_ _ha nno _tr men nta _tu _a_ pro and _ca ion _da na_ del si_ zio ni_ ann cor anc _an _st ori nto _or man sul ia_ one gio orn all _qu _pi est gia pri rim _te co_ gra azi tut utt ran nza ore ott nte _po _er qua tto ere tro _vi _gl ant nti _pa se_ zza cen ntr ggi iar ini so_ car lle anz ani ont ano _fa oro ess ssi ora nde str _pu ull _sp tar ma_ ce_ mi_ da_ ior rna oi_ _fi erc lo_ _ve chi ri_ _re ien una _gi dat pre tim pen do_ _ab _ne pia _ce egg niz izi ver han zia acc cco sto ie_ po_ nda col iut ven sso oss mo_ nco _gr de_ ost _ma can puo uo_ ire cit spe ist com _ag ult lti set tte evi _mo mol olt non _sc ard tam ame ura tta agg ten',
  la: 'um_ _in us_ it_ nt_ _et et_ is_ in_ _co _no es_ ter as_ ant _ma re_ _ho _vi ven unt er_ _qu qui _ad est ore em_ ni_ con _ut ut_ _ve nte _se rat omn omi ori ora _do hom min eni _es _am inc ae_ ro_ ini ent int nes _an ibu bus ati _or ius ost end iam am_ mor ult tat ate tem _su te_ _te _ex ta_ ion _ca st_ or_ nos _sa san lor ici ci_ _fo for ium ris ele are _cu ban _fa abu iqu qua mag str tra mni nib egi git ui_ tum _pr pro rom mo_ no_ ten _so som _me ria nim _la tis num sci iun men uit etu cit _fu _le tor one _de ato na_ _ci cum _tu ia_ ra_ _al col lae vic oro com omm onv ene ver eri _ce cel uer ri_ _ta tab sen bul ula uas nar rra aba atu tus _om tia adi diu era ran isi sit stu nov ste ndi lta ani imu den di_ _po sse se_ lti sua hor cte mnu vit _mu mul esc _lu lar rum _re _fl flu lum en_ _ei eiu _si erc rcu uum res aes ami niu ad_ ivi ect ex_ gio go_ cat to_ tu_ _ro oma',
  nl: 'en_ _de de_ _he et_ an_ het er_ men den te_ _te ver _en gen aan _in _va van in_ ere ren der sen _ve _ge ele pen _aa sla ent tra _be len ier nde sse ter een _da dat at_ _vo _ni nie _sl eve lap ape ken ome ers rs_ ame _op op_ cen ntr ale le_ _om om_ vie _ki end _tu tus uss raa _ou oud ede ert tel ees est ste ree ie_ geh _me ati tie st_ vol _gr gro _zo _ee zoe oek ek_ _to oon heu erm ten nen cht ht_ iet ens her _st str it_ _ko kom ick inw nwo won one ner _do dor orp rp_ _kw kwa wam _sa sam _ce ral _pl ple lei ein beg egi gin _le nte _vi kin ind _re _kr kra aam amp mpj pje jes es_ erw rwi wij ijl jl_ ude erh rha hal _la lan ang ng_ gel led rte eld lde _bu bur urg rge gem eme mee bed eda dan ank nkt kte _ie ied _di die _ha had ad_ eho hol olp lpe met _or org rga gan ani nis isa sat bel elo loo oof ofd fde _fe fee olg lge nd_ _ja jaa aar ar_ _no nog og_ rot ote zou ou_ _wo',
  pl: 'ie_ ze_ nie dzi rze _na na_ wie mie _ze sie _po _wi zie iec prz rzy ani _mi ali li_ _si ym_ ied edz zy_ _st ami _a_ _sp _la odz nia ia_ _i_ _pr _ro _je aja ja_ _do esz kan cy_ _ws si_ bra ate osn ny_ _dz eci ci_ bie dzy str tra gan mi_ sta tar _op opo wia ada ist tor zed ed_ lat iek ał_ zys orz _w_ acj cji ji_ arz eni eca cał łym _sw swi jes now pok _br _sn nu_ pły _za ros iu_ zin nik ele em_ oko ej_ jez ezd zdz dza zaj ies szk zka anc ncy wsi zeb ebr ral _gł gło łow own wny nym _pl pla lac acu cu_ _ab aby by_ _uc ucz czc zci cic ic_ poc ocz cza zat tek ek_ wio ios sny _bi ieg ega gał ały ły_ rag aga ana nam ars rsi pow owi iad dal _hi his sto ori rie spr at_ _bu bur urm rmi mis trz rz_ pod eko kow owa wał wsz szy yst stk tki kim im_ _kt kto pom omo mog ogl gli _or org rga niz iza zac _wy wyd yda dar zen _ob obi ysz szł zły rok oku ku_ iet eto to_ _be bed szc zcz cze',
  pt: 'de_ _de as_ os_ _co _e_ que _a_ _o_ es_ _pr ent _se ar_ _no ue_ nte ra_ te_ _qu com ara no_ _po em_ _os da_ ia_ _re am_ _as to_ res pro or_ um_ ao_ ado er_ ram tra _pa re_ _um dor tes _da se_ ca_ par _en _ma pre _ca sta ta_ _es cia ant ntr _in io_ ria nca cor is_ _ve lho _te tem dos _fa men ite sa_ dep esc enc _na _ce ini ici ver era anc orr rre vel nta ias uit ito gra ade ome est eri nda do_ pod ode tar pac rec ras por _do _at ura _pe alh rio _su ore _di ien go_ om_ ita _al dei aca ele rar nic rim _cr cri cas tre mai con ont ori ha_ _mu mui ama _ag ece _to tod iza ete _an nov emo apa dad cao esp eci end ora _sa orm gur aco iar epo poi ois ins nst ala egu che imp equ uen _tr rab aba bal ho_ qui iqu sca mpa pa_ nci co_ ert oss omp das per _ha tan eia uni na_ rac cen al_ pri ima rer _ba nqu nto ais elh hos ist tor emp mpo mar eu_ _aj aju jud uda zar _ev mo_ ser _ai ain',
  ro: '_in _de _si re_ _ca te_ _sa si_ ca_ le_ de_ ul_ sa_ are ii_ _pe est in_ ntr la_ ta_ ea_ ent _ma ele _cu ste it_ _la ori ar_ car ai_ at_ _pr _co int _po ate _se _o_ am_ ata tru sti tel ru_ iar tat ti_ _di ne_ tor au_ tre or_ mai na_ ine _am _au pen ri_ _ia ult _mu pe_ ie_ se_ rii _ce _a_ _re _es cu_ tar tit nta _or _st ita uti tul pro _vi _no _sp ite _te ni_ ra_ _ac _pa ile _da _su cat inc ari eni men _an va_ and dul til _ap imp _ra din pa_ aca ati asa sit tra ato put ara ani mul _fi ici man cul ura tie ica _ve per pre _pu chi unt ui_ una ala pri cop opi _ta mpl lor rea _va rat nt_ tea con ist rec ina nte _lu _tr zi_ _ai _fa ci_ ant nca za_ ple upa rez eca eze ei_ _as _fo uit _ad adu _pi gat rin pov ove ves rul tur uta toa oar un_ nou iu_ oat ect cit spe eci _do apt oam ame _nu act ezi ili par ere res _mi ech esc spu pun dac tem tin ide _du zit eme me_ _bi bin dis cut',
  sq: 'te_ ne_ _te _e_ dhe _ne he_ in_ me_ et_ _dh jet _me _pe per es_ oni _ke ni_ _sh _nd ete _gj se_ it_ esh _qe er_ ve_ sa_ _ng ga_ je_ mun end min _pr der rit ri_ nga _i_ gji ta_ ndi _se _nj nje _mu umi esi tet _rr sht re_ _di _u_ she _fe uar ill imi ere nin ave nde reg ist _ko _vj vje jit ith qe_ dih rje _vi sta edh on_ gju jum und oje tes aft _re jne _ek ite hte ker _ba ore ret hat tit _mb mbl hen en_ hes qen ndr fes est stu tua ar_ _fi fil lim ran ver emi mes ers rsa shu ari _tr tre ego gon ter _fa len oi_ the ihm _or zim jes hem em_ _do do_ _je im_ _ri esa mit nd_ koj _ku kuj _af fte ali lis kom man rri ate shm _pa par ara ra_ ume ine eni _lu mi_ rrj _li vij ijn erp udh _si sig igu gur uni ken _ha hap ire ues hme dis ka_ kon rin pro erk rko eki kip ipi pi_ ur_ at_ uri _es ban ano nor _fs fsh sha ati blo lod odh shi hin dro ror or_ lli pra anv nve res fem mij ije _vr',
  tr: 'in_ eri ele yor or_ ler lar _ya an_ kin nı_ dan nda da_ sın gin _ve _ge _ye iyo _sa ın_ ını ar_ _te ras ası man ve_ ni_ _bi _ko sak aki inl nle _ba aha arı asl _me rke _ar ara ınd en_ anl nla ard er_ _et igi ese se_ gel ece _da _bu uyu bir ir_ rma _uy ayı ini ile rin ya_ un_ ri_ bah har rın bas lan ıcı ama ak_ erk and _to top opl pla yas slı ıla ski rda edi anı etk tki nli lig _du enl mes den _he her lec buy gın _so rdi di_ eni uyk yku yı_ nsa san ant yet egi bil riy _uz gec mas _on ısı may kıy aya eli liy koy oyu yun sla ang ngı gıc cın _ku kut utl tla lam mak _ic ici cin mer kez ez_ mey eyd yda ndı dı_ _co coc ocu cuk ukl kla tez ezg zga gah ahl hla kos osa sar ark ken lıl _es esk ki_ _za zam _hi hik ika kay aye yel _an lat att ttı tı_ _be bel led diy iye ye_ ask ska kan duz uze zen len enm nme esi sin ine ne_ yar rdı dım ım_ _ed ede kes tes sek ekk kku kur ur_ ett'
};

const FOLDMAP = { ß: 'ss', ø: 'o', đ: 'd', ł: 'l', ı: 'i', æ: 'ae', œ: 'oe' };
const fold = (w) => w.normalize('NFD').replace(/\p{Mn}/gu, '').replace(/[ßøđłıæœ]/g, (c) => FOLDMAP[c]);
const WORDS = new Map();
for (const [l, s] of Object.entries(STOP)) for (const w of new Set(s.split(/\s+/).filter(Boolean).map((x) => fold(x.toLowerCase())))) { const a = WORDS.get(w) || []; if (!a.includes(l)) a.push(l); WORDS.set(w, a); }
// words that only Romanian has (after folding) count extra
const RO_ONLY_BONUS = 0.5;
const TRI = {};
for (const [l, s] of Object.entries(TRI_RAW)) { const a = s.split(' '), m = new Map(); a.forEach((t, i) => m.set(t, 1 - i / a.length)); TRI[l] = m; }
const NONLATIN = /[Ͱ-ϿЀ-ԯ԰-֏֐-׿؀-ۿ܀-ࣿऀ-෿฀-໿က-႟Ⴀ-ჿᄀ-ᇿ぀-ヿ㐀-䶿一-鿿가-힯]/u;
const NONLATIN_G = new RegExp(NONLATIN.source, 'gu');
// Cyrillic/Greek letters that look like Latin ones: used inside otherwise-Latin words to dodge detection
const LOOK = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', х: 'x', у: 'y', і: 'i', ѕ: 's', ј: 'j', ԁ: 'd', ԛ: 'q', ԝ: 'w', А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', І: 'I', α: 'a', ο: 'o', ν: 'v', ρ: 'p', τ: 't', ι: 'i', κ: 'k', Α: 'A', Β: 'B', Ε: 'E', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X', Ζ: 'Z' };
const NAMED = { acirc: 'â', Acirc: 'Â', icirc: 'î', Icirc: 'Î', abreve: 'ă', Abreve: 'Ă', scedil: 'ş', Scedil: 'Ş', tcedil: 'ţ', Tcedil: 'Ţ', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ntilde: 'ñ', ouml: 'ö', uuml: 'ü', auml: 'ä', szlig: 'ß', amp: '&', nbsp: ' ', quot: '"', apos: "'", lt: '<', gt: '>' };
const CHARS = [
  ['ro', /[ăĂșȘțȚ]/gu, 2.2], ['ro', /[ţŢ]/gu, 2.2], ['ro', /[şŞ]/gu, 0.8], ['tr', /[şŞ]/gu, 1.2], ['ro', /[âîÂÎ]/gu, 0.5],
  ['fr', /[éèêëçàùœ]/giu, 0.8], ['es', /[ñ¿¡]/gu, 2], ['pt', /[ãõ]/giu, 1.5], ['de', /[ßäöü]/giu, 1], ['hu', /[őű]/giu, 3],
  ['tr', /[ğıİ]/gu, 3], ['pl', /[łąężśćńź]/giu, 2.5], ['cs', /[řěůťďň]/giu, 2.5], ['eo', /[ĉĝĥĵŝŭ]/giu, 3], ['sq', /ë/giu, 0.8],
];
const MAXCHARS = 6000;

function normalizeText(input) {
  let s = String(input == null ? '' : input).slice(0, MAXCHARS * 2).normalize('NFKC');
  s = s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e) => {
    try {
      if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    } catch { return ' '; }
    return NAMED[e] ?? NAMED[e.toLowerCase()] ?? ' ';
  });
  s = s.replace(/[­​-‏‪-‮⁠-⁤﻿]/gu, '').normalize('NFC');
  return s.slice(0, MAXCHARS);
}

// linear-time tokenisation: URLs, e-mails and @mentions are dropped, #CamelCase hashtags are split into words
function words(s) {
  const out = []; out.tags = [];
  for (let tok of s.split(/\s+/u)) {
    if (!tok) continue;
    if (/^(https?:|www\.|ftp:)/i.test(tok) || tok.includes('@') || tok.includes('://')) continue;
    const isTag = tok[0] === '#';
    if (isTag) tok = tok.slice(1).replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2');
    for (let w of tok.match(/\p{L}[\p{L}\p{M}]*/gu) || []) {
      if (NONLATIN.test(w) && /[A-Za-zÀ-ɏ]/.test(w)) w = w.replace(/[^\u0000-ɏ]/gu, (c) => LOOK[c] || c); // mixed-script word: undo lookalikes
      out.push(w); out.tags.push(isTag);
    }
  }
  return out;
}

export function detectLang(input) {
  const s = normalizeText(input), ws = words(s), letters = ws.reduce((a, w) => a + w.length, 0);
  if (!letters) return { ro: false, lang: '', n: 0, conf: 0, ro_score: 0, other: 0 };
  const nl = (ws.join('').match(NONLATIN_G) || []).length;
  if (nl / letters > 0.25) return { ro: false, lang: 'non-latin', n: ws.length, conf: 1, ro_score: 0, other: 0 };
  const lw = ws.map((w) => w.toLowerCase()), fw = lw.map(fold), n = fw.length;
  const sc = {}; let roOnly = 0;
  for (const t of fw) { const a = WORDS.get(t); if (a) { for (const l of a) sc[l] = (sc[l] || 0) + 1 / a.length; if (a.length === 1 && a[0] === 'ro') roOnly++; } }
  sc.ro = (sc.ro || 0) + roOnly * RO_ONLY_BONUS;
  const joined = lw.filter((_, i) => !ws.tags[i]).join(' ');
  for (const [l, re, w] of CHARS) { const c = (joined.match(re) || []).length; if (c) sc[l] = (sc[l] || 0) + Math.min(c, 4) * w; }
  // trigram coverage, scaled so that a 12-word sentence of its own language scores about as much as its function words
  let T = 0; const tri = {};
  for (const w of fw) { if (w.length < 2) continue; const p = '_' + w + '_'; for (let i = 0; i + 3 <= p.length; i++) { T++; const t = p.slice(i, i + 3); for (const l in TRI) { const v = TRI[l].get(t); if (v) tri[l] = (tri[l] || 0) + v; } } }
  let triRo = 0, triBest = 0;
  if (T) for (const l in tri) { const v = tri[l] / T; if (l === 'ro') triRo = v; else if (v > triBest) triBest = v; sc[l] = (sc[l] || 0) + v * Math.min(T, 60) * TRI_K; }
  const ro = sc.ro || 0;
  let best = '', bv = 0;
  for (const [l, v] of Object.entries(sc)) if (l !== 'ro' && v > bv) { best = l; bv = v; }
  const need = n <= 3 ? NEED_S : n <= 8 ? NEED_M : NEED_L;
  const yes = ro >= need && ro >= (ro >= 3 ? RATIO_HI : RATIO_LO) * bv && (n < 6 || ro / n >= SHARE) && (T < TRI_MIN_T || triRo >= TRI_GATE * triBest);
  const r1 = (x) => Math.round(x * 10) / 10;
  return { ro: yes, lang: yes ? 'ro' : (bv > 0 ? best : ''), n, conf: r1(ro - bv), ro_score: r1(ro), other: r1(bv) };
}
// text has no linguistic evidence at all (names, numbers, emoji…): caller may fall back to host/declared-language priors
export const unscorable = (r) => !r.ro && r.n <= 5 && (r.lang === '' || r.lang === undefined) && r.lang !== 'non-latin';
// accept a text: strictly Romanian, or (declared Romanian AND from a host that is demonstrably Romanian) with weak-but-uncontradicted evidence
export function acceptRo(r, declared, trusted) {
  if (r.ro) return true;
  if (!declared || !trusted || r.lang === 'non-latin') return false;
  return unscorable(r) || (r.ro_score >= SOFT_MIN && r.ro_score >= SOFT_RATIO * r.other);
}
export const isRomanian = (text) => detectLang(text).ro;
// hosts whose own content proves they are Romanian: >=2 strictly-Romanian items and >=40% of their sample
export function trustedHosts(items, getHost, getRo) {
  const st = new Map();
  for (const it of items) { const h = getHost(it); if (!h) continue; const x = st.get(h) || { ro: 0, n: 0 }; x.n++; if (getRo(it)) x.ro++; st.set(h, x); }
  const out = new Set(); for (const [h, x] of st) if (x.ro >= 2 && x.ro / x.n >= 0.4) out.add(h);
  return { trusted: out, stats: st };
}


export const CONFIG = {
  lang: 'ro',
  joinMastodon: 'https://api.joinmastodon.org',
  // Romanian instances that are always listed while they answer.
  seeds: ['mstdn.ro', 'social.5th.ro', 'feddit.ro'],
  // Hosts seen in earlier runs: only candidates (checked every run, listed under the normal rules).
  bootstrap: ['social.edist.ro', 'mstdn.ikebuku.ro', 'activitypub.ro', 'member.ro', 'social.hodos.ro', 'mastodon.proquality.ro', 'misskey.potp.ro', 'calendar.layerze.ro', 'lemmy.minecloud.ro', 'friendica.minecloud.ro', 'pleroma.minecloud.ro'],
  // Servers whose public peer lists we scan for Romanian (.ro) hosts running ANY Fediverse software.
  peerSources: ['mstdn.ro', 'social.5th.ro', 'social.edist.ro', 'mastodon.proquality.ro', 'mastodon.social', 'mastodon.online', 'mstdn.social', 'fosstodon.org'],
  lemmyPeerSources: ['feddit.ro'],
  misskeySources: ['misskey.io', 'misskey.potp.ro'],     // federation/instances?host=.ro
  extraLists: ['https://data.lemmyverse.net/data/instance.min.json'],   // any JSON list that mentions hosts; only .ro hosts are kept
  peerTubeDirectory: 'https://instances.joinpeertube.org/api/v1/instances?count=100&healthy=true&search=.ro',
  tagHosts: ['mastodon.social', 'mastodon.online'],
  tags: ['romania', 'bucuresti', 'limbaromana'],
  newestCount: 30,
  popularCount: 15,
  perPlatformMin: 3,       // every platform that has Romanian content is represented in each list
  perAuthor: 2, perHostNewest: 8, perHostPopular: 5,
  popularDays: [2, 7, 30],
  maxInstances: 120,
  maxPeers: 200000,
  maxFails: 3,             // a known host is forgotten only after this many consecutive failed runs
  budgetMs: 14 * 60e3,     // whole collection must finish within this time
};

// NodeInfo software name → how we read content from it
const FAMILY = {
  mastodon: 'mastodon', hometown: 'mastodon', glitch: 'mastodon', 'glitch-soc': 'mastodon', pleroma: 'mastodon', akkoma: 'mastodon',
  gotosocial: 'mastodon', friendica: 'mastodon', pixelfed: 'mastodon', 'hollo': 'mastodon', 'sharkey': 'misskey',
  misskey: 'misskey', firefish: 'misskey', calckey: 'misskey', iceshrimp: 'misskey', cherrypick: 'misskey',
  lemmy: 'lemmy', piefed: 'lemmy', mbin: 'mbin', kbin: 'mbin', peertube: 'peertube',
};
const LABEL = {
  mastodon: 'Mastodon', pleroma: 'Pleroma', akkoma: 'Akkoma', gotosocial: 'GoToSocial', friendica: 'Friendica', pixelfed: 'Pixelfed',
  misskey: 'Misskey', firefish: 'Firefish', calckey: 'Calckey', iceshrimp: 'Iceshrimp', sharkey: 'Sharkey', lemmy: 'Lemmy', mbin: 'Mbin',
  kbin: 'kbin', peertube: 'PeerTube', funkwhale: 'Funkwhale', bookwyrm: 'BookWyrm', writefreely: 'WriteFreely', hubzilla: 'Hubzilla',
  wordpress: 'WordPress', ghost: 'Ghost', castopod: 'Castopod', bonfire: 'Bonfire', gnusocial: 'GNU social', diaspora: 'diaspora*',
  matrix: 'Matrix', lemmyverse: 'Lemmy', loops: 'Loops', mobilizon: 'Mobilizon', owncast: 'Owncast', nextcloud: 'Nextcloud',
};
const pretty = (n) => LABEL[n] || (n ? n[0].toUpperCase() + n.slice(1) : 'Fediverse');

const arr = (x, max = 500) => (Array.isArray(x) ? x.slice(0, max) : []);
const str = (x, max = 120) => cleanText(typeof x === 'string' || typeof x === 'number' ? x : '', max);
const swName = (x) => String(typeof x === 'string' ? x : '').toLowerCase().replace(/[^a-z0-9._* -]/g, '').slice(0, 40);

async function nodeInfo(host) {
  const tryHrefs = [];
  try {
    const wk = await getJSON(`https://${host}/.well-known/nodeinfo`, 8000);
    const links = arr(wk.links, 20).map((l) => (typeof l?.href === 'string' ? l.href : '')).filter(Boolean);
    const good = links.filter((h) => { const x = hostOf(h); return x === host || x.endsWith('.' + host) || host.endsWith('.' + x); });   // same site only
    tryHrefs.push(...good.sort((a, b) => (/2\.[01]$/.test(b) ? 1 : 0) - (/2\.[01]$/.test(a) ? 1 : 0)));
  } catch {}
  for (const p of ['/nodeinfo/2.1', '/nodeinfo/2.0', '/nodeinfo/2.0.json']) tryHrefs.push(`https://${host}${p}`);
  let lastErr = new Error('nodeinfo');
  for (const href of new Set(tryHrefs)) {
    try {
      const j = await getJSON(href, 8000);
      const name = swName(j?.software?.name);
      if (!name) throw new Error('nodeinfo: no software');
      return {
        name, version: cleanText(j.software?.version, 30),
        users: [j.usage?.users?.activeMonth, j.usage?.users?.activeHalfyear, j.usage?.users?.total].map((v) => (Number.isFinite(+v) && v !== null ? num(v, 1e9) : null)).find((v) => v !== null) ?? null,
        open: typeof j.openRegistrations === 'boolean' ? j.openRegistrations : undefined,
      };
    } catch (e) { lastErr = e; }
  }
  // last resort: a Mastodon-compatible API without NodeInfo
  try {
    const j = await getJSON(`https://${host}/api/v1/instance`, 8000);
    if (j && typeof j === 'object' && (j.uri || j.domain) && j.version) return { name: 'mastodon', version: cleanText(j.version, 30), users: null, open: undefined };
  } catch {}
  throw lastErr;
}

async function checkInstance(host) {
  const ni = await nodeInfo(host);
  const family = FAMILY[ni.name] || 'other';
  let title = host, signup = ni.open === true ? 'open' : ni.open === false ? 'closed' : '';
  try {
    if (family === 'mastodon') {
      const j = await getJSON(`https://${host}/api/v2/instance`, 8000).catch(() => getJSON(`https://${host}/api/v1/instance`, 8000));
      title = str(j.title, 80) || host;
      const r = j.registrations;
      if (r && typeof r === 'object') signup = r.enabled ? (r.approval_required ? 'approval' : 'open') : 'closed';
      else if (typeof r === 'boolean') signup = r ? (j.approval_required ? 'approval' : 'open') : 'closed';
    } else if (family === 'lemmy') {
      const j = await lemmyApi(host, '/site', 8000);
      title = str(j.site_view?.site?.name, 80) || host;
      const m = j.site_view?.local_site?.registration_mode;
      signup = m === 'Open' ? 'open' : m === 'RequireApplication' ? 'approval' : 'closed';
    } else if (family === 'peertube') {
      const j = await getJSON(`https://${host}/api/v1/config`, 8000);
      title = str(j.instance?.name, 80) || host;
      signup = j.signup?.allowed ? (j.signup?.requiresApproval ? 'approval' : 'open') : 'closed';
    } else if (family === 'misskey') {
      const j = await postJSON(`https://${host}/api/meta`, { detail: false }, 8000);
      title = str(j.name, 80) || host;
    }
  } catch {}
  return { host, name: title, software: pretty(ni.name), family, version: ni.version, users: ni.users, signup, up: true, url: `https://${host}/` };
}

// Lemmy 0.19 serves /api/v3; newer releases /api/v4 — try both
async function lemmyApi(host, path, timeout = 10000) {
  try { return await getJSON(`https://${host}/api/v3${path}`, timeout); }
  catch (e) { try { return await getJSON(`https://${host}/api/v4${path}`, timeout); } catch { throw e; } }
}

function mkPost(platform, o, via) {
  const url = safeUrl(o.url); if (!url) return null;
  const createdAt = isoDate(o.createdAt); if (!createdAt) return null;
  const img = o.image ? safeUrl(o.image, true) : '';
  return {
    id: cleanText(o.id || url, 300) || url, platform, url, createdAt, title: cleanText(o.title, 200),
    text: cleanText(o.text, 500),
    author: { name: cleanText(o.name, 80), acct: cleanText(String(o.acct ?? '').replace(/\s+/g, ''), 120), avatar: safeUrl(o.avatar, true), url: safeUrl(o.authorUrl) },
    favs: num(o.favs), boosts: num(o.boosts), replies: num(o.replies),
    declared: o.declared === undefined ? null : o.declared, host: hostOf(url), via: via || hostOf(url),
    image: img ? { url: img, alt: cleanText(o.alt, 200) } : null,
  };
}

const isRoTag = (l) => typeof l === 'string' && /^ro([-_]|$)/i.test(l);

function fromMastodon(s, via, platform) {
  if (!s || typeof s !== 'object' || s.reblog || s.in_reply_to_id || s.sensitive || s.spoiler_text) return null;
  if (s.visibility && s.visibility !== 'public') return null;
  if (s.account?.bot || optedOut(s.account)) return null;
  const text = htmlToText(s.content);
  if (cleanText(text, 600).length < 12) return null;
  const declared = s.language ? isRoTag(s.language) : null;
  const a = s.account || {};
  const accts = String(a.acct ?? '');
  const acct = accts.includes('@') ? accts : `${accts}@${via}`;
  const img = arr(s.media_attachments, 10).find((m) => m?.type === 'image' && safeUrl(m.preview_url, true));
  return mkPost(platform, {
    id: s.uri, url: s.url || s.uri, createdAt: s.created_at, text, name: a.display_name || a.username, acct,
    avatar: a.avatar_static || a.avatar, authorUrl: a.url, favs: s.favourites_count, boosts: s.reblogs_count, replies: s.replies_count,
    image: img?.preview_url, alt: img?.description, declared,
  }, via);
}

function fromMisskey(n, via) {
  if (!n || typeof n !== 'object' || n.renoteId || n.replyId || n.cw || n.visibility !== 'public' || n.user?.isBot) return null;
  const text = cleanText(n.text, 600);
  if (text.length < 12) return null;
  const u = n.user || {};
  const uh = cleanHost(u.host);
  const acct = `${str(u.username, 60)}@${uh || via}`;
  const f = arr(n.files, 10).find((x) => String(x?.type || '').startsWith('image/') && !x.isSensitive);
  const rx = Object.values(n.reactions && typeof n.reactions === 'object' ? n.reactions : {}).slice(0, 200).reduce((a, b) => a + num(b), 0);
  return mkPost('Misskey', {
    id: `misskey:${via}:${str(n.id, 40)}`, url: n.url || n.uri || `https://${via}/notes/${encodeURIComponent(str(n.id, 40))}`, createdAt: n.createdAt, text,
    name: u.name || u.username, acct, avatar: u.avatarUrl, favs: rx, boosts: n.renoteCount, replies: n.repliesCount,
    image: f?.thumbnailUrl || f?.url, alt: f?.comment,
  }, via);
}

function fromLemmy(pv, via, langId) {
  const p = pv?.post; if (!p || typeof p !== 'object' || p.removed || p.deleted || p.nsfw || pv.community?.nsfw) return null;
  if (langId != null && p.language_id !== langId) return null;
  const c = pv.creator || {}, comm = pv.community || {}, cnt = pv.counts || {};
  const post = mkPost('Lemmy', {
    id: p.ap_id, url: p.ap_id, createdAt: p.published, title: p.name, text: mdToText(p.body),
    name: c.display_name || c.name, acct: `${str(c.name, 60)}@${cleanHost(hostOf(c.actor_id)) || via}`,
    avatar: c.avatar, authorUrl: c.actor_id, favs: cnt.upvotes ?? p.upvotes ?? p.score, replies: cnt.comments ?? p.comments,
    image: p.thumbnail_url, declared: langId != null ? true : null,
  }, via);
  if (post) post.community = cleanText(comm.title || comm.name, 80);
  return post;
}

function fromMbin(e, via) {
  if (!e || typeof e !== 'object' || e.isAdult || !isRoTag(e.lang)) return null;
  const u = e.user || {};
  return mkPost('Mbin', {
    id: e.apId || e.url, url: e.apId || `https://${via}/m/${encodeURIComponent(str(e.magazine?.name, 60))}/t/${encodeURIComponent(str(e.entryId, 20))}`, createdAt: e.createdAt,
    title: e.title, text: mdToText(e.body), name: u.name, acct: `${str(u.username || u.name, 60)}@${via}`,
    avatar: u.avatar?.storageUrl, favs: e.favourites, boosts: e.uv, replies: e.numComments, image: e.image?.storageUrl, declared: true,
  }, via);
}

const under = (base, p) => (typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') ? base + p : '');
function fromPeerTube(v, via) {
  if (!v || typeof v !== 'object' || v.nsfw || v.language?.id !== CONFIG.lang) return null;
  const base = `https://${via}`, tags = arr(v.tags, 10).filter((x) => typeof x === 'string');
  const sid = str(v.shortUUID, 40); if (!/^[A-Za-z0-9]+$/.test(sid)) return null;
  const ch = v.channel || {};
  return mkPost('PeerTube', {
    id: `${base}/w/${sid}`, url: `${base}/w/${sid}`, createdAt: v.publishedAt, title: v.name,
    text: `${htmlToText(v.description || '')} ${tags.map((x) => '#' + x.replace(/\s+/g, '')).join(' ')}`.trim(), name: ch.displayName || v.account?.displayName,
    acct: `${str(ch.name || v.account?.name, 60)}@${cleanHost(ch.host) || via}`, avatar: under(base, ch.avatars?.[0]?.path),
    favs: v.likes, replies: v.comments, boosts: Math.round(num(v.views, 1e8) / 50), image: under(base, v.thumbnailPath), declared: true,
  }, via);
}

const score = (p) => p.favs + 2 * p.boosts + p.replies;

async function jobsFor(inst) {
  const h = inst.host, out = [];
  const cap = (list, fn) => arr(list, 200).map(fn);
  if (inst.family === 'mastodon') {
    for (const p of ['/api/v1/timelines/public?local=true&limit=40', '/api/v1/timelines/public?remote=true&limit=40', '/api/v1/trends/statuses?limit=20'])
      out.push(async () => cap(await getJSON(`https://${h}${p}`, 10000), (s) => fromMastodon(s, h, inst.software)));
  } else if (inst.family === 'misskey') {
    out.push(async () => cap(await postJSON(`https://${h}/api/notes/local-timeline`, { limit: 40, withFiles: false }, 10000), (n) => fromMisskey(n, h)));
  } else if (inst.family === 'lemmy') {
    out.push(async () => {
      const site = await lemmyApi(h, '/site');
      const langId = arr(site.all_languages, 300).find((l) => l?.code === CONFIG.lang)?.id ?? null;
      const rs = [];
      for (const s of ['New', 'TopDay', 'TopWeek', 'TopMonth']) {
        try { rs.push(...cap((await lemmyApi(h, `/post/list?type_=Local&sort=${s}&limit=40`)).posts, (pv) => fromLemmy(pv, h, langId))); } catch (e) { if (!rs.length) throw e; }
      }
      return rs;
    });
  } else if (inst.family === 'mbin') {
    out.push(async () => cap((await getJSON(`https://${h}/api/entries?sort=newest&perPage=40&lang=ro`, 10000)).items, (e) => fromMbin(e, h)));
  } else if (inst.family === 'peertube') {
    out.push(async () => cap((await getJSON(`https://${h}/api/v1/videos?languageOneOf=ro&nsfw=false&sort=-publishedAt&count=25&isLocal=true`, 10000)).data, (v) => fromPeerTube(v, h)));
    out.push(async () => cap((await getJSON(`https://${h}/api/v1/videos?languageOneOf=ro&nsfw=false&sort=-trending&count=15&isLocal=true`, 10000)).data, (v) => fromPeerTube(v, h)));
  }
  return out;
}

// per-platform normalised popularity: raw engagement is not comparable across platforms (Lemmy votes vs. Mastodon favourites)
function normalisePopularity(items) {
  const g = new Map();
  for (const p of items) { const l = g.get(p.platform) || []; l.push(p); g.set(p.platform, l); }
  for (const l of g.values()) {
    l.sort((a, b) => score(b) - score(a));
    l.forEach((p, i) => { p.ns = 0.5 * ((l.length - i) / l.length) + 0.5 * Math.min(1, Math.log10(1 + score(p)) / 3); });
  }
}

// pick `n` posts by `cmp`: every platform present gets >= `min` posts, and no author/host can flood the list
function pickDiverse(items, n, cmp, min, perAuthor, perHost) {
  const ca = new Map(), ch = new Map();
  const sorted = [...items].sort(cmp).filter((p) => {
    const ka = (p.author.acct || p.author.url || p.id).toLowerCase(), kh = p.host;
    const a = (ca.get(ka) || 0) + 1, h = (ch.get(kh) || 0) + 1;
    if (a > perAuthor || h > perHost) return false;
    ca.set(ka, a); ch.set(kh, h); return true;
  });
  const chosen = new Set(), byP = new Map();
  for (const p of sorted) { const l = byP.get(p.platform) || []; l.push(p); byP.set(p.platform, l); }
  const q = Math.min(min, Math.max(1, Math.floor(n / Math.max(byP.size, 1))));
  for (const l of byP.values()) l.slice(0, q).forEach((p) => chosen.add(p));
  for (const p of sorted) { if (chosen.size >= n) break; chosen.add(p); }
  return [...chosen].sort(cmp).slice(0, n);
}

// hosts mentioned in any JSON: keep only the .ro ones
function extractRoHosts(j, out = new Set(), depth = 0, seen = { n: 0 }) {
  if (depth > 6 || seen.n++ > 400000) return out;
  if (typeof j === 'string') { const h = cleanHost(j.replace(/^https?:\/\//i, '').split(/[\/?#]/)[0]); if (h.endsWith('.ro')) out.add(h); }
  else if (Array.isArray(j)) for (const x of j) extractRoHosts(x, out, depth + 1, seen);
  else if (j && typeof j === 'object') for (const k of ['domain', 'host', 'url', 'name', 'instance', 'domains', 'instances', 'data', 'items', 'servers', 'federated_instances', 'linked']) if (k in j) extractRoHosts(j[k], out, depth + 1, seen);
  return out;
}

export async function collect(opts = {}) {
  const errors = [], now = Date.now(), nowIso = new Date(now).toISOString();
  const live = typeof window !== 'undefined';          // browser fallback: smaller budget
  NET.deadline = now + (opts.budgetMs ?? (live ? 45e3 : CONFIG.budgetMs));
  const maxInstances = live ? 30 : CONFIG.maxInstances;
  const err = (m) => { if (errors.length < 60) errors.push(String(m).slice(0, 200)); };
  try {
  // previous state: instances shown + hosts to keep re-checking
  const prev = opts.prev || null;
  const known = new Map();       // host -> { lastSeen, fails, software }
  for (const [h, v] of Object.entries(prev?.knownHosts || {})) { const x = cleanHost(h); if (x && v && num(v.fails, 99) < CONFIG.maxFails) known.set(x, { lastSeen: typeof v.lastSeen === 'string' ? v.lastSeen : '', fails: num(v.fails, 99), software: str(v.software, 30) }); }
  const prevInst = new Map();
  for (const i of arr(prev?.instances, 500)) { const x = cleanHost(i?.host); if (x) { prevInst.set(x, i); if (!known.has(x)) known.set(x, { lastSeen: prev.generatedAt || '', fails: 0, software: str(i.software, 30) }); } }
  for (const h of opts.prevHosts || []) { const x = cleanHost(h); if (x && !known.has(x)) known.set(x, { lastSeen: '', fails: 0, software: '' }); }

  // 1) discover candidate hosts: seeds, known hosts, joinmastodon, .ro hosts in peer lists, directories
  const cand = new Set(), viaDir = new Set();
  const add = (h, dir) => { const x = cleanHost(h); if (x && !cand.has(x)) { cand.add(x); if (dir) viaDir.add(x); } };
  CONFIG.seeds.forEach((h) => add(h));
  for (const h of known.keys()) add(h);
  CONFIG.bootstrap.forEach((h) => add(h));
  const roOnly = (h) => cleanHost(h).endsWith('.ro');
  const sources = [
    ['joinmastodon', async () => {
      let ok = false;
      for (const p of ['/servers?language=ro', '/v1/servers?language=ro', '/servers?language=ro&category=general', '/servers?country=RO']) {
        try { const j = await getJSON(CONFIG.joinMastodon + p, 15000); arr(j, 1000).forEach((s) => add(s?.domain)); ok = true; } catch (e) { err('joinmastodon' + p + ': ' + e.message); }
      }
      if (!ok) throw new Error('joinmastodon: all paths failed');
    }],
    ...CONFIG.peerSources.map((h) => [`peers ${h}`, async () => { arr(await getJSON(`https://${h}/api/v1/instance/peers`, 30000, { maxBytes: 40e6, retries: 1 }), CONFIG.maxPeers).filter((x) => typeof x === 'string' && roOnly(x)).forEach((x) => add(x)); }]),
    ...CONFIG.lemmyPeerSources.map((h) => [`lemmy peers ${h}`, async () => { const j = await lemmyApi(h, '/federated_instances', 20000); arr(j.federated_instances?.linked, 100000).forEach((i) => { if (roOnly(i?.domain)) add(i.domain); }); }]),
    ...CONFIG.misskeySources.map((h) => [`misskey ${h}`, async () => { for (const x of extractRoHosts(await postJSON(`https://${h}/api/federation/instances`, { host: '.ro', limit: 100 }, 20000, { maxBytes: 10e6 }))) add(x); }]),
    ...CONFIG.extraLists.map((u) => [`list ${hostOf(u)}`, async () => { for (const x of extractRoHosts(await getJSON(u, 30000, { maxBytes: 60e6, retries: 1 }))) add(x); }]),
    ['peertube directory', async () => { arr((await getJSON(CONFIG.peerTubeDirectory, 20000)).data, 1000).forEach((i) => add(i?.host, true)); }],
  ];
  const nOk = { n: 0 };
  await pool(sources, 6, async ([name, fn]) => { try { await fn(); nOk.n++; } catch (e) { err('discovery ' + name + ': ' + e.message); } });

  const check = async (host) => { try { return { ok: true, i: await checkInstance(host) }; } catch (e) { return { ok: false, host, e: e.message }; } };
  const list = [...cand].slice(0, maxInstances);
  const checked = (await pool(list, 10, check)).filter(Boolean);
  const instances = [], newKnown = new Map(known);
  let failedChecks = 0;
  for (const r of checked) {
    if (r.ok) { instances.push(r.i); newKnown.set(r.i.host, { lastSeen: nowIso, fails: 0, software: r.i.software }); }
    else {
      failedChecks++;
      const k = known.get(r.host);
      if (k) {   // known host that failed this run: keep it (shown as before) until it has failed maxFails runs in a row
        const fails = k.fails + 1;
        if (fails >= CONFIG.maxFails) newKnown.delete(r.host); else { newKnown.set(r.host, { ...k, fails }); if (prevInst.has(r.host)) instances.push({ ...prevInst.get(r.host), stale: true, fails }); }
      }
      if (failedChecks <= 12) err(`check ${r.host}: ${r.e}`);
    }
  }
  instances.sort((a, b) => num(b.users, 1e9) - num(a.users, 1e9));

  // 2) posts from every platform we can read
  const raw = [];
  const gather = async (insts, extraJobs = []) => {
    const jobs = [];
    for (const i of insts) if (!i.stale) jobs.push(...await jobsFor(i));
    jobs.push(...extraJobs);
    for (const r of await pool(jobs, 10, (j) => j())) if (r) raw.push(...r.filter(Boolean));
  };
  await gather(instances, CONFIG.tagHosts.flatMap((h) => CONFIG.tags.map((t) => async () => arr(await getJSON(`https://${h}/api/v1/timelines/tag/${encodeURIComponent(t)}?limit=40`, 10000), 200).map((s) => fromMastodon(s, h, 'Mastodon')))));

  // 2b) discovery from content: .ro hosts that authored Romanian posts but were not known yet
  const have = new Set(instances.map((i) => i.host));
  const extra = [...new Set(raw.filter((p) => p.host.endsWith('.ro') && !have.has(p.host) && detectLang(`${p.title}. ${p.text}`).ro).map((p) => p.host))].slice(0, 20);
  if (extra.length) {
    const more = (await pool(extra, 8, check)).filter((r) => r?.ok).map((r) => r.i);
    for (const i of more) { instances.push(i); newKnown.set(i.host, { lastSeen: nowIso, fails: 0, software: i.software }); }
    await gather(more);
  }

  // language verification: declared language tags (and .ro domains) are unreliable, so every post is also judged by its own text
  const seen = new Set();
  const all = raw.filter((p) => !seen.has(p.id) && seen.add(p.id));
  for (const p of all) p.r = detectLang(`${p.title || ''}. ${p.text || ''}`);
  // a host earns trust only through content it serves itself (a hostile server cannot vouch for someone else's domain)
  const own = (p) => p.host === p.via;
  const { trusted } = trustedHosts(all, (p) => (own(p) ? p.host : ''), (p) => p.r.ro);
  const keep = (p) => p.declared !== false && acceptRo(p.r, p.declared === true, own(p) && (trusted.has(p.host) || p.host.endsWith('.ro')));
  const ok = all.filter(keep).filter((p) => isClean({ title: p.title, text: p.text, url: p.url, author: `${p.author?.name || ''} ${p.author?.acct || ''}` }));
  const rejected = all.length - ok.length;
  const verified = new Map();
  for (const p of ok) if (own(p)) verified.set(p.host, (verified.get(p.host) || 0) + 1);
  const dupKey = (p) => (p.title + p.text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 80);
  const seenT = new Set();
  const uniq = ok.filter((p) => { const k = dupKey(p); if (!k || seenT.has(k)) return false; seenT.add(k); return true; });

  // global servers we only read tag timelines/peer lists from are not Romanian instances, whatever they host
  const GLOBAL = new Set([...CONFIG.tagHosts, ...CONFIG.peerSources]);
  const shown = instances.filter((i) => !/relay/i.test(i.software) && !/^relay/.test(i.host) && (i.host.endsWith('.ro') || !GLOBAL.has(i.host) || CONFIG.seeds.includes(i.host)) && (
    i.stale || CONFIG.seeds.includes(i.host) || (verified.get(i.host) || 0) >= (viaDir.has(i.host) && !i.host.endsWith('.ro') ? 3 : 1)
    || (i.host.endsWith('.ro') && !viaDir.has(i.host) && num(i.users, 1e9) > 0)));
  for (const i of shown) { if (!i.stale) i.roPosts = verified.get(i.host) || 0; }

  const byNew = (a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? -1 : 1);
  const newest = pickDiverse(uniq, CONFIG.newestCount, byNew, CONFIG.perPlatformMin, CONFIG.perAuthor, CONFIG.perHostNewest);
  normalisePopularity(uniq);
  const byPop = (a, b) => b.ns - a.ns || byNew(a, b);
  let popular = [], popularDays = CONFIG.popularDays[0];
  for (const d of CONFIG.popularDays) {
    popularDays = d;
    popular = pickDiverse(uniq.filter((p) => now - Date.parse(p.createdAt) <= d * 864e5 && score(p) > 0), CONFIG.popularCount, byPop, CONFIG.perPlatformMin, CONFIG.perAuthor, CONFIG.perHostPopular);
    if (popular.length >= 8) break;
  }
  const tc = new Map();
  for (const p of uniq) for (const m of new Set((p.text + ' ' + p.title).toLowerCase().match(/#[\p{L}\p{N}_]{3,40}/gu) || [])) tc.set(m.slice(1), (tc.get(m.slice(1)) || 0) + 1);
  const tags = [...tc.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 24);
  const videos = uniq.filter((p) => p.platform === 'PeerTube').sort(byNew).slice(0, 12);
  const postCounts = Object.create(null);
  for (const p of uniq) postCounts[p.platform] = (postCounts[p.platform] || 0) + 1;
  const strip = (p) => { delete p.r; delete p.declared; delete p.ns; delete p.via; return p; };
  [...newest, ...popular, ...videos].forEach(strip);
  const platforms = Object.create(null);
  for (const i of shown) platforms[i.software] = (platforms[i.software] || 0) + 1;

  // forget hosts that are not on the list any more only through the fail counter; cap the registry
  const knownHosts = Object.fromEntries([...newKnown.entries()].sort((a, b) => (b[1].lastSeen < a[1].lastSeen ? -1 : 1)).slice(0, 400));
  const discovery = { candidates: list.length, checked: checked.length, up: instances.length - instances.filter((i) => i.stale).length, failed: failedChecks, sourcesOk: nOk.n, sources: sources.length, posts: all.length };
  return { schema: 3, generatedAt: nowIso, lang: CONFIG.lang, popularDays, platforms: { ...platforms }, postCounts: { ...postCounts }, tags, videos, instances: shown, knownHosts, discovery, rejected, newest, popular, errors };
  } finally { NET.deadline = 0; }
}
