// z-fighting als Post: die Enneper-Flaeche (Werk 06) kaempft mit ihrer eigenen Kopie um die Tiefe.
// Der Kern ist aus zf.js des Projekts gnlcsvn/z-fighting uebernommen (Netz, Kopie, Tiefenpuffer
// mit begrenzter Genauigkeit, 3d- und Plotter-Ansicht), ohne Rahmen, AR, Regler und andere Formen.
// Der Feed (js/feed.js, buildApp) laedt diese Datei erst, wenn der Post ins Bild kommt, und ruft
// window.feedApps['z-fighting'](feld) auf. Die Flaeche dreht sich von selbst; zwischen 3d und
// plotter wechselt nur, wer den Schalter umlegt. Wie auf der Projektseite greift man sie und
// dreht sie im Raum: mit der Maus in jede Richtung; mit dem Finger seitwaerts wischen oder kurz
// halten und ziehen,
// waehrend schnelles senkrechtes Wischen die Seite scrollt (Einzelheiten unten bei "Finger").
// Sie steht in der Tafel (window.feedPlate in js/feed.js): die Flaeche fuellt die Buehne, darunter
// vier Zeilen, jede ein Griff: "turn" dreht sie (das Band laeuft mit, wenn sie sich von selbst
// dreht), "depth buffer" und "copy rotated" sind die beiden Regler der Projektseite, die den Kampf
// entscheiden (weniger Bit, mehr Streifen; je naeher die Kopie, desto mehr Streifen), als Schieber
// mit Grenzen, und "view" ist ein Schalter zwischen 3d und plot.
(function () {
  'use strict';
  var PI = Math.PI;
  var BLAU = '#2d3c96', ROT = '#d7463c', FARBE = [[45, 60, 150], [215, 70, 60]], PAPIER = [251, 250, 247];
  var NEAR = 6, FAR = 400, GRAD = 1, TOL = 4e-3, DIST = 75.6, RADIUS = 23.5, GROESSE = 22, HUB = 12;
  var N = 140;                                 // Raster in Bildpunkten (der Regler "grid" der Projektseite)
  var AZ0 = -24.9 * PI / 180, EL0 = 70.7 * PI / 180;   // Blick wie auf dem geplotteten Blatt
  // Die beiden Regler wie auf der Projektseite (zf.js, REGLER): Genauigkeit des Tiefenpuffers
  // 9 bis 20 Bit, Drehung der Kopie 0 bis 0.8 Grad in Schritten von 0.01 (ein Strich je 0.1).
  var BITS = { min: 9, max: 20, start: 16 };
  var KIPP = { min: 0, max: 0.8, start: 0.22 };

  // Enneper-Flaeche der Ordnung 2 (H. Karcher, Construction of Minimal Surfaces, S. 19.a)
  function enneper(r, p) {
    return [r * Math.cos(p) - Math.pow(r, 5) * Math.cos(5 * p) / 5,
      -r * Math.sin(p) - Math.pow(r, 5) * Math.sin(5 * p) / 5,
      2 * Math.pow(r, 3) * Math.cos(3 * p) / 3];
  }

  // Dreiecke als flache Liste, mittig und auf GROESSE normiert. Die Kopie (wechsel) teilt die
  // Vierecke andersherum: so liegen ihre Dreiecke nicht genau auf denen des Originals.
  function netz(wechsel) {
    var nu = 28, nv = 120, P = [], T = [], i, j, k;
    for (i = 0; i <= nu; i++) { for (j = 0; j <= nv; j++) { P.push(enneper(1.35 * i / nu, 2 * PI * j / nv)); } }
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], rm = 0;
    for (i = 0; i < P.length; i++) { for (k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i][k]); hi[k] = Math.max(hi[k], P[i][k]); } }
    var c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    for (i = 0; i < P.length; i++) { rm = Math.max(rm, Math.hypot(P[i][0] - c[0], P[i][1] - c[1], P[i][2] - c[2])); }
    function p(a, b) { return P[a * (nv + 1) + b]; }
    for (i = 0; i < nu; i++) {
      for (j = 0; j < nv; j++) {
        var a = p(i, j), b = p(i + 1, j), cc = p(i + 1, j + 1), d = p(i, j + 1);
        if (wechsel && (i + j) % 2) { T.push(b, cc, d, b, d, a); } else { T.push(a, b, cc, a, cc, d); }
      }
    }
    var out = new Float64Array(T.length * 3), s = GROESSE / rm;
    for (i = 0; i < T.length; i++) { for (k = 0; k < 3; k++) { out[3 * i + k] = (T[i][k] - c[k]) * s; } }
    return out;
  }

  function drehe(V, achse, grad) {             // Rodrigues
    var a = grad * PI / 180, l = Math.hypot(achse[0], achse[1], achse[2]);
    var x = achse[0] / l, y = achse[1] / l, z = achse[2] / l, c = Math.cos(a), s = Math.sin(a), C = 1 - c;
    var R = [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
    var out = new Float64Array(V.length);
    for (var i = 0; i < V.length; i += 3) {
      out[i] = R[0] * V[i] + R[1] * V[i + 1] + R[2] * V[i + 2];
      out[i + 1] = R[3] * V[i] + R[4] * V[i + 1] + R[5] * V[i + 2];
      out[i + 2] = R[6] * V[i] + R[7] * V[i + 1] + R[8] * V[i + 2];
    }
    return out;
  }

  function normalen(V) {                       // eine Normale je Dreieck
    var M = new Float32Array(V.length / 3);
    for (var t = 0; t < V.length; t += 9) {
      var ux = V[t + 3] - V[t], uy = V[t + 4] - V[t + 1], uz = V[t + 5] - V[t + 2], vx = V[t + 6] - V[t], vy = V[t + 7] - V[t + 1], vz = V[t + 8] - V[t + 2];
      var x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
      M[t / 3] = x / l; M[t / 3 + 1] = y / l; M[t / 3 + 2] = z / l;
    }
    return M;
  }

  var ORIGINAL = netz(false), KOPIE0 = netz(true), NORM0 = normalen(ORIGINAL);

  function zahl(n, stellen) {                  // 7 -> "007"
    var t = String(n);
    while (t.length < stellen) { t = '0' + t; }
    return t;
  }

  function mount(box) {
    var cv = document.createElement('canvas');
    var ctx = cv.getContext('2d');
    var klein = document.createElement('canvas'), kctx, pix;
    klein.width = klein.height = N;
    kctx = klein.getContext('2d');
    pix = kctx.createImageData(N, N);
    var wmax = new Float64Array(N * N), best = new Float64Array(N * N), team = new Uint8Array(N * N), drei = new Int32Array(N * N);
    var st = { az: AZ0, el: EL0, bits: BITS.start, kipp: KIPP.start, hub: 0, modus: '3d', sichtbar: false, zieh: null, band: false };
    var KOPIE = null, NORM1 = null, kippAlt = null, hubAlt = null, licht = [0, 0, 1];
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    var lauf = 0, zuletzt = 0, offen = false;
    var tafel, zeile = {};

    // ---------- Rechnen: wer gewinnt welchen Bildpunkt (1 Original, 2 Kopie) ----------

    function projiziere(V) {                   // -> x, y in Bildpunkten, w = 1/Tiefe
      var ca = Math.cos(st.az), sa = Math.sin(st.az), ce = Math.cos(st.el), se = Math.sin(st.el);
      var ex = DIST * ce * ca, ey = DIST * ce * sa, ez = DIST * se;
      var fx = -ce * ca, fy = -ce * sa, fz = -se;
      var rx = fy, ry = -fx, rl = Math.hypot(rx, ry); rx /= rl; ry /= rl;
      var ux = ry * fz, uy = -rx * fz, uz = rx * fy - ry * fx;
      var F = (N / 2 - 1.5) * Math.sqrt(DIST * DIST - RADIUS * RADIUS) / RADIUS;
      var lx = -fx + 0.55 * ux - 0.45 * rx, ly = -fy + 0.55 * uy - 0.45 * ry, lz = -fz + 0.55 * uz, ll = Math.hypot(lx, ly, lz);
      licht = [lx / ll, ly / ll, lz / ll];     // Licht von links oben hinter der Kamera
      var out = new Float64Array(V.length);
      for (var i = 0; i < V.length; i += 3) {
        var qx = V[i] - ex, qy = V[i + 1] - ey, qz = V[i + 2] - ez, z = qx * fx + qy * fy + qz * fz;
        out[i] = N / 2 + F * (qx * rx + qy * ry) / z;
        out[i + 1] = N / 2 - F * (qx * ux + qy * uy + qz * uz) / z;
        out[i + 2] = 1 / z;
      }
      return out;
    }

    // Erster Durchgang: die vorderste Tiefe je Bildpunkt (nur zum Aussortieren verdeckter Teile).
    // Zweiter: die Tiefe, wie sie ein Puffer mit BITS Bit speichert. Bei Gleichstand gewinnt,
    // wer zuerst kam. Genau dort entsteht das Z-Fighting.
    function raster(S, wer, pass) {
      var C = (Math.pow(2, st.bits) - 1) / (1 / NEAR - 1 / FAR), q = Math.pow(2, GRAD), grenze = 1 / (1 + TOL);
      for (var t = 0; t < S.length; t += 9) {
        var ax = S[t], ay = S[t + 1], aw = S[t + 2], bx = S[t + 3], by = S[t + 4], bw = S[t + 5], cx = S[t + 6], cy = S[t + 7], cw = S[t + 8];
        var fl = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
        if (Math.abs(fl) < 1e-9) { continue; }
        var gx = ((bw - aw) * (cy - ay) - (cw - aw) * (by - ay)) / fl, gy = ((cw - aw) * (bx - ax) - (bw - aw) * (cx - ax)) / fl;
        var x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(N - 1, Math.floor(Math.max(ax, bx, cx)));
        var y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(N - 1, Math.floor(Math.max(ay, by, cy)));
        if (x1 < x0 || y1 < y0) { continue; }
        var GX = 0, GY = 0, WA = 0, apx = 0, apy = 0;
        if (pass === 2) {
          GX = -gx * C; GY = -gy * C; apx = Math.round(ax); apy = Math.round(ay);
          WA = Math.round(((1 / NEAR - aw) * C + GX * (apx - ax) + GY * (apy - ay)) * q) / q;
          GX = Math.round(GX * q) / q; GY = Math.round(GY * q) / q;
        }
        var inv = 1 / fl;
        for (var j = y0; j <= y1; j++) {
          var py = j + 0.5;
          for (var i = x0; i <= x1; i++) {
            var px = i + 0.5;
            var e1 = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) * inv, e2 = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) * inv;
            if (e1 < 0 || e2 < 0 || e1 + e2 > 1) { continue; }
            var w = aw + gx * (px - ax) + gy * (py - ay), k = j * N + i;
            if (pass === 1) { if (w > wmax[k]) { wmax[k] = w; } }
            else if (w > wmax[k] * grenze) {
              var val = Math.floor(WA + GX * (px - apx) + GY * (py - apy));
              if (val < best[k]) { best[k] = val; team[k] = wer; drei[k] = t / 9; }
            }
          }
        }
      }
    }

    function rechne() {
      if (kippAlt !== st.kipp || hubAlt !== st.hub) {   // Kopie: verdreht und entlang z angehoben
        KOPIE = drehe(KOPIE0, [0.3, 1, 0.6], st.kipp);
        var h = HUB * st.hub * st.hub / 1e4;
        if (h) { for (var q = 2; q < KOPIE.length; q += 3) { KOPIE[q] += h; } }
        NORM1 = normalen(KOPIE); kippAlt = st.kipp; hubAlt = st.hub;
      }
      wmax.fill(0); best.fill(Infinity); team.fill(0);
      var p0 = projiziere(ORIGINAL), p1 = projiziere(KOPIE);
      raster(p0, 1, 1); raster(p1, 2, 1);
      raster(p0, 1, 2); raster(p1, 2, 2);      // Original zuerst: es gewinnt den Gleichstand
    }

    // ---------- Zeichnen ----------

    function papier() {
      ctx.fillStyle = 'rgb(' + PAPIER.join(',') + ')';
      ctx.fillRect(0, 0, cv.width, cv.height);
    }

    function zeichne3d() {                     // grobe Bildpunkte, flach schattiert
      var d = pix.data, k, o;
      for (k = 0, o = 0; k < N * N; k++, o += 4) {
        var w = team[k];
        if (!w) { d[o + 3] = 0; continue; }
        var M = w === 1 ? NORM0 : NORM1, q = drei[k] * 3, f = FARBE[w - 1];
        var h = Math.round(Math.abs(M[q] * licht[0] + M[q + 1] * licht[1] + M[q + 2] * licht[2]) * 5) / 5;
        var m = 0.28 + 0.72 * h;
        d[o] = f[0] * m + PAPIER[0] * (1 - m) * 0.55; d[o + 1] = f[1] * m + PAPIER[1] * (1 - m) * 0.55; d[o + 2] = f[2] * m + PAPIER[2] * (1 - m) * 0.55;
        d[o + 3] = 255;
      }
      kctx.putImageData(pix, 0, 0);
      papier();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(klein, 0, 0, cv.width, cv.height);
    }

    // Wie am Plotter: blaue waagrechte Striche, wo das Original gewinnt, rote senkrechte, wo die Kopie gewinnt.
    function zeichnePlotter() {
      var B = cv.width, c = B / N, i, j, a, an;
      papier();
      ctx.lineWidth = Math.max(1, c * 0.3); ctx.lineCap = 'butt';
      ctx.strokeStyle = BLAU; ctx.beginPath();
      for (j = 0; j < N; j++) {
        for (a = -1, i = 0; i <= N; i++) {
          an = i < N && team[j * N + i] === 1;
          if (an && a < 0) { a = i; }
          if (!an && a >= 0) { ctx.moveTo(a * c + c * 0.14, (j + 0.5) * c); ctx.lineTo(i * c - c * 0.14, (j + 0.5) * c); a = -1; }
        }
      }
      ctx.stroke();
      ctx.strokeStyle = ROT; ctx.beginPath();
      for (i = 0; i < N; i++) {
        for (a = -1, j = 0; j <= N; j++) {
          an = j < N && team[j * N + i] === 2;
          if (an && a < 0) { a = j; }
          if (!an && a >= 0) { ctx.moveTo((i + 0.5) * c, a * c + c * 0.14); ctx.lineTo((i + 0.5) * c, j * c - c * 0.14); a = -1; }
        }
      }
      ctx.stroke();
    }

    function bild() {
      if (offen) { return; }
      offen = true;
      requestAnimationFrame(function () {
        offen = false;
        if (!cv.width) { return; }
        rechne();
        if (st.modus === '3d') { zeichne3d(); } else { zeichnePlotter(); }
        anzeigen();
      });
    }

    // ---------- Die Zeilen der Tafel ----------

    // Radiant je px, beim Ziehen an der Flaeche wie am Band: eine Bildbreite sind gut 180 Grad.
    function proPx() { return 3.2 / (cv.clientWidth || 300); }
    function rest(x, p) { return ((x % p) + p) % p; }

    // Schreibt, was gerade gilt. Das Band von "turn" steht bei -az/proPx px: dreht sich die
    // Flaeche nach links (az waechst), laufen die Striche nach links mit, wie unter dem Finger.
    // Die Striche wiederholen sich alle 30 px (style.css, .plate__tape), mehr braucht --x nicht.
    function anzeigen() {
      var a = Math.round(rest(st.az * 180 / PI, 360)) % 360;
      zeile.turn.set(zahl(a, 3) + '\u00b0');
      zeile.turn.slide(rest(-st.az / proPx(), 30));
    }

    function groesse() {
      var b = Math.round(cv.clientWidth * Math.min(window.devicePixelRatio || 1, 2));
      if (b > 0 && cv.width !== b) { cv.width = b; cv.height = b; }
      bild();
    }

    // ---------- Bewegung: nur solange der Post zu sehen ist ----------

    function ruhig() { return still && still.matches; }
    function schritt(t) {
      lauf = 0;
      if (!st.sichtbar) { return; }
      var dt = zuletzt ? Math.min(64, t - zuletzt) : 16;
      zuletzt = t;
      // Sie dreht sich von selbst, nicht waehrend man die Flaeche oder ihr Band haelt.
      if (!st.zieh && !st.band && !ruhig()) { st.az += 0.006 * dt / 16.67; }
      bild();
      lauf = requestAnimationFrame(schritt);
    }
    function weiter() {
      if (!lauf && st.sichtbar) { zuletzt = 0; lauf = requestAnimationFrame(schritt); }
    }

    function el(tag, className, text) {
      var e = document.createElement(tag);
      e.className = className;
      if (text) { e.textContent = text; }
      return e;
    }

    // ---------- Greifen und drehen ----------

    function setzeModus(m) { st.modus = m; bild(); }

    // Maus und Stift: greifen und in jede Richtung drehen, wie auf der Projektseite.
    function greife(x, y) {
      st.zieh = { x: x, y: y, az: st.az, el: st.el };
      box.classList.add('zf--zieht');
      if (navigator.vibrate) { navigator.vibrate(8); }   // Android: ein winziger Ruck; iOS kann das im Browser nicht
    }
    function drehe2(x, y) {
      var z = st.zieh, k = proPx();
      st.az = z.az - (x - z.x) * k;
      st.el = Math.max(-1.45, Math.min(1.45, z.el + (y - z.y) * k));
      bild();
    }
    // Nach dem Loslassen dreht sie weiter.
    function los() {
      if (!st.zieh) { return; }
      st.zieh = null;
      box.classList.remove('zf--zieht');
    }
    cv.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch' || e.button) { return; }
      greife(e.clientX, e.clientY);
      if (cv.setPointerCapture) { cv.setPointerCapture(e.pointerId); }
    });
    cv.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'touch' && st.zieh) { drehe2(e.clientX, e.clientY); }
    });
    cv.addEventListener('pointerup', function (e) { if (e.pointerType !== 'touch') { los(); } });
    cv.addEventListener('pointercancel', function (e) { if (e.pointerType !== 'touch') { los(); } });

    // Finger: Drehen und Scrollen teilen sich die Flaeche.
    // - schnell senkrecht wischen: die Seite scrollt (die Flaeche tut nichts)
    // - seitwaerts wischen: sie dreht sich, danach auch nach oben und unten
    // - kurz halten (HALTEN ms, ohne sich zu bewegen), dann ziehen: gegriffen, jede Richtung dreht
    // Entschieden wird beim ersten deutlichen Schritt; nur dann wird das Scrollen verhindert
    // (touchmove, nicht passiv), sonst bleibt der Browser ungestoert.
    var HALTEN = 220, finger = null;
    cv.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { finger = null; los(); return; }   // zwei Finger: zoomen
      var t = e.touches[0];
      finger = { x: t.clientX, y: t.clientY, art: '', uhr: 0 };
      finger.uhr = window.setTimeout(function () {
        if (finger && !finger.art) { finger.art = 'halten'; greife(finger.x, finger.y); }
      }, HALTEN);
    }, { passive: true });
    cv.addEventListener('touchmove', function (e) {
      var t, dx, dy;
      if (!finger || e.touches.length !== 1) { return; }
      t = e.touches[0];
      dx = t.clientX - finger.x;
      dy = t.clientY - finger.y;
      if (!finger.art) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) { return; }
        window.clearTimeout(finger.uhr);
        if (Math.abs(dy) > Math.abs(dx)) { finger = null; return; }   // senkrecht: der Browser scrollt
        finger.art = 'drehen';
        greife(finger.x, finger.y);
      }
      if (e.cancelable) { e.preventDefault(); }
      drehe2(t.clientX, t.clientY);
    }, { passive: false });
    function fingerWeg() {
      if (finger) { window.clearTimeout(finger.uhr); }
      finger = null;
      los();
    }
    cv.addEventListener('touchend', fingerWeg);
    cv.addEventListener('touchcancel', fingerWeg);
    cv.tabIndex = 0;
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', 'z-fighting: an Enneper surface and its copy fighting for the same depth. Drag or use the arrow keys to turn it.');
    cv.addEventListener('keydown', function (e) {
      var d = { ArrowLeft: [0.05, 0], ArrowRight: [-0.05, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key];
      if (!d) { return; }
      e.preventDefault();
      st.az += d[0]; st.el = Math.max(-1.45, Math.min(1.45, st.el + d[1])); bild();
    });

    // Die Tafel: auf der Buehne die Flaeche, darueber die vier Eckwinkel, die beim Greifen in ihre
    // runden Ecken springen (style.css); darunter die vier Zeilen.
    tafel = window.feedPlate(box);
    box.classList.add('zf');
    tafel.stage.appendChild(cv);
    ['ol', 'or', 'ul', 'ur'].forEach(function (ecke) {
      var e = el('span', 'zf__ecke zf__ecke--' + ecke);
      e.setAttribute('aria-hidden', 'true');
      tafel.stage.appendChild(e);
    });

    // turn: dasselbe Drehen wie seitwaerts an der Flaeche (nach rechts ziehen: az wird kleiner).
    // Wer das Band haelt, haelt auch die Flaeche an.
    zeile.turn = tafel.row({ name: 'turn', value: '000\u00b0', dial: {
      turn: function (dx) { st.az -= dx * proPx(); bild(); },
      grab: function () { st.band = true; },
      release: function () { st.band = false; },
      key: 12
    } });

    // Die beiden Regler als Schieber mit Grenzen; gerechnet wird mit dem Wert des Schiebers.
    zeile.bits = tafel.row({ name: 'depth buffer', range: {
      min: BITS.min, max: BITS.max, step: 1, value: BITS.start, ends: [String(BITS.min), String(BITS.max)],
      text: function (v) { return v + ' bit'; },
      change: function (v) { st.bits = v; bild(); }
    } });
    zeile.kipp = tafel.row({ name: 'copy rotated', range: {
      min: KIPP.min, max: KIPP.max, step: 0.01, ticks: 0.1, value: KIPP.start, ends: ['0\u00b0', '0.8\u00b0'],
      text: function (v) { return v.toFixed(2) + '\u00b0'; },
      change: function (v) { st.kipp = v; bild(); }
    } });

    // view: wechselt nur, wenn man den Schalter umlegt.
    zeile.view = tafel.row({ name: 'view', toggle: ['3d', 'plot'], value: '3d', pick: function (c) {
      setzeModus(c === '3d' ? '3d' : 'plotter');
    } });
    anzeigen();

    // Nur rechnen, solange der Post zu sehen ist.
    new IntersectionObserver(function (es) {
      st.sichtbar = es[0].isIntersecting;
      if (st.sichtbar) { weiter(); }
    }, { rootMargin: '50px' }).observe(box);
    if (window.ResizeObserver) { new ResizeObserver(groesse).observe(tafel.stage); }
    else { window.addEventListener('resize', groesse); }
    groesse();
  }

  window.feedApps = window.feedApps || {};
  window.feedApps['z-fighting'] = mount;
})();
