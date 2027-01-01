// Feed: laedt feed/posts.json und setzt die Posts untereinander, neueste oben.
// window.feedRender und window.feedBuildPost werden auch vom Editor (/post/) benutzt.
(function () {
  var MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

  function two(n) { return n < 10 ? '0' + n : String(n); }

  function formatDate(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) { return iso; }
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() +
      ', ' + two(d.getHours()) + ':' + two(d.getMinutes());
  }

  // Nur der Tag, ohne Uhrzeit: fuer Artikel und ihre Listen.
  function formatDay(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) { return iso || ''; }
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }

  function formatSize(bytes) {
    if (!bytes) { return ''; }
    if (bytes < 1024 * 1024) { return Math.max(1, Math.round(bytes / 1024)) + ' kb'; }
    return (Math.round(bytes / 1024 / 1024 * 10) / 10) + ' mb';
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) { node.className = className; }
    if (text) { node.appendChild(document.createTextNode(text)); }
    return node;
  }

  // ---------- Text ----------
  // Der Text eines Posts ist reiner Text mit ein paar Zeichen fuer die Form:
  //   **fett**   *kursiv*   ~~durchgestrichen~~   `code`   [Linktext](https://...)   https://...
  //   Zeilen mit "> " am Anfang sind ein Zitat, Zeilen mit "- " eine Liste.
  // Daraus werden hier Elemente gebaut. Der Text wird nie als HTML eingesetzt.

  var INLINE = /(~~[^~\n]+?~~|\*\*[^*\n]+?\*\*|\*[^*\s][^*\n]*?\*|`[^`\n]+?`|\[[^\]\n]+?\]\((?:https?:\/\/|mailto:)[^\s)]+\)|https?:\/\/[^\s<]+)/;

  function link(url, label) {
    var a = document.createElement('a');
    a.href = url;
    if (url.indexOf('mailto:') !== 0) { a.target = '_blank'; a.rel = 'noopener'; }
    fillInline(a, label, true);
    return a;
  }

  function fillInline(node, text, insideLink) {
    var parts = text.split(INLINE);
    var i, part, match, url, tail, child;
    for (i = 0; i < parts.length; i++) {
      part = parts[i];
      if (!part) { continue; }
      if (i % 2 === 0) {
        node.appendChild(document.createTextNode(part));
      } else if (part.indexOf('~~') === 0) {
        child = document.createElement('s');
        fillInline(child, part.slice(2, -2), insideLink);
        node.appendChild(child);
      } else if (part.indexOf('**') === 0) {
        child = document.createElement('strong');
        fillInline(child, part.slice(2, -2), insideLink);
        node.appendChild(child);
      } else if (part.charAt(0) === '*') {
        child = document.createElement('em');
        fillInline(child, part.slice(1, -1), insideLink);
        node.appendChild(child);
      } else if (part.charAt(0) === '`') {
        node.appendChild(el('code', '', part.slice(1, -1)));
      } else if (insideLink) {
        node.appendChild(document.createTextNode(part));
      } else if (part.charAt(0) === '[') {
        match = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
        node.appendChild(link(match[2], match[1]));
      } else {
        url = part;
        tail = '';
        // Satzzeichen am Ende gehoeren nicht zur Adresse. Eine schliessende Klammer nur dann
        // nicht, wenn in der Adresse keine offen ist (wie bei .../Foo_(bar)).
        while (/[.,;:!?]$/.test(url) || (/\)$/.test(url) && url.split(')').length > url.split('(').length)) {
          tail = url.slice(-1) + tail;
          url = url.slice(0, -1);
        }
        node.appendChild(link(url, url.replace(/^https?:\/\//, '').replace(/\/$/, '')));
        if (tail) { node.appendChild(document.createTextNode(tail)); }
      }
    }
  }

  // Mehrere Zeilen in einen Absatz: jede neue Zeile ist ein Umbruch.
  function fillLines(node, lines) {
    var i;
    for (i = 0; i < lines.length; i++) {
      if (i) { node.appendChild(document.createElement('br')); }
      fillInline(node, lines[i], false);
    }
  }

  // Nur in einem Artikel gibt es dazu zwei Zeilenarten (im Feed bleiben sie Text):
  //   ## Ueberschrift        ### kleinere Ueberschrift
  //   ![Bildunterschrift](3) der Anhang Nr. 3 des Posts steht an dieser Stelle, gleich welcher Art;
  //   ![...](3 4 5)          mehrere nebeneinander;
  //   ![...](3 wide loop)    "wide": breiter als die Spalte, "loop": ein Video ohne Bedienleiste, wie ein GIF.
  // Gezaehlt wird wie im Editor ab 1, das Bild oben ist meist die 1. .github/share.py liest es genauso.
  var HEADING = /^(#{2,3}) +(\S.*)$/;
  var FIGURE = /^!\[(.*)\]\( *(\d+(?:[ ,]+\d+)*)((?: +(?:wide|loop))*) *\)\s*$/;

  // Der Text eines Artikels ohne diese Zeilen: fuer Anriss, Beschreibung und Lesezeit.
  function prose(text) {
    return String(text || '').replace(/\r/g, '').split('\n').filter(function (line) {
      return !HEADING.test(line) && !FIGURE.test(line);
    }).join('\n');
  }

  // Die Nummern der Anhaenge in einer solchen Zeile, ab 0 gezaehlt.
  function figureItems(match, media) {
    return match[2].split(/[ ,]+/).map(function (n) { return Number(n) - 1; })
      .filter(function (n) { return !!media[n]; });
  }

  // figure: baut in einem Artikel das Bild zu einer solchen Zeile; ohne (im Feed) gibt es die Zeilenarten nicht.
  function buildText(text, figure) {
    var box = el('div', 'post__text');
    var lines = text.replace(/\r/g, '').split('\n');
    var kind = '';
    var group = [];
    var i, line, next, match, node;

    function flush() {
      var node, j, item;
      if (!group.length) { return; }
      if (kind === 'list') {
        node = document.createElement('ul');
        for (j = 0; j < group.length; j++) {
          item = document.createElement('li');
          fillInline(item, group[j], false);
          node.appendChild(item);
        }
      } else {
        node = document.createElement(kind === 'quote' ? 'blockquote' : 'p');
        fillLines(node, group);
      }
      box.appendChild(node);
      group = [];
    }

    for (i = 0; i < lines.length; i++) {
      line = lines[i];
      if (!line.replace(/\s/g, '')) { flush(); kind = ''; continue; }
      match = figure && (HEADING.exec(line) || FIGURE.exec(line));
      if (match) {
        flush();
        kind = '';
        node = line.charAt(0) === '#' ? el('h' + match[1].length) : figure(match);
        if (line.charAt(0) === '#') { fillInline(node, match[2], false); }
        if (node) { box.appendChild(node); }
        continue;
      }
      next = /^>\s?/.test(line) ? 'quote' : (/^- /.test(line) ? 'list' : 'text');
      if (next !== kind) { flush(); kind = next; }
      group.push(next === 'quote' ? line.replace(/^>\s?/, '') : (next === 'list' ? line.slice(2) : line));
    }
    flush();
    return box;
  }

  // ---------- Bilder, Videos, Ton, Dateien ----------

  // Ein Video spielt, solange es gut zur Haelfte zu sehen ist, und haelt sonst an.
  // Wer im System "Bewegung reduzieren" gewaehlt hat, startet Videos selbst.
  // Die Einstellung wird jedes Mal neu gelesen, sie kann sich bei offener Seite aendern.
  var motion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function still() { return !!(motion && motion.matches); }
  var watcher = null;
  function watch(video) {
    if (still() || !window.IntersectionObserver) { return; }
    if (!watcher) {
      watcher = new IntersectionObserver(function (entries) {
        var i, playing;
        for (i = 0; i < entries.length; i++) {
          if (entries[i].intersectionRatio >= 0.6 && !still()) {
            playing = entries[i].target.play();
            if (playing && playing.catch) { playing.catch(function () { /* der Browser will einen Tipp */ }); }
          } else {
            entries[i].target.pause();
          }
        }
      }, { threshold: [0, 0.6] });
    }
    watcher.observe(video);
  }

  // Breite, in der ein Bild im Feed steht: die Spalte (.posts, 34rem) oder, auf schmalen
  // Bildschirmen, die Breite abzueglich des Rands von body (2 x 1.25rem). f ist der Anteil
  // daran (ein Bild im Karussell kann schmaler oder breiter sein als die Spalte).
  function column(f) {
    f = f.toFixed(3);
    return '(max-width: 36.5rem) calc((100vw - 2.5rem) * ' + f + '), calc(34rem * ' + f + ')';
  }

  // sizes: wie breit das Bild angezeigt wird. Hat ein Bild eine kleine Fassung ("small",
  // 1080 px breit, fuer den Feed), waehlt der Browser zwischen ihr und dem Original.
  function buildVisual(item, base, eager, sizes) {
    var node;
    if (item.type === 'video') {
      // Videos laufen stumm und in Schleife, sobald sie im Bild sind (siehe watch).
      // Stumm ist die Bedingung der Browser fuer ein Abspielen ohne Tipp.
      node = document.createElement('video');
      node.controls = true;
      node.muted = true;
      node.loop = true;
      node.preload = 'metadata';
      node.setAttribute('muted', '');
      node.setAttribute('playsinline', '');
      if (item.poster) { node.poster = base + item.poster; }
      watch(node);
    } else {
      node = document.createElement('img');
      node.alt = item.alt || '';
      if (eager) { node.setAttribute('fetchpriority', 'high'); }
      else { node.loading = 'lazy'; node.decoding = 'async'; }
      if (item.small && item.width > 1080) {
        node.srcset = base + item.small + ' 1080w, ' + base + item.src + ' ' + item.width + 'w';
        node.sizes = sizes || '100vw';
      }
    }
    if (item.width && item.height) {
      node.width = item.width;
      node.height = item.height;
    }
    node.className = 'post__media';
    // "#t=0.001" laesst Safari das erste Bild des Videos zeigen, auch ohne Vorschaubild.
    node.src = base + item.src + (item.type === 'video' && item.src.indexOf('blob:') !== 0 ? '#t=0.001' : '');
    return node;
  }

  // Ein Video wie ein GIF: ohne Bedienleiste, ein Tipp haelt es an. Wer keine Bewegung will, behaelt die Leiste.
  function bare(video) {
    if (still() || !window.IntersectionObserver) { return; }
    video.controls = false;
    video.addEventListener('click', function () {
      if (video.paused) { video.play(); } else { video.pause(); }
    });
  }

  // Mehrere Bilder: nebeneinander zum Wischen, das naechste schaut herein.
  function buildCarousel(items, base, eager) {
    var box = el('div', 'carousel');
    var track = el('div', 'carousel__track');
    var i, slide, node;

    function ratio(item) { return item.width && item.height ? item.width / item.height : 1; }
    // Ohne Masse in posts.json: die Breite, sobald das Bild oder Video sein Format kennt.
    function fit(slide, node) {
      node.addEventListener(node.tagName === 'VIDEO' ? 'loadedmetadata' : 'load', function () {
        var w = node.naturalWidth || node.videoWidth, h = node.naturalHeight || node.videoHeight;
        if (w && h) { slide.style.width = (w / h / frame * 100) + '%'; }
      });
    }

    // Die Hoehe kommt vom ersten Bild bei 88% Breite (sein Format auf 0.75 bis 2 begrenzt).
    // Alle Bilder sind so hoch und behalten ihr Format; ein breites Bild wird breiter als der
    // Rahmen und man wischt durch es hindurch.
    var frame = Math.max(0.75, Math.min(2, ratio(items[0]))) / 0.88;
    track.style.aspectRatio = String(frame);
    track.tabIndex = 0;
    track.setAttribute('aria-label', items.length + ' items, swipe, drag or scroll sideways');

    for (i = 0; i < items.length; i++) {
      slide = el('div', 'carousel__slide');
      slide.style.width = (ratio(items[i]) / frame * 100) + '%';
      node = slide.appendChild(buildVisual(items[i], base, eager && i === 0, column(ratio(items[i]) / frame)));
      node.setAttribute('data-at', String(i));
      if (!(items[i].width && items[i].height)) { fit(slide, node); }
      track.appendChild(slide);
    }

    dragScroll(track);
    box.appendChild(track);
    return box;
  }

  // Geschwindigkeit eines Zeigers in px/ms, gemittelt ueber die letzten gut 80 ms.
  // Wer vor dem Loslassen still haelt, hat die Geschwindigkeit 0.
  function pace() {
    var s = [];
    return {
      add: function (x, y) {
        var t = performance.now();
        s.push([x, y, t]);
        while (s.length > 2 && t - s[1][2] > 80) { s.shift(); }
      },
      get: function () {
        var a = s[0], b = s[s.length - 1], dt;
        if (!b || performance.now() - b[2] > 100) { return [0, 0]; }
        dt = Math.max(1, b[2] - a[2]);
        return [(b[0] - a[0]) / dt, (b[1] - a[1]) / dt];
      }
    };
  }

  // Mit der Maus: den Streifen ziehen, beim Loslassen gleitet er etwas nach.
  // Finger und Trackpad scrollen ohnehin selbst; hier geht es nur um die Maus.
  function dragScroll(track) {
    var down = false, moved = false, lastX = 0, speed = null, glide = 0;

    function stopGlide() { if (glide) { cancelAnimationFrame(glide); glide = 0; } }

    track.addEventListener('dragstart', function (e) { e.preventDefault(); });
    track.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse' || e.button !== 0) { return; }
      stopGlide();
      down = true; moved = false;
      lastX = e.clientX;
      speed = pace();
      speed.add(e.clientX, 0);
    });
    track.addEventListener('pointermove', function (e) {
      var dx;
      if (!down) { return; }
      dx = e.clientX - lastX;
      if (!moved && Math.abs(dx) < 4) { return; }
      if (!moved) {
        moved = true;
        track.classList.add('carousel__track--drag');
        if (track.setPointerCapture) { track.setPointerCapture(e.pointerId); }
      }
      track.scrollLeft -= dx;
      speed.add(e.clientX, 0);
      lastX = e.clientX;
      e.preventDefault();
    });
    // Nachgleiten: gleich lang bei 60 und 120 Bildern pro Sekunde.
    function letGo() {
      var v, last;
      if (!down) { return; }
      down = false;
      track.classList.remove('carousel__track--drag');
      if (!moved || still()) { return; }
      v = speed.get()[0];
      last = performance.now();
      function step(t) {
        var dt = Math.min(50, Math.max(0, t - last));
        last = t;
        track.scrollLeft -= v * dt;
        v *= Math.pow(0.92, dt / 16.67);
        if (Math.abs(v) < 0.03) { glide = 0; return; }
        glide = requestAnimationFrame(step);
      }
      glide = requestAnimationFrame(step);
    }
    track.addEventListener('pointerup', letGo);
    track.addEventListener('pointercancel', letGo);
    // Nach dem Ziehen kein Klick (etwa auf ein Video).
    track.addEventListener('click', function (e) {
      if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; }
    }, true);
    track.addEventListener('wheel', stopGlide, { passive: true });
  }


  // Ein interaktives Stueck im Post ("app"): src ist ein Skript in feed/apps/, das sich als
  // window.feedApps[<Name der Datei>] eintraegt und ein Feld fuellt. Bis es kurz vor dem Bild
  // geladen ist, steht dort sein Vorschaubild (poster), in Breite und Hoehe der App.
  // Die Tafel: der gemeinsame Rahmen der interaktiven Stuecke (feed/apps/), im Stil der Seite:
  // oben das Bild (die Buehne, mit dem Seitenverhaeltnis des Posts und den Ecken der Bilder),
  // darunter Zeilen in der Schrift der Seite. Jede Zeile ist eine Anzeige oder ein Griff,
  // nichts ist Zierde:
  //   tafel.row({ name: 'score', value: '0' })
  //       Anzeige in einer Zeile: "name ...... wert" (gepunktete Linie; alle Namen in einer Spalte)
  //   tafel.row({ name: 'turn', value: '335°', dial: { turn: function (dx) {...},
  //               grab: fn, release: fn, key: 12 } })
  //       Stellband ohne Ende, zwei Zeilen: oben Name und Wert, darunter ueber die ganze Breite
  //       ein Band aus Strichen mit festem Zeiger, das man seitwaerts zieht (dx in px; Pfeiltasten:
  //       key px). slide(px) schiebt das Band, wenn sich der Wert von selbst aendert.
  //   tafel.row({ name: 'depth buffer', range: { min: 9, max: 20, step: 1, ticks: 1, value: 16,
  //               ends: ['9', '20'], text: function (v) {...}, change: function (v) {...} } })
  //       Schieber mit Grenzen, zwei Zeilen: oben Name und Wert (text(v), sonst die Zahl), darunter
  //       eine feine Linie von Ende zu Ende, ein Strich je ticks (sonst je step), die Enden leise
  //       daneben, ein Griff in Tinte beim Wert. Griff oder Linie seitwaerts ziehen, auf die Linie
  //       tippen springt dorthin, Pfeiltasten ein step, Bild auf/ab ein ticks, Pos1/Ende die Grenzen.
  //       change(v) nur, wenn der Nutzer den Wert aendert; to(v) setzt ihn von aussen.
  //   tafel.row({ name: 'view', toggle: ['3d', 'plot'], value: '3d', pick: function (c) {...} })
  //       Schalter zwischen zwei Moeglichkeiten, eine Zeile: Name, dann "3d [schalter] plot", die
  //       geltende in Tinte. Ein echtes <input type="checkbox" switch> in einem <label>: so tickt
  //       Safari auf dem iPhone, wenn ein Finger ihn umlegt. set(c) stellt ihn von aussen.
  // Jede Zeile gibt { el, set(text), slide(px), to(v) } zurueck (was nicht passt, tut nichts);
  // set schreibt den Wert, beim Schalter: welche Moeglichkeit gilt.
  // Senkrecht scrollt man ueber alle Zeilen hinweg (touch-action: pan-y); Griffe nehmen den Finger
  // erst, wenn er deutlich seitwaerts geht. Haptik nur auf Android (navigator.vibrate) und auf dem
  // iPhone ueber den Schalter, nie am Desktop und nie mit "Bewegung reduzieren".
  function ruhe() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  function zucken(ms) {
    if (typeof navigator.vibrate !== 'function' || ruhe()) { return; }
    if (!window.matchMedia || !window.matchMedia('(pointer: coarse)').matches) { return; }
    try { navigator.vibrate(ms); } catch (err) { /* Haptik darf nie stoeren */ }
  }

  // Ziehen an einem Griff mit Maus, Stift oder Finger. Maus und Stift greifen sofort. Beim Finger
  // entscheidet der erste deutliche Schritt: seitwaerts greift, senkrecht gehoert der Seite (der
  // Browser scrollt, touch-action: pan-y). h.down(e, sofort), h.move(x, dx), h.up(e, art) mit
  // art 'tap' (Finger kurz, ohne zu ziehen), 'drag' oder 'cancel'.
  function grip(target, line, h) {
    var held = null;
    function end(e, art) {
      held = null;
      line.classList.remove('plate__wide--held');
      if (h.up) { h.up(e, art); }
    }
    target.addEventListener('pointerdown', function (e) {
      if (e.button || held) { return; }
      var sofort = e.pointerType !== 'touch';
      held = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, los: sofort, weg: false };
      try { target.setPointerCapture(e.pointerId); } catch (err) { /* geht auch ohne */ }
      line.classList.add('plate__wide--held');
      if (h.down) { h.down(e, sofort); }
    });
    target.addEventListener('pointermove', function (e) {
      if (!held || e.pointerId !== held.id) { return; }
      if (!held.los) {
        var ax = Math.abs(e.clientX - held.x0), ay = Math.abs(e.clientY - held.y0);
        if (ax < 6 && ay < 6) { return; }
        if (ay >= ax) { end(e, 'cancel'); return; }   // senkrecht: die Seite scrollt
        held.los = true;
      }
      var dx = e.clientX - held.x;
      held.x = e.clientX;
      if (dx) { held.weg = true; h.move(e.clientX, dx); }
    });
    target.addEventListener('pointerup', function (e) {
      if (held && e.pointerId === held.id) { end(e, held.weg ? 'drag' : 'tap'); }
    });
    target.addEventListener('pointercancel', function (e) {
      if (held && e.pointerId === held.id) { end(e, 'cancel'); }
    });
  }

  function plate(box) {
    var root = el('div', 'plate');
    var stage = el('div', 'plate__stage');
    var rows = el('div', 'plate__rows');
    var old = box.querySelector('.post__app-poster');
    stage.style.aspectRatio = box.style.aspectRatio;
    box.style.aspectRatio = '';
    if (old) { box.removeChild(old); }
    box.classList.add('post__app--plate');
    root.appendChild(stage);
    root.appendChild(rows);
    box.appendChild(root);

    var ends = [0, 0];
    function nothing() {}

    // Anzeige: Name, gepunktete Linie, Wert, im gemeinsamen Gitter
    function readout(o) {
      var line = el('div', 'plate__row');
      var value = el('span', 'plate__value');
      line.appendChild(el('span', 'plate__name', o.name));
      line.appendChild(el('span', 'plate__dots'));
      line.appendChild(value);
      rows.appendChild(line);
      function set(text) { if (value.textContent !== text) { value.textContent = text; } }
      set(o.value || '');
      return { el: line, set: set, slide: nothing, to: nothing };
    }

    // Schalter: der Finger trifft das Label, das den (unsichtbaren) Schalter enthaelt
    function toggle(o) {
      var line = el('div', 'plate__wide plate__wide--toggle');
      var label = el('label', 'plate__toggle');
      var input = el('input', 'plate__check');
      var drawn = el('span', 'plate__switch');
      input.type = 'checkbox';
      input.setAttribute('role', 'switch');
      if (!ruhe()) { input.setAttribute('switch', ''); }   // iPhone: tickt beim Umlegen
      input.setAttribute('aria-label', o.name + ': ' + o.toggle[1]);
      drawn.setAttribute('aria-hidden', 'true');
      drawn.appendChild(el('span', 'plate__knob'));
      label.appendChild(input);
      label.appendChild(el('span', 'plate__side plate__side--a', o.toggle[0]));
      label.appendChild(drawn);
      label.appendChild(el('span', 'plate__side plate__side--b', o.toggle[1]));
      line.appendChild(el('span', 'plate__name', o.name));
      line.appendChild(label);
      rows.appendChild(line);
      input.addEventListener('change', function () {
        zucken(12);
        if (o.pick) { o.pick(o.toggle[input.checked ? 1 : 0]); }
      });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); input.click(); }
      });
      function set(c) { input.checked = c === o.toggle[1]; }
      set(o.value || o.toggle[0]);
      return { el: line, set: set, slide: nothing, to: nothing };
    }

    // Stellband und Schieber: oben Name und Wert, darunter der Griff ueber die ganze Breite
    function wide(o) {
      var line = el('div', 'plate__wide');
      var head = el('div', 'plate__head');
      var value = el('span', 'plate__value');
      var ctl = el('div', o.range ? 'plate__range' : 'plate__dial');
      head.appendChild(el('span', 'plate__name', o.name));
      head.appendChild(value);
      line.appendChild(head);
      line.appendChild(ctl);
      rows.appendChild(line);
      ctl.tabIndex = 0;
      ctl.setAttribute('role', 'slider');
      ctl.setAttribute('aria-label', o.name);
      function set(text) {
        if (value.textContent !== text) { value.textContent = text; }
        ctl.setAttribute('aria-valuetext', text);
      }
      var api = { el: line, set: set, slide: nothing, to: nothing };
      if (o.dial) { dial(o.dial, line, ctl, api); set(o.value || ''); }
      else { range(o.range, line, ctl, api, set); }
      return api;
    }

    // Das Band ohne Ende: Striche, die man seitwaerts zieht; leise Pfeile an den Enden sagen,
    // dass es in beide Richtungen weitergeht.
    function dial(d, line, ctl, api) {
      var tape = el('span', 'plate__tape');
      var links = el('span', 'plate__arrow', '‹'), rechts = el('span', 'plate__arrow', '›');
      links.setAttribute('aria-hidden', 'true');
      rechts.setAttribute('aria-hidden', 'true');
      ctl.appendChild(links);
      ctl.appendChild(tape);
      ctl.appendChild(rechts);
      grip(ctl, line, {
        down: function () { if (d.grab) { d.grab(); } },
        move: function (x, dx) { d.turn(dx); },
        up: function () { if (d.release) { d.release(); } }
      });
      ctl.addEventListener('keydown', function (e) {
        var s = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
        if (!s) { return; }
        e.preventDefault();
        d.turn(s * (d.key || 12));
      });
      api.slide = function (px) { tape.style.setProperty('--x', px + 'px'); };
    }

    // Der Schieber mit Grenzen. Gerechnet wird mit Vielfachen von step ab min.
    function range(r, line, ctl, api, set) {
      var step = r.step || 1, tick = r.ticks || step, span = r.max - r.min;
      var dec = Math.max(places(step), places(r.min));
      var track = el('span', 'plate__track'), handle = el('span', 'plate__handle');
      var cur = null, amGriff = false, versatz = 0, k, n = Math.round(span / tick);
      var text = r.text || function (v) { return String(v); };
      function places(x) { var s = String(x), i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; }
      function fang(v) {
        v = Math.max(r.min, Math.min(r.max, v));
        return +(r.min + Math.round((v - r.min) / step) * step).toFixed(dec);
      }
      function strich(v) { return Math.floor((v - r.min) / tick + 1e-6); }
      for (k = 0; k <= n; k++) {
        var t = el('span', 'plate__tick');
        t.style.left = Math.min(100, k * tick / span * 100) + '%';
        track.appendChild(t);
      }
      track.appendChild(handle);
      var a = (r.ends && r.ends[0]) || String(r.min), b = (r.ends && r.ends[1]) || String(r.max);
      ctl.appendChild(el('span', 'plate__end', a));
      ctl.appendChild(track);
      ctl.appendChild(el('span', 'plate__end plate__end--b', b));
      // Die Enden aller Schieber gleich breit (die Schrift hat feste Breite): die Linien fluchten.
      ends[0] = Math.max(ends[0], a.length);
      ends[1] = Math.max(ends[1], b.length);
      rows.style.setProperty('--plate-end-a', ends[0] + 'ch');
      rows.style.setProperty('--plate-end-b', ends[1] + 'ch');
      ctl.setAttribute('aria-valuemin', r.min);
      ctl.setAttribute('aria-valuemax', r.max);
      function zeige() {
        handle.style.left = ((cur - r.min) / span * 100) + '%';
        ctl.setAttribute('aria-valuenow', cur);
        set(text(cur));
      }
      function to(v) { cur = fang(v); zeige(); }
      // Vom Nutzer: Wert setzen und melden; auf Android ein Hauch, wenn er einen Strich kreuzt.
      function stelle(v, fuehlen) {
        v = fang(v);
        if (v === cur) { return; }
        if (fuehlen && strich(v) !== strich(cur)) { zucken(4); }
        cur = v;
        zeige();
        if (r.change) { r.change(cur); }
      }
      function bei(x) {
        var b = track.getBoundingClientRect();
        return r.min + (x - b.left) / (b.width || 1) * span;
      }
      // Wer den Griff trifft (22 px um ihn), zieht ihn mit dem Abstand, den er hatte; wer daneben
      // trifft, holt ihn her: die Maus sofort, der Finger beim Tippen oder beim ersten Schritt.
      grip(ctl, line, {
        down: function (e, sofort) {
          var b = track.getBoundingClientRect(), hx = b.left + (cur - r.min) / span * b.width;
          amGriff = Math.abs(e.clientX - hx) <= 22;
          versatz = amGriff ? hx - e.clientX : 0;
          if (sofort && !amGriff) { stelle(bei(e.clientX), false); }
        },
        move: function (x) { stelle(bei(x + versatz), true); },
        up: function (e, art) {
          if (art === 'tap' && !amGriff) { stelle(bei(e.clientX), true); }
        }
      });
      ctl.addEventListener('keydown', function (e) {
        var d = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -tick, PageUp: tick }[e.key];
        var v = e.key === 'Home' ? r.min : e.key === 'End' ? r.max : d ? cur + d : null;
        if (v === null) { return; }
        e.preventDefault();
        stelle(v, false);
      });
      api.to = to;
      to(r.value === undefined ? r.min : r.value);
    }

    function row(o) {
      if (o.toggle) { return toggle(o); }
      if (o.dial || o.range) { return wide(o); }
      return readout(o);
    }
    return { stage: stage, row: row };
  }
  window.feedPlate = plate;

  // Apps und ihre Vorschaubilder tragen dieselbe Nummer wie dieses Skript (?v=, post/version.txt):
  // sonst zeigt ein Geraet nach einer Aenderung noch tagelang die alte App im neuen Rahmen.
  var STAND = (function () {
    var m = document.currentScript && /[?&]v=(\d+)/.exec(document.currentScript.src || '');
    return m ? '?v=' + m[1] : '';
  })();
  function dark() { return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); }
  var apps = {};
  // Eine App darf ein Objekt zurueckgeben, alles darin ist freiwillig: end() vor dem Entfernen des
  // Posts, pause() wenn eine andere App das Vollbild bekommt, full(an), rect() und focus() siehe openFull.
  function buildApp(item, base) {
    var box = el('div', 'post__app');
    var name = item.src.replace(/^.*\//, '').replace(/\.js$/, '');
    var poster;
    box.style.aspectRatio = (item.width || 1) + ' / ' + (item.height || 1);
    if (item.poster) {
      poster = el('img', 'post__app-poster');
      poster.alt = item.alt || '';
      poster.loading = 'lazy';
      poster.src = base + (item.posterDark && dark() ? item.posterDark : item.poster) + STAND;
      box.appendChild(poster);
    }
    function start() {
      if (!apps[name]) {
        apps[name] = new Promise(function (resolve, reject) {
          var script = document.createElement('script');
          script.src = base + item.src + STAND;
          script.onload = resolve;
          script.onerror = reject;
          document.head.appendChild(script);
        });
      }
      apps[name].then(function () {
        if (!window.feedApps || !window.feedApps[name] || !box.isConnected) { return; }
        onGrid(box);
        box.feedApp = window.feedApps[name](box) || null;
        if (full && full.box === box) { tellFull(box, true); }   // geoeffnet, bevor die App da war
      }, function () { /* ohne Skript bleibt das Vorschaubild stehen */ });
    }
    if (!window.IntersectionObserver) { window.setTimeout(start, 0); return box; }
    var seen = new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting) { seen.disconnect(); start(); }
    }, { rootMargin: '300px' });
    seen.observe(box);
    return box;
  }

  // ---------- Vollbild fuer Apps ----------
  //
  // Hat der Eintrag einer App in posts.json "full": true, steht im Kopf des Posts "fullscreen",
  // aber nur, wo der Post allein steht (show): im Feed sieht er aus wie jeder andere.
  // Dann fuellt dieselbe laufende App den Bildschirm, ohne Feed und ohne Browser, wo der das kann
  // (Fullscreen API: Rechner, Android, iPad; das iPhone kennt sie nicht, dort deckt die App die
  // Seite ab). Das Feld der App wird dafuer nie im DOM umgehaengt, sonst laedt ein iframe neu und die
  // Musik bricht ab: es wird nur fest positioniert (.post__app--full), ein leeres Feld (platz) haelt
  // seine Stelle im Post frei, dahinter liegt ein eigener Grund. Es fliegt von seinem Platz auf und
  // zurueck wie die Bilder. Schliessen: "close", Escape, Zurueck (ein Eintrag im Verlauf).
  //
  // Die App erfaehrt es ueber full(an), sobald ihr Feld seine neue Groesse hat und noch vor dem
  // naechsten Bild. rect() sagt, wo im grossen Feld der Post laege, wenn sie ihn anders legt als mittig
  // in seinem Format: von dort und dorthin fliegt sie, sonst spraenge ihr Inhalt an den Enden des Flugs.
  // focus() nimmt den Fokus (true), sonst bekommt ihn "close".

  var full = null;          // das offene Vollbild einer App, sonst null
  var fullPlace = '';       // Adresse, unter der es zuletzt offen war, solange die Seite danach nicht neu gebaut wurde
  // Bewegung, fuer dieses Vollbild und das der Bilder
  var EASE = ' cubic-bezier(0.2, 0.8, 0.2, 1)';
  var FLY = 'transform 0.3s' + EASE + ', border-radius 0.3s ease';
  var FADE_IN = 'opacity 0.3s ease';
  var FADE_OUT = 'opacity 0.2s' + EASE;   // der Grund ist weg, bevor das Bild landet
  var QUICK = 'opacity 0.15s ease';       // Knopf und Punkte

  function tellFull(box, on) {
    if (box.feedApp && box.feedApp.full) { box.feedApp.full(on); }
  }

  // "fullscreen" in den Kopf eines Posts, fuer jede seiner Apps, die es kann.
  function addFulls(article, post) {
    var boxes = article.querySelectorAll('.post__app');
    var group = el('span', 'post__controls');
    (post.media || []).filter(function (item) { return item.type === 'app'; }).forEach(function (item, i) {
      var button;
      if (!item.full) { return; }
      button = el('button', 'post__share post__full', 'fullscreen');
      button.type = 'button';
      button.addEventListener('click', function () { openFull(boxes[i], item, button); });
      group.appendChild(button);
    });
    if (group.firstChild) { article.querySelector('.post__head').appendChild(group); }
  }

  // Das echte Vollbild des Browsers. Er darf ablehnen; die App deckt die Seite trotzdem ab.
  function realFull() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function askReal() {
    var root = document.documentElement, ask = root.requestFullscreen || root.webkitRequestFullscreen, wait;
    if (!ask || realFull()) { return; }
    try {
      wait = ask.call(root, { navigationUI: 'hide' });
      if (wait && wait.catch) { wait.catch(function () { /* dann ohne */ }); }
    } catch (e) { /* dann ohne */ }
  }
  function leaveReal() {
    var quit = document.exitFullscreen || document.webkitExitFullscreen, wait;
    if (!quit || !realFull()) { return; }
    wait = quit.call(document);
    if (wait && wait.catch) { wait.catch(function () { /* schon draussen */ }); }
  }

  // Wo der Post im grossen Feld v.box liegt: wie die App es sagt, sonst sein Format aus posts.json,
  // ganz zu sehen und mittig.
  function fullRect(v) {
    var w = v.box.offsetWidth, h = v.box.offsetHeight, r = (v.item.width || 1) / (v.item.height || 1);
    var iw = Math.min(w, h * r), own = v.box.feedApp && v.box.feedApp.rect && v.box.feedApp.rect();
    if (own) { return { left: v.box.offsetLeft + own.left, top: v.box.offsetTop + own.top, width: own.width, height: own.height }; }
    return { left: v.box.offsetLeft + (w - iw) / 2, top: v.box.offsetTop + (h - iw / r) / 2, width: iw, height: iw / r };
  }

  // Das Feld im Post auf ganze Pixel der Seite ruecken (hoechstens einen halben). Einen krummen Platz rundet
  // jeder Browser anders, wenn er einen iframe zeichnet, und nach dem Flug ruckte es um einen Bildpunkt.
  function onGrid(box) {
    var r, x, y;
    if (full && full.box === box) { return; }
    box.style.left = box.style.top = '';
    r = box.getBoundingClientRect(); x = r.left + window.pageXOffset; y = r.top + window.pageYOffset;
    box.style.left = (Math.round(x) - x) + 'px'; box.style.top = (Math.round(y) - y) + 'px';
  }

  // Das grosse Feld so zeigen, als laege sein Post im Rechteck rect. Verkleinert wird um die Mitte des Posts.
  function flyTo(v, rect) {
    var r = fullRect(v), y = window.pageYOffset;
    rect = { left: Math.round(rect.left), top: Math.round(rect.top + y) - y, width: rect.width, height: rect.height };   // dort liegt es, siehe onGrid
    v.box.style.transformOrigin = (r.left - v.box.offsetLeft + r.width / 2) + 'px ' + (r.top - v.box.offsetTop + r.height / 2) + 'px';
    v.box.style.transform = flight(r, rect);
  }

  // Der Post steht wieder so hoch im Fenster wie beim Oeffnen, auch wenn das Telefon inzwischen
  // gedreht wurde oder das Fenster des Browsers seine Groesse geaendert hat.
  function realign(v) {
    var node = v.space.parentNode ? v.space : v.box;
    var off = node.isConnected ? node.getBoundingClientRect().top - v.top : 0;
    if (Math.abs(off) >= 1) { window.scrollBy(0, off); }
  }

  // Was sonst auf der Seite laeuft, haelt an: Videos, Ton, andere Apps.
  function hush(box, on) {
    var nodes = document.querySelectorAll('.post__media'), boxes = document.querySelectorAll('.post__app'), i;
    for (i = 0; i < nodes.length; i++) {
      if (!nodes[i].pause) { continue; }
      if (on) { nodes[i].pause(); }
      if (watcher && nodes[i].tagName === 'VIDEO') { watcher[on ? 'unobserve' : 'observe'](nodes[i]); }
    }
    for (i = 0; on && i < boxes.length; i++) {
      if (boxes[i] !== box && boxes[i].feedApp && boxes[i].feedApp.pause) { boxes[i].feedApp.pause(); }
    }
  }

  function openFull(box, item, button) {
    var root = document.documentElement, rect, v;
    if (full || root.classList.contains('full-open')) { return; }
    onGrid(box);
    rect = box.getBoundingClientRect();
    v = full = {
      box: box, item: item, button: button, top: rect.top, real: false, leaving: false,
      space: el('div', 'post__app-space'), ground: el('div', 'full__ground'), close: el('button', 'full__close', 'close')
    };
    v.close.type = 'button';
    v.close.addEventListener('click', leaveFull);
    if (box.style.aspectRatio) { v.space.style.aspectRatio = box.style.aspectRatio; }
    else { v.space.style.height = rect.height + 'px'; }
    askReal();                                     // muss direkt auf den Klick folgen
    if ('scrollRestoration' in window.history) { window.history.scrollRestoration = 'manual'; }   // Safari rollt sonst beim Zurueck selbst, nach der Landung
    window.history.pushState({ full: true }, '', window.location.href);
    fullPlace = window.location.href;
    hush(box, true);
    growFull(v, rect);
  }

  function growFull(v, rect) {
    var box = v.box, root = document.documentElement, gap;
    gap = window.innerWidth - root.clientWidth;   // der Platz des Rollbalkens bleibt frei
    root.classList.add('full-open');
    root.setAttribute('data-full', v.item.src.replace(/^.*\//, '').replace(/\.js$/, ''));
    if (gap > 0) { root.style.paddingRight = gap + 'px'; }
    box.parentNode.insertBefore(v.space, box);
    box.parentNode.insertBefore(v.ground, box);
    box.appendChild(v.close);
    box.style.left = box.style.top = '';
    box.classList.add('post__app--full');
    tellFull(box, true);
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'fullscreen');
    if (!(box.feedApp && box.feedApp.focus && box.feedApp.focus())) { v.close.focus({ preventScroll: true }); }

    function alone() {
      if (full !== v) { return; }
      root.classList.add('full-alone');
      v.close.style.opacity = '';
    }
    if (still() || !onScreen(rect)) { alone(); return; }
    v.ground.style.opacity = v.close.style.opacity = '0';
    flyTo(v, rect);
    void box.offsetWidth;
    box.style.transition = FLY;
    v.ground.style.transition = v.close.style.transition = FADE_IN;
    box.style.transform = v.ground.style.opacity = '';
    after(box, 'transform', alone);
  }

  // now: ohne Bewegung, wenn der Post gleich entfernt wird.
  function closeFull(now) {
    var v = full, box, root = document.documentElement, rect;
    if (!v) { return; }
    full = null;
    box = v.box;
    root.classList.remove('full-alone');
    leaveReal();
    realign(v);

    function finish() {
      if (v.done) { return; }
      v.done = true;
      [v.space, v.ground, v.close].forEach(function (n) { if (n.parentNode) { n.parentNode.removeChild(n); } });
      box.classList.remove('post__app--full');
      ['role', 'aria-modal', 'aria-label'].forEach(function (n) { box.removeAttribute(n); });
      box.style.transition = box.style.transform = box.style.transformOrigin = '';
      root.classList.remove('full-open');
      root.removeAttribute('data-full');
      root.style.paddingRight = '';
      onGrid(box);
      tellFull(box, false);
      realign(v);
      hush(box, false);
      if (v.button.isConnected) { v.button.focus({ preventScroll: true }); }
      window.setTimeout(function () {
        if (!full && 'scrollRestoration' in window.history) { window.history.scrollRestoration = 'auto'; }
      }, 600);
      if (!v.real) { return; }
      // Der Browser verlaesst sein Vollbild erst jetzt und aendert dabei die Groesse des Fensters.
      function again() { realign(v); }
      window.addEventListener('resize', again);
      window.setTimeout(function () { window.removeEventListener('resize', again); }, 1200);
    }

    rect = v.space.parentNode ? v.space.getBoundingClientRect() : null;
    if (now || v.real || still() || !rect || !onScreen(rect)) { finish(); return; }
    box.style.transition = FLY;
    v.ground.style.transition = FADE_OUT;
    v.close.style.transition = QUICK;
    flyTo(v, rect);
    v.ground.style.opacity = v.close.style.opacity = '0';
    after(box, 'transform', finish);
  }

  // Schliessen ueber Knopf oder Escape: ueber das Zurueck des Browsers, wie beim Vollbild der Bilder.
  function leaveFull() {
    if (!full || full.leaving) { return; }
    full.leaving = true;
    if (window.history.state && window.history.state.full) { window.history.back(); }
    else { closeFull(); }
  }

  // Wer das echte Vollbild verlaesst (Escape, Zurueck auf Android, Geste), verlaesst auch dieses.
  function realChanged() {
    if (!full) {
      // erlaubt, als es schon wieder zu war
      if (realFull() === document.documentElement) { leaveReal(); }
      return;
    }
    if (realFull()) { full.real = true; } else if (full.real) { leaveFull(); }
  }
  window.addEventListener('resize', function () { Array.prototype.forEach.call(document.querySelectorAll('.post__app'), onGrid); });
  document.addEventListener('fullscreenchange', realChanged);
  document.addEventListener('webkitfullscreenchange', realChanged);
  document.addEventListener('keydown', function (e) {
    if (full && e.key === 'Escape') { e.preventDefault(); leaveFull(); }
  });
  // Steht vor dem popstate der Feed-Seite: Zurueck aus dem Vollbild (und danach wieder vorwaerts)
  // aendert nichts an der Adresse, der Feed wird dafuer nicht neu gebaut.
  window.addEventListener('popstate', function (e) {
    if (full) { closeFull(); } else if (fullPlace !== window.location.href) { return; }
    e.stopImmediatePropagation();
  });
  window.feedFull = { close: leaveFull };

  function buildAudio(item, base) {
    var box = el('div', 'post__audio');
    var node = document.createElement('audio');
    node.controls = true;
    node.preload = 'metadata';
    node.className = 'post__media';
    node.src = base + item.src;
    if (item.name) { box.appendChild(el('span', 'post__name', item.name)); }
    box.appendChild(node);
    return box;
  }

  function buildFile(item, base) {
    var a = el('a', 'post__file');
    var size = formatSize(item.size);
    a.href = base + item.src;
    a.setAttribute('download', item.name || '');
    a.appendChild(el('span', '', item.name || item.src.split('/').pop()));
    if (size) { a.appendChild(el('span', 'post__size', size)); }
    return a;
  }

  // ---------- Artikel ----------
  //
  // Ein Post mit Titel ("title") ist ein Artikel. Er hat dazu "slug", einmal aus dem Titel gemacht
  // und dann behalten: unter writing/<slug>/ liegt seine eigene Seite (erzeugt von .github/share.py).
  // Im Feed steht er als Karte (buildCard): oben sein erstes Bild, darunter auf Papier eine leise
  // Angabe, der Titel und zwei Zeilen vom Anfang; die ganze Karte ist ein Link auf seine Seite.
  // Ganz zeigt ihn buildArticle: auf seiner Seite und, solange er ein Entwurf ist (dann hat er
  // noch keine Seite), im Feed unter "#<id>".

  var WORDS_PER_MINUTE = 230;

  function isArticle(post) { return !!(post && typeof post.title === 'string' && post.title.replace(/\s/g, '')); }

  // Der Text ohne die Zeichen fuer die Form. drop: Durchgestrichenes faellt ganz weg
  // (fuer Titel, Adresse und Anriss; dort soll nur stehen, was gilt).
  function plain(text, drop) {
    text = String(text || '');
    if (drop) { text = text.replace(/~~[^~\n]+?~~/g, ''); }
    return text.replace(/\[([^\]\n]+?)\]\((?:https?:\/\/|mailto:)[^\s)]+\)/g, '$1')
      .replace(/~~([^~\n]+?)~~/g, '$1')
      .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
      .replace(/\*([^*\s][^*\n]*?)\*/g, '$1')
      .replace(/`([^`\n]+?)`/g, '$1')
      .replace(/^(>\s?|- )/gm, '');
  }
  function plainTitle(title) { return plain(title, true).replace(/\s+/g, ' ').replace(/^ | $/g, ''); }

  // Der Titel fuer Stellen ohne Form (Link-Vorschau, "social"): "titlePlain", wenn der Post einen
  // hat, sonst plainTitle. Die Adresse (slug) rechnet immer mit plainTitle.
  function textTitle(post) {
    var own = post && post.titlePlain;
    return typeof own === 'string' && own.replace(/\s/g, '') ? own.replace(/\s+/g, ' ').replace(/^ | $/g, '') : plainTitle(post && post.title);
  }

  // Lesezeit: Woerter durch 230, aufgerundet, mindestens 1.
  function minutes(text) {
    var words = prose(text).split(/\s+/).filter(function (w) { return !!w; }).length;
    return Math.max(1, Math.ceil(words / WORDS_PER_MINUTE));
  }

  // Die Adresse eines Artikels aus seinem Titel: kleine lateinische Buchstaben und Ziffern, Woerter
  // mit Bindestrichen, hoechstens 80 Zeichen, eindeutig unter allen Posts (sonst -2, -3 ...).
  // .github/share.py rechnet genauso (slug_of) und nimmt nur, was zu diesem Muster passt.
  function slugOf(title, posts, id) {
    var base = plainTitle(title).toLowerCase();
    var taken = {}, slug, n = 2, i;
    if (base.normalize) { base = base.normalize('NFKD'); }
    base = base.replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/['‘’`]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (base.length > 80) { base = base.slice(0, 81).replace(/-[^-]*$/, '').replace(/-+$/, '') || base.slice(0, 80); }
    if (!base) { base = String(id || 'article').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'article'; }
    for (i = 0; i < (posts || []).length; i++) {
      if (posts[i].id !== id && posts[i].slug) { taken[posts[i].slug] = true; }
    }
    slug = base;
    while (taken[slug]) { slug = base + '-' + n; n++; }
    return slug;
  }

  // Wohin die Karte fuehrt: zur Seite des Artikels, als Entwurf (noch ohne Seite) in den Feed.
  // Die Seite liegt an der Wurzel der Domain.
  function articleHref(post) {
    return post.draft || !post.slug ? '/feed/#' + post.id : '/writing/' + post.slug + '/';
  }

  function visualsOf(post) {
    return (post.media || []).filter(function (item) { return item.type === 'image' || item.type === 'video'; });
  }

  // Der Ausschnitt des ersten Bildes, den der Editor waehlen kann ("cover": x, y, w, h als Anteile
  // von 0 bis 1). Die Datei bleibt ganz; Karte und Seite zeigen nur diesen Teil. Gilt nur, wenn
  // die Zahlen stimmen und das erste Bild oder Video ein Bild ist; sonst null.
  function coverOf(post) {
    var c = post && post.cover, first = post ? visualsOf(post)[0] : null, k, keys = ['x', 'y', 'w', 'h'];
    if (!c || typeof c !== 'object' || !first || first.type !== 'image') { return null; }
    for (k = 0; k < keys.length; k++) {
      if (typeof c[keys[k]] !== 'number' || !isFinite(c[keys[k]]) || c[keys[k]] < 0 || c[keys[k]] > 1) { return null; }
    }
    if (c.w <= 0.05 || c.h <= 0.05 || c.x + c.w > 1.0001 || c.y + c.h > 1.0001) { return null; }
    return { x: c.x, y: c.y, w: c.w, h: c.h };
  }

  // Wie breit das Bild im Rahmen steht, gemessen an der Breite des Rahmens, wenn es den
  // Ausschnitt c zeigt. ratio: Format des Rahmens; ohne: das des Ausschnitts selbst.
  // Ohne Breite und Hoehe des Bildes: 0 (dann wird nicht beschnitten).
  function cropScale(item, c, ratio) {
    var own;
    if (!(item.width && item.height)) { return 0; }
    own = (c.w * item.width) / (c.h * item.height);
    return ratio && own > ratio ? own / ratio / c.w : 1 / c.w;
  }

  // Legt das Bild node in einen Rahmen (.post__crop), der nur den Ausschnitt c zeigt, mittig.
  // Mit ratio hat der Rahmen dieses Format (die Karte, 100 : 41) und zeigt davon die Mitte des
  // Ausschnitts; sonst das Format des Ausschnitts. Ist der Rahmen niedriger (max-height auf der
  // Seite), faellt oben und unten gleich viel weg. Gibt den Rahmen zurueck.
  function cropped(node, item, c, ratio, className) {
    var box = el('span', 'post__crop' + (className ? ' ' + className : ''));
    var own = (c.w * item.width) / (c.h * item.height);
    if (!ratio) { box.style.aspectRatio = (c.w * item.width).toFixed(1) + ' / ' + (c.h * item.height).toFixed(1); }
    if (ratio && own > ratio) {
      // breiter als der Rahmen: in voller Hoehe, waagrecht mittig
      node.style.height = (100 / c.h) + '%';
      node.style.width = 'auto';
      node.style.top = (-100 * c.y / c.h) + '%';
      node.style.left = '50%';
      node.style.transform = 'translateX(' + (-100 * (c.x + c.w / 2)) + '%)';
    } else {
      // in voller Breite, senkrecht mittig
      node.style.width = (100 / c.w) + '%';
      node.style.left = (-100 * c.x / c.w) + '%';
      node.style.top = '50%';
      node.style.transform = 'translateY(' + (-100 * (c.y + c.h / 2)) + '%)';
    }
    box.appendChild(node);
    return box;
  }

  // Die Karte im Feed (und in der Liste und Vorschau des Editors).
  function buildCard(post, base, eager) {
    var card = el('a', 'post__card');
    var panel = el('span', 'post__panel');
    var title = el('span', 'post__headline');
    var cover = visualsOf(post)[0];
    var cut = coverOf(post);
    var excerpt = plain(prose(post.text), true).replace(/\s+/g, ' ').replace(/^ /, '').slice(0, 320);
    var img = null, scale = 0;
    card.href = articleHref(post);
    if (cover && cover.type === 'video' && cover.poster) {
      // ein Video steht hier still, als sein Vorschaubild
      img = el('img');
      img.src = base + cover.poster;
      img.loading = 'lazy';
      img.decoding = 'async';
    } else if (cover && cover.type === 'image') {
      scale = cut ? cropScale(cover, cut, 100 / 41) : 0;
      img = buildVisual(cover, base, eager, column(scale || 1));
    }
    if (img) {
      img.className = 'post__cover';
      img.alt = '';           // die Karte heisst nach ihrem Titel
      // der gewaehlte Ausschnitt: davon der Teil im Format der Karte, mittig
      card.appendChild(scale ? cropped(img, cover, cut, 100 / 41, 'post__crop--card') : img);
    }
    panel.appendChild(el('span', 'post__kind', 'article · ' + minutes(post.text) + ' min'));
    fillInline(title, post.title, true);
    panel.appendChild(title);
    if (excerpt) { panel.appendChild(el('span', 'post__excerpt', excerpt)); }
    card.appendChild(panel);
    return card;
  }

  // Im Artikel ist jede Zeile ein eigener Absatz (wie im Entwurf, entwurf/artikel/wahl.html): wer im
  // Editor schreibt, trennt Absaetze meist mit einem einfachen Zeilenumbruch. Im Feed bleibt es ein <br>.
  function paragraphs(body) {
    var blocks = body.querySelectorAll('p'), i, p, next, node;
    for (i = 0; i < blocks.length; i++) {
      p = blocks[i];
      if (p.parentNode !== body || !p.querySelector('br')) { continue; }
      next = el('p');
      while (p.firstChild) {
        node = p.firstChild;
        if (node.nodeName === 'BR' && node.parentNode === p) {
          p.removeChild(node);
          body.insertBefore(next, p);
          next = el('p');
        } else {
          next.appendChild(node);
        }
      }
      body.replaceChild(next, p);
    }
  }

  // Die Liste "more writing" (bis zu drei andere Artikel, neueste zuerst): Titel mit seiner Form
  // links, Datum rechts. Wie die Liste unter writing/, die .github/share.py schreibt.
  function buildMore(more) {
    var section = el('section', 'article__more');
    var list = el('ul', 'writing__list');
    var item, link, i;
    section.setAttribute('aria-label', 'more writing');
    section.appendChild(el('p', 'article__label', 'more writing'));
    for (i = 0; i < more.length && i < 3; i++) {
      item = el('li', 'writing__item');
      link = el('a', 'writing__title');
      link.href = articleHref(more[i]);
      fillInline(link, more[i].title, true);
      item.appendChild(link);
      item.appendChild(el('span', 'writing__date', formatDay(more[i].date)));
      list.appendChild(item);
    }
    section.appendChild(list);
    return section;
  }

  // Anhaenge mitten im Text eines Artikels (Zeile FIGURE): einer, oder mehrere nebeneinander in gleicher
  // Hoehe. Auf dem Telefon stehen zwei nebeneinander, ab drei wischt man (das naechste schaut herein).
  function buildFigure(match, media, visual, base) {
    var wide = /wide/.test(match[3]), loop = /loop/.test(match[3]);
    var list = figureItems(match, media);
    var figure = el('figure', 'article__inline' + (wide ? ' article__inline--wide' : ''));
    var row = list.length > 1 ? el('div', 'article__row' + (list.length > 2 ? ' article__row--swipe' : '')) : figure;
    var sum = 0, most = 0, caption;
    if (!list.length) { return null; }

    function ratio(item) { return item.width && item.height ? item.width / item.height : 1; }
    list.forEach(function (n) { sum += ratio(media[n]); most = Math.max(most, ratio(media[n])); });
    list.forEach(function (n) {
      var item = media[n], share = ratio(item) / sum, node, phone;
      if (item.type === 'image' || item.type === 'video') {
        phone = 'calc((100vw - 2.5rem) * ' + (list.length > 2 ? 0.82 : share).toFixed(3) + ')';
        node = buildVisual(item, base, false, wide ?
          '(max-width: 639px) ' + phone + ', (max-width: 1024px) calc((100vw - 2.5rem) * ' + share.toFixed(3) + '), ' + Math.round(984 * share) + 'px' :
          '(max-width: 639px) ' + phone + ', ' + Math.round(627 * share) + 'px');
        if (item.pixel) { node.className += ' pixel'; }
        if (loop && item.type === 'video') { bare(node); }
        node.setAttribute('data-at', String(visual.indexOf(item)));
      } else if (item.type === 'app') { node = buildApp(item, base); }
      else if (item.type === 'audio') { node = buildAudio(item, base); }
      else { node = buildFile(item, base); }
      if (row !== figure) {                        // gleiche Hoehe: nebeneinander und (--part) beim Wischen
        node.style.flexGrow = ratio(item).toFixed(4);
        node.style.setProperty('--part', (ratio(item) / most).toFixed(4));
      }
      row.appendChild(node);
    });
    if (row !== figure) { figure.appendChild(row); }
    if (match[1]) {
      caption = el('figcaption', 'article__caption');
      fillInline(caption, match[1], false);
      figure.appendChild(caption);
    }
    return figure;
  }

  // Der ganze Artikel: Bild, leise Zeile mit "share", Titel, feine Linie, Text, weitere Dateien,
  // am Ende eine feine Linie mit "share", "all writing" und "feed", bis zu drei andere Artikel
  // (more, neueste zuerst) und der Name als Weg nach Hause.
  // Die Knoepfe "share" (.article__share) verdrahtet die Seite, die ihn zeigt.
  function buildArticle(post, base, more, eager) {
    var root = el('article', 'article');
    var visual = visualsOf(post);
    var media = post.media || [];
    var meta = el('div', 'article__meta');
    var when = el('span', 'article__when', 'article · ' + minutes(post.text) + ' min read · ');
    var time = el('time', '', formatDay(post.date));
    var title = el('h1', 'article__title');
    var end = el('div', 'article__end');
    var cut = coverOf(post);
    var used = [];            // was im Text steht, kommt darunter nicht noch einmal
    var body, figure, node, scale, link, author, i;

    function share() {
      var button = el('button', 'article__quiet article__share', 'share');
      button.type = 'button';
      button.setAttribute('aria-live', 'polite');
      return button;
    }

    root.id = post.id;
    if (visual.length) {
      figure = el('figure', 'article__figure');
      // mit gewaehltem Ausschnitt steht das Bild groesser im Rahmen, als der Rahmen breit ist
      scale = cut ? cropScale(visual[0], cut, 3 / 2) : 0;
      node = buildVisual(visual[0], base, eager, scale ?
        '(max-width: 780px) calc((100vw - 2.5rem) * ' + scale.toFixed(3) + '), calc(728px * ' + scale.toFixed(3) + ')' :
        '(max-width: 780px) calc(100vw - 2.5rem), 728px');
      node.className = 'post__media article__image' + (visual[0].pixel ? ' pixel' : '');
      node.setAttribute('data-at', '0');
      figure.appendChild(scale ? cropped(node, visual[0], cut, 3 / 2, '') : node);
      root.appendChild(figure);
    }
    time.setAttribute('datetime', post.date || '');
    when.appendChild(time);
    meta.appendChild(when);
    meta.appendChild(share());
    root.appendChild(meta);
    fillInline(title, post.title, false);
    root.appendChild(title);
    body = buildText(post.text || '', function (match) {
      figureItems(match, media).forEach(function (n) { used.push(media[n]); });
      return buildFigure(match, media, visual, base);
    });
    body.className = 'article__body';
    paragraphs(body);
    root.appendChild(body);

    for (i = 1; i < visual.length; i++) {
      if (used.indexOf(visual[i]) !== -1) { continue; }
      node = buildVisual(visual[i], base, false, '(max-width: 680px) calc(100vw - 2.5rem), 627px');
      node.className = 'post__media article__media';
      node.setAttribute('data-at', String(i));
      root.appendChild(node);
    }
    for (i = 0; i < visual.length; i++) {
      if (visual[i].processing) {
        root.appendChild(el('p', 'post__note', 'The video is being prepared. It plays here in a minute or two.'));
        break;
      }
    }
    for (i = 0; i < media.length; i++) {
      if (used.indexOf(media[i]) !== -1) { continue; }
      if (media[i].type === 'app') { root.appendChild(buildApp(media[i], base)); }
      if (media[i].type === 'audio') { root.appendChild(buildAudio(media[i], base)); }
      if (media[i].type === 'file') { root.appendChild(buildFile(media[i], base)); }
    }

    end.appendChild(share());
    link = el('a', 'article__quiet article__all', 'all writing');
    link.href = '/writing/';
    end.appendChild(link);
    link = el('a', 'article__quiet article__feed', 'feed');
    link.href = '/feed/';
    end.appendChild(link);
    root.appendChild(end);

    if (more && more.length) { root.appendChild(buildMore(more)); }
    author = el('p', 'article__author');
    link = el('a', 'article__quiet', 'Gian-Luca Savino');
    link.href = '/';
    author.appendChild(link);
    root.appendChild(author);
    return root;
  }

  function buildPost(post, base, eager) {
    var article = el('article', 'post');
    var head = el('div', 'post__head');
    var date = el('a', 'post__date');
    var time = el('time', '', formatDate(post.date));
    var media = post.media || [];
    var visual = [];
    var i;

    article.id = post.id;
    // ein veroeffentlichter Artikel hat nur eine Adresse, seine Seite unter writing/
    date.href = isArticle(post) && !post.draft && post.slug ? articleHref(post) : '#' + post.id;
    time.setAttribute('datetime', post.date);
    date.appendChild(time);
    head.appendChild(date);
    article.appendChild(head);

    // Ein Artikel steht im Feed als Karte: ohne Karussell, ohne "more"
    if (isArticle(post)) {
      article.className = 'post post--article';
      article.appendChild(buildCard(post, base, eager));
      return article;
    }

    if (post.text) { article.appendChild(buildText(post.text)); }

    for (i = 0; i < media.length; i++) {
      if (media[i].type === 'image' || media[i].type === 'video') { visual.push(media[i]); }
    }
    if (visual.length === 1) { article.appendChild(buildVisual(visual[0], base, eager, column(1))).setAttribute('data-at', '0'); }
    if (visual.length > 1) { article.appendChild(buildCarousel(visual, base, eager)); }
    for (i = 0; i < visual.length; i++) {
      // Das Video wird gerade auf GitHub kleingerechnet: bis dahin steht nur das Vorschaubild.
      if (visual[i].processing) {
        article.appendChild(el('p', 'post__note', 'The video is being prepared. It plays here in a minute or two.'));
        break;
      }
    }
    for (i = 0; i < media.length; i++) {
      if (media[i].type === 'app') { article.appendChild(buildApp(media[i], base)); }
      if (media[i].type === 'audio') { article.appendChild(buildAudio(media[i], base)); }
      if (media[i].type === 'file') { article.appendChild(buildFile(media[i], base)); }
    }
    return article;
  }

  function note(container, message) {
    container.appendChild(el('p', 'posts__note', message));
  }

  // Vor dem Leeren eines Containers: seine Videos anhalten, freigeben und nicht mehr beobachten,
  // seine Apps beenden.
  function release(container) {
    var videos = container.querySelectorAll('video');
    var boxes = container.querySelectorAll('.post__app');
    var i;
    if (full && container.contains(full.box)) { closeFull(true); }
    for (i = 0; i < boxes.length; i++) {
      if (boxes[i].feedApp && boxes[i].feedApp.end) { boxes[i].feedApp.end(); }
      boxes[i].feedApp = null;
    }
    for (i = 0; i < videos.length; i++) {
      if (watcher) { watcher.unobserve(videos[i]); }
      videos[i].pause();
      videos[i].removeAttribute('src');
      videos[i].load();
    }
  }

  // Setzt die Posts in den Container. base ist der Pfad zum Ordner feed/.
  function render(container, posts, base) {
    var i;
    release(container);
    container.innerHTML = '';
    if (!posts.length) { note(container, 'Nothing here yet.'); return; }
    for (i = 0; i < posts.length; i++) {
      container.appendChild(buildPost(posts[i], base, i === 0));
    }
  }

  var CLAMP_LINES = 14;   // laengere Texte werden im Feed auf so viele Zeilen gekuerzt
  var LONG_LINES = 18;    // ... aber erst, wenn sie deutlich laenger sind

  // Lange Texte: gekuerzt, mit "more" zum Ausklappen. Im Feed und in der Liste des Editors.
  function addMore(article) {
    var text = article.querySelector('.post__text');
    var line, button;
    if (!text) { return; }
    line = parseFloat(window.getComputedStyle(text).lineHeight) || 22;
    if (text.scrollHeight <= line * LONG_LINES) { return; }
    button = el('button', 'post__more', 'more');
    button.type = 'button';
    button.setAttribute('aria-expanded', 'false');
    text.style.maxHeight = (line * CLAMP_LINES) + 'px';
    text.className = 'post__text post__text--clamped';
    button.addEventListener('click', function () {
      var open = button.getAttribute('aria-expanded') !== 'true';
      button.setAttribute('aria-expanded', open ? 'true' : 'false');
      button.textContent = open ? 'less' : 'more';
      text.className = open ? 'post__text' : 'post__text post__text--clamped';
      text.style.maxHeight = open ? '' : (line * CLAMP_LINES) + 'px';
      if (!open) { article.scrollIntoView(); }
    });
    text.parentNode.insertBefore(button, text.nextSibling);
  }

  window.feedRender = render;
  window.feedMore = addMore;
  window.feedBuildPost = buildPost;
  window.feedRelease = release;
  window.feedIsArticle = isArticle;
  window.feedPlainTitle = plainTitle;
  window.feedTextTitle = textTitle;
  window.feedCover = coverOf;
  window.feedArticleHref = articleHref;
  window.feedSlug = slugOf;
  window.feedFigure = FIGURE;
  window.feedHeading = HEADING;
  window.feedBuildArticle = buildArticle;

  var container = document.getElementById('posts');
  if (!container) { return; }

  // ---------- Nur auf der Feed-Seite: Teilen, lange Texte, ein Post allein, Vollbild ----------

  var all = [];             // auch Entwuerfe: im Feed stehen sie nicht, unter ihrer Adresse "#<id>" schon
  // Auf der eigenen Seite eines Posts (feed/p/<id>/, erzeugt von .github/share.py) steht
  // am Container, welcher Post gemeint ist und wo der Ordner feed/ liegt.
  var FEED = container.getAttribute('data-feed') || '';
  var ONLY = container.getAttribute('data-post') || '';
  // Eine Sammlung (genuary/) ist der Feed, auf die Posts mit diesem Hashtag beschraenkt;
  // eine Zahl dahinter zaehlt mit (#genuary, #genuary1, #genuary2027).
  var TAG = container.getAttribute('data-tag') || '';
  function tagged(post) {
    return !TAG || new RegExp('(^|\\s)#' + TAG + '\\d*(?![\\w-])', 'i').test(post.text || '');
  }

  // Die Adresse zum Teilen: die eigene Seite des Posts. Nur sie hat die Angaben, aus
  // denen WhatsApp, iMessage und andere eine Vorschau mit Bild bauen.
  // Ein Entwurf hat noch keine. Ein Artikel teilt seine Seite unter writing/.
  function linkTo(id) {
    var a = document.createElement('a');
    var post = find(id);
    if (post && isArticle(post) && !post.draft && post.slug) {
      a.href = articleHref(post);
      return a.href;
    }
    a.href = FEED || './';
    return a.href.replace(/[?#].*$/, '').replace(/[^\/]*$/, '') + (post && post.draft ? '#' + id : 'p/' + id + '/');
  }

  // Eine kurze Meldung unten am Fensterrand, die von selbst wieder verschwindet.
  var toastTimer = null;
  function toast(message, seconds) {
    var box = document.getElementById('toast');
    if (!box) {
      box = el('div', 'toast');
      box.id = 'toast';
      box.setAttribute('role', 'status');
      document.body.appendChild(box);
    }
    box.textContent = message;
    box.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { box.hidden = true; }, (seconds || 2) * 1000);
  }

  // Text in die Zwischenablage. Der neue Weg geht nur ueber https, der alte ueberall.
  function copy(text) {
    function oldWay() {
      var field = document.createElement('textarea');
      var ok = false;
      field.value = text;
      field.setAttribute('readonly', '');
      field.className = 'toast__field';
      document.body.appendChild(field);
      field.select();
      field.setSelectionRange(0, text.length);
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(field);
      return ok ? Promise.resolve() : Promise.reject(new Error('copy'));
    }
    if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(oldWay);
    }
    return oldWay();
  }

  // Teilen: der Link zur Einzelansicht des Posts kommt in die Zwischenablage.
  // Die Rueckmeldung steht dort, wo getippt wurde: der Knopf selbst sagt kurz
  // "link copied" und wird dann wieder zu "share". done: die Klasse fuer diese zwei Sekunden.
  function wireShare(button, id, short, done) {
    var timer = null, plainClass = button.className;
    button.addEventListener('click', function () {
      var url = linkTo(id);
      copy(url).then(
        function () {
          button.textContent = short ? 'copied' : 'link copied';
          button.className = plainClass + ' ' + done;
          window.clearTimeout(timer);
          timer = window.setTimeout(function () {
            button.textContent = 'share';
            button.className = plainClass;
          }, 2000);
        },
        function () { toast(url, 8); }      // ging nicht: den Link wenigstens zeigen
      );
    });
  }

  function addShare(article) {
    var button = el('button', 'post__share', 'share');
    button.type = 'button';
    button.setAttribute('aria-live', 'polite');
    // neben "fullscreen" ist wenig Platz
    wireShare(button, article.id, !!article.querySelector('.post__full'), 'post__share--done');
    // neben "fullscreen", wenn der Post es hat
    (article.querySelector('.post__controls') || article.querySelector('.post__head')).appendChild(button);
  }

  // Ein Artikel ganz: auf seiner eigenen Seite (writing/<slug>/) und, als Entwurf, im Feed unter
  // "#<id>". Die Spalte wird dafuer breiter (.article-page, .posts--article), und die Kopfzeile
  // nennt "writing" als den Ort, an dem man ist: ohne Link, wie auf der Liste unter writing/.
  // Im Feed wird "feed" dafuer solange wieder ein Link.
  function articleMode(on) {
    var nav = document.querySelector('.site-header__nav');
    var kids = nav && !ONLY ? nav.children : [];   // eigene Seiten bringen ihre Kopfzeile fertig mit
    var i, word, swap;
    document.body.classList.toggle('article-page', on);
    container.classList.toggle('posts--article', on);
    for (i = 0; i < kids.length; i++) {
      word = kids[i].textContent;
      if (word !== 'feed' && word !== 'writing') { continue; }
      if ((word === 'writing') === on ? kids[i].tagName === 'SPAN' : kids[i].tagName === 'A') { continue; }
      swap = el(kids[i].tagName === 'A' ? 'span' : 'a', '', word);
      if (swap.tagName === 'A') { swap.href = word === 'feed' ? (FEED || './') : '/writing/'; }
      nav.replaceChild(swap, kids[i]);
    }
  }

  function showArticle(post, id) {
    var more = all.filter(function (p) { return isArticle(p) && !p.draft && p.slug && p.id !== post.id; })
      .sort(function (a, b) { return (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0); }).slice(0, 3);
    var view, shares, back, i;
    release(container);
    container.innerHTML = '';
    articleMode(true);
    view = container.appendChild(buildArticle(post, FEED, more, true));
    shares = view.querySelectorAll('.article__share');
    for (i = 0; i < shares.length; i++) { wireShare(shares[i], post.id, false, 'article__quiet--done'); }
    if (!ONLY) {
      // im Feed selbst (ein Entwurf): zurueck ohne neu zu laden, an die Stelle des Posts
      back = el('a', 'posts__back', '← all posts');
      back.href = './';
      container.insertBefore(back, container.firstChild);
      [back, view.querySelector('.article__feed')].forEach(function (link) {
        link.addEventListener('click', function (event) {
          event.preventDefault();
          window.history.pushState(null, '', window.location.pathname);
          show(id);
        });
      });
    }
    openable();
    if (!ONLY) { window.scrollTo(0, 0); }
  }

  function find(id) {
    var i;
    for (i = 0; i < all.length; i++) { if (all[i].id === id) { return all[i]; } }
    return null;
  }

  // Steht hinter der Adresse "#<id>", zeigt die Seite nur diesen einen Post, ungekuerzt,
  // mit einem Weg zurueck. Das ist die Adresse, die "share" verschickt.
  function show(from) {
    var id = ONLY || window.location.hash.slice(1);
    var post;
    var articles, back, i, target;
    fullPlace = '';
    try { id = decodeURIComponent(id); } catch (e) { id = ''; }
    post = id ? find(id) : null;
    // Ein veroeffentlichter Artikel hat nur eine Adresse: alte Links auf feed/#<id> fuehren dorthin.
    if (post && isArticle(post) && !ONLY && !post.draft && post.slug) { window.location.replace(articleHref(post)); return; }
    if (post && isArticle(post)) { showArticle(post, id); return; }
    articleMode(false);
    if (post || ONLY) {
      render(container, post ? [post] : [], FEED);
      if (!post) { container.innerHTML = ''; note(container, 'This post no longer exists.'); }
      back = el('a', 'posts__back', '\u2190 all posts');
      back.href = (ONLY && FEED) || './';
      if (!ONLY) {
        // im Feed selbst: zurueck ohne neu zu laden, an die Stelle des Posts
        back.addEventListener('click', function (event) {
          event.preventDefault();
          window.history.pushState(null, '', window.location.pathname);
          show(id);
        });
      }
      container.insertBefore(back, container.firstChild);
      if (post) { addFulls(container.querySelector('.post'), post); addShare(container.querySelector('.post')); }
      openable();
      if (!ONLY) { window.scrollTo(0, 0); }
      return;
    }
    render(container, all.filter(function (p) { return !p.draft && tagged(p); }), FEED);
    articles = container.querySelectorAll('.post');
    for (i = 0; i < articles.length; i++) { addShare(articles[i]); addMore(articles[i]); }
    openable();
    // zurueck aus der Einzelansicht: wieder an die Stelle des Posts
    target = from ? document.getElementById(from) : null;
    if (target) { target.scrollIntoView(); }
  }

  // ---------- Vollbild: ein Tipp auf ein Bild zeigt die Bilder des Posts einzeln ----------
  //
  // Wie bei X: das angetippte Bild fliegt von seinem Platz im Feed in die Mitte, der Grund
  // blendet ein. Seitlich wischt man von Bild zu Bild (rastet ein), Punkte unten zeigen wo.
  // Nach oben oder unten ziehen (Finger oder Maus) laesst das Bild dem Zeiger folgen und den
  // Grund durchsichtig werden; weit oder schnell genug geschlossen. Beim Schliessen springt
  // das Karussell im Feed auf das zuletzt gesehene Bild und das Bild fliegt dorthin zurueck.

  var viewer = null;        // das offene Vollbild, sonst null

  // Verschiebung und Massstab, die ein Element mit dem Rechteck "from" so zeigen, als laege
  // es im Rechteck "to" (beide wie getBoundingClientRect).
  function flight(from, to) {
    var s = to.width / (from.width || 1);
    return 'translate(' + (to.left + to.width / 2 - from.left - from.width / 2) + 'px,' +
      (to.top + to.height / 2 - from.top - from.height / 2) + 'px) scale(' + s + ')';
  }

  function onScreen(rect) {
    return rect.width > 0 && rect.bottom > 0 && rect.top < window.innerHeight &&
      rect.right > 0 && rect.left < window.innerWidth;
  }

  // Das Rechteck eines Bildes im Vollbild ohne Verschiebung: es steht mittig im Innenraum
  // seiner Seite, offsetWidth und offsetHeight sehen keine Verschiebung. Ein laufender
  // Uebergang wird dabei nicht angefasst.
  function rest(node) {
    var s = node.parentNode.getBoundingClientRect(), cs = window.getComputedStyle(node.parentNode);
    var pl = parseFloat(cs.paddingLeft), pr = parseFloat(cs.paddingRight);
    var pt = parseFloat(cs.paddingTop), pb = parseFloat(cs.paddingBottom);
    var w = node.offsetWidth, h = node.offsetHeight;
    return { left: s.left + pl + (s.width - pl - pr - w) / 2, top: s.top + pt + (s.height - pt - pb - h) / 2, width: w, height: h };
  }

  // done, sobald der Uebergang von prop an node fertig ist, spaetestens nach 400 ms.
  function after(node, prop, done) {
    var timer = window.setTimeout(end, 400);
    function end(e) {
      if (e && (e.target !== node || e.propertyName !== prop)) { return; }
      window.clearTimeout(timer);
      node.removeEventListener('transitionend', end);
      done();
    }
    node.addEventListener('transitionend', end);
  }

  // Das Bild im Feed, das zum n-ten Bild des Posts gehoert. Im Karussell wird es zuerst ganz
  // ins Bild gerueckt, damit das Bild beim Schliessen an die richtige Stelle zurueckfliegt.
  function feedMedia(article, n) {
    var node = article ? article.querySelector('[data-at="' + n + '"]') : null;
    var track = node && node.parentNode && node.parentNode.parentNode;
    var slide, first, left;
    if (node && track && /\bcarousel__track\b/.test(track.className)) {
      slide = node.parentNode;
      first = track.firstChild;
      left = slide.offsetLeft - first.offsetLeft;
      if (left < track.scrollLeft || left + slide.offsetWidth > track.scrollLeft + track.clientWidth) {
        track.scrollLeft = Math.min(left, track.scrollWidth - track.clientWidth);
      }
    }
    return node;
  }

  // Solange das Vollbild offen ist, ist die Seite dahinter stumm (inert, kein Fokus) und
  // ihre Videos halten an. Danach beobachtet watch sie wieder.
  function behind(v, on) {
    var kids = document.body.children, videos = container.querySelectorAll('video'), i;
    for (i = 0; i < kids.length; i++) { if (kids[i] !== v.box) { kids[i].inert = on; } }
    for (i = 0; i < videos.length; i++) {
      if (on) {
        if (watcher) { watcher.unobserve(videos[i]); }
        videos[i].pause();
      } else if (watcher) {
        watcher.observe(videos[i]);
      }
    }
  }

  function closeViewer() {
    var v = viewer, media, from, start, end;
    if (!v || v.closing) { return; }
    v.closing = true;
    v.drag = false;
    document.removeEventListener('keydown', v.keys);
    window.removeEventListener('resize', v.layout);
    from = feedMedia(v.article, v.at);
    if (v.source !== from) { v.source.style.visibility = ''; }
    media = v.media[v.at];

    function finish() {
      var back = v.focus;
      if (!v.box.parentNode) { return; }
      release(v.box);
      document.body.removeChild(v.box);
      document.documentElement.className = document.documentElement.className.replace(/\s*viewer-open/g, '');
      document.documentElement.style.paddingRight = '';
      behind(v, false);
      if (from) { from.style.visibility = ''; }
      // der Fokus kehrt dorthin zurueck, wo er beim Oeffnen war
      if (!back || back === document.body || !document.contains(back)) {
        back = from && from.tabIndex >= 0 ? from : v.article.querySelector('.carousel__track, .post__date');
      }
      if (back && back.focus) { back.focus({ preventScroll: true }); }
      viewer = null;
    }

    end = from ? from.getBoundingClientRect() : null;
    if (still() || !end || !onScreen(end)) {
      if (from) { from.style.visibility = ''; }
      if (still()) { finish(); return; }
      v.box.style.transition = FADE_OUT;
      v.box.style.opacity = '0';
      after(v.box, 'opacity', finish);
      return;
    }
    // zurueck an den Platz im Feed: vom jetzigen Stand aus (auch mitten im Ziehen oder Hineinfliegen)
    from.style.visibility = 'hidden';
    start = rest(media);
    media.style.willChange = 'transform';
    media.style.transition = FLY;
    v.ground.style.transition = FADE_OUT;
    v.chrome.forEach(function (node) { node.style.transition = QUICK; node.style.opacity = '0'; });
    media.style.transform = flight(start, end);
    media.style.borderRadius = (8 / (end.width / (start.width || 1))) + 'px';
    v.ground.style.opacity = '0';
    after(media, 'transform', finish);
  }

  // Schliessen ueber Knopf, Escape, Tipp daneben oder Ziehen: ueber das Zurueck des Browsers,
  // damit auch die Zurueck-Geste des Handys das Vollbild schliesst. Nur einmal.
  function leaveViewer() {
    if (!viewer || viewer.closing || viewer.leaving) { return; }
    viewer.leaving = true;
    if (window.history.state && window.history.state.viewer) { window.history.back(); }
    else { closeViewer(); }
  }

  // Das Vollbild laedt oft eine groessere Fassung als der Feed. Bis sie da ist, liegt die schon
  // geladene aus dem Feed darunter: so fliegt beim Oeffnen sofort ein Bild und keine leere Flaeche.
  function placeholder(node, from) {
    if (node.tagName !== 'IMG' || !from || !from.complete || !from.currentSrc || from.currentSrc === node.currentSrc) { return; }
    node.style.backgroundImage = 'url("' + from.currentSrc + '")';
    node.addEventListener('load', function () { node.style.backgroundImage = ''; });
  }

  function openViewer(items, at, source, article) {
    var box = el('div', 'viewer');
    var ground = el('div', 'viewer__ground');
    var track = el('div', 'viewer__track');
    var close = el('button', 'viewer__close', 'close');
    var media = [], dots = [], row = null, shown = -1, started = false;
    var v, i, slide, node, dot, start, target, home, gap;

    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', items.length > 1 ? items.length + ' items' : 'picture');
    close.type = 'button';
    for (i = 0; i < items.length; i++) {
      slide = el('div', 'viewer__slide');
      node = buildVisual(items[i], FEED, i === at);
      node.className = 'viewer__media' + (items[i].pixel ? ' pixel' : '');
      placeholder(node, article && article.querySelector('[data-at="' + i + '"]'));
      slide.appendChild(node);
      track.appendChild(slide);
      media.push(node);
    }
    box.appendChild(ground);
    box.appendChild(track);
    box.appendChild(close);
    if (items.length > 1) {
      row = el('div', 'viewer__dots');
      row.setAttribute('aria-hidden', 'true');
      for (i = 0; i < items.length; i++) {
        dot = el('span', 'viewer__dot');
        row.appendChild(dot);
        dots.push(dot);
      }
      box.appendChild(row);
    }

    // welches Bild zu sehen ist (v.at), aus der Scrollposition
    function mark() {
      var n = track.clientWidth ? Math.round(track.scrollLeft / track.clientWidth) : v.at;
      v.at = Math.max(0, Math.min(items.length - 1, n));
      if (v.at === shown || !dots.length) { return; }
      if (shown >= 0) { dots[shown].className = 'viewer__dot'; }
      dots[v.at].className = 'viewer__dot viewer__dot--on';
      shown = v.at;
    }
    // Format eines Bildes: aus posts.json, sonst vom geladenen Bild im Feed.
    function ratio(k) {
      var f = article.querySelector('[data-at="' + k + '"]') || {}, w = items[k].width, h = items[k].height;
      if (!(w && h)) { w = f.naturalWidth || f.videoWidth; h = f.naturalHeight || f.videoHeight; }
      return w && h ? w / h : 1;
    }
    // Jedes Bild bekommt seine Groesse ausgerechnet: so gross wie moeglich, ganz zu sehen.
    // So steht sein Platz fest, bevor es geladen ist, und das Hineinfliegen trifft genau.
    function layout() {
      var cs = window.getComputedStyle(track.firstChild);
      var w = track.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      var h = track.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      var k, r, iw;
      for (k = 0; k < items.length; k++) {
        r = ratio(k);
        iw = Math.min(w, h * r);
        media[k].style.width = Math.round(iw) + 'px';
        media[k].style.height = Math.round(iw / r) + 'px';
      }
      track.scrollLeft = v.at * track.clientWidth;
    }
    function go(step) {
      var n = Math.max(0, Math.min(items.length - 1, v.at + step));
      track.scrollTo({ left: n * track.clientWidth, behavior: still() ? 'auto' : 'smooth' });
    }
    function keys(e) {
      if (e.key === 'Escape') { e.preventDefault(); leaveViewer(); }
      if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
      if (e.key === 'Tab') { e.preventDefault(); close.focus(); }   // der Fokus bleibt im Vollbild
    }
    // Hineinfliegen, sobald das Bild entschluesselt ist (hoechstens 100 ms warten):
    // bis dahin liegt es unsichtbar genau ueber seinem Platz im Feed.
    function fly() {
      if (started || v.closing || v.drag) { return; }
      started = true;
      source.style.visibility = 'hidden';
      target.style.willChange = 'transform';
      void target.offsetWidth;
      target.style.transition = FLY;
      ground.style.transition = FADE_IN;
      target.style.transform = '';
      target.style.borderRadius = '';
      ground.style.opacity = '';
      v.chrome.forEach(function (n) { n.style.transition = FADE_IN; n.style.opacity = ''; });
      after(target, 'transform', function () { if (!v.drag) { target.style.willChange = ''; } });
    }

    v = viewer = {
      box: box, ground: ground, media: media, chrome: row ? [close, row] : [close],
      source: source, article: article, at: at, layout: layout, keys: keys,
      focus: document.activeElement, closing: false, leaving: false, drag: false
    };
    // ohne den Rollbalken der Seite wuerde sie breiter: der Platz bleibt frei
    gap = window.innerWidth - document.documentElement.clientWidth;
    document.documentElement.className += ' viewer-open';
    if (gap > 0) { document.documentElement.style.paddingRight = gap + 'px'; }
    document.body.appendChild(box);
    behind(v, true);
    layout();
    mark();
    track.addEventListener('scroll', mark);
    window.addEventListener('resize', layout);

    start = source.getBoundingClientRect();
    target = media[at];
    if (!still() && onScreen(start)) {
      ground.style.opacity = '0';
      v.chrome.forEach(function (n) { n.style.opacity = '0'; });
      home = rest(target);
      target.style.transform = flight(home, start);
      target.style.borderRadius = (8 / (start.width / (home.width || 1))) + 'px';
      if (target.decode) { target.decode().then(fly, fly); }
      window.setTimeout(fly, 100);
    }

    document.addEventListener('keydown', keys);
    close.addEventListener('click', leaveViewer);
    // ein Tipp neben das Bild schliesst
    track.addEventListener('click', function (e) {
      if (e.target.className === 'viewer__slide') { leaveViewer(); }
    });
    viewerGestures(track, items.length);
    window.history.pushState({ viewer: true }, '', window.location.href);
    fullPlace = '';   // das naechste Zurueck gehoert diesem Vollbild, nicht dem einer App
    close.focus({ preventScroll: true });
  }

  // Gesten im Vollbild. Seitlich: mit dem Finger scrollt der Browser selbst (touch-action
  // pan-x), mit der Maus wird gezogen und beim Loslassen rastet das naechste Bild ein.
  // Nach oben oder unten, mit Finger oder Maus: das Bild folgt, wird etwas kleiner, der Grund
  // wird durchsichtig; beim Loslassen weit oder schnell genug: schliessen, sonst zurueck.
  // Auf einem Video gehoert der untere Rand (seine Bedienelemente) dem Video.
  function viewerGestures(track, count) {
    var g = null;   // die laufende Geste
    var justMoved = false;
    var DECIDE = 8; // so viele Pixel, bis feststeht, ob seitlich oder senkrecht

    track.addEventListener('dragstart', function (e) { e.preventDefault(); });
    track.addEventListener('pointerdown', function (e) {
      if (!viewer || viewer.closing || !e.isPrimary || e.button !== 0) { return; }
      if (e.target.tagName === 'VIDEO' && e.clientY > e.target.getBoundingClientRect().bottom - 56) { return; }
      g = { id: e.pointerId, mouse: e.pointerType === 'mouse', x0: e.clientX, y0: e.clientY,
        left0: track.scrollLeft, mode: '', dy: 0, pace: pace() };
      g.pace.add(e.clientX, e.clientY);
    });
    track.addEventListener('pointermove', function (e) {
      var dx, dy, h, p;
      if (!g || e.pointerId !== g.id || !viewer || viewer.closing) { return; }
      dx = e.clientX - g.x0;
      dy = e.clientY - g.y0;
      g.pace.add(e.clientX, e.clientY);
      if (!g.mode) {
        if (Math.abs(dx) < DECIDE && Math.abs(dy) < DECIDE) { return; }
        g.mode = Math.abs(dy) > Math.abs(dx) ? 'v' : 'h';
        if (g.mode === 'h' && !g.mouse) { g = null; return; }   // der Browser scrollt selbst
        if (track.setPointerCapture) { track.setPointerCapture(e.pointerId); }
        if (g.mode === 'h') {
          track.style.scrollSnapType = 'none';
          track.className = 'viewer__track viewer__track--drag';
        } else {
          viewer.drag = true;
          g.media = viewer.media[viewer.at];
          g.media.style.transition = 'none';
          g.media.style.willChange = 'transform';
          viewer.ground.style.transition = 'none';
          viewer.chrome.forEach(function (n) { n.style.transition = QUICK; n.style.opacity = '0'; });
        }
      }
      if (g.mode === 'h') { track.scrollLeft = g.left0 - dx; return; }
      // das Bild folgt dem Zeiger, der Grund ist bei gut einem Drittel der Hoehe fast weg
      g.dy = dy;
      h = window.innerHeight || 1;
      p = Math.min(1, Math.abs(dy) / (h * 0.5));
      g.media.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + (1 - p * 0.25) + ')';
      viewer.ground.style.opacity = String(1 - Math.min(1, Math.abs(dy) / (h * 0.35)) * 0.9);
      e.preventDefault();
    });
    function letGo(e) {
      var gesture = g, speed, w, n, dir, media;
      if (!gesture || (e && e.pointerId !== gesture.id)) { return; }
      g = null;
      if (!gesture.mode || !viewer || viewer.closing) { return; }
      justMoved = true;
      window.setTimeout(function () { justMoved = false; }, 0);
      speed = gesture.pace.get();
      if (gesture.mode === 'h') {
        w = track.clientWidth;
        track.className = 'viewer__track';
        n = Math.round(gesture.left0 / w);
        if (track.scrollLeft - gesture.left0 > w * 0.2 || speed[0] < -0.4) { n += 1; }
        else if (gesture.left0 - track.scrollLeft > w * 0.2 || speed[0] > 0.4) { n -= 1; }
        n = Math.max(0, Math.min(count - 1, n));
        track.scrollTo({ left: n * w, behavior: still() ? 'auto' : 'smooth' });
        window.setTimeout(function () { track.style.scrollSnapType = ''; }, 450);
        return;
      }
      viewer.drag = false;
      // weit genug und nicht zurueckgeschnellt, oder schnell zum Rand hin: schliessen
      dir = gesture.dy > 0 ? 1 : -1;
      if ((Math.abs(gesture.dy) > Math.max(100, window.innerHeight * 0.12) && speed[1] * dir > -0.2) ||
          speed[1] * dir > 0.5) {
        leaveViewer();
        return;
      }
      // sonst zurueckfedern
      media = gesture.media;
      media.style.transition = still() ? 'none' : 'transform 0.25s' + EASE;
      media.style.transform = '';
      viewer.ground.style.transition = still() ? 'none' : 'opacity 0.25s' + EASE;
      viewer.ground.style.opacity = '';
      viewer.chrome.forEach(function (n) { n.style.opacity = ''; });
      after(media, 'transform', function () { if (!viewer || !viewer.drag) { media.style.willChange = ''; } });
    }
    track.addEventListener('pointerup', letGo);
    track.addEventListener('pointercancel', letGo);
    // nach einer Geste kein Klick (der sonst neben dem Bild schliessen wuerde)
    track.addEventListener('click', function (e) {
      if (justMoved) { e.preventDefault(); e.stopPropagation(); justMoved = false; }
    }, true);
  }

  // Bilder im Feed lassen sich auch mit der Tastatur oeffnen (Enter oder Leertaste).
  function openable() {
    var pics = container.querySelectorAll('img.post__media'), i, count;
    for (i = 0; i < pics.length; i++) {
      count = pics[i].closest('.post, .article').querySelectorAll('[data-at]').length;
      pics[i].tabIndex = 0;
      pics[i].setAttribute('role', 'button');
      pics[i].setAttribute('aria-label', 'open picture ' + (Number(pics[i].getAttribute('data-at')) + 1) + ' of ' + count);
    }
  }

  function isPicture(node) { return node.tagName === 'IMG' && /\bpost__media\b/.test(node.className); }

  container.className += ' posts--viewer';
  container.addEventListener('click', function (e) {
    var node = e.target, article, post, items = [], i, at;
    if (!isPicture(node) || viewer) { return; }
    article = node.closest('.post, .article');
    post = article ? find(article.id) : null;
    if (!post) { return; }
    for (i = 0; i < (post.media || []).length; i++) {
      if (post.media[i].type === 'image' || post.media[i].type === 'video') { items.push(post.media[i]); }
    }
    at = parseInt(node.getAttribute('data-at'), 10) || 0;
    e.preventDefault();
    openViewer(items, Math.min(at, items.length - 1), node, article);
  });
  container.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && isPicture(e.target)) { e.preventDefault(); e.target.click(); }
  });

  // Das Zurueck des Browsers schliesst zuerst das Vollbild; sonst zeigt die Seite, was zur
  // Adresse gehoert (auch nach einem Tipp auf das Datum, das ist ebenfalls ein popstate).
  window.addEventListener('popstate', function () {
    if (viewer && !viewer.closing) { closeViewer(); return; }
    if (!ONLY) { show(''); }
  });

  fetch(FEED + 'posts.json', { cache: 'no-cache' })
    .then(function (res) {
      if (!res.ok) { throw new Error(String(res.status)); }
      return res.json();
    })
    .then(function (data) {
      all = data.posts || [];
      show('');
    })
    .catch(function () {
      // Die Seite eines Artikels bringt ihren Text schon mit: der bleibt stehen.
      if (container.querySelector('.article')) { return; }
      container.innerHTML = '';
      note(container, 'The feed could not be loaded.');
    });
})();
