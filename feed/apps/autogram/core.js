// autogram: Texte, die ihre eigenen Buchstaben zaehlen. Der gemeinsame Kern der vier Apps
// autogram-letter (ein Brief), autogram-wheel (zwoelf Saetze im Kreis), autogram-pair (zwei
// Saetze, die beide zaehlen) und autogram-paper (das Blatt fuer den AxiDraw).
// Jede der vier Dateien in feed/apps/ laedt diesen Kern einmal und ruft window.autogram.<teil>(box).
// Die Suche laeuft in worker.js (WebAssembly, uebersetzt aus core.c), nicht auf dem Hauptfaden.
// Kein Sprachmodell rechnet hier: jede Zahl ist gezaehlt, und die Seite zaehlt jede neue Fassung
// selbst noch einmal nach (recount), bevor sie sie zeigt.
(function () {
  'use strict';
  if (window.autogram) { return; }

  var me = document.currentScript ? document.currentScript.src : '';
  var DIR = me.replace(/[?#].*$/, '').replace(/[^\/]*$/, '');
  var V = (/[?&]v=\d+/.exec(me) || [''])[0].replace('&', '?');
  var ruhe = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var dunkel = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var BUCHSTABE = new RegExp('\\p{L}', 'u');
  var isL = function (c) { return BUCHSTABE.test(c); };

  // ---------- kleine Helfer ----------

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (text !== undefined) { e.textContent = text; }
    return e;
  }
  // Zaehlt die Buchstaben eines Textes neu, ohne die Suche: die zweite, unabhaengige Zaehlung.
  function recount(t) {
    var m = {}, z = Array.from(t.toLowerCase().normalize('NFC')), i;
    for (i = 0; i < z.length; i++) { if (isL(z[i])) { m[z[i]] = (m[z[i]] || 0) + 1; } }
    return m;
  }
  function sum(m) { var s = 0, k; for (k in m) { s += m[k]; } return s; }
  function big(n) {
    if (n >= 1e12) { return (n / 1e12).toPrecision(3) + ' trillion'; }
    if (n >= 1e9) { return (n / 1e9).toPrecision(3) + ' billion'; }
    if (n >= 1e6) { return (n / 1e6).toPrecision(3) + ' million'; }
    return Math.round(n).toLocaleString('en');
  }
  function secs(ms) { return ms < 950 ? Math.max(1, Math.round(ms)) + ' ms' : (ms / 1000).toFixed(1) + ' s'; }
  // Farben aus den CSS-Variablen der Seite, damit hell und dunkel stimmen
  function farben(node) {
    var s = getComputedStyle(node);
    function v(n) { return s.getPropertyValue(n).trim(); }
    return { tinte: v('--tinte'), rot: v('--rot'), blau: v('--blau'), leise: v('--leise'), feld: v('--feld'), linie: v('--linie'), matt: v('--matt') };
  }
  function nachSchema(f) {
    if (!dunkel) { return function () {}; }
    if (dunkel.addEventListener) { dunkel.addEventListener('change', f); } else { dunkel.addListener(f); }
    return function () { if (dunkel.removeEventListener) { dunkel.removeEventListener('change', f); } else { dunkel.removeListener(f); } };
  }

  // ---------- Daten und Suche ----------

  var daten = null;
  function data() {
    return daten || (daten = fetch(DIR + 'data.json' + V).then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.json(); }));
  }
  var zeichen = null;
  function glyphs() {
    return zeichen || (zeichen = fetch(DIR + 'glyphs.json' + V).then(function (r) { return r.json(); }));
  }
  // Ein Worker je App. ask(nachricht, antwort): eine neue Frage macht die alte ungueltig.
  function solver() {
    var w = null, id = 0, cb = null, kaputt = false;
    try { w = new Worker(DIR + 'worker.js' + V); } catch (e) { kaputt = true; }
    if (w) {
      w.onmessage = function (e) {
        var m = e.data;
        if (m.error) { kaputt = true; if (cb) { cb({ failed: true }); } return; }
        if (m.id === id && cb) { cb(m.r || { progress: m.progress, ms: m.ms }); }
      };
      w.onerror = function () { kaputt = true; if (cb) { cb({ failed: true }); } };
    }
    return {
      ask: function (msg, f) {
        cb = f;
        if (kaputt || !w) { f({ failed: true }); return; }
        msg.id = ++id;
        w.postMessage(msg);
      },
      end: function () { if (w) { w.terminate(); } w = null; kaputt = true; }
    };
  }

  // ---------- Zahlen im Text ----------

  // Setzt eine Aufzaehlung ("drei a, vier b und ...") als Textknoten und Knoepfe in node.
  function liste(node, items, und) {
    items.forEach(function (it, i) {
      var b = el('span', 'ag__n', it[2] + ' ' + it[0] + it[3]);
      if (i) { node.appendChild(document.createTextNode(i === items.length - 1 ? ' ' + und + ' ' : ', ')); }
      b.setAttribute('role', 'button');
      b.tabIndex = 0;
      b.dataset.c = it[0];
      b.dataset.n = String(it[1]);
      node.appendChild(b);
    });
  }
  function aufZahl(node, f) {
    node.addEventListener('click', function (e) { var n = e.target.closest && e.target.closest('.ag__n'); if (n) { f(n); } });
    node.addEventListener('keydown', function (e) {
      var n = e.target.closest && e.target.closest('.ag__n');
      if (n && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); f(n); }
    });
  }

  // ---------- Linien von einer Zahl zu jedem Buchstaben, den sie zaehlt ----------

  function Netz(host) {
    this.host = host;
    this.c = el('canvas', 'ag__web');
    this.c.setAttribute('aria-hidden', 'true');
    host.appendChild(this.c);
    this.g = this.c.getContext('2d');
    this.raf = 0;
    this.live = null;
  }
  Netz.prototype.fit = function () {
    var r = this.host.getBoundingClientRect(), d = Math.min(3, window.devicePixelRatio || 1);
    var W = Math.round(r.width * d), H = Math.round(r.height * d), k = Math.min(1, Math.sqrt(14e6 / Math.max(1, W * H)));
    this.o = r; this.d = d * k;
    if (this.c.width !== Math.round(W * k) || this.c.height !== Math.round(H * k)) {
      this.c.width = Math.round(W * k); this.c.height = Math.round(H * k);
      this.c.style.width = r.width + 'px'; this.c.style.height = r.height + 'px';
    }
    this.f = farben(this.host);
  };
  Netz.prototype.clear = function () {
    cancelAnimationFrame(this.raf);
    this.live = null;
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    this.g.clearRect(0, 0, this.c.width, this.c.height);
  };
  // Alle Stellen eines Buchstabens in den Wurzeln, als Kaestchen relativ zum Netz
  Netz.prototype.find = function (roots, ch) {
    var out = [], R = document.createRange(), o = this.o;
    roots.forEach(function (root) {
      var tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), n, t, i, b;
      while ((n = tw.nextNode())) {
        t = n.data;
        if (t.toLowerCase().indexOf(ch) < 0) { continue; }
        for (i = 0; i < t.length; i++) {
          if (t[i].toLowerCase() !== ch) { continue; }
          R.setStart(n, i); R.setEnd(n, i + 1);
          b = R.getClientRects()[0];
          if (b) { out.push({ x: b.left + b.width / 2 - o.left, y: b.top - o.top, h: b.height, t: t[i], font: getComputedStyle(n.parentElement).font }); }
        }
      }
    });
    return out;
  };
  Netz.prototype.from = function (node) {
    var b = node.getClientRects(), q = b[b.length - 1];
    return { x: (q.left + q.right) / 2 - this.o.left, y: q.top + q.height / 2 - this.o.top };
  };
  // jobs: [{el, ch}]. nummern: jede Stelle durchzaehlen. dicht: viele Linien, duenn und blass.
  Netz.prototype.show = function (jobs, roots, opt) {
    opt = opt || {};
    var self = this, L = [], seen = {}, g = this.g, dur = ruhe.matches ? 1 : (opt.dur || 650), t0 = performance.now();
    this.clear(); this.fit();
    jobs.forEach(function (j) {
      var a = self.from(j.el), erst = !seen[j.ch];
      seen[j.ch] = 1;
      self.find(roots, j.ch).forEach(function (b, i) { L.push({ a: a, b: b, i: i, erst: erst }); });
    });
    var viele = L.length, dicht = opt.dicht || viele > 90;
    function paint(now) {
      var T = Math.min(1, (now - t0) / dur);
      g.setTransform(self.d, 0, 0, self.d, 0, 0);
      g.clearRect(0, 0, self.o.width, self.o.height);
      g.strokeStyle = g.fillStyle = self.f.rot;
      g.lineCap = 'round';
      g.lineWidth = dicht ? 0.55 : 1;
      g.globalAlpha = dicht ? 0.45 : 0.9;
      L.forEach(function (l, i) {
        var k = Math.max(0, Math.min(1, (T - (viele > 1 ? i / viele * 0.55 : 0)) / 0.45)), y;
        l.k = 1 - Math.pow(1 - k, 3);
        if (!k) { return; }
        y = l.b.y + l.b.h * 0.56;
        g.beginPath();
        g.moveTo(l.a.x, l.a.y);
        g.lineTo(l.a.x + (l.b.x - l.a.x) * l.k, l.a.y + (y - l.a.y) * l.k);
        g.stroke();
      });
      g.globalAlpha = 1;
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      L.forEach(function (l) {                         // der gezaehlte Buchstabe in Rot
        if (!l.erst || l.k < 0.97) { return; }
        g.font = l.b.font;
        g.fillText(l.b.t, l.b.x, l.b.y + l.b.h * 0.76);
      });
      if (!dicht) {
        g.font = '700 10px ' + getComputedStyle(self.host).getPropertyValue('--mono');
        L.forEach(function (l) { if (l.k > 0.97) { g.fillText(String(l.i + 1), l.b.x, l.b.y + 1); } });
      }
      if (T < 1) { self.raf = requestAnimationFrame(paint); }
    }
    this.live = { jobs: jobs, roots: roots, opt: { dicht: opt.dicht, dur: 1 } };
    paint(performance.now() + (ruhe.matches ? 9 : 0));
    return viele;
  };
  Netz.prototype.again = function () {
    var l = this.live;
    if (l && l.jobs.every(function (j) { return j.el.isConnected; })) { this.show(l.jobs, l.roots, l.opt); } else { this.clear(); }
  };

  // Eine Zeile der Tafel mit eigenen Knoepfen (Sprache, Werkzeuge), im Gitter der Tafel
  function knopfZeile(stage, name, labels, cur, pick) {
    var rows = stage.parentNode.querySelector('.plate__rows');
    var line = el('div', 'plate__row'), wahl = el('span', 'plate__value ag__pick'), knoepfe = [];
    line.appendChild(el('span', 'plate__name', name));
    line.appendChild(el('span', 'plate__dots'));
    labels.forEach(function (l) {
      var b = el('button', '', l[1]);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(l[0] === cur));
      b.addEventListener('click', function () { pick(l[0], b); });
      knoepfe.push(b);
      wahl.appendChild(b);
    });
    line.appendChild(wahl);
    rows.appendChild(line);
    return {
      el: line,
      set: function (v) { knoepfe.forEach(function (b, i) { b.setAttribute('aria-pressed', String(labels[i][0] === v)); }); }
    };
  }

  // Ein Feld zum Schreiben: ohne Formatierung, Einfuegen nur als Text
  function schreibbar(node, leer) {
    node.className += ' ag__edit';
    node.spellcheck = false;
    node.setAttribute('data-empty', leer);
    try { node.contentEditable = 'plaintext-only'; } catch (e) { node.contentEditable = 'true'; }
    if (node.contentEditable !== 'plaintext-only') {
      node.contentEditable = 'true';
      node.addEventListener('paste', function (e) {
        e.preventDefault();
        document.execCommand('insertText', false, (e.clipboardData || { getData: function () { return ''; } }).getData('text/plain'));
      });
    }
  }

  // Wenn sich die Breite aendert, neu zeichnen (nicht bei jeder Hoehe, die Tastatur aendert sie)
  function beiBreite(node, f) {
    var w = 0, ro = new ResizeObserver(function (e) {
      var nw = Math.round(e[0].contentRect.width);
      if (nw && nw !== w) { w = nw; f(); }
    });
    ro.observe(node);
    return function () { ro.disconnect(); };
  }

  // ---------- der Brief ----------

  var brief = { text: null };              // was im Brief gerade steht, fuer das Blatt
  function letter(box) {
    var P = window.feedPlate(box), stage = P.stage, ende = [], lang = 'en', sel = null, solved = null, falschSeit = 0, aenderungen = 0, falschMs = 0;
    var s = solver();
    ende.push(s.end);
    stage.style.aspectRatio = 'auto';
    box.classList.add('ag');
    var panel = stage.appendChild(el('div', 'ag__panel'));
    var pre = panel.appendChild(el('p', 'ag__pre'));
    var list = panel.appendChild(el('p', 'ag__list'));
    var post = panel.appendChild(el('p', 'ag__post'));
    schreibbar(pre, 'write here');
    schreibbar(post, 'and here');
    var netz = new Netz(panel);
    var geschrieben = { pre: 0, post: 0 };
    var zSprache = knopfZeile(stage, 'language', [['en', 'en'], ['de', 'de'], ['fr', 'fr'], ['it', 'it']], 'en', function (l) {
      if (l === lang) { return; }
      lang = l;
      zSprache.set(l);
      if (!geschrieben.pre) { pre.textContent = D.text[l].pre; }
      if (!geschrieben.post) { post.textContent = D.text[l].post; }
      panel.lang = l;
      solve();
    });
    var alle = false;
    var zLinien = P.row({ name: 'lines', toggle: ['tapped', 'all'], value: 'tapped', pick: function (c) { alle = c === 'all'; if (alle) { zeigeAlle(); } else { leer(); netz.clear(); } } });
    var zBuchstaben = P.row({ name: 'letters', value: '' });
    var zSuche = P.row({ name: 'last search', value: 'none yet' });
    var D;

    function text() { return pre.textContent + ' ' + list.textContent + ' ' + post.textContent; }
    function zeichne(r) {
      list.textContent = '';
      list.appendChild(document.createTextNode(r.lead + (r.unit ? ' ' + r.totalWord + ' ' + r.unit + ':' : '') + ' '));
      liste(list, r.items, r.and);
      list.appendChild(document.createTextNode('.'));
      solved = r;
      brief.text = { lang: lang, pre: pre.textContent.trim(), post: post.textContent.trim() };
    }
    // zaehlt neu, was auf dem Schirm steht, und streicht durch, was nicht stimmt
    function wahr() {
      var m = recount(text()), falsch = 0, gesehen = {};
      list.querySelectorAll('.ag__n').forEach(function (e) {
        var ok = (m[e.dataset.c] || 0) === +e.dataset.n;
        gesehen[e.dataset.c] = 1;
        e.classList.toggle('ag__n--bad', !ok);
        if (!ok) { falsch++; }
      });
      Object.keys(m).forEach(function (c) { if (!gesehen[c]) { falsch++; } });
      if (solved && solved.unit && sum(m) !== solved.total) { falsch++; }
      zBuchstaben.set(String(sum(m)));
      return falsch;
    }
    function leer() { sel = null; list.querySelectorAll('.ag__n--on').forEach(function (e) { e.classList.remove('ag__n--on'); }); }
    function zeigeAlle() {
      leer();
      netz.show(Array.prototype.map.call(list.querySelectorAll('.ag__n'), function (n) { return { el: n, ch: n.dataset.c }; }), [pre, list, post], { dicht: true, dur: 1600 });
    }
    function solve() {
      var falsch = wahr();
      netz.clear(); leer();
      if (falsch && !falschSeit) { falschSeit = performance.now(); }
      s.ask({ kind: 'self', lang: lang, pre: pre.textContent, post: post.textContent, limit: 60000 }, function (r) {
        if (r.failed) { zSuche.set('cannot run here'); return; }
        if (r.tooLong) { zSuche.set('over 9000 letters'); return; }
        if (r.gaveUp) { zSuche.set(big(r.ways) + ' versions, none true'); return; }
        if (!r.items) { return; }
        zeichne(r);
        if (wahr()) { zSuche.set('recount disagrees'); return; }
        if (falschSeit) { falschMs += performance.now() - falschSeit; falschSeit = 0; }
        zSuche.set(big(r.ways) + ' versions in ' + secs(r.ms));
        if (alle) { zeigeAlle(); }
      });
    }
    aufZahl(list, function (n) {
      if (sel === n) { leer(); netz.clear(); return; }
      leer();
      sel = n;
      n.classList.add('ag__n--on');
      netz.show([{ el: n, ch: n.dataset.c }], [pre, list, post]);
    });
    [pre, post].forEach(function (f) {
      f.addEventListener('input', function () {
        geschrieben[f === pre ? 'pre' : 'post'] = 1;
        aenderungen++;
        if (!f.textContent.trim() && f.firstChild) { f.textContent = ''; }
        solve();
      });
      f.addEventListener('focus', function () { leer(); netz.clear(); });
    });
    ende.push(beiBreite(panel, function () { netz.again(); }));
    ende.push(nachSchema(function () { netz.again(); }));

    data().then(function (d) {
      D = d;
      if (!box.isConnected) { return; }
      pre.textContent = d.text.en.pre;
      post.textContent = d.text.en.post;
      zeichne(d.self);
      wahr();
    });
    return {
      end: function () { ende.forEach(function (f) { f(); }); netz.clear(); },
      focus: function () { pre.focus(); return true; }
    };
  }

  // ---------- das Rad: zwoelf Saetze, jeder zaehlt den naechsten ----------

  var K = 12, SCHRITT = 5;                    // Nachbarn im Zaehlen stehen fuenf Plaetze auseinander: der Stern
  function platz(i) { return (i * SCHRITT) % K; }
  function wheel(box) {
    var P = window.feedPlate(box), stage = P.stage, ende = [], s = solver(), D = null, R0 = null, ring = null;
    var cur = 11, rot = 0, hi = null, seg = [], alt = null, m = 1, tc = null, chars = [], w = 0, d = 1, r = 0, raf = 0, rafM = 0;
    ende.push(s.end);
    stage.style.aspectRatio = '1 / 1';         // width/height in posts.json sind die des Vorschaubilds
    box.classList.add('ag');
    var c = stage.appendChild(el('canvas', 'ag__wheel'));
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', 'Twelve sentences in a circle. A line runs from every number to every letter it counts.');
    var g = c.getContext('2d');
    var zDreh = P.row({
      name: 'turn', value: '',
      dial: {
        turn: function (dx) { cancelAnimationFrame(raf); rot += dx / Math.max(160, w) * 1.4; zeichneRad(); sprecher(); },
        release: function () { dreh(naechster(), true); },
        key: 1
      }
    });
    var zLinien = P.row({ name: 'lines', value: '' });
    var tafel = box.appendChild(el('div', 'ag__panel ag__panel--below'));
    var say = tafel.appendChild(el('p', 'ag__say'));
    var heard = tafel.appendChild(el('p', 'ag__heard'));
    var intro, said;
    var netz = new Netz(tafel);
    var f = farben(box);

    function satz(i) {                        // was Satz i sagt, als reiner Text
      var x = ring.sol, fill = R0[i].l === 'de' && x.fill ? ' ' + x.fill : '';
      return ring.t[i] + fill + ' ' + x.items[i].map(function (it, k, a) { return (k ? (k === a.length - 1 ? ' ' + x.and[i] + ' ' : ', ') : '') + it[2] + ' ' + it[0] + it[3]; }).join('') + '.';
    }
    function wahr() {
      return ring.t.every(function (_, i) {
        var mm = recount(satz((i + 1) % K)), it = ring.sol.items[i];
        return Object.keys(mm).length === it.length && it.every(function (q) { return mm[q[0]] === q[1]; });
      });
    }
    function lesen(neu) {                     // die zwei Saetze unter dem Rad: wer spricht, wer gezaehlt wird
      var a = cur, b = (cur + 1) % K, x = ring.sol;
      if (neu) {
        say.textContent = '';
        say.lang = R0[a].l;
        intro = say.appendChild(el('span'));
        schreibbar(intro, 'write here');
        intro.textContent = ring.t[a];
        intro.addEventListener('input', function () { ring.t[cur] = intro.textContent.slice(0, 400); loese(); });
        intro.addEventListener('focus', function () { netz.clear(); hi = null; zeichneRad(); });
        said = say.appendChild(el('span'));
      }
      said.textContent = (R0[a].l === 'de' && x.fill ? ' ' + x.fill : '') + ' ';
      liste(said, x.items[a], x.and[a]);
      said.appendChild(document.createTextNode('.'));
      heard.lang = R0[b].l;
      heard.textContent = satz(b);
      netz.clear();
    }
    function loese() {
      s.ask({ kind: 'ring', texts: ring.t, langs: R0.map(function (q) { return q.l; }) }, function (res) {
        if (res.failed || res.gaveUp || !res.items) { return; }
        ring.sol = res;
        lesen(false);
        lege(true);
        if (!wahr()) { zLinien.set('recount disagrees'); }
      });
    }
    // jeden Satz in sein Zwoelftel des Rands setzen, in Zeilen, und die Linien bestimmen
    function lege(morph) {
      w = c.clientWidth; d = Math.min(3, window.devicePixelRatio || 1);
      if (!w || !ring) { return; }
      c.width = c.height = Math.round(w * d);
      f = farben(box);
      var R = w * 0.485, inner = w * 0.37, span = 2 * Math.PI / K * 0.93, rows = 11, lh = (R - inner) / rows, font = getComputedStyle(box).getPropertyValue('--mono');
      r = inner; alt = morph ? seg : null; chars = [];
      for (var i = 0; i < K; i++) {
        var t = satz(i), fs = lh * 0.92, best = null, it;
        for (it = 0; it < 9; it++) {
          g.font = fs + 'px ' + font;
          var words = t.split(' ').map(function (x) { return x + ' '; }), Lz = [[]], row = 0, x = 0;
          words.forEach(function (q) {
            var ww = g.measureText(q).width, max = (R - (row + 0.75) * lh) * span;
            if (x + ww > max && x) { row++; x = 0; Lz.push([]); }
            Lz[row].push([q, x]); x += ww;
          });
          if (row < rows) { best = { L: Lz, fs: fs }; fs *= 1.045; } else { fs *= 0.93; }
          if (best && row === rows - 1 && it > 4) { break; }
        }
        var out = [];
        g.font = best.fs + 'px ' + font;
        best.L.forEach(function (ws, row) {
          var rad = R - (row + 0.75) * lh;
          ws.forEach(function (p) {
            var x = p[1];
            Array.from(p[0]).forEach(function (ch) { var cw = g.measureText(ch).width; if (ch !== ' ') { out.push([ch, -span / 2 + (x + cw / 2) / rad, rad]); } x += cw; });
          });
        });
        chars[i] = { out: out, fs: best.fs };
      }
      // die Schrift einmal je Loesung in ein eigenes Bild, Satz 0 oben
      tc = document.createElement('canvas');
      tc.width = tc.height = c.width;
      var h = tc.getContext('2d');
      h.scale(d, d); h.translate(w / 2, w / 2); h.fillStyle = f.tinte; h.textAlign = 'center';
      chars.forEach(function (q, i) {
        h.font = q.fs + 'px ' + font;
        var a0 = platz(i) * 2 * Math.PI / K;
        q.out.forEach(function (p) { h.save(); h.rotate(a0 + p[1]); h.fillText(p[0], 0, -p[2]); h.restore(); });
      });
      // Linien: von der Zahl zu jedem Buchstaben des naechsten Satzes, den sie zaehlt
      seg = [];
      for (i = 0; i < K; i++) {
        var j = (i + 1) % K, A = chars[i].out, B = chars[j].out, ai = platz(i) * 2 * Math.PI / K, aj = platz(j) * 2 * Math.PI / K, its = ring.sol.items[i], pos = {};
        var at = Array.from(ring.t[i] + (R0[i].l === 'de' && ring.sol.fill ? ring.sol.fill : '')).filter(function (q) { return q.trim(); }).length;
        its.forEach(function (q, k) {
          if (k) { at += k === its.length - 1 ? ring.sol.and[i].length : 1; }
          var len = Array.from(q[2] + q[0] + q[3]).filter(function (z) { return z.trim(); }).length, mid = A[Math.min(A.length - 1, at + (len >> 1))];
          pos[q[0]] = ai + mid[1]; at += len;
        });
        B.forEach(function (p) { var ch = p[0].toLowerCase(); if (pos[ch] !== undefined) { seg.push([pos[ch], aj + p[1], i, ch]); } });
      }
      zLinien.set(seg.length.toLocaleString('en'));
      cancelAnimationFrame(rafM);
      if (alt && alt.length && !ruhe.matches) {
        var t0 = performance.now();
        m = 0;
        var step = function (now) { m = Math.min(1, (now - t0) / 700); zeichneRad(); if (m < 1) { rafM = requestAnimationFrame(step); } };
        rafM = requestAnimationFrame(step);
      } else { m = 1; zeichneRad(); }
    }
    function zeichneRad() {
      if (!tc) { return; }
      var e = 1 - Math.pow(1 - m, 3), S = seg, O = alt;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.width, c.height);
      g.translate(c.width / 2, c.width / 2);
      g.rotate(rot);
      g.drawImage(tc, -c.width / 2, -c.width / 2);
      g.scale(d, d);
      function strich(k) {
        var q = S[k], a = q[0], b = q[1], o;
        if (e < 1 && O) { o = O[Math.floor(k / S.length * O.length)]; a = o[0] + (a - o[0]) * e; b = o[1] + (b - o[1]) * e; }
        g.moveTo(Math.sin(a) * r, -Math.cos(a) * r);
        g.lineTo(Math.sin(b) * r, -Math.cos(b) * r);
      }
      g.strokeStyle = f.tinte; g.lineWidth = Math.max(0.35, w / 1500); g.globalAlpha = 0.16;
      for (var q = 0; q < 16; q++) { g.beginPath(); for (var k = q; k < S.length; k += 16) { if (S[k][2] !== cur) { strich(k); } } g.stroke(); }
      g.globalAlpha = hi ? 0.35 : 0.9; g.strokeStyle = f.rot; g.lineWidth = Math.max(0.5, w / 1100);
      g.beginPath(); S.forEach(function (x, k) { if (x[2] === cur) { strich(k); } }); g.stroke();
      if (hi) {
        g.globalAlpha = 1; g.lineWidth = Math.max(1.4, w / 420);
        g.beginPath(); S.forEach(function (x, k) { if (x[2] === cur && x[3] === hi) { strich(k); } }); g.stroke();
      }
      g.globalAlpha = 1;
    }
    function oben(i) { return -platz(i) * 2 * Math.PI / K; }
    function naechster() {                     // welcher Satz steht gerade oben
      var best = cur, bd = 9;
      for (var i = 0; i < K; i++) { var dd = Math.abs(Math.atan2(Math.sin(rot - oben(i)), Math.cos(rot - oben(i)))); if (dd < bd) { bd = dd; best = i; } }
      return best;
    }
    function sprecher() { zDreh.set(R0[naechster()].name + ' counts ' + R0[(naechster() + 1) % K].name); }
    // der sprechende Satz steht oben
    function dreh(to, immer) {
      var neu = to !== cur;
      cur = to; hi = null;
      var a = rot, b = oben(cur);
      while (b - a > Math.PI) { b -= 2 * Math.PI; }
      while (b - a < -Math.PI) { b += 2 * Math.PI; }
      sprecher();
      if (neu || immer) { lesen(true); }
      cancelAnimationFrame(raf);
      if (ruhe.matches) { rot = b; zeichneRad(); return; }
      var t0 = performance.now();
      var step = function (now) {
        var t = Math.min(1, (now - t0) / 900), ee = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        rot = a + (b - a) * ee; zeichneRad();
        if (t < 1) { raf = requestAnimationFrame(step); }
      };
      raf = requestAnimationFrame(step);
    }
    c.addEventListener('click', function (e) {
      var b = c.getBoundingClientRect(), x = e.clientX - b.left - b.width / 2, y = e.clientY - b.top - b.height / 2;
      var a = (Math.atan2(x, -y) - rot) / (2 * Math.PI / K);
      a = ((Math.round(a) % K) + K) % K;
      for (var i = 0; i < K; i++) { if (platz(i) === a && i !== cur) { dreh(i); } }
    });
    aufZahl(say, function (n) {
      say.querySelectorAll('.ag__n--on').forEach(function (e) { e.classList.remove('ag__n--on'); });
      if (hi === n.dataset.c) { hi = null; netz.clear(); zeichneRad(); return; }
      n.classList.add('ag__n--on');
      hi = n.dataset.c;
      netz.show([{ el: n, ch: hi }], [heard]);
      zeichneRad();
    });
    ende.push(beiBreite(stage, function () { lege(false); netz.again(); }));
    ende.push(nachSchema(function () { lege(false); netz.again(); }));
    Promise.all([data(), document.fonts ? document.fonts.load('12px "IBM Plex Mono"') : null]).then(function (x) {
      D = x[0];
      if (!box.isConnected) { return; }
      R0 = D.langs;
      ring = { t: R0.map(function (q) { return q.t; }), sol: D.ring };
      rot = oben(cur);
      lesen(true);
      sprecher();
      lege(false);
    });
    return { end: function () { ende.forEach(function (q) { q(); }); cancelAnimationFrame(raf); cancelAnimationFrame(rafM); netz.clear(); } };
  }

  // ---------- zwei Saetze, die beide zaehlen ----------

  function pair(box) {
    var P = window.feedPlate(box), stage = P.stage, ende = [], on = null;
    stage.style.aspectRatio = 'auto';
    box.classList.add('ag');
    var panel = stage.appendChild(el('div', 'ag__panel'));
    var netz = new Netz(panel);
    var zBuchstaben = P.row({ name: 'letters', value: '' });
    var zStimmt = P.row({ name: 'counts that hold', value: '' });
    function zeige(ch) {
      panel.querySelectorAll('.ag__n--on').forEach(function (e) { e.classList.remove('ag__n--on'); });
      if (ch === on || !ch) { on = null; netz.clear(); return; }
      on = ch;
      var els = Array.prototype.filter.call(panel.querySelectorAll('.ag__n'), function (e) { return e.dataset.c === ch; });
      els.forEach(function (e) { e.classList.add('ag__n--on'); });
      netz.show(els.map(function (e) { return { el: e, ch: ch }; }), Array.prototype.slice.call(panel.querySelectorAll('p')), { dur: 1100, dicht: +els[0].dataset.n > 40 });
    }
    aufZahl(panel, function (n) { zeige(n.dataset.c); });
    ende.push(beiBreite(panel, function () { netz.again(); }));
    ende.push(nachSchema(function () { netz.again(); }));
    data().then(function (D) {
      if (!box.isConnected || !D.stone) { return; }
      D.stone.forEach(function (st) {
        var p = panel.insertBefore(el('p'), netz.c);
        p.lang = st.l;
        p.appendChild(document.createTextNode(st.t + ' '));
        liste(p, st.items, st.and);
        p.appendChild(document.createTextNode('.'));
      });
      var mm = recount(panel.textContent), it = D.stone[0].items;
      var halten = it.filter(function (q) { return mm[q[0]] === q[1]; }).length;
      zBuchstaben.set(String(sum(mm)));
      zStimmt.set(halten + ' of ' + it.length + ', in both');
      var io = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { io.disconnect(); if (!on) { zeige('w'); } } }, { threshold: 0.4 });
      io.observe(panel);
      ende.push(function () { io.disconnect(); });
    });
    return { end: function () { ende.forEach(function (f) { f(); }); netz.clear(); } };
  }

  // ---------- das Blatt fuer den AxiDraw ----------

  var A4 = { w: 180, x: 15, y: 15 };         // Schreibflaeche in mm; eine Einheit der Schrift ist 0.01 mm
  function paper(box) {
    var P = window.feedPlate(box), stage = P.stage, ende = [], s = solver(), G = null, sheet = null, plan = null, url = null;
    ende.push(s.end);
    stage.style.aspectRatio = '210 / 297';     // A4; width/height in posts.json sind die des Vorschaubilds
    box.classList.add('ag');
    var c = stage.appendChild(el('canvas', 'ag__sheet'));
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', 'The A4 sheet for the pen plotter: the letter in blue, the counting lines in red');
    var zTinte = P.row({ name: 'ink', value: '' });
    var zStriche = P.row({ name: 'strokes', value: '' });
    var zLinien = P.row({ name: 'lines', value: '' });
    var zTun = knopfZeile(stage, 'sheet', [['neu', 'from the letter'], ['svg', 'save svg']], '', function (k, b) {
      if (k === 'svg') { speichern(); } else { neu(b); }
    });
    zTun.el.querySelectorAll('button').forEach(function (b) { b.removeAttribute('aria-pressed'); });

    function setze(sh) {                        // Zeilen in mm, Striche und Linien
      var words = sh.text.replace(/\s+/g, ' ').trim().split(' ');
      var W = function (t) { return Array.from(t).reduce(function (a, q) { return a + (G[q] ? G[q].w : 0); }, 0) / 100; };
      var rows = [[]], x = 0;
      words.forEach(function (wd) { var ww = W(wd); if (x + ww > A4.w && x) { rows.push([]); x = 0; } rows[rows.length - 1].push([wd, x]); x += ww + 2.3; });
      var lh = Math.min(13.5, 267 / (rows.length + 0.2));
      if (lh < 9.6) { return null; }
      var strokes = [], ch = [];
      rows.forEach(function (rr, i) {
        var y = A4.y + 8 + i * lh;
        rr.forEach(function (p) {
          var x0 = A4.x + p[1];
          Array.from(p[0]).forEach(function (q) {
            var gl = G[q]; if (!gl) { return; }
            gl.s.forEach(function (st) { var pt = []; for (var k = 0; k < st.length; k += 2) { pt.push(x0 + st[k] / 100, y - st[k + 1] / 100); } strokes.push(pt); });
            ch.push([q, x0 + gl.w / 200, y - 2.5]);
            x0 += gl.w / 100;
          });
        });
      });
      var flat = ch.map(function (q) { return q[0]; }).join(''), lines = [], at = 0;
      sh.items.forEach(function (it) {
        var key = (it[2] + ' ' + it[0] + it[3]).replace(/\s/g, ''), k = flat.indexOf(key, at), mid = ch[k + (key.length >> 1)];
        at = k + key.length;
        ch.filter(function (q) { return q[0].toLowerCase() === it[0]; })
          .sort(function (a, b) { return Math.atan2(a[2] - mid[2], a[1] - mid[1]) - Math.atan2(b[2] - mid[2], b[1] - mid[1]); })
          .forEach(function (h, i) { lines.push(i % 2 ? [h[1], h[2], mid[1], mid[2]] : [mid[1], mid[2], h[1], h[2]]); });
      });
      return { strokes: strokes, lines: lines };
    }
    function messe() {
      var mm = 0;
      plan.strokes.forEach(function (st) { for (var i = 2; i < st.length; i += 2) { mm += Math.hypot(st[i] - st[i - 2], st[i + 1] - st[i - 1]); } });
      return mm;
    }
    function male() {
      var w = c.clientWidth, d = Math.min(3, window.devicePixelRatio || 1);
      if (!w || !plan) { return; }
      c.width = Math.round(w * d); c.height = Math.round(w * d * 297 / 210);
      var g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.scale(c.width / 210, c.width / 210); g.lineCap = g.lineJoin = 'round';
      g.strokeStyle = '#d7463c'; g.lineWidth = 0.16; g.globalAlpha = 0.6; g.beginPath();
      plan.lines.forEach(function (l) { g.moveTo(l[0], l[1]); g.lineTo(l[2], l[3]); });
      g.stroke();
      g.globalAlpha = 1; g.strokeStyle = '#2d3c96'; g.lineWidth = 0.6; g.beginPath();
      plan.strokes.forEach(function (st) { for (var i = 0; i < st.length; i += 2) { if (i) { g.lineTo(st[i], st[i + 1]); } else { g.moveTo(st[i], st[i + 1]); } } });
      g.stroke();
    }
    function stand() {
      var ok = Math.abs(messe() - sheet.mm) <= 0.1 && plan.strokes.length === sheet.st;
      zTinte.set(ok ? sheet.mm.toLocaleString('en') + ' mm, stated and measured' : 'measured paths disagree');
      zStriche.set(sheet.st.toLocaleString('en'));
      zLinien.set(plan.lines.length.toLocaleString('en'));
    }
    function svg() {
      var fx = function (v) { return v.toFixed(5); };
      var esc = function (t) { return t.replace(/[&<>"]/g, function (q) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[q]; }); };
      var path = function (st) { var o = ''; for (var i = 0; i < st.length; i += 2) { o += (i ? 'L' : 'M') + fx(st[i]) + ' ' + fx(st[i + 1]); } return '<path d="' + o + '"/>'; };
      return '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="210mm" height="297mm" viewBox="0 0 210 297">\n<desc>' + esc(sheet.text) + '</desc>\n' +
        '<g inkscape:groupmode="layer" inkscape:label="1 text" id="layer1" fill="none" stroke="#2d3c96" stroke-width="0.45" stroke-linecap="round" stroke-linejoin="round">\n' + plan.strokes.map(path).join('\n') + '\n</g>\n' +
        '<g inkscape:groupmode="layer" inkscape:label="2 lines" id="layer2" fill="none" stroke="#d7463c" stroke-width="0.2" stroke-linecap="round">\n' + plan.lines.map(path).join('\n') + '\n</g>\n</svg>\n';
    }
    function speichern() {
      if (!plan) { return; }
      if (url) { URL.revokeObjectURL(url); }
      url = URL.createObjectURL(new Blob([svg()], { type: 'image/svg+xml' }));
      var a = el('a');
      a.href = url; a.download = 'letter-that-counts-itself.svg';
      document.body.appendChild(a); a.click(); a.remove();
    }
    function neu(knopf) {
      var t = brief.text;
      if (!t) { zTinte.set('the letter above has not loaded'); return; }
      var fehlt = Array.from(new Set(t.pre + t.post)).filter(function (q) { return q.trim() && !G[q]; });
      if (fehlt.length) { zTinte.set('no pen version of ' + fehlt.slice(0, 4).join(' ')); return; }
      if ((t.pre + t.post).length > 520) { zTinte.set('too long for one sheet'); return; }
      var ink = {}, strokes = {};
      Object.keys(G).forEach(function (q) { ink[q] = G[q].mm; strokes[q] = G[q].s.length; });
      knopf.disabled = true;
      zTinte.set('searching');
      s.ask({ kind: 'self', lang: t.lang, pre: t.pre, post: t.post, ink: { ink: ink, strokes: strokes }, limit: 180000 }, function (r) {
        if (r.progress) { zTinte.set(big(r.progress) + ' versions, ' + secs(r.ms)); return; }
        knopf.disabled = false;
        if (!r.items) { zTinte.set('none found, try again'); return; }
        var alt = sheet, altPlan = plan;
        sheet = { text: t.pre + ' ' + r.text + ' ' + t.post, items: r.items, mm: r.mm, st: r.st };
        plan = setze(sheet);
        if (!plan) { sheet = alt; plan = altPlan; zTinte.set('does not fit on one sheet'); return; }
        male(); stand();
      });
    }
    ende.push(beiBreite(stage, male));
    Promise.all([data(), glyphs()]).then(function (x) {
      if (!box.isConnected) { return; }
      G = x[1]; sheet = x[0].sheet;
      plan = setze(sheet);
      male(); stand();
    });
    return { end: function () { ende.forEach(function (f) { f(); }); if (url) { URL.revokeObjectURL(url); } } };
  }

  window.autogram = { letter: letter, wheel: wheel, pair: pair, paper: paper };
})();
