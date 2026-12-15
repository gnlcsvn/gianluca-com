// blots: ein kleines Spiel im Feed. Faller sinken in vier Spuren auf vier Zellen [===]; ein Tipp
// auf das Feld schiesst aus dem Werfer /_\ unten in der Mitte eine Kugel genau dorthin, wo sie
// platzt. Was der Knall trifft, platzt mit und knallt selbst (Ketten). Ab und zu faehrt oben ein
// Feger =====> vorbei: getroffen, wischt er das Feld zeilenweise leer. Sind alle vier Zellen weg,
// ist Schluss.
// Der Feed (js/feed.js, buildApp) laedt diese Datei, wenn der Post ins Bild kommt, und ruft
// window.feedApps.blots(feld) auf. Das Spiel steht in der Tafel (window.feedPlate): oben die
// Buehne (das Bild, quadratisch), darunter zwei Zeilen, Punkte und Bestwert.
// Alles ist getippt: der Bildschirm ist ein Raster aus 36 Spalten Courier-Zeichen (fillText in
// Geraetepixeln, Farben aus den CSS-Variablen). Das Spiel rechnet in eigenen, stetigen Punkten;
// erst beim Zeichnen landet etwas im Raster. Die Faller und der Feger stehen an ihrem wahren Ort
// (nicht im Raster), damit man sie ruhig verfolgen und genau treffen kann; Knalle, Funken,
// Ketten, Rauch und Schutt sind Rasterzeichen. Der Kern meldet, was geschieht (melde), das Bild
// macht daraus seine Effekte.
// Der Feed muss scrollbar bleiben: nur waehrend des Spiels nimmt die Leinwand den Finger
// (touch-action: none), in Ruhe, Pause und am Ende scrollt man darueber hinweg.
(function () {
  'use strict';

  var BREITE = 96;                         // logische Breite des Felds
  var SCHRITT = 1 / 120;                   // feste Zeitscheibe der Rechnung, s
  var BEST = 'feed-blots-best';

  // ---------- KERN-ANFANG: das Spiel ohne Bild und ohne Seite (auch fuer den Testspieler) ----------

  var SPUREN = [12, 36, 60, 84];           // Mitten der vier Spuren, dort stehen die Zellen
  var T0 = { tempo: 9, abstand: 1.8 };     // Anfang: ein Faller je 1.8 s, 9 Punkte je s
  var STUFE = 10;                          // s je Stufe
  var MEHR = { tempo: 1.12, abstand: 0.88 }, GRENZE = { tempo: 44, abstand: 0.28 };
  var KORN = 160;                          // Geschwindigkeit der Kugel, Punkte je s
  var KOERNER = 4, PAUSE = 0.12;           // hoechstens 4 unterwegs, 0.12 s zwischen zwei Schuessen
  var KNALL = { r: 9, dauer: 0.35 }, NACH = { r: 6, dauer: 0.25 };
  var WAGEN = { tempo: 22, von: 18, bis: 26, y: 14 };   // y: unter dem Knopf pause oben rechts
  var FEGEN = 0.07;                        // s zwischen zwei Fallern, wenn der Feger getroffen ist

  // Ein Spiel auf einem Feld von W x H Punkten. zufall() liefert 0..1, melde(art, was) meldet nach
  // aussen (Vibration, Anzeigen, Bild): 'schuss' {x, y}, 'knall' (der Knall selbst: x, y, R, rot),
  // 'pop' {x, y, n, nr, von: der Knall, der ihn traf, oder null}, 'boden' {x}, 'treffer'
  // {spur, x, y, nr}, 'wagen' {x, y, n}, 'ende'.
  function kern(W, H, zufall, melde) {
    var BODEN = H - 4;                     // die Bodenlinie
    var OBEN = BODEN - 13;                 // Oberkante der Zellen
    var FEDER = { x: 48, y: BODEN - 10 };  // Muendung des Werfers
    var g = {
      W: W, H: H, BODEN: BODEN, OBEN: OBEN, FEDER: FEDER,
      zeit: 0, punkte: 0, stufe: 0, vorbei: false, nr: 0,
      lebt: [true, true, true, true],
      tropfen: [], koerner: [], knalle: [],
      wagen: null, wagenUhr: WAGEN.von + zufall() * (WAGEN.bis - WAGEN.von),
      tropfUhr: 1.2, schussUhr: 0, neigung: 0, wackel: 0, fegen: null
    };

    function tempo() { return Math.min(GRENZE.tempo, T0.tempo * Math.pow(MEHR.tempo, g.stufe)); }
    function abstand() { return Math.max(GRENZE.abstand, T0.abstand * Math.pow(MEHR.abstand, g.stufe)); }

    // Ein neuer Faller: meist in eine Spur, deren Zelle noch lebt
    function tropfe() {
      var lebende = [], i, spur;
      for (i = 0; i < 4; i++) { if (g.lebt[i]) { lebende.push(i); } }
      spur = (lebende.length && zufall() < 0.8) ? lebende[Math.floor(zufall() * lebende.length)] : Math.floor(zufall() * 4);
      g.tropfen.push({
        x: SPUREN[spur] + Math.round(zufall() * 12 - 6), y: -7, spur: spur,
        v: tempo() * (0.92 + zufall() * 0.16), nr: g.nr++
      });
    }

    function knall(x, y, art, kette, rot) {
      var b = { x: x, y: y, R: art.r, dauer: art.dauer, t: 0, kette: kette, rot: rot };
      g.knalle.push(b);
      melde('knall', b);
    }

    // Ein Faller platzt: Punkte nach seinem Platz in der Kette, ein kleiner Knall
    function platze(d, kette, von) {
      var i = g.tropfen.indexOf(d);
      if (i < 0) { return; }
      g.tropfen.splice(i, 1);
      kette.n += 1;
      g.punkte += 10 * kette.n;
      melde('pop', { x: d.x, y: d.y + 3.5, n: kette.n, nr: d.nr, von: von || null });
      knall(d.x, d.y + 3.5, NACH, kette, true);
    }

    function wagenTreffer() {
      var liste = g.tropfen.slice().sort(function (a, b) { return b.y - a.y; }), w = g.wagen;
      g.wagen = null;
      g.fegen = { liste: liste, uhr: 0, kette: { n: 0 } };
      melde('wagen', { x: w.x + 4.5, y: w.y + 2.5, n: liste.length });
    }
    function amWagen(x, y, r) {
      var w = g.wagen;
      if (!w) { return false; }
      var nx = Math.max(w.x, Math.min(w.x + 9, x)), ny = Math.max(w.y, Math.min(w.y + 5, y));
      return (nx - x) * (nx - x) + (ny - y) * (ny - y) <= r * r;
    }

    // Schuss auf den Punkt x, y (logische Punkte). Gibt false zurueck, wenn der Werfer noch nicht kann.
    g.schiesse = function (x, y) {
      if (g.vorbei || g.koerner.length >= KOERNER || g.schussUhr > 0) { return false; }
      x = Math.max(1, Math.min(W - 2, x));
      y = Math.max(1, Math.min(FEDER.y - 3, y));
      var dx = x - FEDER.x, dy = y - FEDER.y, l = Math.sqrt(dx * dx + dy * dy) || 1;
      g.neigung = Math.max(-3, Math.min(3, Math.round(dx / Math.max(6, -dy) * 4)));
      g.koerner.push({ x: FEDER.x, y: FEDER.y, vx: dx / l * KORN, vy: dy / l * KORN, rest: l });
      g.schussUhr = PAUSE;
      melde('schuss', { x: x, y: y });
      return true;
    };

    g.schritt = function (dt) {
      var i, j, d, k, b, r, dx, dy, s;
      if (g.vorbei) { return; }
      g.zeit += dt;
      g.stufe = Math.floor(g.zeit / STUFE);
      g.schussUhr = Math.max(0, g.schussUhr - dt);
      g.wackel = Math.max(0, g.wackel - dt);

      g.tropfUhr -= dt;
      if (g.tropfUhr <= 0) { tropfe(); g.tropfUhr += abstand(); }

      // Der Feger
      if (g.wagen) {
        g.wagen.x += g.wagen.v * dt;
        if (g.wagen.x < -10 || g.wagen.x > W + 1) { g.wagen = null; }
      } else {
        g.wagenUhr -= dt;
        if (g.wagenUhr <= 0) {
          g.wagenUhr = WAGEN.von + zufall() * (WAGEN.bis - WAGEN.von);
          g.wagen = zufall() < 0.5 ? { x: -9, y: WAGEN.y, v: WAGEN.tempo } : { x: W, y: WAGEN.y, v: -WAGEN.tempo };
        }
      }

      // Fegen nach einem Treffer am Feger: ein Faller nach dem anderen, von unten
      if (g.fegen) {
        g.fegen.uhr -= dt;
        while (g.fegen && g.fegen.uhr <= 0) {
          d = g.fegen.liste.shift();
          if (d) { platze(d, g.fegen.kette, null); g.fegen.uhr += FEGEN; }
          if (!g.fegen.liste.length) { g.fegen = null; }
        }
      }

      // Faller sinken; unten zerstoeren sie eine lebende Zelle oder landen auf dem Boden
      for (i = g.tropfen.length - 1; i >= 0; i--) {
        d = g.tropfen[i];
        d.y += d.v * dt;
        if (g.lebt[d.spur] && d.y + 7 >= OBEN) {
          g.tropfen.splice(i, 1);
          g.lebt[d.spur] = false;
          g.wackel = 0.2;
          melde('treffer', { spur: d.spur, x: d.x, y: d.y + 3.5, nr: d.nr });
          if (!g.lebt[0] && !g.lebt[1] && !g.lebt[2] && !g.lebt[3]) { g.vorbei = true; melde('ende'); return; }
        } else if (d.y + 7 >= BODEN) {
          g.tropfen.splice(i, 1);
          melde('boden', { x: d.x });
        }
      }

      // Kugeln: platzen am Ziel, an einem Faller oder am Feger
      for (i = g.koerner.length - 1; i >= 0; i--) {
        k = g.koerner[i];
        s = Math.min(k.rest, KORN * dt);
        k.x += k.vx / KORN * s; k.y += k.vy / KORN * s; k.rest -= s;
        b = k.rest <= 0;
        for (j = 0; !b && j < g.tropfen.length; j++) {
          d = g.tropfen[j];
          if (k.x + 1 >= d.x - 3 && k.x - 1 <= d.x + 3 && k.y + 1 >= d.y - 1 && k.y - 1 <= d.y + 7) { b = true; }
        }
        if (!b && amWagen(k.x, k.y, 1.5)) { b = true; }
        if (b) { g.koerner.splice(i, 1); knall(k.x, k.y, KNALL, { n: 0 }, false); }
      }

      // Knalle wachsen schnell auf ihren Radius; was sie beruehren, platzt
      for (i = g.knalle.length - 1; i >= 0; i--) {
        b = g.knalle[i];
        b.t += dt;
        if (b.t >= b.dauer) { g.knalle.splice(i, 1); continue; }
        r = b.R * Math.min(1, b.t / 0.1);
        for (j = g.tropfen.length - 1; j >= 0; j--) {
          d = g.tropfen[j];
          if (!d) { continue; }
          dx = d.x - b.x; dy = d.y + 3.5 - b.y;
          if (dx * dx + dy * dy <= (r + 2) * (r + 2)) { platze(d, b.kette, b); }
        }
        if (amWagen(b.x, b.y, r)) { wagenTreffer(); }
      }
    };

    return g;
  }

  // ---------- KERN-ENDE ----------

  // ---------- Zeichen ----------

  var SPALTEN = 36;                        // 36 Spalten: die vier Spurmitten liegen genau auf Spaltenmitten
  var SCHRIFT = '"Courier Prime", "Courier New", Courier, monospace';
  var FORM = [['o'], ['(', '0', ')'], ['@'], ['{', '#', '}']];   // die Faller
  var ZELLE = '[===]';
  var RAMPE = ['.', '·', ':', '+', 'x', '*', '#', '@'];          // Dichte: leicht bis schwer
  var BRUCH = [',', '\'', '`', '.', ';', '"'];
  var FARBEN = ['matt', 'leise', 'tinte', 'blau', 'rot', 'flaeche'];
  var BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  function bay(x, y) { return (BAYER[((y & 3) << 2) | (x & 3)] + 0.5) / 16; }
  function hash(a, b) {
    var h = (a * 374761393 + b * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function richtung(vx, vy) {              // Zeichen fuer eine Bewegungsrichtung
    var w = Math.atan2(vy, vx) * 4 / Math.PI, k = ((Math.round(w) % 4) + 4) % 4;
    return ['-', '\\', '|', '/'][k];
  }
  function form(d) { return FORM[d.f !== undefined ? d.f : Math.floor(hash(d.nr * 31 + 7, 3) * 4)]; }

  function mount(box) {
    if (!box || !window.feedPlate) { return; }
    var tafel = window.feedPlate(box);
    var stage = tafel.stage;
    var cv = document.createElement('canvas');
    var ctx = cv.getContext('2d');
    var dunkel = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    var still = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var farbe = {};
    var H = BREITE;                               // Feldhoehe in Punkten
    var zustand = 'ruhe';                         // ruhe, spiel, pause, ende
    var g = null, lauf = 0, zuletzt = 0, rest = 0, sichtbar = true;
    var best = lies();

    // Raster: Breite und Hoehe in Geraetepixeln, Zellmass, Schrift; ZC ist die Zeile der Zellen, GR der Boden
    var dw = 0, dh = 0, cw = 10, rh = 17, fs = 16, Y0 = 0, ZEILEN = 0, ZC = 18, GR = 19;
    var zch = [], zfa = [], zpr = [], inv = [];
    // Bildzeit (laeuft mit dem Spiel, steht in der Pause) und was das Bild sich merkt
    var uhr = 0, endeT = -9, feuer = -9;
    var knalle = [], teile = [], ketten = [], zahlen = [], welle = null;
    var haufen = [], flecken = [], krater = [-99, -99, -99, -99], alt = [false, false, false, false], aufr = false;
    var i0;
    for (i0 = 0; i0 < SPALTEN; i0++) { haufen.push(0); flecken.push(-99); }

    function lies() {
      try { return parseInt(window.localStorage.getItem(BEST), 10) || 0; } catch (e) { return 0; }
    }
    function merke(n) {
      try { window.localStorage.setItem(BEST, String(n)); } catch (e) { /* ohne Speicher eben nicht */ }
    }
    function zwei(n) { return n < 10 ? '0' + n : String(n); }
    function ruhig() { return !!(still && still.matches); }
    function el(tag, className, text) {
      var e = document.createElement(tag);
      e.className = className;
      if (text) { e.textContent = text; }
      return e;
    }

    // ---------- Tafel: Buehne, Knoepfe, Zeilen ----------

    box.classList.add('bl');
    cv.className = 'bl__feld';
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', 'blots: typed characters fall in four lanes towards four cells. Tap where one is to burst it.');
    stage.appendChild(cv);

    var mitte = el('div', 'bl__mitte');
    var zeile = el('p', 'bl__zeile');
    var knopf = el('button', 'button bl__knopf', 'play');
    knopf.type = 'button';
    mitte.appendChild(zeile);
    mitte.appendChild(knopf);
    stage.appendChild(mitte);

    var halt = el('button', 'button bl__knopf bl__pause', 'pause');
    halt.type = 'button';
    stage.appendChild(halt);

    var punkte = tafel.row({ name: 'score', value: '0' });
    var bestZeile = tafel.row({ name: 'best', value: String(best) });
    var punkteName = punkte.el.querySelector('.plate__name');

    function anzeigen() {
      punkte.set(String(g ? g.punkte : 0));
      if (punkteName) { punkteName.textContent = g && zustand !== 'ruhe' ? 'score · level ' + zwei(g.stufe + 1) : 'score'; }
      bestZeile.set(String(best));
    }

    // Was jeweils zu sehen ist: Knopf in der Mitte, Zeile darueber, pause oben rechts
    function setze(z) {
      zustand = z;
      box.classList.toggle('bl--spiel', z === 'spiel');
      box.classList.toggle('bl--pause', z === 'pause');
      mitte.hidden = z === 'spiel';
      halt.hidden = z !== 'spiel';
      zeile.hidden = z !== 'ende';
      knopf.textContent = z === 'ruhe' ? 'play' : z === 'pause' ? 'resume' : 'again';
      anzeigen();
    }

    knopf.addEventListener('click', function () {
      if (zustand === 'pause') { weiter(); return; }
      neuesBild();
      g = kern(BREITE, H, Math.random, melde);
      setze('spiel');
      zuletzt = 0; rest = 0;
      laufe();
    });
    halt.addEventListener('click', function () { pause(); });

    function pause() {
      if (zustand !== 'spiel') { return; }
      setze('pause');
      halte();
      zeichne();
      knopf.focus({ preventScroll: true });
    }
    function weiter() {
      setze('spiel');
      zuletzt = 0; rest = 0;
      laufe();
    }

    function melde(art, o) {
      var v = function (ms) {          // Android: ein kleiner Ruck; erst nach einer echten Beruehrung erlaubt
        if (!navigator.vibrate || (navigator.userActivation && !navigator.userActivation.hasBeenActive)) { return; }
        try { navigator.vibrate(ms); } catch (e) { /* egal */ }
      };
      if (art === 'pop') { v(8); } else if (art === 'treffer') { v(30); }
      bild(art, o);
      if (art === 'ende') {
        var neu = g.punkte > best;
        if (neu) { best = g.punkte; merke(best); }
        zeile.textContent = 'score ' + g.punkte + ' · best ' + best + (neu && g.punkte ? ' · new best' : '');
        endeT = uhr;
        setze('ende');
        if (ruhig()) { knalle = []; teile = []; ketten = []; zahlen = []; welle = null; }
        zeichne();
      }
    }

    // ---------- Schuss: nur waehrend des Spiels, sofort beim Aufsetzen ----------

    cv.addEventListener('pointerdown', function (e) {
      if (zustand !== 'spiel' || e.button) { return; }
      e.preventDefault();
      var r = cv.getBoundingClientRect();
      if (!r.width) { return; }
      g.schiesse((e.clientX - r.left) / r.width * BREITE, (e.clientY - r.top) / r.height * H);
    });
    cv.addEventListener('contextmenu', function (e) { if (zustand === 'spiel') { e.preventDefault(); } });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && zustand === 'spiel') { pause(); }
    });
    document.addEventListener('visibilitychange', function () { if (document.hidden) { pause(); } });

    // ---------- Lauf: feste Zeitscheiben, nur waehrend des Spiels und solange zu sehen ----------
    // Nach dem Ende laufen die Effekte noch gut eine Sekunde aus, dann steht das Bild.

    function nachlauf() { return zustand === 'ende' && !ruhig() && uhr - endeT < 1.2; }
    function laufe() { if (!lauf && (zustand === 'spiel' || nachlauf())) { lauf = requestAnimationFrame(takt); } }
    function halte() { if (lauf) { cancelAnimationFrame(lauf); lauf = 0; } }
    function takt(t) {
      lauf = 0;
      if (zustand !== 'spiel' && !nachlauf()) { return; }
      var dt = zuletzt ? Math.min(0.1, (t - zuletzt) / 1000) : 0;
      zuletzt = t;
      if (zustand === 'spiel') {
        rest += dt;
        while (rest >= SCHRITT && zustand === 'spiel') { uhr += SCHRITT; g.schritt(SCHRITT); rest -= SCHRITT; }
      } else { uhr += dt; }
      bewege(dt);
      zeichne();
      anzeigen();
      laufe();
    }

    // ---------- Effekte: aus den Meldungen des Kerns, in Punkten des Felds ----------

    function zufall(a, b) { return a + Math.random() * (b - a); }
    function teil(o) { if (teile.length < 140) { teile.push(o); } }
    // k 0: Bruch (fliegt, faellt, bleibt als Schutt liegen), 1: Funke, 2: Glut, 3: Rauch
    function funken(x, y, n, v0, v1) {
      var i, w, v;
      for (i = 0; i < n; i++) {
        w = Math.random() * Math.PI * 2; v = zufall(v0, v1);
        teil({ k: 1, x: x, y: y, vx: Math.cos(w) * v, vy: Math.sin(w) * v, l: zufall(0.18, 0.4), L: 0.4 });
      }
    }
    function bruch(zs, x, y, c, n, hoch) {
      var i, m = (zs.length - 1) / 2;
      for (i = 0; i < zs.length; i++) {
        teil({ k: 0, x: x + (i - m) * 2.5, y: y, vx: (i - m) * 22 + zufall(-15, 15), vy: -zufall(30, 30 + hoch), l: 2, L: 2, z: zs[i], c: c });
      }
      for (i = 0; i < n; i++) {
        teil({ k: 0, x: x, y: y, vx: zufall(-35, 35), vy: -zufall(20, 20 + hoch), l: 2, L: 2, z: BRUCH[Math.floor(Math.random() * BRUCH.length)], c: 'leise' });
      }
    }
    // Was von einem Faller davonfliegt: nur seine Klammern, nie ein Zeichen, das selbst wie ein Faller aussieht
    function scherben(nr) {
      var f = form({ nr: nr });
      return f.length > 1 ? [f[0], f[2]] : [];
    }
    function glut(x, y, n) {
      var i, w, v;
      for (i = 0; i < n; i++) {
        w = -Math.PI / 2 + zufall(-1.1, 1.1); v = zufall(25, 55);
        teil({ k: 2, x: x, y: y, vx: Math.cos(w) * v, vy: Math.sin(w) * v, l: 2, L: 2 });
      }
    }
    function rauch(x, y, n, r1) {
      var i;
      for (i = 0; i < n; i++) {
        teil({ k: 3, x: x + zufall(-4, 4), y: y + zufall(-3, 2), vx: zufall(-3, 3), vy: -zufall(4, 9),
          l: zufall(0.7, 1.2), L: 1.2, r0: 2, r1: r1 + zufall(0, 2) });
      }
    }
    function knallBild(x, y, R, L, art) {
      knalle.push({ x: x, y: y, R: R, L: L, art: art, t0: uhr, s: Math.floor(Math.random() * 1000) });
    }

    function bild(art, o) {
      var l;
      if (art === 'schuss') { feuer = uhr; }
      else if (art === 'knall') {
        if (o.rot) { knallBild(o.x, o.y, o.R + 2, 0.3, 'nach'); }
        else { knallBild(o.x, o.y, o.R + 2, 0.4, 'korn'); funken(o.x, o.y, 4, 50, 110); }
      } else if (art === 'pop') {
        bruch(scherben(o.nr), o.x, o.y, 'leise', 1, 30);
        funken(o.x, o.y, 3, 40, 90);
        if (o.von && o.von.rot) { ketten.push({ ax: o.von.x, ay: o.von.y, bx: o.x, by: o.y, t0: uhr, s: Math.floor(Math.random() * 100) }); }
        if (o.n >= 2) { zahlen.push({ x: o.x, y: o.y, s: '+' + (10 * o.n), t0: uhr }); }
      } else if (art === 'boden') {
        l = Math.max(0, Math.min(SPALTEN - 1, spalte(o.x)));
        flecken[l] = uhr;
        haufen[l] = Math.min(4, haufen[l] + 1);
        knallBild(o.x, my(ZC), 5, 0.3, 'nach');
        funken(o.x, my(ZC), 2, 30, 60);
      } else if (art === 'treffer') {
        l = o.spur;
        krater[l] = uhr;
        bruch(ZELLE.split(''), SPUREN[l], my(ZC), 'blau', 3, 45);
        bruch(scherben(o.nr), o.x, o.y, 'leise', 1, 30);
        knallBild(SPUREN[l], my(ZC), 16, 0.55, 'gross');
        funken(SPUREN[l], my(ZC), 9, 60, 130);
        glut(SPUREN[l], my(ZC), 5);
        rauch(SPUREN[l], my(ZC) - 2, 3, 6);
      } else if (art === 'wagen') {
        bruch(['=', '=', '=', '=', '>'], o.x, o.y, 'blau', 2, 30);
        knallBild(o.x, o.y, 18, 0.5, 'blau');
        funken(o.x, o.y, 10, 60, 130);
        welle = { t0: uhr + 0.05, dauer: Math.max(0.3, Math.min(0.75, o.n * FEGEN + 0.1)) };
      }
    }

    // Ein neues Spiel: was vom alten liegt, loest sich auf, tote Zellen werden neu getippt
    function neuesBild() {
      var i;
      knalle = []; teile = []; ketten = []; zahlen = []; welle = null; feuer = -9;
      aufr = !!g;
      for (i = 0; i < 4; i++) { alt[i] = !!g && !g.lebt[i]; if (krater[i] > -99) { krater[i] = -10; } }
      for (i = 0; i < SPALTEN; i++) { if (flecken[i] > -99) { flecken[i] = -10; } }
      uhr = 0; endeT = -9;
    }

    function bewege(dt) {
      var i, p, c, f;
      for (i = teile.length - 1; i >= 0; i--) {
        p = teile[i];
        p.l -= dt;
        if (p.l <= 0) { teile.splice(i, 1); continue; }
        if (p.k === 0 || p.k === 2) {
          p.vy += 130 * dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
          if (p.x < 1 || p.x > BREITE - 1) { p.vx = -p.vx * 0.5; p.x = Math.max(1, Math.min(BREITE - 1, p.x)); }
          if (p.vy > 0 && p.y >= my(ZC)) {
            c = spalte(p.x);
            if (c >= 0 && c < SPALTEN) {
              if (p.k === 0) { haufen[c] = Math.min(4, haufen[c] + 1); } else { flecken[c] = uhr; }
            }
            teile.splice(i, 1);
          }
        } else if (p.k === 1) {
          f = Math.pow(0.93, dt * 60);
          p.vx *= f; p.vy *= f; p.vy += 30 * dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
        } else {
          p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.pow(0.98, dt * 60);
        }
      }
      for (i = knalle.length - 1; i >= 0; i--) { if (uhr - knalle[i].t0 > knalle[i].L) { knalle.splice(i, 1); } }
      for (i = ketten.length - 1; i >= 0; i--) { if (uhr - ketten[i].t0 > 0.35) { ketten.splice(i, 1); } }
      for (i = zahlen.length - 1; i >= 0; i--) { if (uhr - zahlen[i].t0 > 0.7) { zahlen.splice(i, 1); } }
      if (welle && uhr > welle.t0 + welle.dauer + 0.4) { welle = null; }
      for (i = 0; i < 4; i++) {                  // ein wenig Rauch aus einem frischen Krater
        if (krater[i] >= 0 && uhr - krater[i] > 0.4 && uhr - krater[i] < 2.4 && Math.random() < dt * 2.5) {
          teil({ k: 3, x: SPUREN[i] + zufall(-3, 3), y: my(ZC) - 1, vx: zufall(-2, 2), vy: -zufall(5, 9), l: 1, L: 1, r0: 1.5, r1: 4 });
        }
      }
      if (aufr && uhr >= 1.2) {
        aufr = false;
        for (i = 0; i < SPALTEN; i++) { haufen[i] = 0; flecken[i] = -99; }
        for (i = 0; i < 4; i++) { alt[i] = false; krater[i] = -99; }
      }
    }

    // ---------- Raster ----------

    // Feld <-> Geraetepixel <-> Raster
    function X(x) { return x / BREITE * dw; }
    function Y(y) { return y / H * dh; }
    function spalte(x) { return Math.floor(X(x) / cw); }
    function zeileVon(y) { return Math.floor((Y(y) - Y0) / rh); }
    function mx(c) { return (c + 0.5) * cw / dw * BREITE; }
    function my(z) { return (Y0 + (z + 0.5) * rh) / dh * H; }

    function zeilenY(z) { return Math.round(Y0 + z * rh + rh * 0.54); }
    function setz(c, z, zei, fa, pr) {
      if (c < 0 || z < 0 || c >= SPALTEN || z >= ZEILEN) { return; }
      var i = z * SPALTEN + c;
      if (pr >= zpr[i]) { zch[i] = zei; zfa[i] = fa; zpr[i] = pr; }
    }
    function text(c, z, s, fa, pr) { var i; for (i = 0; i < s.length; i++) { if (s.charAt(i) !== ' ') { setz(c + i, z, s.charAt(i), fa, pr); } } }
    // Unter einem frei stehenden Zeichen (Faller, Feger) bleibt das Raster leer
    function frei(px, py, n) {
      var c0 = Math.floor((px - n * cw / 2) / cw), c1 = Math.floor((px + n * cw / 2 - 1) / cw);
      var z0 = Math.floor((py - rh * 0.45 - Y0) / rh), z1 = Math.floor((py + rh * 0.45 - Y0) / rh), c, z;
      for (z = Math.max(0, z0); z <= Math.min(ZEILEN - 1, z1); z++) {
        for (c = Math.max(0, c0); c <= Math.min(SPALTEN - 1, c1); c++) { zch[z * SPALTEN + c] = ''; }
      }
    }

    function fuelle(s) {
      var t = uhr, n = SPALTEN * ZEILEN, i, j, k, c, z, p, b, a, e, d, rr, bw, x, y, fa, zei, u, R2, c0, z0, c1, z1, schr, sz;
      var weg = aufr ? Math.min(1, t / 1.1) : 0;
      for (i = 0; i < n; i++) { zch[i] = ''; zpr[i] = 0; inv[i] = 0; }

      // Grund: leise Spuren, der Boden, Schutt und Flecken
      for (k = 0; k < 4; k++) { c = spalte(SPUREN[k]); for (z = ZC - 2; z > 0; z -= 2) { setz(c, z, '.', 'matt', 1); } }
      for (c = 1; c < SPALTEN - 1; c++) {
        setz(c, GR, '_', 'leise', 1);
        if (flecken[c] > -99 && !(weg && bay(c, GR) < weg)) {
          if (t - flecken[c] < 0.5 && t >= flecken[c]) { setz(c, GR, '*', 'rot', 3); } else { setz(c, GR, '~', 'leise', 2); }
        }
        if (c % 2 === 0) { setz(c, GR + 1, '.', 'matt', 1); }
        k = haufen[c];
        if (k && !(weg && bay(c, ZC) < weg)) { setz(c, ZC, ['.', '.', ',', '_', '_'][k], 'matt', 2); }
      }

      // Rauch: duenner werdend
      for (i = 0; i < teile.length; i++) {
        p = teile[i];
        if (p.k !== 3) { continue; }
        a = 1 - p.l / p.L;
        rr = p.r0 + (p.r1 - p.r0) * Math.sqrt(a);
        for (z = zeileVon(p.y - rr); z <= zeileVon(p.y + rr); z++) {
          for (c = spalte(p.x - rr); c <= spalte(p.x + rr); c++) {
            d = Math.sqrt((mx(c) - p.x) * (mx(c) - p.x) + (my(z) - p.y) * (my(z) - p.y)) / rr;
            e = (1 - a) * (1 - d);
            if (d < 1 && bay(c, z) < e * 1.3) { setz(c, z, e > 0.45 ? ':' : e > 0.2 ? '·' : '.', 'leise', 3); }
          }
        }
      }

      // Zellen [===]; tote als Krater; nach "again" werden sie hinter einem Cursor neu getippt
      for (k = 0; k < 4; k++) {
        c = spalte(SPUREN[k]) - 2;
        a = t - k * 0.08;
        if (alt[k] && a >= 0) {
          j = Math.min(5, Math.floor(a / 0.8 * 6));
          text(c, ZC, ZELLE.slice(0, j), 'blau', 40);
          if (j < 5) { setz(c + j, ZC, '█', 'blau', 40); }
        } else if (s.lebt[k] && !alt[k]) {
          j = g ? Math.floor(t * 3 + k * 1.7) % 8 : 0;
          text(c, ZC, j === 1 ? '[#==]' : j === 2 ? '[=#=]' : j === 3 ? '[==#]' : ZELLE, 'blau', 40);
        } else {
          a = t - krater[k];
          if (a >= 0 && a < 2.5) {
            text(c + 1, ZC, (Math.floor(t * 8) % 2 ? '*·*' : '·*·'), 'rot', 40);
          } else { text(c + 1, ZC, '._.', 'leise', 40); }
          setz(c, ZC, '¨', 'blau', 40); setz(c + 4, ZC, '_', 'blau', 40);
        }
      }

      // Auspuff des Fegers
      if (s.wagen) {
        x = s.wagen.x + 4.5; j = s.wagen.v > 0 ? -1 : 1;
        c = spalte(x + j * 9.5); z = zeileVon(s.wagen.y + 2.5);
        setz(c, z, Math.floor(t * 8) % 2 ? '-' : '~', 'blau', 4);
        for (i = 1; i < 9; i++) { if (bay(c + j * i, z) < 1 - i / 9) { setz(c + j * i, z, i < 3 ? '-' : '.', 'leise', 3); } }
      }

      // Kugeln: Kopf und eine Spur aus Punkten
      for (i = 0; i < s.koerner.length; i++) {
        k = s.koerner[i];
        d = Math.sqrt((k.x - s.FEDER.x) * (k.x - s.FEDER.x) + (k.y - s.FEDER.y) * (k.y - s.FEDER.y));
        for (j = 1; j <= 6 && j * 3 < d; j++) {
          x = k.x - k.vx / KORN * 3 * j; y = k.y - k.vy / KORN * 3 * j;
          setz(spalte(x), zeileVon(y), j <= 2 ? '·' : j <= 4 ? '.' : '\'', j <= 2 ? 'tinte' : 'leise', 5);
        }
        setz(spalte(k.x), zeileVon(k.y), '•', 'tinte', 9);
      }

      // Teile: Bruch, Funken, Glut
      for (i = 0; i < teile.length; i++) {
        p = teile[i];
        c = spalte(p.x); z = zeileVon(p.y);
        if (p.k === 0) { setz(c, z, p.z, p.c, 8); }
        else if (p.k === 1) {
          a = p.l / p.L;
          if (a < 0.4 && hash(i, Math.floor(t * 60)) > a * 2.5) { continue; }
          zei = a > 0.55 ? richtung(p.vx, p.vy * cw / rh) : a > 0.3 ? '\'' : '.';
          setz(c, z, zei, a > 0.55 ? 'tinte' : 'leise', 9);
        } else if (p.k === 2) { setz(c, z, Math.floor(t * 15) % 2 ? '*' : '+', 'rot', 9); }
      }

      // Knalle: Energie je Rasterzelle, schwere Zeichen werden leichter; nur der erste Augenblick in Tinte
      for (i = 0; i < knalle.length; i++) {
        b = knalle[i];
        a = t - b.t0;
        if (a < 0) { continue; }
        u = Math.min(1, a / 0.1);                // waechst wie im Kern: in 0.1 s auf den vollen Radius
        rr = b.R * u;
        bw = 2.2 + 2.5 * (1 - u);
        R2 = b.R + 4;
        for (z = zeileVon(b.y - R2); z <= zeileVon(b.y + R2); z++) {
          if (z > GR || z < 0) { continue; }
          for (c = spalte(b.x - R2); c <= spalte(b.x + R2); c++) {
            if (c < 0 || c >= SPALTEN) { continue; }
            x = mx(c) - b.x; y = my(z) - b.y;
            d = Math.sqrt(x * x + y * y);
            if (a < 0.035 && b.art !== 'nach' && d < b.R * 0.3 && !ruhig()) { inv[z * SPALTEN + c] = 1; setz(c, z, d < 2.5 ? '@' : '#', 'flaeche', 20); continue; }
            e = Math.max(0, 1 - Math.abs(d - rr) / bw) * Math.pow(Math.max(0, 1 - a / b.L), 0.8);
            if (a < 0.15) { e = Math.max(e, (1 - d / (b.R * 0.45)) * (1 - a / 0.15) * 1.1); }
            e *= 0.75 + 0.5 * hash(c * 97 + z + b.s, Math.floor(t * 30));
            if (e < 0.15) { continue; }
            zei = RAMPE[Math.min(RAMPE.length - 1, Math.floor(e * RAMPE.length))];
            if (a < 0.08 && d < b.R * 0.5 && (b.art === 'gross' || a < 0.04)) { fa = 'rot'; }
            else if (b.art === 'blau') { fa = e > 0.35 ? 'blau' : 'leise'; }
            else { fa = e > 0.55 && a < 0.1 ? 'tinte' : 'leise'; }
            setz(c, z, zei, fa, 11 + Math.floor(e * 5));
          }
        }
      }

      // Kette: eine blaue Linie aus Zeichen vom einen Faller zum naechsten
      for (i = 0; i < ketten.length; i++) {
        b = ketten[i];
        a = t - b.t0;
        c0 = spalte(b.ax); z0 = zeileVon(b.ay); c1 = spalte(b.bx); z1 = zeileVon(b.by);
        schr = Math.max(Math.abs(c1 - c0), Math.abs(z1 - z0)) || 1;
        sz = richtung(c1 - c0, (z1 - z0) * rh / cw);
        for (j = 0; j <= schr; j++) {
          if (a > 0.12 && bay(j, i) < (a - 0.12) / 0.2) { continue; }
          setz(Math.round(c0 + (c1 - c0) * j / schr), Math.round(z0 + (z1 - z0) * j / schr), hash(j + b.s, Math.floor(t * 30)) < 0.2 ? '~' : sz, 'blau', 18);
        }
      }
      for (i = 0; i < zahlen.length; i++) {      // Punkte einer Kette, kurz daneben getippt
        b = zahlen[i];
        z = zeileVon(b.y) - 1 - (t - b.t0 > 0.35 ? 1 : 0);
        text(Math.max(0, Math.min(SPALTEN - b.s.length, spalte(b.x) - Math.floor(b.s.length / 2))), z, b.s, 'blau', 26);
      }

      // Welle nach dem Feger: das Feld wird zeilenweise neu geschrieben, von unten nach oben wie das Fegen
      if (welle) {
        for (z = 0; z < ZC; z++) {
          a = t - (welle.t0 + (ZC - 1 - z) / ZC * welle.dauer);
          if (a < 0 || a > SPALTEN * 0.0025 + 0.2) { continue; }
          j = Math.floor(a / 0.0025);            // der Cursor dieser Zeile
          if (j < SPALTEN) { setz(j, z, '█', 'blau', 30); }
          for (c = Math.min(j, SPALTEN) - 1; c >= 0; c--) {
            e = 1 - (a - c * 0.0025) / 0.2;
            if (e <= 0) { break; }
            if (bay(c, z) > e * 0.8) { continue; }
            setz(c, z, e > 0.75 ? '-' : e > 0.4 ? ':' : '.', e > 0.4 ? 'blau' : 'leise', 25);
          }
        }
      }

      // Unter Fallern und Feger bleibt das Raster leer: sie muessen immer lesbar sein
      for (i = 0; i < s.tropfen.length; i++) { d = s.tropfen[i]; frei(X(d.x), Y(d.y + 3), form(d).length + 0.6); }
      if (s.wagen) { frei(X(s.wagen.x + 4.5), Y(s.wagen.y + 2.5), 6.4); }
      x = X(s.FEDER.x);                         // der Werfer steht frei auf der Mitte, zwischen den Zellen
      frei(x, Y0 + (ZC + 0.5) * rh, 3.4);
      frei(x, Y0 + (ZC - 0.5) * rh, 2.4);
    }

    // ---------- Bild ----------

    function farben() {
      var s = getComputedStyle(box);
      ['papier', 'tinte', 'blau', 'rot', 'flaeche', 'leise', 'matt'].forEach(function (n) { farbe[n] = s.getPropertyValue('--' + n).trim(); });
    }

    // Die Szene. Ohne laufendes Spiel: das stille Bild (auch das Vorschaubild).
    function zeichne() {
      if (!farbe.tinte) { farben(); }
      if (!dw || !ZEILEN) { return; }
      var s = g || ruhebild(), n = SPALTEN * ZEILEN, i, k, c, z, d, f, px, py, ty, zz, m, wz;
      fuelle(s);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = farbe.flaeche;
      ctx.fillRect(0, 0, dw, dh);
      ctx.fillStyle = farbe.tinte;               // umgekehrte Zellen: ein Augenblick Blitz
      for (i = 0; i < n; i++) {
        if (inv[i]) { c = i % SPALTEN; z = Math.floor(i / SPALTEN); ctx.fillRect(Math.round(c * cw), Math.round(Y0 + z * rh), Math.round((c + 1) * cw) - Math.round(c * cw), Math.ceil(rh)); }
      }
      ctx.font = fs + 'px ' + SCHRIFT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (k = 0; k < FARBEN.length; k++) {
        ctx.fillStyle = farbe[FARBEN[k]];
        for (i = 0; i < n; i++) {
          if (!zch[i] || zfa[i] !== FARBEN[k]) { continue; }
          c = i % SPALTEN; z = Math.floor(i / SPALTEN);
          if (zch[i] === '█') { ctx.fillRect(Math.round(c * cw), Math.round(Y0 + z * rh + rh * 0.12), Math.round(cw), Math.round(rh * 0.76)); continue; }
          ctx.fillText(zch[i], (c + 0.5) * cw, zeilenY(z));
        }
      }

      // Frei stehend: die Spuren der Faller (nur wo das Raster leer ist), der Feger, die Faller
      for (i = 0; i < s.tropfen.length; i++) {
        d = s.tropfen[i];
        px = X(d.x); py = Y(d.y + 3);
        m = d.v > 16 ? 3 : 2;
        for (k = 1; k <= m; k++) {
          ty = py - rh * (0.15 + 0.62 * k);
          zz = Math.floor((ty - Y0) / rh); c = Math.floor(px / cw);
          if (zz >= 0 && zz < ZEILEN && c >= 0 && c < SPALTEN && zch[zz * SPALTEN + c]) { continue; }
          ctx.fillStyle = k < 3 ? farbe.leise : farbe.matt;
          ctx.fillText(k === 1 ? ':' : k === 2 ? '·' : '.', px, Math.round(ty));
        }
      }
      // Werfer /_\ mit ^; nach einem Schuss zeigt ein Strich kurz zum Ziel, beim Schuss ein Blitz
      px = X(s.FEDER.x);
      ctx.fillStyle = farbe.blau;
      ctx.fillText('/', px - cw, zeilenY(ZC)); ctx.fillText('_', px, zeilenY(ZC)); ctx.fillText('\\', px + cw, zeilenY(ZC));
      if (uhr - feuer < 0.06 && uhr >= feuer) {
        ctx.fillStyle = farbe.tinte;
        ctx.fillText('*', px, zeilenY(ZC - 1)); ctx.fillText('\'', px, zeilenY(ZC - 2));
      } else {
        ctx.fillText('^', px, zeilenY(ZC - 1));
        if (uhr - feuer < 0.6 && s.neigung) { ctx.fillStyle = farbe.tinte; ctx.fillText(s.neigung > 0 ? '/' : '\\', px + (s.neigung > 0 ? 0.8 : -0.8) * cw, zeilenY(ZC - 1)); }
      }
      if (s.wagen) {
        wz = s.wagen.v > 0 ? '=====>' : '<=====';
        px = X(s.wagen.x + 4.5); py = Math.round(Y(s.wagen.y + 2.5) + rh * 0.04);
        ctx.fillStyle = farbe.blau;
        for (k = 0; k < 6; k++) { ctx.fillText(wz.charAt(k), px + (k - 2.5) * cw, py); }
      }
      ctx.font = 'bold ' + fs + 'px ' + SCHRIFT;
      ctx.fillStyle = farbe.tinte;
      for (i = 0; i < s.tropfen.length; i++) {
        d = s.tropfen[i];
        f = form(d);
        px = X(d.x); py = Math.round(Y(d.y + 3) + rh * 0.04);
        for (k = 0; k < f.length; k++) { ctx.fillText(f[k], px + (k - (f.length - 1) / 2) * cw, py); }
      }

      // Ein Treffer laesst das Feld kurz wackeln
      cv.style.transform = (zustand === 'spiel' && s.wackel > 0 && !ruhig())
        ? 'translate(' + (Math.random() < 0.5 ? -2 : 2) + 'px, ' + (Math.random() < 0.5 ? -1 : 1) + 'px)' : '';
    }

    // Das stille Bild: vier Zellen, der Werfer, drei Faller in der Luft
    function ruhebild() {
      return {
        FEDER: { x: 48, y: H - 14 }, lebt: [true, true, true, true], neigung: 0, wagen: null, koerner: [], wackel: 0,
        tropfen: [{ x: 15, y: Math.round(H * 0.17), v: 9, f: 1 }, { x: 82, y: Math.round(H * 0.31), v: 9, f: 3 }, { x: 34, y: Math.round(H * 0.55), v: 9, f: 0 }]
      };
    }

    // Groesse: die Leinwand deckt die Buehne in Geraetepixeln; 36 Spalten, die Schrift so gross, wie
    // eine Spalte breit ist; die Zeile der Zellen beginnt genau an ihrer Oberkante im Kern
    function groesse() {
      var w = stage.clientWidth, h = stage.clientHeight, dpr = Math.min(3, window.devicePixelRatio || 1), m, i, n;
      if (!w || !h) { return; }
      if (!g) { H = Math.max(96, Math.min(110, Math.round(BREITE * h / w))); }
      dw = Math.round(w * dpr); dh = Math.round(h * dpr);
      if (cv.width !== dw || cv.height !== dh) { cv.width = dw; cv.height = dh; }
      cw = dw / SPALTEN;
      ctx.font = '100px ' + SCHRIFT;
      m = ctx.measureText('M').width / 100 || 0.6;
      fs = Math.max(6, Math.floor(cw / m * 0.98));
      rh = fs * 1.04;
      ZC = Math.ceil(Y(H - 17) / rh - 1e-6);
      Y0 = Y(H - 17) - ZC * rh;
      GR = ZC + 1;
      ZEILEN = Math.ceil((dh - Y0) / rh);
      n = SPALTEN * ZEILEN;
      zch.length = 0; zfa.length = 0; zpr.length = 0; inv.length = 0;
      for (i = 0; i < n; i++) { zch.push(''); zfa.push(''); zpr.push(0); inv.push(0); }
      zeichne();
    }

    function neueFarben() { farben(); zeichne(); }
    if (dunkel) {
      if (dunkel.addEventListener) { dunkel.addEventListener('change', neueFarben); } else if (dunkel.addListener) { dunkel.addListener(neueFarben); }
    }

    // Weniger als die Haelfte des Posts zu sehen: Pause
    if (window.IntersectionObserver) {
      new IntersectionObserver(function (es) {
        sichtbar = es[0].intersectionRatio >= 0.5;
        if (!sichtbar) { pause(); }
      }, { threshold: [0, 0.5, 1] }).observe(stage);
    }
    if (window.ResizeObserver) { new ResizeObserver(groesse).observe(stage); }
    else { window.addEventListener('resize', groesse); }

    setze('ruhe');
    groesse();
    return { pause: pause };   // feed.js: eine andere App bekommt das Vollbild
  }

  window.feedApps = window.feedApps || {};
  window.feedApps.blots = mount;
})();
