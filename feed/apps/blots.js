// blots: ein kleines Spiel im Feed. Rote Tintentropfen fallen auf vier blaue Quadrate; ein Tipp
// auf das Feld schiesst aus der Feder unten in der Mitte ein Tintenkorn dorthin, wo es platzt.
// Was der Knall trifft, platzt mit und knallt selbst (Ketten). Ab und zu faehrt oben ein blauer
// Wagen vorbei: getroffen, platzen alle fallenden Tropfen. Sind alle vier Quadrate weg, ist Schluss.
// Der Feed (js/feed.js, buildApp) laedt diese Datei, wenn der Post ins Bild kommt, und ruft
// window.feedApps.blots(feld) auf. Das Spiel steht in der Tafel (window.feedPlate): oben die
// Buehne (das Bild, quadratisch), darunter zwei Zeilen, Punkte und Bestwert.
// Gezeichnet wird in grossen Pixeln: ein logisches Feld von 96 Punkten Breite, ganzzahlig auf
// Geraetepixel vergroessert, nur mit fillRect in den Farben der Seite (aus den CSS-Variablen).
// Der Feed muss scrollbar bleiben: nur waehrend des Spiels nimmt die Leinwand den Finger
// (touch-action: none), in Ruhe, Pause und am Ende scrollt man darueber hinweg.
(function () {
  'use strict';

  var BREITE = 96;                         // logische Breite des Felds
  var SCHRITT = 1 / 120;                   // feste Zeitscheibe der Rechnung, s
  var BEST = 'feed-blots-best';

  // ---------- KERN-ANFANG: das Spiel ohne Bild und ohne Seite (auch fuer den Testspieler) ----------

  var SPUREN = [12, 36, 60, 84];           // Mitten der vier Spuren, dort stehen die Quadrate
  var T0 = { tempo: 9, abstand: 1.8 };     // Anfang: ein Tropfen je 1.8 s, 9 Punkte je s
  var STUFE = 10;                          // s je Stufe
  var MEHR = { tempo: 1.12, abstand: 0.88 }, GRENZE = { tempo: 44, abstand: 0.28 };
  var KORN = 160;                          // Geschwindigkeit des Tintenkorns, Punkte je s
  var KOERNER = 4, PAUSE = 0.12;           // hoechstens 4 unterwegs, 0.12 s zwischen zwei Schuessen
  var KNALL = { r: 9, dauer: 0.35 }, NACH = { r: 6, dauer: 0.25 };
  var WAGEN = { tempo: 22, von: 18, bis: 26, y: 14 };   // y: unter dem Knopf pause oben rechts
  var FEGEN = 0.07;                        // s zwischen zwei Tropfen, wenn der Wagen getroffen ist

  // Ein Spiel auf einem Feld von W x H Punkten. zufall() liefert 0..1, melde(art) meldet
  // 'pop', 'treffer', 'wagen' und 'ende' nach aussen (Vibration, Anzeigen).
  function kern(W, H, zufall, melde) {
    var BODEN = H - 4;                     // die Bodenlinie
    var OBEN = BODEN - 13;                 // Oberkante der Quadrate (ein Punkt Luft ueber dem Boden)
    var FEDER = { x: 48, y: BODEN - 10 };  // Spitze der Feder
    var g = {
      W: W, H: H, BODEN: BODEN, OBEN: OBEN, FEDER: FEDER,
      zeit: 0, punkte: 0, stufe: 0, vorbei: false,
      lebt: [true, true, true, true], kleckse: [null, null, null, null],
      tropfen: [], koerner: [], knalle: [], teile: [], flecken: [],
      wagen: null, wagenUhr: WAGEN.von + zufall() * (WAGEN.bis - WAGEN.von),
      tropfUhr: 1.2, schussUhr: 0, neigung: 0, wackel: 0, blitz: 0, fegen: null
    };

    function tempo() { return Math.min(GRENZE.tempo, T0.tempo * Math.pow(MEHR.tempo, g.stufe)); }
    function abstand() { return Math.max(GRENZE.abstand, T0.abstand * Math.pow(MEHR.abstand, g.stufe)); }

    // Ein neuer Tropfen: meist in eine Spur, deren Quadrat noch lebt
    function tropfe() {
      var lebende = [], i, spur;
      for (i = 0; i < 4; i++) { if (g.lebt[i]) { lebende.push(i); } }
      spur = (lebende.length && zufall() < 0.8) ? lebende[Math.floor(zufall() * lebende.length)] : Math.floor(zufall() * 4);
      g.tropfen.push({
        x: SPUREN[spur] + Math.round(zufall() * 12 - 6), y: -7, spur: spur,
        v: tempo() * (0.92 + zufall() * 0.16)
      });
    }

    function knall(x, y, art, kette, rot) {
      g.knalle.push({ x: x, y: y, R: art.r, dauer: art.dauer, t: 0, kette: kette, rot: rot });
    }

    // Ein Tropfen platzt: Punkte nach seinem Platz in der Kette, Splitter, ein kleiner Knall
    function platze(d, kette) {
      var i = g.tropfen.indexOf(d), n, k, w;
      if (i < 0) { return; }
      g.tropfen.splice(i, 1);
      kette.n += 1;
      g.punkte += 10 * kette.n;
      n = 6 + Math.floor(zufall() * 5);
      for (k = 0; k < n; k++) {
        w = zufall() * Math.PI * 2;
        g.teile.push({ x: d.x, y: d.y + 3, vx: Math.cos(w) * (12 + zufall() * 26), vy: Math.sin(w) * (12 + zufall() * 26) - 10, t: 0, dauer: 0.35 + zufall() * 0.3 });
      }
      knall(d.x, d.y + 3.5, NACH, kette, true);
      melde('pop');
    }

    function wagenTreffer() {
      var liste = g.tropfen.slice().sort(function (a, b) { return b.y - a.y; });
      g.wagen = null;
      g.blitz = 0.16;
      g.fegen = { liste: liste, uhr: 0, kette: { n: 0 } };
      melde('wagen');
    }
    function amWagen(x, y, r) {
      var w = g.wagen;
      if (!w) { return false; }
      var nx = Math.max(w.x, Math.min(w.x + 9, x)), ny = Math.max(w.y, Math.min(w.y + 5, y));
      return (nx - x) * (nx - x) + (ny - y) * (ny - y) <= r * r;
    }

    // Schuss auf den Punkt x, y (logische Punkte). Gibt false zurueck, wenn die Feder noch nicht kann.
    g.schiesse = function (x, y) {
      if (g.vorbei || g.koerner.length >= KOERNER || g.schussUhr > 0) { return false; }
      x = Math.max(1, Math.min(W - 2, x));
      y = Math.max(1, Math.min(FEDER.y - 3, y));
      var dx = x - FEDER.x, dy = y - FEDER.y, l = Math.sqrt(dx * dx + dy * dy) || 1;
      g.neigung = Math.max(-3, Math.min(3, Math.round(dx / Math.max(6, -dy) * 4)));
      g.koerner.push({ x: FEDER.x, y: FEDER.y, vx: dx / l * KORN, vy: dy / l * KORN, rest: l });
      g.schussUhr = PAUSE;
      return true;
    };

    g.schritt = function (dt) {
      var i, j, d, k, b, r, dx, dy, p, s;
      if (g.vorbei) { return; }
      g.zeit += dt;
      g.stufe = Math.floor(g.zeit / STUFE);
      g.schussUhr = Math.max(0, g.schussUhr - dt);
      g.wackel = Math.max(0, g.wackel - dt);
      g.blitz = Math.max(0, g.blitz - dt);

      g.tropfUhr -= dt;
      if (g.tropfUhr <= 0) { tropfe(); g.tropfUhr += abstand(); }

      // Der Wagen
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

      // Fegen nach einem Treffer am Wagen: ein Tropfen nach dem anderen
      if (g.fegen) {
        g.fegen.uhr -= dt;
        while (g.fegen && g.fegen.uhr <= 0) {
          d = g.fegen.liste.shift();
          if (d) { platze(d, g.fegen.kette); g.fegen.uhr += FEGEN; }
          if (!g.fegen.liste.length) { g.fegen = null; }
        }
      }

      // Tropfen fallen; unten zerstoeren sie ein lebendes Quadrat oder hinterlassen einen Fleck
      for (i = g.tropfen.length - 1; i >= 0; i--) {
        d = g.tropfen[i];
        d.y += d.v * dt;
        if (g.lebt[d.spur] && d.y + 7 >= OBEN) {
          g.tropfen.splice(i, 1);
          g.lebt[d.spur] = false;
          g.kleckse[d.spur] = klecks(SPUREN[d.spur], d.x);
          g.wackel = 0.2;
          melde('treffer');
          if (!g.lebt[0] && !g.lebt[1] && !g.lebt[2] && !g.lebt[3]) { g.vorbei = true; melde('ende'); return; }
        } else if (d.y + 7 >= BODEN) {
          g.tropfen.splice(i, 1);
          for (k = -1; k <= 1; k++) { g.flecken.push({ x: d.x + k + (zufall() < 0.5 ? 0 : 1) - 1, y: BODEN - 1 }); }
          if (zufall() < 0.6) { g.flecken.push({ x: d.x - 1 + Math.floor(zufall() * 3), y: BODEN - 2 }); }
          if (g.flecken.length > 90) { g.flecken.splice(0, g.flecken.length - 90); }
        }
      }

      // Tintenkoerner: platzen am Ziel, an einem Tropfen oder am Wagen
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
          if (dx * dx + dy * dy <= (r + 2) * (r + 2)) { platze(d, b.kette); }
        }
        if (amWagen(b.x, b.y, r)) { wagenTreffer(); }
      }

      for (i = g.teile.length - 1; i >= 0; i--) {
        p = g.teile[i];
        p.t += dt;
        if (p.t >= p.dauer) { g.teile.splice(i, 1); continue; }
        p.vy += 70 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
    };

    // Rote Spritzer, wo ein Quadrat war; sie bleiben liegen
    function klecks(mitte, x) {
      var px = [], n = 26 + Math.floor(zufall() * 8), i, a, r;
      for (i = 0; i < n; i++) {
        a = zufall() * Math.PI;
        r = Math.pow(zufall(), 0.7) * 7;
        px.push([Math.round(x + Math.cos(a) * r * 1.3), Math.round(BODEN - 1 - Math.sin(a) * r * 0.8)]);
      }
      for (i = -5; i <= 5; i++) { if (zufall() < 0.75) { px.push([mitte + i, BODEN - 1]); } }
      return px;
    }

    return g;
  }

  // ---------- KERN-ENDE ----------

  // Handgemachte Sprites: jedes # ist ein Pixel
  var TROPFEN = ['..#..', '.###.', '.###.', '#####', '#####', '#####', '.###.'];
  var FEDERBILD = ['..#..', '..#..', '.###.', '.###.', '.###.', '#####', '#####', '.###.', '#####'];
  var WAGENBILD = ['#########', '#.#...#.#', '#########', '...###...', '....#....'];
  // Die Quadrate wie geplottet: jede Seite ein Strich, einer davon ein Pixel ueber sein Ende hinaus
  var UEBER = [[[12, 11]], [[0, -1]], [[-1, 0]], [[11, 12]]];

  function mount(box) {
    if (!box || !window.feedPlate) { return; }
    var tafel = window.feedPlate(box);
    var stage = tafel.stage;
    var cv = document.createElement('canvas');
    var ctx = cv.getContext('2d');
    var dunkel = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    var still = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var farbe = {};
    var H = BREITE, mass = 1;                     // Feldhoehe und Geraetepixel je logischem Punkt
    var zustand = 'ruhe';                         // ruhe, spiel, pause, ende
    var g = null, lauf = 0, zuletzt = 0, rest = 0, sichtbar = true;
    var best = lies();

    function lies() {
      try { return parseInt(window.localStorage.getItem(BEST), 10) || 0; } catch (e) { return 0; }
    }
    function merke(n) {
      try { window.localStorage.setItem(BEST, String(n)); } catch (e) { /* ohne Speicher eben nicht */ }
    }
    function zwei(n) { return n < 10 ? '0' + n : String(n); }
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
    cv.setAttribute('aria-label', 'blots: red ink drops fall towards four blue squares. Tap where a drop is to burst it.');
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

    function melde(art) {
      var v = function (ms) {          // Android: ein kleiner Ruck; erst nach einer echten Beruehrung erlaubt
        if (!navigator.vibrate || (navigator.userActivation && !navigator.userActivation.hasBeenActive)) { return; }
        try { navigator.vibrate(ms); } catch (e) { /* egal */ }
      };
      if (art === 'pop') { v(8); } else if (art === 'treffer') { v(30); }
      else if (art === 'ende') {
        var neu = g.punkte > best;
        if (neu) { best = g.punkte; merke(best); }
        zeile.textContent = 'score ' + g.punkte + ' · best ' + best + (neu && g.punkte ? ' · new best' : '');
        setze('ende');
        halte();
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

    function laufe() { if (!lauf && zustand === 'spiel') { lauf = requestAnimationFrame(takt); } }
    function halte() { if (lauf) { cancelAnimationFrame(lauf); lauf = 0; } }
    function takt(t) {
      lauf = 0;
      if (zustand !== 'spiel') { return; }
      var dt = zuletzt ? Math.min(0.1, (t - zuletzt) / 1000) : 0;
      zuletzt = t;
      rest += dt;
      while (rest >= SCHRITT && zustand === 'spiel') { g.schritt(SCHRITT); rest -= SCHRITT; }
      if (zustand !== 'spiel') { return; }
      zeichne();
      anzeigen();
      lauf = requestAnimationFrame(takt);
    }

    // ---------- Bild ----------

    function farben() {
      var s = getComputedStyle(box);
      ['papier', 'tinte', 'blau', 'rot', 'flaeche'].forEach(function (n) { farbe[n] = s.getPropertyValue('--' + n).trim(); });
    }
    function px(x, y, w, h) { ctx.fillRect(Math.round(x), Math.round(y), w || 1, h || 1); }
    function sprite(bild, x, y, neigung) {
      var i, j, n = bild.length, dx;
      for (i = 0; i < n; i++) {
        dx = neigung ? Math.round(neigung * (n - 1 - i) / (n - 1)) : 0;
        for (j = 0; j < bild[i].length; j++) { if (bild[i].charAt(j) === '#') { px(x + j + dx, y + i); } }
      }
    }
    function quadrat(i, x, y) {
      var u = UEBER[i], k;
      ctx.fillRect(x, y, 12, 1); ctx.fillRect(x, y + 11, 12, 1);
      ctx.fillRect(x, y, 1, 12); ctx.fillRect(x + 11, y, 1, 12);
      for (k = 0; k < u.length; k++) { ctx.fillRect(x + u[k][0], y + u[k][1], 1, 1); }
    }
    function ring(x, y, r, duenn) {
      var n = Math.max(8, Math.round(Math.PI * 2 * r)), k, w;
      for (k = 0; k < n; k++) {
        if (duenn && k % 2) { continue; }
        w = k / n * Math.PI * 2;
        px(x + Math.cos(w) * r - 0.5, y + Math.sin(w) * r - 0.5);
      }
    }

    // Die Szene. Ohne laufendes Spiel: das stille Bild (auch das Vorschaubild).
    function zeichne() {
      if (!farbe.tinte) { farben(); }
      var s = g || ruhebild(), i, d, k, b, r, w, a;
      ctx.setTransform(mass, 0, 0, mass, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = farbe.flaeche;
      ctx.fillRect(0, 0, BREITE, H);

      if (s.blitz > 0) {                         // Blitz: ein Raster blauer Punkte ueber dem Feld
        ctx.fillStyle = farbe.blau;
        for (i = 0; i < H; i += 2) { for (k = (i / 2) % 2; k < BREITE; k += 2) { ctx.fillRect(k, i, 1, 1); } }
      }

      ctx.fillStyle = farbe.tinte;               // Boden
      ctx.fillRect(2, s.BODEN, BREITE - 4, 1);

      for (i = 0; i < 4; i++) {
        if (s.lebt[i]) { ctx.fillStyle = farbe.blau; quadrat(i, SPUREN[i] - 6, s.OBEN); }
        else if (s.kleckse[i]) {
          ctx.fillStyle = farbe.blau;            // vom Quadrat bleibt ein Stueck Unterkante
          ctx.fillRect(SPUREN[i] - 6, s.BODEN - 1, 3, 1); ctx.fillRect(SPUREN[i] + 3, s.BODEN - 1, 3, 1);
          ctx.fillStyle = farbe.rot;
          for (k = 0; k < s.kleckse[i].length; k++) { px(s.kleckse[i][k][0], s.kleckse[i][k][1]); }
        }
      }
      ctx.fillStyle = farbe.rot;
      for (i = 0; i < s.flecken.length; i++) { px(s.flecken[i].x, s.flecken[i].y); }

      ctx.fillStyle = farbe.tinte;               // die Feder, zum letzten Schuss geneigt
      sprite(FEDERBILD, 46, s.BODEN - 9, s.neigung);

      if (s.wagen) { ctx.fillStyle = farbe.blau; sprite(WAGENBILD, s.wagen.x, s.wagen.y); }

      ctx.fillStyle = farbe.rot;
      for (i = 0; i < s.tropfen.length; i++) { d = s.tropfen[i]; sprite(TROPFEN, d.x - 2, d.y); }
      for (i = 0; i < s.teile.length; i++) { px(s.teile[i].x, s.teile[i].y); }

      for (i = 0; i < s.knalle.length; i++) {
        b = s.knalle[i];
        a = b.t / b.dauer;
        r = b.R * Math.min(1, b.t / 0.1);
        ctx.fillStyle = b.rot ? farbe.rot : farbe.tinte;
        ring(b.x, b.y, r, a > 0.6);
        if (a < 0.6) {                           // Strahlen nach innen, solange er frisch ist
          for (k = 0; k < 8; k++) {
            w = k / 8 * Math.PI * 2 + 0.4;
            px(b.x + Math.cos(w) * r * 0.5 - 0.5, b.y + Math.sin(w) * r * 0.5 - 0.5);
          }
        }
      }

      ctx.fillStyle = farbe.tinte;               // Koerner mit einer gepunkteten Spur
      for (i = 0; i < s.koerner.length; i++) {
        k = s.koerner[i];
        px(k.x - 1, k.y - 1, 2, 2);
        px(k.x - k.vx / KORN * 5, k.y - k.vy / KORN * 5);
        px(k.x - k.vx / KORN * 9, k.y - k.vy / KORN * 9);
      }

      // Ein Treffer laesst das Feld kurz wackeln
      cv.style.transform = (zustand === 'spiel' && s.wackel > 0 && !(still && still.matches))
        ? 'translate(' + (Math.random() < 0.5 ? -2 : 2) + 'px, ' + (Math.random() < 0.5 ? -1 : 1) + 'px)' : '';
    }

    // Das stille Bild: vier Quadrate, die Feder, drei Tropfen in der Luft
    function ruhebild() {
      return {
        BODEN: H - 4, OBEN: H - 17, lebt: [true, true, true, true], kleckse: [], flecken: [], neigung: 0,
        wagen: null, teile: [], knalle: [], koerner: [], blitz: 0, wackel: 0,
        tropfen: [{ x: 15, y: Math.round(H * 0.17) }, { x: 82, y: Math.round(H * 0.29) }, { x: 31, y: Math.round(H * 0.57) }]
      };
    }

    // Groesse: das Feld so gross, wie ganze Geraetepixel je Punkt auf die Buehne passen, mittig
    function groesse() {
      var w = stage.clientWidth, h = stage.clientHeight, dpr = window.devicePixelRatio || 1;
      if (!w || !h) { return; }
      if (!g) { H = Math.max(96, Math.min(110, Math.round(BREITE * h / w))); }
      mass = Math.max(1, Math.floor(Math.min(w * dpr / BREITE, h * dpr / H)));
      if (cv.width !== BREITE * mass || cv.height !== H * mass) { cv.width = BREITE * mass; cv.height = H * mass; }
      cv.style.width = (BREITE * mass / dpr) + 'px';
      cv.style.height = (H * mass / dpr) + 'px';
      cv.style.left = ((w - BREITE * mass / dpr) / 2) + 'px';
      cv.style.top = ((h - H * mass / dpr) / 2) + 'px';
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
  }

  window.feedApps = window.feedApps || {};
  window.feedApps.blots = mount;
})();
