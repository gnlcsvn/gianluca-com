// Die Suche fuer feed/apps/autogram/core.js. Laeuft als Worker, abseits der Seite.
// WASM ist core.wasm, uebersetzt aus core.c (Fixpunktsuche, siehe dort); hier als Text eingebettet.
const WASM = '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gLzAkQAhHwNAAkAgIUECdEGAwuiRAGooAgAgI0cNAEFgIQIDQCAfIAJqIhtBIGotAAAgBCACaiIZQSBqLQAAakH/AXEgBEEgaiACaiIdQSBqLQAARw0BIBtBIWotAAAgGUEhai0AAGpB/wFxIB1BIWotAABHDQEgAkECaiICDQALAkAgEEUNAEEAIRkCQCAAQQFIDQAgBEEgaiECIAAhGwNAIBkgAi0AAGogAkEBai0AAGogAkECai0AAGogAkEDai0AAGogAkEEai0AAGogAkEFai0AAGogAkEGai0AAGogAkEHai0AAGogAkEIai0AAGogAkEJai0AAGogAkEKai0AAGogAkELai0AAGogAkEMai0AAGogAkENai0AAGogAkEOai0AAGogAkEPai0AAGogAkEQai0AAGogAkERai0AAGogAkESai0AAGogAkETai0AAGogAkEUai0AAGogAkEVai0AAGogAkEWai0AAGogAkEXai0AAGogAkEYai0AAGogAkEZai0AAGogAkEaai0AAGogAkEbai0AAGogAkEcai0AAGogAkEdai0AAGogAkEeai0AAGogAkEfai0AAGohGSACQSBqIQIgG0F/aiIbDQALCyAZIBBHDQELQQAgITYCiMDgkQBBAEEAKwOAwOCRACAXQQFqt6A5A4DA4JEAAkAgAEEBSA0AQYC84JEAIARBIGogAEEFdPwKAAALQQAgBP0ABDD9CwSQwuyRAEEAIAT9AAQg/QsEgMLskQBBAEEAKQOAiICAACJfQg2GIF+FIl9CB4ggX4UiX0IRhiBfhSJfNwOAiICAACBfp0EQdkEPcUGAwuyRAGoiAiACLQAAQQFqOgAAIAMkgICAgABBAQ8LIB9BIGohHyAhQQFqIiEgE0cNAAsgBC0ADSEhIAQtAAwhHyAELQALIR0gBC0ACiEbIAQtAAkhGSAELQAIIQIgBP0ABAAhQQtBAEEAKQOAiICAACJfQg2GIF+FIl9CB4ggX4UiX0IRhiBfhSJfNwOAiICAACAEIF9CEIhC/////w+DIBR+QiCIp0EFdCIjQYC8wJEAav0ABAAgBEEPciAWIEEgAv0XCCAZ/RcJIBv9FwogHf0XCyAf/RcMICH9Fw39VAAADv1UAAAP/W79CwQgIAQgI0GQvMCRAGr9AAQAIAT9AAQQ/W79CwQwIBdBAWoiFyABRw0ACwtBACAE/QAEIP0LBIDC7JEAQQAgBP0ABDD9CwSQwuyRAEEAQQArA4DA4JEAIAG3oDkDgMDgkQAgAySAgICAAEEACwsPAQBBgAgLCER6v8uNQDkBAL8BBG5hbWUACgljb3JlLndhc20BjQERAARzZWVkAQdwX3dvcmRzAgRwX3d0AwlwX21lbnRpb24EBnBfYmFzZQUFcF9zb2wGCGdldF93YXlzBwVzb2x2ZQgEcF9ydwkEcF9yYgoEcF9ydgsEcF9yYQwJZ2V0X2V2YWxzDQtnZXRfdmFyaWFudA4Jc2V0X3RvdGFsDwlyaW5nX2luaXQQBHJpbmcHEgEAD19fc3RhY2tfcG9pbnRlcgkIAQAFLmRhdGEAOAlwcm9kdWNlcnMBDHByb2Nlc3NlZC1ieQEMVWJ1bnR1IGNsYW5nETE4LjEuMyAoMXVidW50dTEpAEIPdGFyZ2V0X2ZlYXR1cmVzBCsLYnVsay1tZW1vcnkrD211dGFibGUtZ2xvYmFscysIc2lnbi1leHQrB3NpbWQxMjg=';
// Number words, sentence patterns and the glue to core.wasm.
// Runs in a Web Worker on the page and in Node for the tests.
const NUM = (() => {
  const s = t => t.split(' ');
  const enU = s('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'), enT = s('_ _ twenty thirty forty fifty sixty seventy eighty ninety');
  const deU = s('null ein zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn siebzehn achtzehn neunzehn'), deT = s('_ _ zwanzig dreissig vierzig fünfzig sechzig siebzig achtzig neunzig');
  const frU = s('zéro un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize dix-sept dix-huit dix-neuf'), frT = s('_ _ vingt trente quarante cinquante soixante septante huitante nonante');
  const itU = s('zero uno due tre quattro cinque sei sette otto nove dieci undici dodici tredici quattordici quindici sedici diciassette diciotto diciannove'), itT = s('_ _ venti trenta quaranta cinquanta sessanta settanta ottanta novanta');
  const rmU = s('nulla in dus trais quatter tschintg sis set otg nov diesch indesch dudesch tredesch quattordesch quindesch sedesch deschset deschdotg deschnov'), rmT = s('_ _ ventg trenta quaranta tschuncanta sessanta settanta otganta novanta');
  const esU = s('cero una dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuna veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve'), esT = s('_ _ _ treinta cuarenta cincuenta sesenta setenta ochenta noventa');
  const ptU = s('zero um dois três quatro cinco seis sete oito nove dez onze doze treze catorze quinze dezasseis dezassete dezoito dezanove'), ptT = s('_ _ vinte trinta quarenta cinquenta sessenta setenta oitenta noventa');
  const caU = s('zero una dues tres quatre cinc sis set vuit nou deu onze dotze tretze catorze quinze setze disset divuit dinou'), caT = s('_ _ vint trenta quaranta cinquanta seixanta setanta vuitanta noranta');
  const nlU = s('nul een twee drie vier vijf zes zeven acht negen tien elf twaalf dertien veertien vijftien zestien zeventien achttien negentien'), nlT = s('_ _ twintig dertig veertig vijftig zestig zeventig tachtig negentig');
  const daU = s('nul et to tre fire fem seks syv otte ni ti elleve tolv tretten fjorten femten seksten sytten atten nitten'), daT = s('_ _ tyve tredive fyrre halvtreds tres halvfjerds firs halvfems');
  const laU = s('nulla unum duo tria quattuor quinque sex septem octo novem decem undecim duodecim tredecim quattuordecim quindecim sedecim septendecim duodeviginti undeviginti'), laT = s('_ _ viginti triginta quadraginta quinquaginta sexaginta septuaginta octoginta nonaginta centum');
  const eoU = s('nul unu du tri kvar kvin ses sep ok naŭ');
  const N = {
    en(n) { if (n < 20) return enU[n]; if (n < 100) return enT[n / 10 | 0] + (n % 10 ? '-' + enU[n % 10] : ''); if (n < 1000) return enU[n / 100 | 0] + ' hundred' + (n % 100 ? ' and ' + N.en(n % 100) : ''); const r = n % 1000; return N.en(n / 1000 | 0) + ' thousand' + (r ? (r < 100 ? ' and ' : ', ') + N.en(r) : ''); },
    de(n) { if (n < 20) return deU[n]; if (n < 100) return (n % 10 ? deU[n % 10] + 'und' : '') + deT[n / 10 | 0]; if (n < 1000) return (n >= 200 ? deU[n / 100 | 0] : '') + 'hundert' + (n % 100 ? N.de(n % 100) : ''); return (n >= 2000 ? N.de(n / 1000 | 0) : '') + 'tausend' + (n % 1000 ? N.de(n % 1000) : ''); },
    fr(n) { if (n < 20) return frU[n]; if (n < 100) { const r = n % 10; return frT[n / 10 | 0] + (r === 0 ? '' : r === 1 ? ' et un' : '-' + frU[r]); } if (n < 1000) { const h = n / 100 | 0, r = n % 100; return (h === 1 ? '' : frU[h] + ' ') + 'cent' + (h > 1 && !r ? 's' : '') + (r ? ' ' + N.fr(r) : ''); } const k = n / 1000 | 0, r = n % 1000; return (k === 1 ? '' : N.fr(k).replace(/cents$/, 'cent') + ' ') + 'mille' + (r ? ' ' + N.fr(r) : ''); },
    it(n, top = true) { if (top && n === 1) return 'una'; if (n < 20) return itU[n]; if (n < 100) { const r = n % 10; let b = itT[n / 10 | 0]; if (r === 1 || r === 8) b = b.slice(0, -1); return b + (r === 0 ? '' : r === 3 ? 'tré' : itU[r]); } const tail = r => { const t = r ? N.it(r, false) : ''; return t === 'tre' ? 'tré' : t; }; if (n < 1000) { const h = n / 100 | 0, t = tail(n % 100); return (h === 1 ? '' : itU[h]) + (t.startsWith('ott') ? 'cent' : 'cento') + t; } const k = n / 1000 | 0; return (k === 1 ? 'mille' : N.it(k, false).replace('tré', 'tre') + 'mila') + tail(n % 1000); },
    rm(n) { if (n < 20) return rmU[n]; if (n < 100) { const r = n % 10, b = rmT[n / 10 | 0]; if (!r) return b; if (n < 30) return 'ventg' + (r === 1 || r === 8 ? '' : 'a') + rmU[r]; return (r === 1 || r === 8 ? b.slice(0, -1) : b) + rmU[r]; } const r = n % 100, h = n < 200 ? 'tschient' : 'duatschient'; if (!r) return h; const t = N.rm(r); return h + ('aeiou'.includes(t[0]) ? 'ed' : r <= 30 ? 'e' : '') + t; },
    es(n) { if (n < 30) return esU[n]; if (n < 100) return esT[n / 10 | 0] + (n % 10 ? ' y ' + esU[n % 10] : ''); if (n === 100) return 'cien'; if (n < 200) return 'ciento ' + N.es(n - 100); return 'doscientas' + (n > 200 ? ' ' + N.es(n - 200) : ''); },
    pt(n) { if (n < 20) return ptU[n]; if (n < 100) return ptT[n / 10 | 0] + (n % 10 ? ' e ' + ptU[n % 10] : ''); if (n === 100) return 'cem'; if (n < 200) return 'cento e ' + N.pt(n - 100); return 'duzentos' + (n > 200 ? ' e ' + N.pt(n - 200) : ''); },
    ca(n) { if (n < 20) return caU[n]; if (n < 100) return caT[n / 10 | 0] + (n % 10 ? (n < 30 ? '-i-' : '-') + caU[n % 10] : ''); if (n < 200) return 'cent' + (n > 100 ? ' ' + N.ca(n - 100) : ''); return 'dues-centes' + (n > 200 ? ' ' + N.ca(n - 200) : ''); },
    nl(n) { if (n < 20) return nlU[n]; if (n < 100) { const r = n % 10; return (r ? nlU[r] + (nlU[r].endsWith('e') ? 'ën' : 'en') : '') + nlT[n / 10 | 0]; } return (n < 200 ? '' : nlU[n / 100 | 0]) + 'honderd' + (n % 100 ? N.nl(n % 100) : ''); },
    da(n) { if (n < 20) return daU[n]; if (n < 100) return (n % 10 ? (n % 10 === 1 ? 'en' : daU[n % 10]) + 'og' : '') + daT[n / 10 | 0]; return (n < 200 ? 'et' : daU[n / 100 | 0]) + ' hundrede' + (n % 100 ? ' og ' + N.da(n % 100) : ''); },
    la(n) { if (n < 20) return laU[n]; if (n < 100) { const r = n % 10; if (r === 8) return 'duode' + laT[(n / 10 | 0) + 1]; if (r === 9 && n < 99) return 'unde' + laT[(n / 10 | 0) + 1]; return laT[n / 10 | 0] + (r ? ' ' + laU[r] : ''); } return (n < 200 ? 'centum' : 'ducenta') + (n % 100 ? ' ' + N.la(n % 100) : ''); },
    eo(n) { if (n < 10) return eoU[n]; if (n < 100) return (n < 20 ? '' : eoU[n / 10 | 0]) + 'dek' + (n % 10 ? ' ' + eoU[n % 10] : ''); return (n < 200 ? '' : eoU[n / 100 | 0]) + 'cent' + (n % 100 ? ' ' + N.eo(n % 100) : ''); }
  };
  return N;
})();
const AND = {en: 'and', de: 'und', fr: 'et', it: 'e', rm: 'e', es: 'y', pt: 'e', ca: 'i', nl: 'en', da: 'og', la: 'et', eo: 'kaj'};
// marks that follow a listed letter when there is more than one of it
const plural = (l, n) => n === 1 ? '' : l === 'en' || l === 'nl' ? '’s' : l === 'da' ? '’er' : '';
const item = (l, c, n) => NUM[l](n) + ' ' + c + plural(l, n);

const isL = c => /\p{L}/u.test(c);
function tally(t) { const m = new Map(); for (const c of t.toLowerCase().normalize('NFC')) if (isL(c)) m.set(c, (m.get(c) || 0) + 1); return m; }
const add = (m, t, k = 1) => { for (const c of t.toLowerCase().normalize('NFC')) if (isL(c)) m.set(c, (m.get(c) || 0) + k); return m; };
const plain = c => c.normalize('NFD')[0];
const order = (a, b) => { const x = plain(a), y = plain(b); return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0; };
function list(l, counts) { // counts: [[letter, n], ...] in order
  const it = counts.map(([c, n]) => item(l, c, n));
  return it.length < 2 ? it.join('') : it.slice(0, -1).join(', ') + ' ' + AND[l] + ' ' + it[it.length - 1];
}

let X, MEM;
async function boot(bytes) {
  const w = await WebAssembly.instantiate(bytes, {});
  X = w.instance.exports; MEM = X.memory.buffer; X.seed((Math.random() * 4e9) >>> 0);
}

/* ---------- one text that counts itself ---------- */
// Wordings of my own sentence. Yours are never touched.
const mix = (subj, verbs, pre, f) => [...verbs.map(v => subj + ' ' + v), ...pre.flatMap(p => verbs.map(v => f(p, v)))];
const LEAD = {
  en: [mix('This letter', ['has', 'holds', 'contains', 'counts', 'is made of', 'adds up to', 'comes to', 'consists of', 'carries', 'runs to', 'is built from', 'numbers', 'totals'],
    ['Right now', 'At the moment', 'Today', 'In fact', 'In truth', 'As it stands', 'By my count', 'For now', 'At this point', 'This morning', 'As of now', 'So far', 'All told', 'Strictly speaking'], (p, v) => p + ', this letter ' + v),
    ['', ' exactly', ' precisely', ' just', ' no fewer than'], ['letters', 'letters in all', 'letters altogether']],
  de: [mix('Dieser Brief', ['hat', 'zählt', 'enthält', 'umfasst', 'besitzt', 'trägt', 'braucht', 'besteht aus', 'verfügt über', 'kommt auf'],
    ['Derzeit', 'Heute', 'Im Moment', 'Jetzt', 'In Wahrheit', 'Nach meiner Zählung', 'Gerade', 'Zurzeit', 'Momentan', 'Tatsächlich', 'Bis jetzt', 'An diesem Morgen', 'Streng genommen', 'Vorerst'], (p, v) => { const [x, y] = v.split(' '); return p + ' ' + x + ' dieser Brief' + (y ? ' ' + y : ''); }),
    ['', ' genau', ' exakt', ' insgesamt', ' zusammen', ' alles in allem', ' ganz genau', ' im Ganzen'], ['']],
  fr: [mix('Cette lettre', ['a', 'compte', 'contient', 'comprend', 'se compose de', 'porte', 'comporte', 'renferme', 'possède'],
    ['Pour le moment', 'En ce moment', 'Maintenant', 'Ce matin', 'Au fond', 'Selon mon compte', 'En vérité', 'Pour l’instant', 'Aujourd’hui', 'À cette heure', 'Tout compte fait', 'À vrai dire'], (p, v) => p + ', cette lettre ' + v),
    ['', ' exactement', ' précisément', ' au total', ' en tout'], ['']],
  it: [mix('Questa lettera', ['ha', 'conta', 'contiene', 'comprende', 'porta', 'possiede', 'racchiude', 'è fatta di'],
    ['Per ora', 'Adesso', 'Oggi', 'Al momento', 'Di fatto', 'In verità', 'Secondo i miei conti', 'Stamattina', 'In questo momento', 'A dire il vero', 'Fin qui'], (p, v) => p + ' questa lettera ' + v),
    ['', ' esattamente', ' precisamente', ' in tutto'], ['lettere']]
};
const INK = {
  en: ['It takes', ' millimetres of ink and ', ' strokes of the pen.'], de: ['Er braucht', ' Millimeter Tinte und ', ' Striche.'],
  fr: ['Il faut', ' millimètres d’encre et ', ' traits de plume.'], it: ['Servono', ' millimetri d’inchiostro e ', ' tratti di penna.']
};
const numTab = {};
function table(l, nm) { // letters used by number words up to nm
  const k = l + nm; if (numTab[k]) return numTab[k];
  const dyn = new Set(), w = [''], p = [''];
  for (let n = 1; n <= nm; n++) { const t = NUM[l](n); w.push(t); p.push(plural(l, n)); for (const c of t + p[n]) if (isL(c)) dyn.add(c); }
  return numTab[k] = {w, p, dyn: [...dyn].sort(order)};
}
let job = 0;
const tick = () => new Promise(r => setTimeout(r));
// opts.ink: {ink:{char:mm}, strokes:{char:n}} -> the text also states its own ink and strokes
async function selfCount(l, pre, post, opts = {}, alive = () => true) {
  const t0 = performance.now(), own = tally(pre + post), size = [...own.values()].reduce((a, b) => a + b, 0);
  if (size > 9000) return {tooLong: true};
  const nm = Math.max(600, Math.min(11999, size * 1.15 + 900 | 0)), nmW = opts.ink ? 11999 : nm, T = table(l, nmW);
  const sum = LEAD[l][2][0] !== '', tots = sum ? ['n'] : []; if (opts.ink) tots.push('mm', 'st');
  const nl = T.dyn.length, nr = nl + tots.length, S = 36;
  if (nr > S) return {tooLong: true};
  const W = new Int16Array(MEM, X.p_words(), 12000 * S), WT = new Int16Array(MEM, X.p_wt(), 12000 * S), M = new Int16Array(MEM, X.p_mention(), S * S), B = new Int32Array(MEM, X.p_base(), S), Z = new Int32Array(MEM, X.p_sol(), S);
  const row = new Map(T.dyn.map((c, i) => [c, i]));
  const ruler = k => k === 'mm' ? opts.ink.ink : opts.ink.strokes;
  const meas = (t, k) => { let v = 0; if (k === 'n') { for (const c of t) if (isL(c)) v++; } else { const R = ruler(k); for (const c of t) v += R[c] || 0; } return v; };
  const sig = l + nmW + !!opts.ink;
  if (selfCount.sig !== sig) {
    W.fill(0); WT.fill(0);
    for (let n = 1; n <= nmW; n++) {
      const o = n * S; for (const c of T.w[n]) { const r = row.get(c); if (r !== undefined) { W[o + r]++; WT[o + r]++; } }
      for (const c of T.p[n]) { const r = row.get(c); if (r !== undefined) W[o + r]++; }
      tots.forEach((k, i) => { WT[o + nl + i] = meas(T.w[n], k); W[o + nl + i] = meas(T.w[n] + T.p[n], k); });
    }
    selfCount.sig = sig;
  }
  M.fill(0); T.dyn.forEach((c, i) => { M[i * S + i] = 1; tots.forEach((k, j) => { M[i * S + nl + j] = meas(c + ', ', k); }); });
  const [a, b, c] = LEAD[l], pool = []; for (const x of a) for (const y of b) for (const z of c) pool.push([x + y, z, y]);
  for (let i = pool.length; i > 1;) { const j = Math.random() * i-- | 0; [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const tier = p => (/^(This letter|Dieser Brief|Cette lettre|Questa lettera)/.test(p[0]) ? 0 : 2) + (p[2] ? 1 : 0); pool.sort((p, q) => tier(p) - tier(q)); // plain wordings first
  let ways = 0, tries = 0, bud = opts.budget || (opts.ink ? 44 : l === 'en' ? 36 : 37);
  for (let round = 0; ; round++) for (const [lead, unit] of pool) {
    const ik = opts.ink ? INK[l] : null;
    const fixed = pre + ' ' + lead + ' ' + (unit ? unit + ':' : '') + ' ' + AND[l] + ' ' + '. ' + (ik ? ik[0] + ' ' + ik[1] + ik[2] + ' ' : '') + post;
    const cnt = tally(fixed), konst = [];
    for (const [ch, n] of cnt) if (!row.has(ch)) konst.push([ch, n + 1]);
    let glue = '';
    for (const [ch, n] of konst) glue += (T.w[n] || NUM[l](n)) + ch + ', ' + plural(l, n);
    for (let i = 0; i < nl; i++) B[i] = cnt.get(T.dyn[i]) || 0;
    for (const ch of glue) { const r = row.get(ch); if (r !== undefined) B[r]++; }
    tots.forEach((k, i) => { B[nl + i] = meas(fixed, k) + meas(glue, k) - (k === 'n' ? 0 : 2 * meas(',', k)); });
    const ok = X.solve(nl, nr, nmW, bud); ways += X.get_ways(); tries++;
    if (ok) {
      const res = konst.slice(); for (let i = 0; i < nl; i++) if (Z[i] > 0) res.push([T.dyn[i], Z[i]]);
      res.sort((p, q) => order(p[0], q[0]));
      const out = {lead, unit, total: sum ? Z[nl] : 0, counts: res, ways, tries, ms: performance.now() - t0};
      if (opts.ink) { out.mm = Z[nr - 2]; out.st = Z[nr - 1]; }
      if (verifySelf(l, pre, post, out, opts)) return out;
    }
    if (tries % 3 === 0) { await tick(); if (!alive()) return null; if (opts.progress) opts.progress(ways, performance.now() - t0); }
    if (round && bud < 46) bud += .01;
    if (performance.now() - t0 > (opts.limit || 60000)) return {gaveUp: true, ways, ms: performance.now() - t0};
  }
}
function selfText(l, r) { const ik = INK[l]; return r.lead + ' ' + (r.unit ? NUM[l](r.total) + ' ' + r.unit + ': ' : '') + list(l, r.counts) + '.' + (r.mm ? ' ' + ik[0] + ' ' + NUM[l](r.mm) + ik[1] + NUM[l](r.st) + ik[2] : ''); }
// Count the finished text from scratch, without the solver.
function verifySelf(l, pre, post, r, opts = {}) {
  const t = pre + ' ' + selfText(l, r) + ' ' + post, m = tally(t); let sum = 0; for (const n of m.values()) sum += n;
  if ((r.unit && sum !== r.total) || m.size !== r.counts.length || !r.counts.every(([c, n]) => m.get(c) === n)) return false;
  if (r.mm) { let mm = 0, st = 0; for (const c of t) { mm += opts.ink.ink[c] || 0; st += opts.ink.strokes[c] || 0; } if (mm !== r.mm || st !== r.st) return false; }
  return true;
}

/* ---------- a ring of texts, each counting the next ---------- */
const SLOTS = [...'abcdefghijklmnopqrstuvwxyzüöéêëŭ'];
const slot = new Map(SLOTS.map((c, i) => [c, i]));
const RING = [ // each sentence speaks about the one after it
  {l: 'rm', name: 'Rumantsch', t: 'Da mai na sai jau nagut, ma la frasa tudestga cuntegna'},
  {l: 'de', name: 'Deutsch', t: 'Über mich weiss ich nichts, aber der französische Satz hat'},
  {l: 'fr', name: 'Français', t: 'Je ne sais rien de moi, mais la phrase italienne contient'},
  {l: 'it', name: 'Italiano', t: 'Di me non so niente, ma la frase spagnola contiene'},
  {l: 'es', name: 'Español', t: 'No me conozco, pero la frase portuguesa contiene'},
  {l: 'pt', name: 'Português', t: 'De mim nada sei, mas a frase latina contém'},
  {l: 'la', name: 'Latina', t: 'De me nihil scio, sed sententia Catalana continet'},
  {l: 'ca', name: 'Català', t: 'De mi no en sé res; la frase en esperanto té'},
  {l: 'eo', name: 'Esperanto', t: 'Pri mi mem mi scias nenion, sed la nederlanda frazo havas'},
  {l: 'nl', name: 'Nederlands', t: 'Over mezelf weet ik niets, maar de Deense zin bevat'},
  {l: 'da', name: 'Dansk', t: 'Om mig selv ved jeg intet, men den engelske tekst har'},
  {l: 'en', name: 'English', t: 'I know nothing about myself, but the Romansh sentence has'}
];
// small words that may slip in after your own words of the German sentence, so that a ring exists
const FILL = ['', 'heute', 'derzeit', 'gerade', 'zurzeit', 'momentan', 'jetzt', 'im Moment', 'in Wahrheit', 'wirklich', 'nun', 'bekanntlich', 'offenbar', 'bis heute', 'jedenfalls', 'aktuell', 'im Augenblick', 'gewiss', 'nachweislich', 'nach heutigem Stand', 'ohne Zweifel', 'meines Wissens', 'zum Glück', 'an diesem Morgen', 'ganz sicher', 'in diesem Moment', 'laut meiner Rechnung', 'wie immer', 'vorerst', 'im Grunde'];
const FILL2 = ['', 'genau', 'exakt', 'insgesamt', 'ganz genau', 'im Ganzen', 'alles in allem', 'in der Summe', 'zusammen', 'summa summarum', 'unterm Strich', 'nur', 'haargenau', 'exakt gezählt', 'zusammengerechnet', 'nicht weniger als', 'nicht mehr als'];
async function ringCount(texts, langs, alive = () => true) {
  const t0 = performance.now(), k = texts.length, f = langs.indexOf('de');
  const RW = new Uint8Array(MEM, X.p_rw(), 16 * 256 * 32), RB = new Uint8Array(MEM, X.p_rb(), 16 * 32), RV = new Uint8Array(MEM, X.p_rv(), (1 << 14) * 32), RA = new Uint8Array(MEM, X.p_ra(), 16 * 32);
  // the core expects the flexible sentence at position 1
  const rot = (f - 1 + k) % k, at = i => (i + rot) % k;
  const vars = []; for (const a of FILL) for (const b of FILL2) vars.push([a, b].filter(Boolean).join(' '));
  // letters outside the 32 slots have fixed counts: handle them here
  const all = new Set(); texts.forEach(t => tally(t).forEach((_, c) => all.add(c)));
  const usable = vars.filter(v => [...tally(v).keys()].every(c => slot.has(c)));
  const odd = [...all].filter(c => !slot.has(c)).sort(order);
  const oddN = texts.map(t => { const m = tally(t); return odd.map(c => (m.get(c) || 0) + 1); });
  RW.fill(0); RB.fill(0);
  const put = (A, o, t) => { let bad = 0; for (const c of t.toLowerCase()) if (isL(c)) { const s = slot.get(c); if (s === undefined) bad = 1; else A[o + s]++; } return bad; };
  const pos = (i, j) => (i * 256 + j) * 32;
  for (let i = 0; i < k; i++) {
    const j = at(i), l = langs[j]; for (let n = 1; n < 256; n++) put(RW, pos(i, n), NUM[l](n) + plural(l, n));
    let own = texts[j] + ' ' + AND[l]; odd.forEach((c, q) => { const n = oddN[(j + 1) % k][q]; own += ' ' + NUM[l](n) + plural(l, n); });
    if (i !== 1) put(RB, i * 32, own); else { const b = new Uint8Array(32); put(b, 0, own); usable.forEach((v, q) => { RV.set(b, q * 32); put(RV, q * 32, v); }); }
  }
  X.ring_init(usable.length);
  while (true) {
    if (X.ring(k, 20000)) {
      const v = usable[X.get_variant()], out = [];
      for (let i = 0; i < k; i++) { const c = []; for (let s = 0; s < 32; s++) if (RA[i * 32 + s]) c.push([SLOTS[s], RA[i * 32 + s]]); odd.forEach((o, q) => c.push([o, oddN[(at(i) + 1) % k][q]])); c.sort((p, q) => order(p[0], q[0])); out[at(i)] = c; }
      const full = texts.map((t, i) => t + (i === f && v ? ' ' + v : '') + ' ' + list(langs[i], out[i]) + '.');
      if (verifyRing(full, out)) return {fill: v, counts: out, texts: full, steps: X.get_evals() * k, ms: performance.now() - t0};
    }
    await tick(); if (!alive()) return null;
    if (performance.now() - t0 > 40000) return {gaveUp: true, steps: X.get_evals() * k, ms: performance.now() - t0};
  }
}
function verifyRing(full, counts) { return full.every((_, i) => { const m = tally(full[(i + 1) % full.length]); return m.size === counts[i].length && counts[i].every(([c, n]) => m.get(c) === n); }); }

/* ---------- results with the words filled in, ready to print ---------- */
const dress = (l, c) => c.map(([ch, n]) => [ch, n, NUM[l](n), plural(l, n)]);
const dressSelf = (l, pre, post, r) => ({...r, counts: undefined, and: AND[l], totalWord: r.unit ? NUM[l](r.total) : '', items: dress(l, r.counts), text: selfText(l, r)});
const dressRing = (r, langs) => ({fill: r.fill, steps: r.steps, ms: r.ms, and: langs.map(l => AND[l]), items: r.counts.map((c, i) => dress(langs[i], c))});

/* ---------- Nachrichten ---------- */
const ready = boot(Uint8Array.from(atob(WASM), c => c.charCodeAt(0)));
let current = 0;
onmessage = async e => {
  const m = e.data, id = current = m.id; await ready;
  const alive = () => id === current;
  if (!alive()) return;
  try {
    let r;
    if (m.kind === 'self') r = await selfCount(m.lang, m.pre, m.post, {ink: m.ink, limit: m.limit, progress: (ways, ms) => m.ink && alive() && postMessage({id, progress: ways, ms})}, alive);
    else r = await ringCount(m.texts, m.langs, alive);
    if (r && alive()) postMessage({id, r: r.counts ? (m.kind === 'self' ? dressSelf(m.lang, m.pre, m.post, r) : dressRing(r, m.langs)) : r});
  } catch (err) { postMessage({id, error: String(err)}); }
};
ready.catch(err => postMessage({id: 0, error: String(err)}));
