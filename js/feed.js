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

  function buildText(text) {
    var box = el('div', 'post__text');
    var lines = text.replace(/\r/g, '').split('\n');
    var kind = '';
    var group = [];
    var i, line, next;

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
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var watcher = null;
  function watch(video) {
    if (still || !window.IntersectionObserver) { return; }
    if (!watcher) {
      watcher = new IntersectionObserver(function (entries) {
        var i, playing;
        for (i = 0; i < entries.length; i++) {
          if (entries[i].intersectionRatio >= 0.6) {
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

  function buildVisual(item, base, eager) {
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
      if (!eager) { node.loading = 'lazy'; }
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

  // Mehrere Bilder: nebeneinander zum Wischen, das naechste schaut herein.
  function buildCarousel(items, base, eager) {
    var box = el('div', 'carousel');
    var track = el('div', 'carousel__track');
    var i, r, slide;

    // Format eines Bildes, in Grenzen.
    function shape(item) {
      var q = item.width && item.height ? item.width / item.height : 1;
      return Math.max(0.75, Math.min(2, q));
    }

    // Die Hoehe kommt vom ersten Bild bei 88% Breite. Alle Bilder sind so hoch und behalten
    // ihr Format; ein breites Bild wird breiter als der Rahmen und man wischt durch es hindurch.
    var frame = shape(items[0]) / 0.88;
    track.style.aspectRatio = String(frame);
    track.tabIndex = 0;
    track.setAttribute('aria-label', items.length + ' pictures, swipe, drag or scroll sideways');

    for (i = 0; i < items.length; i++) {
      slide = el('div', 'carousel__slide');
      r = items[i].width && items[i].height ? items[i].width / items[i].height : 1;
      slide.style.width = (r / frame * 100) + '%';
      slide.style.height = '100%';
      slide.appendChild(buildVisual(items[i], base, eager && i === 0)).setAttribute('data-at', String(i));
      track.appendChild(slide);
    }

    dragScroll(track);
    box.appendChild(track);
    return box;
  }

  // Mit der Maus: den Streifen ziehen, beim Loslassen gleitet er etwas nach.
  // Finger und Trackpad scrollen ohnehin selbst; hier geht es nur um die Maus.
  function dragScroll(track) {
    var down = false, moved = false, lastX = 0, lastT = 0, speed = 0, glide = 0;

    function now() { return window.performance && performance.now ? performance.now() : Date.now(); }
    function stopGlide() { if (glide) { cancelAnimationFrame(glide); glide = 0; } }

    track.addEventListener('dragstart', function (e) { e.preventDefault(); });
    track.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse' || e.button !== 0) { return; }
      stopGlide();
      down = true; moved = false; speed = 0;
      lastX = e.clientX; lastT = now();
    });
    track.addEventListener('pointermove', function (e) {
      var dx, t;
      if (!down) { return; }
      dx = e.clientX - lastX;
      if (!moved && Math.abs(dx) < 4) { return; }
      if (!moved) {
        moved = true;
        track.classList.add('carousel__track--drag');
        if (track.setPointerCapture) { track.setPointerCapture(e.pointerId); }
      }
      t = now();
      track.scrollLeft -= dx;
      speed = dx / Math.max(1, t - lastT);
      lastX = e.clientX; lastT = t;
      e.preventDefault();
    });
    function release(e) {
      var v;
      if (!down) { return; }
      down = false;
      track.classList.remove('carousel__track--drag');
      if (!moved) { return; }
      if (now() - lastT > 80) { speed = 0; }
      v = speed * 16;
      function step() {
        v *= 0.92;
        if (Math.abs(v) < 0.5) { glide = 0; return; }
        track.scrollLeft -= v;
        glide = requestAnimationFrame(step);
      }
      glide = requestAnimationFrame(step);
    }
    track.addEventListener('pointerup', release);
    track.addEventListener('pointercancel', release);
    // Nach dem Ziehen kein Klick (etwa auf ein Video).
    track.addEventListener('click', function (e) {
      if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; }
    }, true);
    track.addEventListener('wheel', stopGlide, { passive: true });
  }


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

  function buildPost(post, base, eager) {
    var article = el('article', 'post');
    var head = el('div', 'post__head');
    var date = el('a', 'post__date');
    var time = el('time', '', formatDate(post.date));
    var media = post.media || [];
    var visual = [];
    var i;

    article.id = post.id;
    date.href = '#' + post.id;
    time.setAttribute('datetime', post.date);
    date.appendChild(time);
    head.appendChild(date);
    article.appendChild(head);

    if (post.text) { article.appendChild(buildText(post.text)); }

    for (i = 0; i < media.length; i++) {
      if (media[i].type === 'image' || media[i].type === 'video') { visual.push(media[i]); }
    }
    if (visual.length === 1) { article.appendChild(buildVisual(visual[0], base, eager)).setAttribute('data-at', '0'); }
    if (visual.length > 1) { article.appendChild(buildCarousel(visual, base, eager)); }
    for (i = 0; i < visual.length; i++) {
      // Das Video wird gerade auf GitHub kleingerechnet: bis dahin steht nur das Vorschaubild.
      if (visual[i].processing) {
        article.appendChild(el('p', 'post__note', 'The video is being prepared. It plays here in a minute or two.'));
        break;
      }
    }
    for (i = 0; i < media.length; i++) {
      if (media[i].type === 'audio') { article.appendChild(buildAudio(media[i], base)); }
      if (media[i].type === 'file') { article.appendChild(buildFile(media[i], base)); }
    }
    return article;
  }

  function note(container, message) {
    container.appendChild(el('p', 'posts__note', message));
  }

  // Vor dem Leeren eines Containers: seine Videos anhalten, freigeben und nicht mehr beobachten.
  function release(container) {
    var videos = container.querySelectorAll('video');
    var i;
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

  window.feedRender = render;
  window.feedBuildPost = buildPost;
  window.feedRelease = release;

  var container = document.getElementById('posts');
  if (!container) { return; }

  // ---------- Nur auf der Feed-Seite: Teilen, lange Texte, ein Post allein, Vollbild ----------

  var all = [];
  // Auf der eigenen Seite eines Posts (feed/p/<id>/, erzeugt von .github/share.py) steht
  // am Container, welcher Post gemeint ist und wo der Ordner feed/ liegt.
  var FEED = container.getAttribute('data-feed') || '';
  var ONLY = container.getAttribute('data-post') || '';
  var CLAMP_LINES = 14;   // laengere Texte werden im Feed auf so viele Zeilen gekuerzt
  var LONG_LINES = 18;    // ... aber erst, wenn sie deutlich laenger sind

  // Die Adresse zum Teilen: die eigene Seite des Posts. Nur sie hat die Angaben, aus
  // denen WhatsApp, iMessage und andere eine Vorschau mit Bild bauen.
  function linkTo(id) {
    var a = document.createElement('a');
    a.href = FEED || './';
    return a.href.replace(/[?#].*$/, '').replace(/[^\/]*$/, '') + 'p/' + id + '/';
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
  function addShare(article) {
    var button = el('button', 'post__share', 'share');
    button.type = 'button';
    var timer = null;
    // Die Rueckmeldung steht dort, wo getippt wurde: der Knopf selbst sagt kurz
    // "link copied" und wird dann wieder zu "share".
    button.setAttribute('aria-live', 'polite');
    button.addEventListener('click', function () {
      var url = linkTo(article.id);
      copy(url).then(
        function () {
          button.textContent = 'link copied';
          button.className = 'post__share post__share--done';
          window.clearTimeout(timer);
          timer = window.setTimeout(function () {
            button.textContent = 'share';
            button.className = 'post__share';
          }, 2000);
        },
        function () { toast(url, 8); }      // ging nicht: den Link wenigstens zeigen
      );
    });
    article.querySelector('.post__head').appendChild(button);
  }

  // Lange Texte: gekuerzt, mit "more" zum Ausklappen.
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
    try { id = decodeURIComponent(id); } catch (e) { id = ''; }
    post = id ? find(id) : null;
    if (post || ONLY) {
      render(container, post ? [post] : [], FEED);
      if (!post) { container.innerHTML = ''; note(container, 'This post no longer exists.'); }
      back = el('a', 'posts__back', '\u2190 all posts');
      back.href = FEED || './';
      if (!ONLY) {
        // im Feed selbst: zurueck ohne neu zu laden, an die Stelle des Posts
        back.addEventListener('click', function (event) {
          event.preventDefault();
          window.history.pushState(null, '', window.location.pathname);
          show(id);
        });
      }
      container.insertBefore(back, container.firstChild);
      if (post) { addShare(container.querySelector('.post')); }
      if (!ONLY) { window.scrollTo(0, 0); }
      return;
    }
    render(container, all, FEED);
    articles = container.querySelectorAll('.post');
    for (i = 0; i < articles.length; i++) { addShare(articles[i]); addMore(articles[i]); }
    // zurueck aus der Einzelansicht: wieder an die Stelle des Posts
    target = from ? document.getElementById(from) : null;
    if (target) { target.scrollIntoView(); }
  }

  // ---------- Vollbild: ein Tipp auf ein Bild zeigt die Bilder des Posts einzeln ----------

  var viewer = null;        // das offene Vollbild, sonst null
  var swallowPop = false;   // das Zurueck, das nur das Vollbild schloss, laedt den Feed nicht neu

  function closeViewer() {
    if (!viewer) { return; }
    release(viewer.box);
    document.removeEventListener('keydown', viewer.keys);
    document.body.removeChild(viewer.box);
    document.documentElement.className = document.documentElement.className.replace(/\s*viewer-open/g, '');
    if (viewer.from && viewer.from.focus) { viewer.from.focus({ preventScroll: true }); }
    viewer = null;
  }

  // Schliessen ueber Knopf, Escape oder Tipp daneben: ueber das Zurueck des Browsers,
  // damit auch die Zurueck-Geste des Handys das Vollbild schliesst.
  function leaveViewer() {
    if (window.history.state && window.history.state.viewer) { window.history.back(); }
    else { closeViewer(); }
  }

  function openViewer(items, at, from) {
    var box = el('div', 'viewer');
    var track = el('div', 'viewer__track');
    var close = el('button', 'viewer__close', 'close');
    var i, slide, node;

    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', items.length > 1 ? items.length + ' pictures' : 'picture');
    close.type = 'button';
    for (i = 0; i < items.length; i++) {
      slide = el('div', 'viewer__slide');
      node = buildVisual(items[i], FEED, i === at);
      node.className = 'viewer__media';
      slide.appendChild(node);
      track.appendChild(slide);
    }
    box.appendChild(track);
    box.appendChild(close);

    // Punkte unten, immer an derselben Stelle: wie viele Bilder, welches gerade.
    var dots = [], row, dot, shown = -1;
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
    function mark() {
      var n = track.clientWidth ? Math.round(track.scrollLeft / track.clientWidth) : at;
      if (n === shown || !dots.length) { return; }
      if (shown >= 0) { dots[shown].className = 'viewer__dot'; }
      dots[n].className = 'viewer__dot viewer__dot--on';
      shown = n;
    }
    track.addEventListener('scroll', mark);

    viewer = { box: box, from: from, keys: null };
    document.documentElement.className += ' viewer-open';
    document.body.appendChild(box);
    track.scrollLeft = at * track.clientWidth;
    mark();

    function go(step) {
      var n = Math.round(track.scrollLeft / track.clientWidth) + step;
      n = Math.max(0, Math.min(items.length - 1, n));
      track.scrollTo({ left: n * track.clientWidth, behavior: 'smooth' });
    }
    viewer.keys = function (e) {
      if (e.key === 'Escape') { e.preventDefault(); leaveViewer(); }
      if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    };
    document.addEventListener('keydown', viewer.keys);
    close.addEventListener('click', leaveViewer);
    // ein Tipp neben das Bild schliesst
    track.addEventListener('click', function (e) {
      if (e.target.className === 'viewer__slide') { leaveViewer(); }
    });
    viewerDrag(track, items.length);
    window.history.pushState({ viewer: true }, '', window.location.href);
    close.focus({ preventScroll: true });
  }

  // Mit der Maus: ziehen, beim Loslassen rastet das naechste oder vorige Bild ein.
  function viewerDrag(track, count) {
    var down = false, moved = false, x0 = 0, left0 = 0, lastX = 0, lastT = 0, speed = 0;
    track.addEventListener('dragstart', function (e) { e.preventDefault(); });
    track.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.tagName === 'VIDEO') { return; }
      down = true; moved = false; speed = 0;
      x0 = lastX = e.clientX; left0 = track.scrollLeft; lastT = Date.now();
    });
    track.addEventListener('pointermove', function (e) {
      var t;
      if (!down) { return; }
      if (!moved && Math.abs(e.clientX - x0) < 4) { return; }
      if (!moved) {
        moved = true;
        track.style.scrollSnapType = 'none';
        track.className = 'viewer__track viewer__track--drag';
        if (track.setPointerCapture) { track.setPointerCapture(e.pointerId); }
      }
      t = Date.now();
      speed = (e.clientX - lastX) / Math.max(1, t - lastT);
      lastX = e.clientX; lastT = t;
      track.scrollLeft = left0 - (e.clientX - x0);
    });
    function release() {
      var w = track.clientWidth, n;
      if (!down) { return; }
      down = false;
      track.className = 'viewer__track';
      if (!moved) { return; }
      n = Math.round(left0 / w);
      if (Date.now() - lastT > 100) { speed = 0; }
      if (track.scrollLeft - left0 > w * 0.2 || speed < -0.4) { n += 1; }
      else if (left0 - track.scrollLeft > w * 0.2 || speed > 0.4) { n -= 1; }
      n = Math.max(0, Math.min(count - 1, n));
      track.scrollTo({ left: n * w, behavior: 'smooth' });
      window.setTimeout(function () { track.style.scrollSnapType = ''; }, 450);
    }
    track.addEventListener('pointerup', release);
    track.addEventListener('pointercancel', release);
    track.addEventListener('click', function (e) {
      if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; }
    }, true);
  }

  container.className += ' posts--viewer';
  container.addEventListener('click', function (e) {
    var node = e.target, article, post, items = [], i, at;
    if (node.tagName !== 'IMG' || !/\bpost__media\b/.test(node.className)) { return; }
    article = node.closest ? node.closest('.post') : null;
    post = article ? find(article.id) : null;
    if (!post) { return; }
    for (i = 0; i < (post.media || []).length; i++) {
      if (post.media[i].type === 'image' || post.media[i].type === 'video') { items.push(post.media[i]); }
    }
    at = parseInt(node.getAttribute('data-at'), 10) || 0;
    e.preventDefault();
    openViewer(items, Math.min(at, items.length - 1), node);
  });

  // Das Zurueck des Browsers schliesst zuerst das Vollbild.
  window.addEventListener('popstate', function () {
    if (viewer) { closeViewer(); swallowPop = true; }
  });

  if (!ONLY) {
    window.addEventListener('hashchange', function () { show(''); });
    window.addEventListener('popstate', function () {
      if (swallowPop) { swallowPop = false; return; }
      show('');
    });
  }

  fetch(FEED + 'posts.json', { cache: 'no-cache' })
    .then(function (res) {
      if (!res.ok) { throw new Error(String(res.status)); }
      return res.json();
    })
    .then(function (data) {
      // Entwuerfe ("draft": true) sieht nur der Editor.
      all = (data.posts || []).filter(function (post) { return !post.draft; });
      show('');
    })
    .catch(function () {
      container.innerHTML = '';
      note(container, 'The feed could not be loaded.');
    });
})();
