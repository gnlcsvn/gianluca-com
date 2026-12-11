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

  // Mehrere Bilder: nebeneinander zum Wischen, das naechste schaut herein, darunter Pfeile und ein Zaehler.
  function buildCarousel(items, base, eager) {
    var box = el('div', 'carousel');
    var track = el('div', 'carousel__track');
    var bar = el('div', 'carousel__bar');
    var prev = el('button', 'carousel__step', '←');
    var next = el('button', 'carousel__step', '→');
    var count = el('span', 'carousel__count', '1 / ' + items.length);
    var slides = [];
    var i, slide;

    // Format eines Bildes, in Grenzen.
    function shape(item) {
      var r = item.width && item.height ? item.width / item.height : 1;
      return Math.max(0.75, Math.min(2, r));
    }

    // Die Hoehe kommt vom ersten Bild bei 88% Breite. Alle Bilder sind so hoch und behalten
    // ihr Format; ein breites Bild wird breiter als der Rahmen und man wischt durch es hindurch.
    var frame = shape(items[0]) / 0.88, r;
    track.style.aspectRatio = String(frame);
    track.tabIndex = 0;
    track.setAttribute('aria-label', items.length + ' pictures, swipe or use the arrows');

    for (i = 0; i < items.length; i++) {
      slide = el('div', 'carousel__slide');
      r = items[i].width && items[i].height ? items[i].width / items[i].height : 1;
      slide.style.width = (r / frame * 100) + '%';
      slide.style.height = '100%';
      slide.appendChild(buildVisual(items[i], base, eager && i === 0));
      track.appendChild(slide);
      slides.push(slide);
    }

    function start(n) { return slides[n].offsetLeft - slides[0].offsetLeft; }
    function index() {
      var best = 0, gap = Infinity, d, n;
      if (!track.clientWidth) { return 0; }
      if (track.scrollLeft > 0 && track.scrollLeft >= track.scrollWidth - track.clientWidth - 2) { return slides.length - 1; }
      for (n = 0; n < slides.length; n++) {
        d = Math.abs(start(n) - track.scrollLeft);
        if (d < gap) { gap = d; best = n; }
      }
      return best;
    }
    function show() {
      var at = index();
      count.textContent = (at + 1) + ' / ' + items.length;
      prev.disabled = track.scrollLeft <= 2;
      // Noch nicht auf der Seite (ohne Breite): weiter ist moeglich.
      next.disabled = track.clientWidth > 0 && track.scrollLeft >= track.scrollWidth - track.clientWidth - 2;
    }
    // Ein Bild, das breiter ist als der Rahmen, wird erst stueckweise gezeigt, dann geht es weiter.
    function go(step) {
      var at = index(), view = track.clientWidth, now = track.scrollLeft, left, end;
      if (step > 0) {
        end = start(at) + slides[at].offsetWidth;
        left = end > now + view + 2 ? Math.min(end - view, now + view * 0.88) : start(Math.min(slides.length - 1, at + 1));
      } else {
        left = now > start(at) + 2 ? Math.max(start(at), now - view * 0.88) : start(Math.max(0, at - 1));
      }
      if (track.scrollTo) { track.scrollTo({ left: left, behavior: 'smooth' }); }
      else { track.scrollLeft = left; }
    }

    prev.type = 'button';
    next.type = 'button';
    prev.setAttribute('aria-label', 'previous picture');
    next.setAttribute('aria-label', 'next picture');
    prev.addEventListener('click', function () { go(-1); });
    next.addEventListener('click', function () { go(1); });
    track.addEventListener('scroll', show);
    window.addEventListener('resize', show);
    show();
    setTimeout(show, 0);

    bar.appendChild(prev);
    bar.appendChild(count);
    bar.appendChild(next);
    box.appendChild(track);
    box.appendChild(bar);
    return box;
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
    if (visual.length === 1) { article.appendChild(buildVisual(visual[0], base, eager)); }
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

  // ---------- Nur auf der Feed-Seite: Teilen, lange Texte, ein Post allein ----------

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

  if (!ONLY) {
    window.addEventListener('hashchange', function () { show(''); });
    window.addEventListener('popstate', function () { show(''); });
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
