// z-fighting als Post: die Enneper-Flaeche (Werk 06) kaempft mit ihrer eigenen Kopie um die Tiefe.
// Der Kern ist aus zf.js des Projekts gnlcsvn/z-fighting uebernommen (Netz, Kopie, Tiefenpuffer
// mit begrenzter Genauigkeit, 3d- und Plotter-Ansicht), ohne Rahmen, AR, Regler und andere Formen.
// Der Feed (js/feed.js, buildApp) laedt diese Datei erst, wenn der Post ins Bild kommt, und ruft
// window.feedApps['z-fighting'](feld) auf. Die Flaeche dreht sich von selbst und wechselt alle
// 2.4 s zwischen 3d und plotter. Wie auf der Projektseite greift man sie und dreht sie im Raum:
// mit der Maus in jede Richtung; mit dem Finger seitwaerts wischen oder kurz halten und ziehen,
// waehrend schnelles senkrechtes Wischen die Seite scrollt (Einzelheiten unten bei "Finger").
// Sie steht in der Tafel (window.feedPlate in js/feed.js): Kopfzeile, die Flaeche als Quadrat auf
// der Buehne, Fusszeile. Die Angaben der Tafel sind Anzeigen: unten rechts die beiden Ansichten
// (antippen waehlt eine und haelt sie eine Weile), in der Zeile darunter Azimut und Hoehe in Grad.
// Um das Quadrat liegen Skalen wie an einem Drehknopf: unten ein Band, das mit dem Azimut
// gleitet, unter einer festen Marke; links und rechts eine Leiter, an der die Hoehe steht.
// Sie zeigen nur an; gedreht wird weiter an der Flaeche selbst.
(function () {
  'use strict';
  var PI = Math.PI;
  var BLAU = '#2d3c96', ROT = '#d7463c', FARBE = [[45, 60, 150], [215, 70, 60]], PAPIER = [251, 250, 247];
  var NEAR = 6, FAR = 400, GRAD = 1, TOL = 4e-3, DIST = 75.6, RADIUS = 23.5, GROESSE = 22, HUB = 12;
  var N = 140;                                 // Raster in Bildpunkten (der Regler "grid" der Projektseite)
  var BITS = 16;                               // Genauigkeit des Tiefenpuffers
  var AZ0 = -24.9 * PI / 180, EL0 = 70.7 * PI / 180;   // Blick wie auf dem geplotteten Blatt
  var WECHSEL = 2400;                          // ms je Ansicht im Ruhezustand
  var GEWAEHLT = 8000;                         // ms, die eine angetippte Ansicht stehen bleibt
  var SICHT = 120;                             // Grad Azimut, die das Band unter der Flaeche zeigt
  // Platz um das Quadrat auf der Buehne, in Hundertsteln der Postbreite (wie cqw in style.css):
  // links und rechts die Leitern, unten das Band mit seiner Zeile.
  var SEITE = 6, BAND = 9.4;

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
    var st = { az: AZ0, el: EL0, kipp: 0.22, hub: 0, modus: '3d', sichtbar: false, zieh: null };
    var KOPIE = null, NORM1 = null, kippAlt = null, hubAlt = null, licht = [0, 0, 1];
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    var lauf = 0, zuletzt = 0, gewechselt = 0, offen = false;
    var tafel, bildfeld, band, leitern = [], knopf = {};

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
      var C = (Math.pow(2, BITS) - 1) / (1 / NEAR - 1 / FAR), q = Math.pow(2, GRAD), grenze = 1 / (1 + TOL);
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

    // ---------- Anzeigen der Tafel: Zahlen, Band, Leitern, Ansicht ----------

    function anzeigen() {
      var az = st.az * 180 / PI, el = st.el * 180 / PI;
      var a = Math.round(((az % 360) + 360) % 360) % 360, e = Math.round(el);
      tafel.set('value', zahl(a, 3) + '\u00b0 / ' + (e < 0 ? '-' : '+') + zahl(Math.abs(e), 2) + '\u00b0');
      // Das Band: die Marke steht in der Mitte, die Striche gleiten mit dem Azimut darunter.
      // Ein Strich je 5 Grad, laengere je 15 und 45; versetzt wird um ein Vielfaches von 45 Grad.
      var g = cv.clientWidth / SICHT, x = cv.clientWidth / 2 - az * g, p = 45 * g;
      if (g > 0) {
        band.style.setProperty('--zf-grad', g + 'px');
        band.style.setProperty('--zf-x', (((x % p) + p) % p) + 'px');
      }
      // Die Leitern reichen von +90 Grad (oben) bis -90 Grad (unten).
      for (var i = 0; i < leitern.length; i++) { leitern[i].style.top = ((90 - el) / 180 * 100) + '%'; }
      knopf['3d'].setAttribute('aria-pressed', String(st.modus === '3d'));
      knopf.plotter.setAttribute('aria-pressed', String(st.modus === 'plotter'));
    }

    // Das Quadrat so gross, wie die Buehne neben den Leitern und ueber dem Band erlaubt.
    function groesse() {
      var u = box.clientWidth / 100, w = tafel.stage.clientWidth, h = tafel.stage.clientHeight;
      var s = Math.floor(Math.min(w - 2 * SEITE * u, h - BAND * u));
      if (s > 0) {
        bildfeld.style.width = bildfeld.style.height = s + 'px';
        bildfeld.style.left = Math.round((w - s) / 2) + 'px';
        bildfeld.style.top = Math.max(0, Math.round((h - BAND * u - s) / 2)) + 'px';
      }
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
      if (!st.zieh && !ruhig()) { st.az += 0.006 * dt / 16.67; }
      // Die Ansicht wechselt von selbst, nicht waehrend man die Flaeche haelt.
      // Nach einem Tipp auf eine Ansicht liegt gewechselt in der Zukunft: sie bleibt dann laenger stehen.
      if (!st.zieh && !ruhig() && t - gewechselt > WECHSEL) { gewechselt = t; setzeModus(st.modus === '3d' ? 'plotter' : '3d'); }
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
      var z = st.zieh, k = 3.2 / cv.clientWidth;
      st.az = z.az - (x - z.x) * k;
      st.el = Math.max(-1.45, Math.min(1.45, z.el + (y - z.y) * k));
      bild();
    }
    // Nach dem Loslassen dreht sie weiter; die Ansicht wechselt erst wieder nach einer Pause.
    function los() {
      if (!st.zieh) { return; }
      st.zieh = null;
      gewechselt = performance.now();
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

    // Die Tafel. Ihre Texte schreibt anzeigen() fort; "number" sind die beiden Ansichten als Knoepfe.
    tafel = window.feedPlate(box, { label: 'z-fighting', ref: 'n\u00b0 06 / a', title: 'enneper', sub: 'axis', value: '000\u00b0 / +00\u00b0' });
    box.classList.add('zf');
    tafel.parts.number.setAttribute('role', 'group');
    tafel.parts.number.setAttribute('aria-label', 'view');
    [['3d', '3d', '3d view'], ['plotter', 'plot', 'plotter view']].forEach(function (a, i) {
      var b = el('button', 'zf__ansicht', a[1]);
      b.type = 'button';
      b.setAttribute('aria-label', a[2]);
      b.addEventListener('click', function () {
        setzeModus(a[0]);
        gewechselt = performance.now() + GEWAEHLT - WECHSEL;   // die gewaehlte Ansicht bleibt GEWAEHLT ms
      });
      if (i) { tafel.parts.number.appendChild(el('span', 'zf__strich', '/')); }
      tafel.parts.number.appendChild(b);
      knopf[a[0]] = b;
    });

    // Das Quadrat auf der Buehne: die Flaeche, darueber die vier Eckwinkel, die beim Greifen
    // in ihre runden Ecken springen (style.css), daneben die Skalen. Alles ausser der Flaeche
    // laesst den Finger durch (touch-action: pan-y, keine Handler): dort scrollt die Seite.
    bildfeld = el('div', 'zf__bild');
    bildfeld.appendChild(cv);
    ['ol', 'or', 'ul', 'ur'].forEach(function (ecke) {
      var e = el('span', 'zf__ecke zf__ecke--' + ecke);
      e.setAttribute('aria-hidden', 'true');
      bildfeld.appendChild(e);
    });
    ['links', 'rechts'].forEach(function (seite) {
      var l = el('span', 'zf__leiter zf__leiter--' + seite), m = el('span', 'zf__marke');
      l.setAttribute('aria-hidden', 'true');
      l.appendChild(m);
      bildfeld.appendChild(l);
      leitern.push(m);
    });
    band = el('span', 'zf__band');
    band.setAttribute('aria-hidden', 'true');
    band.appendChild(el('span', 'zf__striche'));
    band.appendChild(el('span', 'zf__zeiger'));
    band.appendChild(el('span', 'zf__hinweis', 'drag to turn'));
    bildfeld.appendChild(band);
    tafel.stage.appendChild(bildfeld);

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
