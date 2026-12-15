// Editor fuer den Feed. Schreibt Posts als Commit ins Repository, ueber die GitHub-API.
// Das Token liegt nur im Speicher dieses Browsers und geht nur an api.github.com.
(function () {
  var postForm = document.getElementById('post-form');
  if (!postForm) { return; }

  var API = 'https://api.github.com/repos/gnlcsvn/gianluca-com';
  var BRANCH = 'main';
  var FEED = 'feed/';                 // Ordner im Repository
  var FILE = FEED + 'posts.json';
  var TOKEN_KEY = 'feed-token';
  var MAX_EDGE = 2000;                // Bilder werden auf diese Kantenlaenge verkleinert
  var SMALL = 1080;                   // ... und bekommen fuer den Feed eine Fassung in dieser Breite
  var MAX_FILE = 50 * 1024 * 1024;    // groessere Dateien lehnt der Editor ab
  // Die Fassung dieses Editors: die Nummer hinter v= am eigenen <script>.
  var VERSION = ((document.currentScript && document.currentScript.src || '').match(/[?&]v=(\w+)/) || [])[1] || '';

  function byId(id) { return document.getElementById(id); }

  var tokenForm = byId('token-form');
  var tokenInput = byId('token');
  var forgetButton = byId('forget');
  var refreshButton = byId('refresh');
  var textLabel = byId('text-label');
  var textInput = byId('text');
  var titleInput = byId('title');
  var fileInput = byId('files');
  var mediaButton = byId('media-button');
  var attachmentList = byId('attachments');
  var formatToggle = byId('format-toggle');
  var previewToggle = byId('preview-toggle');
  var tools = byId('tools');
  var linkToggle = byId('link-toggle');
  var linkForm = byId('link-form');
  var linkText = byId('link-text');
  var linkUrl = byId('link-url');
  var linkInsert = byId('link-insert');
  var preview = byId('preview');
  var cancelButton = byId('cancel');
  var submitButton = byId('submit');
  var draftButton = byId('draft');
  var statusLine = byId('status');
  var liveLine = byId('live');
  var list = byId('list');

  var token = '';
  var busy = false;
  var current = [];                   // die Posts, wie sie auf GitHub stehen
  var attachments = [];               // was am Post haengt: {file, kind, url, name, width, height};
                                      // beim Bearbeiten statt file: old, der vorhandene Eintrag aus posts.json
  var editing = '';                   // id des Posts, der gerade bearbeitet wird
  var draft = {};                     // Nummer und Zeit des Posts, der gerade abgeschickt wird
  var syncTimer = null;
  var tickTimer = null;
  var syncStart = 0;
  var fresh = {};                     // gerade hochgeladene Dateien: Pfad -> lokale Adresse
  var cropper = null;                 // der offene Rahmen fuer den Ausschnitt ("cover"): {box, item}

  // ---------- kleine Helfer ----------

  // Die Zeile unten am Fensterrand. Erfolgsmeldungen gehen nach ein paar Sekunden
  // von selbst weg; Fehler (stay) bleiben stehen, bis man sie antippt.
  var sayTimer = null;
  function say(message, stay) {
    window.clearTimeout(sayTimer);
    statusLine.textContent = message;
    if (message && !stay && !/\.\.\.$/.test(message)) {
      sayTimer = window.setTimeout(function () { statusLine.textContent = ''; }, 6000);
    }
  }

  function two(n) { return n < 10 ? '0' + n : String(n); }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) { node.className = className; }
    if (text) { node.appendChild(document.createTextNode(text)); }
    return node;
  }

  function remember(key, value) {
    try {
      if (value) { window.localStorage.setItem(key, value); }
      else { window.localStorage.removeItem(key); }
    } catch (e) { /* privates Fenster: gilt dann nur bis zum Schliessen */ }
  }
  function recall(key) {
    try { return window.localStorage.getItem(key) || ''; } catch (e) { return ''; }
  }

  // Solange gearbeitet wird, ist alles gesperrt, was den Entwurf oder die Liste aendert:
  // sonst ginge beim Hochladen etwas anderes hoch, als auf dem Bildschirm steht.
  function setBusy(value) {
    var buttons = document.querySelectorAll('#list button, #attachments button, #tools button, #cancel');
    var i;
    if (value) { dropCropper(); }        // ein offener Ausschnitt ohne "save" gilt nicht
    busy = value;
    submitButton.disabled = value;
    draftButton.disabled = value;
    textInput.readOnly = value;
    titleInput.readOnly = value;
    fileInput.disabled = value;
    mediaButton.className = value ? 'button editor__file editor__file--off' : 'button editor__file';
    for (i = 0; i < buttons.length; i++) { buttons[i].disabled = value; }
    if (!value) { showAttachments(); }   // stellt die Pfeile am ersten und letzten Anhang wieder richtig
  }

  // Zeit mit Zeitzone, z.B. 2026-11-21T09:30:00+01:00
  function isoNow(d) {
    var off = -d.getTimezoneOffset();
    var sign = off >= 0 ? '+' : '-';
    off = Math.abs(off);
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) +
      'T' + two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds()) +
      sign + two(Math.floor(off / 60)) + ':' + two(off % 60);
  }
  function idNow(d) {
    return String(d.getFullYear()) + two(d.getMonth() + 1) + two(d.getDate()) +
      '-' + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds());
  }

  // Der Titel, wie er gespeichert wird: eine Zeile, ohne Leerraum an den Enden. Leer: kein Artikel.
  function titleNow() { return titleInput.value.replace(/\s+/g, ' ').replace(/^ | $/g, ''); }

  // Titel und Adresse eines Posts setzen oder, ohne Titel, wegnehmen. Die Adresse (slug) entsteht
  // beim ersten Speichern mit Titel und bleibt danach, auch wenn sich der Titel aendert: sonst
  // fuehrten geteilte Links ins Leere. posts: alle Posts, die Adresse ist unter ihnen eindeutig.
  // "titlePlain" (von Hand in posts.json gesetzt, der Titel fuer die Link-Vorschau) bleibt nur,
  // solange der Titel derselbe ist. cover: der Ausschnitt des ersten Bildes oder null; er gilt nur
  // mit Titel und wenn das erste Bild des Posts wirklich ein Bild ist (window.feedCover prueft).
  function entitle(post, title, posts, cover) {
    if (!title) { delete post.title; delete post.slug; delete post.titlePlain; delete post.cover; return; }
    if (post.title !== title) { delete post.titlePlain; }
    post.title = title;
    if (!post.slug) { post.slug = window.feedSlug(title, posts, post.id); }
    delete post.cover;
    if (cover && post.media && post.media[0] && post.media[0].type === 'image') {
      post.cover = cover;
      post.cover = window.feedCover(post);   // geprueft und als eigene Kopie
      if (!post.cover) { delete post.cover; }
    }
  }

  // Der Ausschnitt, der gerade gilt: nur am ersten Anhang, und nur, wenn er ein Bild ist.
  function coverNow() {
    var first = attachments[0];
    return first && first.kind === 'image' && first.cover ? first.cover : null;
  }

  function megabytes(bytes) {
    if (bytes < 1024 * 1024) { return Math.max(1, Math.round(bytes / 1024)) + ' kb'; }
    return (Math.round(bytes / 1024 / 1024 * 10) / 10) + ' mb';
  }

  function extension(name, fallback) {
    var parts = String(name).split('.');
    var ext = parts.length > 1 ? parts.pop().toLowerCase().replace(/[^a-z0-9]/g, '') : '';
    return ext || fallback;
  }

  // ---------- GitHub ----------

  function api(method, path, body, raw) {
    var options = {
      method: method,
      // Nie aus dem Zwischenspeicher: sonst sieht der Editor einen alten Stand
      // und der naechste Post scheitert ("not a fast forward").
      cache: 'no-store',
      headers: {
        'Authorization': 'Bearer ' + token,
        'Accept': raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28'
      }
    };
    if (body) { options.body = JSON.stringify(body); }
    return fetch(API + path, options).then(function (res) {
      if (res.ok) { return raw ? res.text() : res.json(); }
      return res.text().then(function (text) {
        var message = '';
        var error;
        try { message = JSON.parse(text).message || ''; } catch (e) { /* kein JSON */ }
        error = new Error(message || String(res.status));
        error.status = res.status;
        throw error;
      });
    });
  }

  // Eine Datei hochladen. Anders als fetch meldet XMLHttpRequest, wie weit es ist.
  // Bricht die Verbindung ab, wird es noch einmal versucht.
  function upload(data, progress, tries) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      function fail(message, status) {
        var error = new Error(message);
        error.status = status || 0;
        error.network = !status;
        reject(error);
      }
      xhr.open('POST', API + '/git/blobs');
      xhr.setRequestHeader('Authorization', 'Bearer ' + token);
      xhr.setRequestHeader('Accept', 'application/vnd.github+json');
      xhr.setRequestHeader('X-GitHub-Api-Version', '2022-11-28');
      // Kommt 90 Sekunden lang nichts voran, gilt die Verbindung als verloren.
      var stalled = null;
      function alive() {
        window.clearTimeout(stalled);
        stalled = window.setTimeout(function () { xhr.abort(); }, 90000);
      }
      xhr.upload.onprogress = function (event) {
        alive();
        if (event.lengthComputable) { progress(event.loaded / event.total); }
      };
      xhr.onloadend = function () { window.clearTimeout(stalled); };
      alive();
      xhr.onload = function () {
        var body = {};
        try { body = JSON.parse(xhr.responseText); } catch (e) { /* kein JSON */ }
        if (xhr.status >= 200 && xhr.status < 300 && body.sha) { resolve(body); }
        else { fail(body.message || String(xhr.status), xhr.status || 500); }
      };
      xhr.onerror = function () { fail('connection lost'); };
      xhr.onabort = function () { fail('connection lost'); };
      xhr.ontimeout = function () { fail('connection lost'); };
      xhr.send(JSON.stringify({ content: data, encoding: 'base64' }));
    }).catch(function (error) {
      if (error.network && tries > 1) {
        progress(0);
        return new Promise(function (resolve) { window.setTimeout(resolve, 2000); })
          .then(function () { return upload(data, progress, tries - 1); });
      }
      throw error;
    });
  }

  // Solange hochgeladen wird, soll der Bildschirm nicht ausgehen: sonst haelt das
  // Telefon die App an und der Upload bricht ab. Geht nicht in jedem Browser.
  var wakeLock = null;
  function keepAwake(on) {
    try {
      if (on && navigator.wakeLock) {
        navigator.wakeLock.request('screen').then(function (lock) { wakeLock = lock; }).catch(function () {});
      } else if (!on && wakeLock) {
        wakeLock.release();
        wakeLock = null;
      }
    } catch (e) { /* ohne Wake Lock geht es auch */ }
  }

  // Der aktuelle Stand: letzter Commit, sein Dateibaum und der Inhalt von posts.json.
  function loadState() {
    var state = {};
    return api('GET', '/git/ref/heads/' + BRANCH)
      .then(function (ref) {
        state.head = ref.object.sha;
        return api('GET', '/git/commits/' + state.head);
      })
      .then(function (commit) {
        state.tree = commit.tree.sha;
        state.when = commit.committer && commit.committer.date;   // wann zuletzt etwas geaendert wurde
        return api('GET', '/contents/' + FILE + '?ref=' + state.head, null, true)
          .then(function (text) { return JSON.parse(text); })
          .catch(function (error) {
            if (error.status === 404) { return { posts: [] }; }
            throw error;
          });
      })
      .then(function (data) {
        if (!data.posts) { data.posts = []; }
        state.data = data;
        return state;
      });
  }

  // Ein Commit mit allen Aenderungen auf einmal. entries: Dateien, die neu sind oder wegfallen.
  function commit(state, entries, message) {
    entries.push({
      path: FILE, mode: '100644', type: 'blob',
      content: JSON.stringify(state.data, null, 2) + '\n'
    });
    return api('POST', '/git/trees', { base_tree: state.tree, tree: entries })
      .then(function (tree) {
        return api('POST', '/git/commits', { message: message, tree: tree.sha, parents: [state.head] });
      })
      .then(function (made) {
        return api('PATCH', '/git/refs/heads/' + BRANCH, { sha: made.sha });
      });
  }

  // change(state) traegt die Aenderung in state.data ein und gibt die Dateien zurueck.
  // Hat sich das Repository inzwischen geaendert, wird neu geladen und wiederholt.
  function save(change, message, tries) {
    return loadState().then(function (state) {
      var entries = change(state);
      if (entries === null) { return state; }   // nichts zu tun, z.B. der Post ist schon da
      return commit(state, entries, message).then(function () { return state; });
    }).catch(function (error) {
      if ((error.status === 409 || error.status === 422) && tries > 1) {
        return new Promise(function (resolve) { window.setTimeout(resolve, 1500); })
          .then(function () { return save(change, message, tries - 1); });
      }
      throw error;
    });
  }

  function explain(error) {
    // Safari nennt einen Abbruch der Verbindung "Load failed", andere "Failed to fetch".
    if (error.network || /load failed|failed to fetch|networkerror/i.test(error.message)) {
      return 'The connection broke off. Your draft is still here. Keep the app open and try again.';
    }
    if (!error.status) { return error.message; }
    if (error.status === 401) { return 'GitHub does not accept this token. Use "forget token" and paste a new one.'; }
    if (error.status === 403 || error.status === 404) { return 'The token may not write to this repository (' + error.message + ').'; }
    if (error.status === 409 || error.status === 422) { return 'GitHub did not take the change (' + error.message + '). Nothing was saved. Try again.'; }
    return 'That did not work: ' + error.message;
  }

  // ---------- Dateien: annehmen ----------

  var KINDS = {
    image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'heic', 'heif', 'svg', 'bmp', 'tif', 'tiff'],
    video: ['mp4', 'mov', 'm4v', 'webm'],
    audio: ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'flac']
  };

  function kindOf(file) {
    var type = file.type || '';
    var ext = extension(file.name, '');
    var kind;
    if (type.indexOf('image/') === 0) { return 'image'; }
    if (type.indexOf('video/') === 0) { return 'video'; }
    if (type.indexOf('audio/') === 0) { return 'audio'; }
    for (kind in KINDS) {
      if (KINDS.hasOwnProperty(kind) && KINDS[kind].indexOf(ext) !== -1) { return kind; }
    }
    return 'file';
  }

  function addFiles(files) {
    var i, file;
    for (i = 0; i < files.length; i++) {
      file = files[i];
      if (file.size > MAX_FILE) { say('"' + file.name + '" is larger than 50 MB and was left out.'); continue; }
      attachments.push({ file: file, kind: kindOf(file), url: URL.createObjectURL(file), name: file.name });
    }
    showAttachments();
    showPreview();
  }

  function dropAttachments() {
    var i;
    for (i = 0; i < attachments.length; i++) { if (attachments[i].file) { URL.revokeObjectURL(attachments[i].url); } }
    attachments = [];
    fileInput.value = '';
    showAttachments();
  }

  // Je Datei ein Kaestchen: klein zu sehen, mit Maus oder Finger an eine andere Stelle zu ziehen, entfernbar.
  function showAttachments() {
    var i;
    // Der Ausschnitt gehoert zum ersten Bild: wird ein anderes das erste, faellt er weg.
    for (i = 1; i < attachments.length; i++) { delete attachments[i].cover; }
    if (cropper && (cropper.item !== attachments[0] || !coverable())) { dropCropper(); }
    attachmentList.innerHTML = '';
    attachmentList.hidden = !attachments.length;
    attachments.forEach(function (item, index) {
      var li = el('li', 'attachments__item');
      var bar = el('div', 'attachments__bar');
      var thumb, remove, choose, place;

      function measured(width, height) {
        if (item.width || !width) { return; }
        item.width = width;
        item.height = height;
        showPreview();
      }

      if (item.kind === 'image' || (item.old && item.old.poster)) {
        thumb = el('img', 'attachments__thumb');
        thumb.alt = item.name;
        thumb.addEventListener('load', function () { measured(thumb.naturalWidth, thumb.naturalHeight); });
        // Kann der Browser das Bild nicht zeigen, geht es als Datei mit.
        thumb.addEventListener('error', function () {
          if (item.old) { return; }
          item.kind = 'file'; showAttachments(); showPreview();
        });
        thumb.src = item.kind === 'image' ? item.url : located(item.old.poster);
      } else if (item.kind === 'video' && !(item.old && item.old.processing)) {
        thumb = el('video', 'attachments__thumb');
        thumb.muted = true;
        thumb.preload = 'metadata';
        thumb.setAttribute('playsinline', '');
        thumb.addEventListener('loadedmetadata', function () { measured(thumb.videoWidth, thumb.videoHeight); });
        thumb.src = item.url;
      } else {
        thumb = el('span', 'attachments__thumb attachments__thumb--name', extension(item.name, item.kind));
      }
      thumb.title = item.name;
      thumb.draggable = false;
      li.item = item;
      draggable(li, thumb);
      li.appendChild(thumb);
      // In einem Artikel: die Nummer, unter der der Anhang im Text steht (siehe placeInText)
      li.appendChild(el('span', 'attachments__size', (titleNow() ? (index + 1) + ' · ' : '') + (item.file ? megabytes(item.file.size) : 'saved')));

      remove = el('button', 'editor__quiet', 'remove');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'remove: ' + item.name);
      remove.addEventListener('click', function () {
        var before = attachments.slice();
        if (item.file) { URL.revokeObjectURL(item.url); }
        attachments.splice(index, 1);
        renumber(before);
        showAttachments();
        showPreview();
      });
      bar.appendChild(remove);
      li.appendChild(bar);
      if (titleNow()) {
        place = el('button', 'editor__quiet attachments__place', 'to text');
        place.type = 'button';
        place.setAttribute('aria-label', 'put into the text: ' + item.name);
        place.addEventListener('click', function () { placeInText(index + 1); });
        li.appendChild(place);
      }
      // Ein Artikel mit einem Bild vorn: welchen Teil davon Karte und Seite zeigen
      if (index === 0 && coverable()) {
        choose = el('button', 'button attachments__cover', 'cover');
        choose.type = 'button';
        choose.disabled = busy;
        choose.setAttribute('aria-expanded', cropper ? 'true' : 'false');
        choose.setAttribute('aria-label', 'choose the part of the picture the article shows');
        choose.addEventListener('click', function () {
          if (cropper) { dropCropper(); showAttachments(); } else { openCropper(item); }
        });
        li.appendChild(choose);
      }
      attachmentList.appendChild(li);
    });
  }

  // ---------- Anhaenge mitten im Text eines Artikels ----------
  // Eine eigene Zeile "![Unterschrift](3)" stellt den Anhang Nr. 3 an diese Stelle (js/feed.js, FIGURE).

  // Setzt diese Zeile unter die Zeile, in der der Zeiger steht; die Unterschrift kann man gleich tippen.
  function placeInText(number) {
    var value = textInput.value, at = value.indexOf('\n', textInput.selectionEnd);
    var before, after;
    if (busy) { return; }
    if (at === -1) { at = value.length; }
    before = !at || /\n\n$/.test(value.slice(0, at)) ? '' : (value.charAt(at - 1) === '\n' ? '\n' : '\n\n');
    after = at === value.length || /^\n\n/.test(value.slice(at)) ? '' : '\n';
    textInput.setSelectionRange(at, at);
    replaceSelection(before + '![](' + number + ')' + after, before.length + 2, before.length + 2);
  }

  // Nach dem Umordnen oder Entfernen: die Nummern im Text folgen ihren Anhaengen. Eine Zeile,
  // deren Anhaenge alle weg sind, faellt weg. before: die Anhaenge in der alten Reihenfolge.
  function renumber(before) {
    var text;
    if (!titleNow()) { return; }
    text = textInput.value.split('\n').map(function (line) {
      var match = window.feedFigure.exec(line), list;
      if (!match) { return line; }
      list = match[2].split(/[ ,]+/).map(function (n) {
        return before[n - 1] ? attachments.indexOf(before[n - 1]) + 1 : Number(n);
      }).filter(function (n) { return n > 0; });
      return list.length ? '![' + match[1] + '](' + list.join(' ') + match[3] + ')' : null;
    }).filter(function (line) { return line !== null; }).join('\n');
    if (text !== textInput.value) { textInput.value = text; grow(); }
  }

  // Ob es einen Ausschnitt geben kann: mit Titel und einem Bild als erstem Anhang.
  function coverable() { return !!(titleNow() && attachments[0] && attachments[0].kind === 'image'); }

  // ---------- Der Ausschnitt des ersten Bildes ("cover") ----------
  // Wie das Zuschneiden in js/write.js (showCrop): ein Rahmen ueber dem Bild, an den Ecken zu
  // ziehen und als Ganzes zu verschieben, mit Maus und Finger. Die Datei bleibt aber ganz: der
  // Post bekommt nur "cover" mit Anteilen (x, y, w, h), und die Karte im Feed und die Seite des
  // Artikels zeigen diesen Teil (js/feed.js). Das Vollbild, die Link-Vorschau und "social"
  // nehmen weiter das ganze Bild.

  function dropCropper() {
    if (!cropper) { return; }
    if (cropper.box.parentNode) { cropper.box.parentNode.removeChild(cropper.box); }
    document.removeEventListener('pointermove', cropper.move);
    document.removeEventListener('pointerup', cropper.drop);
    document.removeEventListener('pointercancel', cropper.drop);
    cropper = null;
  }

  function openCropper(item) {
    var start = item.cover || { x: 0, y: 0, w: 1, h: 1 };
    var crop = { x: start.x, y: start.y, w: start.w, h: start.h };
    var SMALLEST = 0.06;                // etwas mehr als die 0.05, unter denen feed.js "cover" nicht nimmt
    var corners = ['nw', 'ne', 'sw', 'se'];
    var drag = null;
    var box = el('div', 'editor__cropper');
    var head = el('div', 'editor__crophead');
    var buttons = el('span', 'editor__croptools');
    var cancel = el('button', 'button', 'cancel');
    var keep = el('button', 'button', 'save');
    var stage = el('div', 'editor__crop');
    var clip = el('div', 'editor__cropclip');
    var shade = el('div', 'editor__cropshade');
    var frame = el('div', 'editor__cropframe');
    var strip = el('div', 'editor__cropstrip');
    var img = document.createElement('img');
    var handle, i;

    function limit(value, low, high) { return Math.max(low, Math.min(high, value)); }
    function place() {
      var both = [frame, shade];
      var w = img.naturalWidth || item.width, h = img.naturalHeight || item.height;
      var own, k;
      for (k = 0; k < both.length; k++) {
        both[k].style.left = (crop.x * 100) + '%';
        both[k].style.top = (crop.y * 100) + '%';
        both[k].style.width = (crop.w * 100) + '%';
        both[k].style.height = (crop.h * 100) + '%';
      }
      // der Teil, den die Karte zeigt: 100 : 41 aus der Mitte des Ausschnitts
      strip.hidden = !(w && h);
      if (strip.hidden) { return; }
      own = (crop.w * w) / (crop.h * h);
      if (own > 100 / 41) {
        strip.style.width = (100 * (100 / 41) / own) + '%';
        strip.style.height = '100%';
      } else {
        strip.style.width = '100%';
        strip.style.height = (100 * own / (100 / 41)) + '%';
      }
      strip.style.left = ((100 - parseFloat(strip.style.width)) / 2) + '%';
      strip.style.top = ((100 - parseFloat(strip.style.height)) / 2) + '%';
    }
    function move(event) {
      var rect, dx, dy, from, right, bottom;
      if (!drag || event.pointerId !== drag.id) { return; }
      rect = clip.getBoundingClientRect();
      dx = (event.clientX - drag.x) / rect.width;
      dy = (event.clientY - drag.y) / rect.height;
      from = drag.from;
      right = from.x + from.w;
      bottom = from.y + from.h;
      if (!drag.corner) {
        crop.x = limit(from.x + dx, 0, 1 - from.w);
        crop.y = limit(from.y + dy, 0, 1 - from.h);
      } else {
        if (drag.corner.charAt(1) === 'w') { crop.x = limit(from.x + dx, 0, right - SMALLEST); crop.w = right - crop.x; }
        else { crop.w = limit(from.w + dx, SMALLEST, 1 - from.x); }
        if (drag.corner.charAt(0) === 'n') { crop.y = limit(from.y + dy, 0, bottom - SMALLEST); crop.h = bottom - crop.y; }
        else { crop.h = limit(from.h + dy, SMALLEST, 1 - from.y); }
      }
      place();
    }
    function drop(event) {
      if (drag && event && event.pointerId !== drag.id) { return; }
      drag = null;
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', drop);
      document.removeEventListener('pointercancel', drop);
    }
    function round(v) { return Math.round(v * 10000) / 10000; }
    function save() {
      var c = { x: round(crop.x), y: round(crop.y), w: round(crop.w), h: round(crop.h) };
      // das ganze Bild (oder fast): kein Ausschnitt
      if (c.w > 0.995 && c.h > 0.995) { delete item.cover; } else { item.cover = c; }
      dropCropper();
      showAttachments();
      showPreview();
    }

    dropCropper();
    img.alt = '';
    img.draggable = false;
    img.addEventListener('load', place);
    img.src = item.url;
    for (i = 0; i < corners.length; i++) {
      handle = el('div', 'editor__crophandle editor__crophandle--' + corners[i]);
      handle.setAttribute('data-corner', corners[i]);
      frame.appendChild(handle);
    }
    frame.appendChild(strip);
    // Mit der Tastatur: Pfeile verschieben, mit Umschalt wird der Rahmen groesser oder kleiner.
    frame.tabIndex = 0;
    frame.setAttribute('role', 'group');
    frame.setAttribute('aria-label', 'cover frame: arrow keys move it, shift and arrow keys resize it');
    frame.addEventListener('keydown', function (event) {
      var step = 0.01, dx = 0, dy = 0;
      if (event.key === 'ArrowLeft') { dx = -step; }
      else if (event.key === 'ArrowRight') { dx = step; }
      else if (event.key === 'ArrowUp') { dy = -step; }
      else if (event.key === 'ArrowDown') { dy = step; }
      else { return; }
      event.preventDefault();
      if (event.shiftKey) {
        crop.w = limit(crop.w + dx, SMALLEST, 1 - crop.x);
        crop.h = limit(crop.h + dy, SMALLEST, 1 - crop.y);
      } else {
        crop.x = limit(crop.x + dx, 0, 1 - crop.w);
        crop.y = limit(crop.y + dy, 0, 1 - crop.h);
      }
      place();
    });
    // Das Abdunkeln ist auf das Bild beschnitten, der Rahmen mit seinen Griffen nicht.
    clip.appendChild(img);
    clip.appendChild(shade);
    stage.appendChild(clip);
    stage.appendChild(frame);
    stage.addEventListener('pointerdown', function (event) {
      var corner = event.target.getAttribute('data-corner') || '';
      if (drag || (!corner && event.target !== frame)) { return; }
      if (event.pointerType === 'mouse' && event.button !== 0) { return; }
      event.preventDefault();
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, corner: corner, from: { x: crop.x, y: crop.y, w: crop.w, h: crop.h } };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', drop);
      document.addEventListener('pointercancel', drop);
    });
    cancel.type = keep.type = 'button';
    cancel.addEventListener('click', function () { dropCropper(); showAttachments(); });
    keep.addEventListener('click', save);
    head.appendChild(el('span', '', 'cover: the part the article shows'));
    buttons.appendChild(cancel);
    buttons.appendChild(keep);
    head.appendChild(buttons);
    box.appendChild(head);
    box.appendChild(stage);
    attachmentList.parentNode.insertBefore(box, attachmentList.nextSibling);
    cropper = { box: box, item: item, move: move, drop: drop };
    place();
    showAttachments();
  }

  // Wo eine Datei des Feeds von hier aus liegt. Gerade hochgeladene zeigt der Editor von hier.
  function located(src) { return fresh[src] || '../feed/' + src; }

  // Ein Kaestchen am Bild greifen und an die Stelle eines anderen ziehen. Zeigerereignisse
  // gelten fuer Maus und Finger gleich. Die anderen Kaestchen ruecken schon beim Ziehen nach;
  // beim Loslassen wird die Reihenfolge der Kaestchen zur Reihenfolge der Dateien.
  function draggable(li, handle) {
    var grabX = 0, grabY = 0;
    var pointer = null;
    var moved = false;

    function follow(event) {
      var others = attachmentList.children;
      var box, other, i;
      if (event.pointerId !== pointer) { return; }
      if (!moved && Math.abs(event.clientX - grabX) + Math.abs(event.clientY - grabY) < 6) { return; }
      if (!moved) { moved = true; li.className = 'attachments__item attachments__item--dragging'; }
      event.preventDefault();
      for (i = 0; i < others.length; i++) {
        other = others[i];
        if (other === li) { continue; }
        box = other.getBoundingClientRect();
        if (event.clientX > box.left && event.clientX < box.right && event.clientY > box.top && event.clientY < box.bottom) {
          // Das andere rueckt auf die Seite, von der man kommt. Das gezogene selbst bleibt
          // im Dokument, wo es ist: wuerde es umgehaengt, verloere es den Zeiger.
          attachmentList.insertBefore(other, other.compareDocumentPosition(li) & 2 ? li : li.nextSibling);
          break;
        }
      }
      // Das Kaestchen bleibt unter dem Zeiger, wo auch immer es jetzt in der Reihe steht.
      li.style.transform = '';
      box = li.getBoundingClientRect();
      li.style.transform = 'translate(' + (event.clientX - li.grabLeft - box.left) + 'px,' + (event.clientY - li.grabTop - box.top) + 'px)';
    }

    function drop(event) {
      var i, order = [], before = attachments;
      if (event.pointerId !== pointer) { return; }
      pointer = null;
      document.removeEventListener('pointermove', follow);
      document.removeEventListener('pointerup', drop);
      document.removeEventListener('pointercancel', drop);
      if (!moved) { return; }
      for (i = 0; i < attachmentList.children.length; i++) { order.push(attachmentList.children[i].item); }
      attachments = order;
      renumber(before);
      showAttachments();
      showPreview();
    }

    handle.addEventListener('pointerdown', function (event) {
      var box = li.getBoundingClientRect();
      if (busy || pointer !== null || (event.pointerType === 'mouse' && event.button !== 0)) { return; }
      pointer = event.pointerId;
      moved = false;
      grabX = event.clientX;
      grabY = event.clientY;
      li.grabLeft = event.clientX - box.left;
      li.grabTop = event.clientY - box.top;
      try { handle.setPointerCapture(pointer); } catch (e) { /* geht auch ohne */ }
      document.addEventListener('pointermove', follow);
      document.addEventListener('pointerup', drop);
      document.addEventListener('pointercancel', drop);
    });
    handle.addEventListener('dragstart', function (event) { event.preventDefault(); });
    // sonst markiert die Maus beim Ziehen den Text darunter
    handle.addEventListener('mousedown', function (event) { event.preventDefault(); });
  }

  // ---------- Dateien: zum Hochladen vorbereiten ----------

  function toBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result).split(',')[1]); };
      reader.onerror = function () { reject(new Error('The file could not be read.')); };
      reader.readAsDataURL(blob);
    });
  }

  function asFile(item) {
    return { type: 'file', ext: extension(item.name, 'bin'), blob: item.file, name: item.name, size: item.file.size };
  }

  // Bilder: verkleinern und als JPEG speichern. Dabei fallen auch die Kameradaten
  // (Ort, Datum) weg. GIF und SVG bleiben, wie sie sind.
  function prepareImage(item) {
    return new Promise(function (resolve) {
      var file = item.file;
      var ext = extension(file.name, 'jpg');
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
        var width = Math.round(img.naturalWidth * scale);
        var height = Math.round(img.naturalHeight * scale);
        var canvas, context;
        if (file.type === 'image/gif' || file.type === 'image/svg+xml' || ext === 'gif' || ext === 'svg') {
          resolve({ type: 'image', ext: ext, blob: file, width: img.naturalWidth || 0, height: img.naturalHeight || 0 });
          return;
        }
        canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        context = canvas.getContext('2d');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        context.drawImage(img, 0, 0, width, height);
        canvas.toBlob(function (blob) {
          var small, h;
          if (!blob) { resolve(asFile(item)); return; }
          if (width <= SMALL) { resolve({ type: 'image', ext: 'jpg', blob: blob, width: width, height: height }); return; }
          // Die kleine Fassung fuer den Feed (srcset in js/feed.js); das Original bleibt
          // fuer das Vollbild, die Link-Vorschau und "social".
          h = Math.round(height * SMALL / width);
          small = document.createElement('canvas');
          small.width = SMALL;
          small.height = h;
          small.getContext('2d').drawImage(canvas, 0, 0, SMALL, h);
          small.toBlob(function (little) {
            resolve({ type: 'image', ext: 'jpg', blob: blob, width: width, height: height, small: little });
          }, 'image/jpeg', 0.85);
        }, 'image/jpeg', 0.85);
      };
      // Ein Bildformat, das dieser Browser nicht oeffnen kann: als Datei anhaengen.
      img.onerror = function () { resolve(asFile(item)); };
      img.src = item.url;
    });
  }

  // Ein Standbild vom Anfang des Videos, als Vorschaubild im Feed. Gelingt es dem
  // Browser nicht (oder dauert es zu lange), geht das Video ohne Vorschaubild hoch.
  function videoPoster(url) {
    return new Promise(function (resolve) {
      var video = document.createElement('video');
      var finished = false;
      function finish(blob, width, height) {
        if (finished) { return; }
        finished = true;
        video.removeAttribute('src');
        video.load();
        resolve(blob || width ? { blob: blob, width: width, height: height } : null);
      }
      function isBlack(canvas) {
        var probe = document.createElement('canvas');
        var data, i, sum = 0;
        probe.width = probe.height = 16;
        probe.getContext('2d').drawImage(canvas, 0, 0, 16, 16);
        data = probe.getContext('2d').getImageData(0, 0, 16, 16).data;
        for (i = 0; i < data.length; i += 4) { sum += data[i] + data[i + 1] + data[i + 2]; }
        return sum / (data.length / 4 * 3) < 6;
      }
      function draw() {
        var scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight, 1));
        var canvas = document.createElement('canvas');
        if (!video.videoWidth) { finish(null); return; }
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        try {
          canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
          // Manche Telefone liefern hier nur Schwarz. Dann lieber kein Standbild:
          // die Action auf GitHub macht beim Umrechnen ohnehin ein richtiges.
          if (isBlack(canvas)) { finish(null, video.videoWidth, video.videoHeight); return; }
          canvas.toBlob(function (blob) { finish(blob, video.videoWidth, video.videoHeight); }, 'image/jpeg', 0.8);
        } catch (e) { finish(null); }
      }
      video.muted = true;
      video.preload = 'auto';
      video.setAttribute('playsinline', '');
      video.addEventListener('loadeddata', function () {
        // ein Stueck hinter den Anfang springen: das allererste Bild ist oft schwarz
        try { video.currentTime = Math.min(0.5, (video.duration || 1) / 2); } catch (e) { draw(); }
      });
      video.addEventListener('seeked', draw);
      video.addEventListener('error', function () { finish(null); });
      window.setTimeout(function () { finish(null); }, 8000);
      video.src = url;
      video.load();
    });
  }

  function prepare(item) {
    if (item.kind === 'image') { return prepareImage(item); }
    if (item.kind === 'video') {
      return videoPoster(item.url).then(function (poster) {
        return {
          type: 'video', ext: extension(item.name, 'mp4'), blob: item.file,
          width: (poster && poster.width) || item.width || 0,
          height: (poster && poster.height) || item.height || 0,
          poster: poster && poster.blob ? poster.blob : null
        };
      });
    }
    if (item.kind === 'audio') {
      return Promise.resolve({ type: 'audio', ext: extension(item.name, 'mp3'), blob: item.file, name: item.name });
    }
    return Promise.resolve(asFile(item));
  }

  // Der Reihe nach, nicht gleichzeitig: schont den Speicher auf dem Telefon.
  function inOrder(items, work) {
    var results = [];
    return items.reduce(function (chain, item, index) {
      return chain.then(function () { return work(item, index); })
        .then(function (result) { results.push(result); });
    }, Promise.resolve()).then(function () { return results; });
  }

  // ---------- Posten ----------

  // Laedt die neuen Dateien hoch (items: Anhaenge mit file) und nennt sie <id>-<n>, ab n = start.
  // Ergebnis: media (je Datei der Eintrag fuer posts.json), entries (fuer den Commit) und
  // parked (Videos, die in einen eigenen Zweig gehen). Was schon oben ist (item.done),
  // wird bei einem zweiten Versuch nicht noch einmal geschickt.
  function sendFiles(items, id, start) {
    return inOrder(items, function (item, index) {
      var label = 'Uploading ' + (index + 1) + ' of ' + items.length;
      if (item.done) { return item.done; }
      say('Preparing ' + (index + 1) + ' of ' + items.length + ' ...');
      return prepare(item)
        .then(function (ready) {
          say(label + ' ...');
          return toBase64(ready.blob).then(function (data) {
            return upload(data, function (part) { say(label + ', ' + Math.round(part * 100) + ' % ...'); }, 3);
          }).then(function (blob) {
            // Vorschaubild eines Videos oder kleine Fassung eines Bildes: eine zweite Datei.
            var extra = ready.poster || ready.small;
            if (!extra) { return { sha: blob.sha }; }
            return toBase64(extra)
              .then(function (data) { return upload(data, function () {}, 3); })
              .then(function (two) { return { sha: blob.sha, extra: two.sha }; });
          }).then(function (shas) {
            item.done = { ready: ready, sha: shas.sha, poster: ready.poster ? shas.extra : null, small: ready.small ? shas.extra : null };
            return item.done;
          });
        });
    })
      .then(function (done) {
        var sent = { media: [], entries: [], parked: [] };
        done.forEach(function (one, index) {
          var ready = one.ready;
          // Videos werden auf GitHub kleingerechnet (.github/workflows/video.yml): im Feed
          // steht deshalb schon der Name der fertigen Datei, das Original geht in einen
          // eigenen Zweig (siehe parkVideos) und nicht in den Feed.
          var park = ready.type === 'video';
          var stem = id + '-' + (start + index);
          var name = stem + '.' + (park ? 'mp4' : ready.ext);
          var entry = { type: ready.type, src: 'media/' + name };
          if (park) {
            entry.processing = true;
            sent.parked.push({ name: stem, file: stem + '.' + ready.ext, sha: one.sha });
          }
          if (ready.width) { entry.width = ready.width; entry.height = ready.height; }
          if (ready.name) { entry.name = ready.name; }
          if (ready.size) { entry.size = ready.size; }
          sent.media.push(entry);
          // Bis die Website neu gebaut ist, zeigt der Editor die Datei von hier.
          fresh[entry.src] = URL.createObjectURL(ready.blob);
          if (!park) { sent.entries.push({ path: FEED + 'media/' + name, mode: '100644', type: 'blob', sha: one.sha }); }
          if (one.poster) {
            entry.poster = 'media/' + stem + '-poster.jpg';
            fresh[entry.poster] = URL.createObjectURL(ready.poster);
            sent.entries.push({ path: FEED + entry.poster, mode: '100644', type: 'blob', sha: one.poster });
          }
          if (one.small) {
            entry.small = 'media/' + stem + '-1080.jpg';
            sent.entries.push({ path: FEED + entry.small, mode: '100644', type: 'blob', sha: one.small });
          }
        });
        return parkVideos(sent.parked).then(function () { return sent; });
      });
  }

  // asDraft: der Post kommt als Entwurf nach posts.json und steht noch nicht im Feed.
  function publish(asDraft) {
    var text = textInput.value.replace(/\s+$/, '');
    var title = titleNow();
    // Nummer und Zeit des Posts stehen fest, sobald zum ersten Mal "post" getippt wird, und
    // bleiben fuer jeden weiteren Versuch gleich. Ging der erste Versuch doch durch (die
    // Antwort kam nur nicht mehr an), erkennt der zweite den Post an der Nummer wieder.
    var now = draft.now || (draft.now = new Date());
    var id = draft.id || (draft.id = idNow(now));
    var cover = coverNow();
    var videos = false;

    if (!text && !attachments.length) { say('Write something or add a file.'); return; }

    setBusy(true);
    say(attachments.length ? 'Preparing files ...' : 'Posting ...');

    keepAwake(true);
    // Erst die Dateien hochladen, dann alles in einem Commit eintragen.
    sendFiles(attachments, id, 1)
      .then(function (sent) {
        videos = sent.parked.length > 0;
        say(asDraft ? 'Saving ...' : 'Posting ...');
        return save(function (state) {
          var post = { id: id, date: isoNow(now), text: text, media: sent.media };
          if (findPost(state.data.posts, id)) { return null; }   // schon gepostet
          entitle(post, title, state.data.posts, cover);
          if (asDraft) { post.draft = true; }
          state.data.posts.unshift(post);
          return sent.entries.slice();
        }, 'Feed: add ' + (asDraft ? 'draft ' : 'post ') + id, 3);
      })
      .then(function (state) {
        clearEditor();
        showList(state.data.posts);
        say(asDraft ? 'Saved as a draft. It is not in the feed until you publish it.'
          : videos ? 'Posted. The video is being compressed, it plays in the feed in a minute or two.'
            : 'Posted. It shows up in the feed within a minute.');
      })
      .catch(function (error) { say(explain(error), true); })
      .then(function () { keepAwake(false); setBusy(false); });
  }

  // Legt jedes Video in einen eigenen Zweig "upload/<post>-<n>", der nur diese eine
  // Datei enthaelt. Die Action holt es dort ab und loescht den Zweig danach wieder.
  function parkVideos(parked) {
    return inOrder(parked, function (one) {
      return api('POST', '/git/trees', { tree: [{ path: one.file, mode: '100644', type: 'blob', sha: one.sha }] })
        .then(function (tree) { return api('POST', '/git/commits', { message: 'Upload ' + one.name, tree: tree.sha, parents: [] }); })
        .then(function (made) { return api('POST', '/git/refs', { ref: 'refs/heads/upload/' + one.name, sha: made.sha }); })
        .catch(function (error) {
          // Den Zweig gibt es schon, von einem frueheren Versuch mit demselben Post: gut so.
          if (error.status === 422 && /already exists/i.test(error.message)) { return null; }
          throw error;
        });
    });
  }

  // ---------- Bearbeiten ----------

  function findPost(posts, id) {
    var i;
    for (i = 0; i < posts.length; i++) { if (posts[i].id === id) { return posts[i]; } }
    return null;
  }

  function startEdit(id) {
    var post = findPost(current, id);
    if (!post || busy) { return; }
    if (!editing && (textInput.value.replace(/\s/g, '') || titleNow() || attachments.length)) {
      say('There is an unsent draft. Post it or clear the text first.', true);
      window.scrollTo(0, 0);
      return;
    }
    dropAttachments();
    editing = id;
    // Die vorhandenen Dateien haengen wie neue am Entwurf: ordnen, entfernen, weitere dazu.
    attachments = (post.media || []).map(function (entry) {
      return {
        old: entry, kind: entry.type, url: located(entry.src),
        name: entry.name || entry.src.replace(/^.*\//, ''), width: entry.width, height: entry.height
      };
    });
    // der gespeicherte Ausschnitt gehoert zum ersten Bild
    if (attachments[0] && attachments[0].kind === 'image' && post.title && window.feedCover(post)) {
      attachments[0].cover = window.feedCover(post);
    }
    textInput.value = post.text || '';
    titleInput.value = post.title || '';
    showAttachments();                  // nach dem Titel: "cover" gibt es nur mit Titel
    textLabel.textContent = post.title ? 'edit article' : 'edit post';
    submitButton.textContent = 'save';
    cancelButton.hidden = false;
    draftButton.hidden = true;
    say('');
    grow();
    showPreview();
    window.scrollTo(0, 0);
    textInput.focus();
  }

  function clearEditor() {
    dropCropper();
    editing = '';
    draft = {};
    textInput.value = '';
    titleInput.value = '';
    textLabel.textContent = 'new post';
    submitButton.textContent = 'post';
    cancelButton.hidden = true;
    draftButton.hidden = false;
    dropAttachments();
    closeLink();
    grow();
    showPreview();
  }

  // Die Dateien eines Posts, die mit dem Commit wegfallen (sha null).
  function dropped(entries, item) {
    // Eine App (feed/apps/) gehoert keinem Post allein: ihre Dateien bleiben.
    if (item.type === 'app') { return; }
    // Ein Video, das noch umgerechnet wird, liegt noch nicht im Feed und kann nicht wegfallen.
    if (!item.processing) { entries.push({ path: FEED + item.src, mode: '100644', type: 'blob', sha: null }); }
    if (item.poster) { entries.push({ path: FEED + item.poster, mode: '100644', type: 'blob', sha: null }); }
    if (item.small) { entries.push({ path: FEED + item.small, mode: '100644', type: 'blob', sha: null }); }
  }

  function saveEdit() {
    var id = editing;
    var text = textInput.value.replace(/\s+$/, '');
    var title = titleNow();
    var old = findPost(current, id);
    var order = attachments.slice();
    var added = order.filter(function (item) { return !!item.file; });
    var cover = coverNow();
    var start = 1;

    if (!old) { say('This post no longer exists.', true); return; }
    if (!text && !order.length) { say('The post would be empty. Delete it instead.'); return; }
    // Neue Dateien zaehlen hinter der hoechsten Nummer weiter, die der Post schon hat.
    (old.media || []).forEach(function (entry) {
      var n = /-(\d+)(-poster)?\.\w+$/.exec(entry.src);
      if (n) { start = Math.max(start, Number(n[1]) + 1); }
    });

    setBusy(true);
    say(added.length ? 'Preparing files ...' : 'Saving ...');
    keepAwake(true);
    sendFiles(added, id, start)
      .then(function (sent) {
        say('Saving ...');
        return save(function (state) {
          var post = findPost(state.data.posts, id);
          var there = {};
          var kept = {};
          var media = [];
          var entries = sent.entries.slice();
          if (!post) { throw new Error('This post no longer exists.'); }
          // Die vorhandenen Eintraege kommen so, wie sie jetzt auf GitHub stehen: ein Video
          // kann inzwischen fertig umgerechnet sein.
          (post.media || []).forEach(function (entry) { there[entry.src] = entry; });
          order.forEach(function (item) {
            var entry = item.old ? there[item.old.src] : sent.media[added.indexOf(item)];
            if (entry) { media.push(entry); kept[entry.src] = true; }
          });
          (post.media || []).forEach(function (entry) { if (!kept[entry.src]) { dropped(entries, entry); } });
          post.text = text;
          post.media = media;
          entitle(post, title, state.data.posts, cover);
          if (!post.draft) { post.edited = isoNow(new Date()); }
          return entries;
        }, 'Feed: edit post ' + id, 3);
      })
      .then(function (state) {
        clearEditor();
        showList(state.data.posts);
        say('Saved. The feed shows the change within a minute.');
      })
      .catch(function (error) { say(explain(error), true); })
      .then(function () { keepAwake(false); setBusy(false); });
  }

  // ---------- Einen Entwurf veroeffentlichen ----------

  // Der Entwurf bekommt die Zeit von jetzt und rueckt nach oben. Seine Nummer bleibt,
  // weil seine Dateien nach ihr heissen.
  function release(id) {
    if (busy) { return; }
    if (editing) { say('Save or cancel the edit first.', true); window.scrollTo(0, 0); return; }
    setBusy(true);
    say('Publishing ...');
    save(function (state) {
      var post = findPost(state.data.posts, id);
      if (!post) { throw new Error('This post no longer exists.'); }
      if (!post.draft) { return null; }   // schon veroeffentlicht
      delete post.draft;
      post.date = isoNow(new Date());
      state.data.posts.splice(state.data.posts.indexOf(post), 1);
      state.data.posts.unshift(post);
      return [];
    }, 'Feed: publish post ' + id, 3)
      .then(function (state) {
        showList(state.data.posts);
        say('Published. It shows up in the feed within a minute.');
      })
      .catch(function (error) { say(explain(error), true); })
      .then(function () { setBusy(false); });
  }

  // ---------- Loeschen ----------

  // article ist der Post in der Liste: dort steht auch, was gerade passiert.
  function remove(id, article) {
    var state = article.querySelector('.post__state');
    if (busy) { return; }
    if (editing === id) { clearEditor(); }
    setBusy(true);
    article.className = 'post post--leaving';
    state.className = 'post__state';
    state.textContent = 'deleting ...';
    say('Deleting ...');
    save(function (data) {
      var entries = [];
      var kept = [];
      var i, j, post;
      for (i = 0; i < data.data.posts.length; i++) {
        post = data.data.posts[i];
        if (post.id !== id) { kept.push(post); continue; }
        for (j = 0; j < (post.media || []).length; j++) { dropped(entries, post.media[j]); }
      }
      data.data.posts = kept;
      return entries;
    }, 'Feed: delete post ' + id, 3)
      .then(function (data) {
        showList(data.data.posts);
        say('Deleted. It disappears from the feed within a minute.');
      })
      .catch(function (error) {
        article.className = 'post';
        state.className = 'post__state post__state--error';
        state.textContent = 'not deleted';
        say(explain(error), true);
      })
      .then(function () { setBusy(false); });
  }

  // ---------- Werkzeuge fuer den Text ----------
  // Die Werkzeuge setzen nur Zeichen in den Text; js/feed.js macht daraus die Form.

  function grow() {
    textInput.style.height = 'auto';
    textInput.style.height = (textInput.scrollHeight + 2) + 'px';
  }

  var previewTimer = null;
  function changed() {
    grow();
    // erst, wenn kurz nicht getippt wird: die Vorschau baut Bilder und Videos jedes Mal neu
    window.clearTimeout(previewTimer);
    previewTimer = window.setTimeout(showPreview, 200);
  }

  function replaceSelection(text, selectFrom, selectTo) {
    var start = textInput.selectionStart;
    var end = textInput.selectionEnd;
    textInput.focus();
    textInput.setRangeText(text, start, end, 'end');
    if (selectFrom !== undefined) { textInput.setSelectionRange(start + selectFrom, start + selectTo); }
    changed();
  }

  // Zeichen um die Auswahl setzen, oder wieder wegnehmen, wenn sie schon da sind.
  function wrap(mark, placeholder) {
    var value = textInput.value;
    var start = textInput.selectionStart;
    var end = textInput.selectionEnd;
    var chosen = value.slice(start, end);
    var n = mark.length;
    if (value.slice(start - n, start) === mark && value.slice(end, end + n) === mark) {
      textInput.focus();
      textInput.setRangeText(chosen, start - n, end + n, 'select');
      changed();
      return;
    }
    if (!chosen) { chosen = placeholder; }
    replaceSelection(mark + chosen + mark, n, n + chosen.length);
  }

  // Ein Zeichen an den Anfang jeder gewaehlten Zeile setzen, oder wieder wegnehmen.
  function prefix(mark) {
    var value = textInput.value;
    var start = value.lastIndexOf('\n', textInput.selectionStart - 1) + 1;
    var end = value.indexOf('\n', textInput.selectionEnd);
    var lines, all, i, text;
    if (end === -1) { end = value.length; }
    lines = value.slice(start, end).split('\n');
    all = true;
    for (i = 0; i < lines.length; i++) { if (lines[i].indexOf(mark) !== 0) { all = false; } }
    for (i = 0; i < lines.length; i++) {
      lines[i] = all ? lines[i].slice(mark.length) : (lines[i].indexOf(mark) === 0 ? lines[i] : mark + lines[i]);
    }
    text = lines.join('\n');
    textInput.focus();
    textInput.setRangeText(text, start, end, 'select');
    changed();
  }

  function openLink() {
    var chosen = textInput.value.slice(textInput.selectionStart, textInput.selectionEnd);
    linkForm.hidden = false;
    linkToggle.setAttribute('aria-expanded', 'true');
    if (/^https?:\/\/\S+$/.test(chosen)) { linkUrl.value = chosen; linkText.value = ''; }
    else { linkText.value = chosen; linkUrl.value = ''; }
    (linkText.value ? linkUrl : linkText).focus();
  }

  function closeLink() {
    linkForm.hidden = true;
    linkToggle.setAttribute('aria-expanded', 'false');
    linkText.value = '';
    linkUrl.value = '';
  }

  function insertLink() {
    var url = linkUrl.value.replace(/\s/g, '');
    var label = linkText.value.replace(/[\[\]]/g, '').replace(/^\s+|\s+$/g, '');
    if (!url) { linkUrl.focus(); return; }
    if (!/^(https?:\/\/|mailto:)/.test(url)) { url = 'https://' + url; }
    url = url.replace(/\)/g, '%29');
    closeLink();
    replaceSelection(label ? '[' + label + '](' + url + ')' : url);
  }

  function useTool(name) {
    if (name === 'bold') { wrap('**', 'bold'); }
    if (name === 'italic') { wrap('*', 'italic'); }
    if (name === 'code') { wrap('`', 'code'); }
    if (name === 'quote') { prefix('> '); }
    if (name === 'list') { prefix('- '); }
    if (name === 'heading') { prefix('## '); }
    if (name === 'link') { if (linkForm.hidden) { openLink(); } else { closeLink(); textInput.focus(); } }
  }

  function setOpen(toggle, panel, open, key) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (key) { remember(key, open ? 'open' : 'closed'); }
  }

  // ---------- Vorschau ----------

  // Der Post, wie er im Feed aussehen wird, mit den Dateien direkt vom Geraet.
  var previewMedia = '';   // die Dateien, die gerade in der Vorschau stehen
  function showPreview() {
    var text = textInput.value.replace(/\s+$/, '');
    var title = titleNow();
    var old = editing ? findPost(current, editing) : null;
    var media = [];
    var cover = title ? coverNow() : null;
    var i, item, entry, shown, post;
    if (preview.hidden) { return; }
    for (i = 0; i < attachments.length; i++) {
      item = attachments[i];
      if (item.old) {
        entry = { type: item.old.type, src: item.url, width: item.width, height: item.height, name: item.old.name, size: item.old.size };
        if (item.old.poster) { entry.poster = located(item.old.poster); }
        if (item.old.processing) { entry.processing = true; }
        if (item.old.posterDark) { entry.posterDark = located(item.old.posterDark); }
        media.push(entry);
      } else {
        media.push({ type: item.kind, src: item.url, width: item.width, height: item.height, name: item.name, size: item.file.size });
      }
    }
    // Beim Schreiben aendert sich nur der Text: die Dateien bleiben stehen, sonst wuerde ein Video
    // oder eine App bei jeder Pause im Tippen neu geladen.
    shown = JSON.stringify(media) + (title ? ' article' + JSON.stringify(cover) : '');
    post = preview.querySelector('.post');
    // Ein Artikel: nur die Flaeche der Karte (Angabe, Titel, Anriss) neu, das Bild bleibt.
    if (post && title && shown === previewMedia && post.querySelector('.post__panel')) {
      entry = window.feedBuildPost({ id: 'preview', date: '', title: title, text: text, media: [] }, '').querySelector('.post__panel');
      post.querySelector('.post__card').replaceChild(entry, post.querySelector('.post__panel'));
      return;
    }
    if (post && !title && media.length && shown === previewMedia) {
      entry = post.querySelector('.post__text');
      if (entry) { post.removeChild(entry); }
      entry = window.feedBuildPost({ id: 'preview', date: '', text: text }, '').querySelector('.post__text');
      if (entry) { post.insertBefore(entry, post.querySelector('.post__head').nextSibling); }
      return;
    }
    previewMedia = shown;
    window.feedRelease(preview);
    preview.innerHTML = '';
    if (!text && !title && !media.length) {
      preview.appendChild(el('p', 'posts__note', 'Nothing to preview yet.'));
      return;
    }
    preview.appendChild(window.feedBuildPost({
      id: 'preview', date: old ? old.date : isoNow(new Date()), text: text, media: media, title: title, cover: cover
    }, '', true));
    preview.querySelector('.post').removeAttribute('id');
    // Die Karte eines Artikels fuehrt in der Vorschau nirgendwohin: sonst ginge der Entwurf verloren.
    entry = preview.querySelector('.post__card');
    if (entry) { entry.removeAttribute('href'); }
  }

  // ---------- Die Liste der vorhandenen Posts ----------

  // Die Liste zeigt die Posts wie im Feed, je mit Knoepfen zum Bearbeiten und Loeschen.
  // since: seit wann die Website nachziehen muss. Beim Neuladen ist das der Zeitpunkt
  // der letzten Aenderung auf GitHub, damit der Zaehler nicht wieder bei 0 anfaengt.
  function showList(posts, since) {
    var articles, media, src, poster, i;
    current = posts;
    window.feedRender(list, posts, '../feed/');
    articles = list.querySelectorAll('.post');
    for (i = 0; i < articles.length; i++) { addControls(articles[i]); window.feedMore(articles[i]); }
    media = list.querySelectorAll('.post__media, .post__file, .post__cover');
    for (i = 0; i < media.length; i++) {
      src = (media[i].getAttribute('src') || media[i].getAttribute('href')).replace('../feed/', '').replace(/#.*$/, '');
      poster = (media[i].getAttribute('poster') || '').replace('../feed/', '');
      if (fresh[poster]) { media[i].poster = fresh[poster]; }
      if (!fresh[src]) { continue; }
      // bis die Website neu gebaut ist: die Datei vom Geraet, ohne die kleine Fassung
      media[i].removeAttribute('srcset');
      if (media[i].hasAttribute('href')) { media[i].href = fresh[src]; } else { media[i].src = fresh[src]; }
    }
    syncStart = since && !isNaN(Date.parse(since)) ? Math.min(Date.now(), Date.parse(since)) : Date.now();
    sync();
  }

  function addControls(article) {
    var head = article.querySelector('.post__head');
    var date = head.querySelector('.post__date');
    var box = el('span', 'post__controls');
    var state = el('span', 'post__state');
    var edit = el('button', 'editor__quiet', 'edit');
    var del = el('button', 'editor__quiet', 'delete');
    var social = el('button', 'editor__quiet', 'social');
    // Ein Entwurf ("draft": true) steht in posts.json, aber nicht im Feed.
    var post = findPost(current, article.id);
    var out = post && post.draft ? el('button', 'editor__quiet', 'publish') : null;
    // Rueckfrage direkt am Post statt in einem Dialog des Browsers
    var ask = el('span', 'post__ask');
    var yes = el('button', 'editor__quiet post__yes', 'yes, delete');
    var no = el('button', 'editor__quiet', 'no');

    function asking(on) {
      ask.hidden = !on;
      edit.hidden = on;
      social.hidden = on;
      if (out) { out.hidden = on; }
      del.hidden = on;
      state.hidden = on;
    }

    edit.type = del.type = yes.type = no.type = social.type = 'button';
    social.addEventListener('click', function () { toSocial(article.id, social); });
    edit.addEventListener('click', function () { startEdit(article.id); });
    del.addEventListener('click', function () { asking(true); yes.focus(); });
    no.addEventListener('click', function () { asking(false); del.focus(); });
    yes.addEventListener('click', function () { asking(false); remove(article.id, article); });

    // Das Datum fuehrt wie im Feed zum Post allein, auch bei einem Entwurf. Ein veroeffentlichter
    // Artikel hat nur eine Adresse: seine Seite unter writing/ (wie seine Karte).
    date.href = post && window.feedIsArticle(post) && !post.draft && post.slug ? window.feedArticleHref(post) : '../feed/#' + article.id;
    if (out) { date.appendChild(document.createTextNode(' (draft)')); }

    ask.appendChild(yes);
    ask.appendChild(no);
    box.appendChild(state);
    if (out) {
      out.type = 'button';
      out.addEventListener('click', function () { release(article.id); });
      box.appendChild(out);
    }
    box.appendChild(social);
    box.appendChild(edit);
    box.appendChild(del);
    box.appendChild(ask);
    head.appendChild(box);
    asking(false);
  }

  // ---------- Fuer Instagram, X und Co. ----------

  // "social" an einem Post bereitet ihn zum Teilen auf anderen Plattformen vor, in zwei Klicks.
  // Erster Klick: der Text in die Zwischenablage, die Bilder und Videos laden.
  // Zweiter Klick, am Telefon ("share media"): das Teilen-Menue mit den Dateien; dort die App
  // waehlen und den Text einfuegen. iOS kann aus dem Browser Bild und Text nicht zusammen teilen
  // (mit Text fallen die Dateien weg), und das Teilen-Menue muss direkt auf einen Klick folgen,
  // nicht erst nach dem Laden der Dateien.
  // Zweiter Klick, am Rechner ("download media"): die Dateien herunterladen, denn das
  // Teilen-Menue des Rechners kennt X und Instagram meist nicht. Dann auf der Website der
  // Plattform hochladen und den Text einfuegen.
  // Die Dateien kommen von der Website, der Post muss also live sein.

  // Der Text ohne die Zeichen des Feeds: **fett**, *kursiv*, `code`, [Text](Adresse), "> ".
  // ~~durchgestrichen~~ wird zu Zeichen mit Strich (U+0336), denn dort gibt es keine Formatierung.
  // Links bleiben nur als Wort stehen; in einer Instagram-Caption waeren sie nicht klickbar.
  // In einem Artikel (article) fallen die Anhaenge im Text weg, Ueberschriften stehen ohne ihr Zeichen.
  function caption(text, article) {
    var lines = String(text || '').split('\n').filter(function (line) {
      return !article || !window.feedFigure.test(line);
    }).map(function (line) {
      return line.replace(article ? /^(> |#{2,3} +)/ : /^> /, '')
        .replace(/~~([^~]+)~~/g, function (all, inner) { return inner.replace(/[^\n]/g, '$&\u0336'); })
        .replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*\s][^*]*)\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1');
    });
    return lines.join('\n').replace(/\s+$/, '');
  }

  // Zuerst ueber die Zwischenablage-Schnittstelle (muss im Klick selbst beginnen); fehlt sie
  // oder lehnt sie ab, ueber ein verstecktes Textfeld.
  function copyText(text) {
    function viaField() {
      if (copyByField(text)) { return; }
      throw new Error('copy failed');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(viaField);
    }
    return Promise.resolve().then(viaField);
  }

  function copyByField(text) {
    return (function () {
      var area = document.createElement('textarea');
      var ok = false;
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(area);
      return ok;
    }());
  }

  // Die Bilder und Videos des Posts als Dateien, in ihrer Reihenfolge.
  function mediaFiles(post) {
    var items = (post.media || []).filter(function (item) {
      return (item.type === 'image' || item.type === 'video') && !item.processing;
    });
    return Promise.all(items.map(function (item) {
      return fetch('../feed/' + item.src, { cache: 'no-cache' }).then(function (res) {
        if (!res.ok) { throw new Error('A file is not on the website yet. Wait until the post is live.'); }
        return res.blob();
      }).then(function (blob) {
        var type = blob.type || (item.type === 'video' ? 'video/mp4' : 'image/jpeg');
        return new File([blob], item.src.split('/').pop(), { type: type });
      });
    }));
  }

  // Telefon oder Tablet: dort gibt es ein Teilen-Menue mit den Apps.
  function touchDevice() {
    return window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  }

  // Der Knopf zeigt, was der naechste Klick tut; nach einer Weile wieder "social".
  function label(button, text, files) {
    window.clearTimeout(button.reset);
    button.files = files || null;
    button.textContent = text;
    if (!files) {
      button.reset = window.setTimeout(function () { button.textContent = 'social'; }, 3000);
    }
  }

  function download(files) {
    files.forEach(function (file) {
      var link = document.createElement('a');
      var url = URL.createObjectURL(file);
      link.href = url;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    });
  }

  function toSocial(id, button) {
    var post = findPost(current, id);
    var files = button.files;
    if (!post) { return; }

    // Zweiter Klick: die vorbereiteten Dateien teilen oder herunterladen.
    if (files) {
      if (touchDevice()) {
        label(button, 'social');
        navigator.share({ files: files }).then(function () {
          say('Shared. In the app, paste the text.');
        }).catch(function (error) {
          if (error && error.name === 'AbortError') {
            say('Sharing cancelled. Tap social to start again.');
          } else {
            say('Sharing failed: ' + (error && error.message ? error.message : 'unknown error'), true);
          }
        });
      } else {
        download(files);
        label(button, 'downloaded');
        say('Downloaded. Upload the files on the platform and paste the text.', true);
      }
      return;
    }

    // Erster Klick: Text kopieren (noch im Klick, sonst verweigert es der Browser), dann laden.
    // Ein Artikel beginnt mit seinem Titel ("titlePlain", sonst ohne Zeichen, Durchgestrichenes faellt weg).
    copyText((window.feedIsArticle(post) ? window.feedTextTitle(post) + '\n\n' : '') + caption(post.text, window.feedIsArticle(post))).then(function () {
      label(button, 'text copied');
      if (!(post.media || []).some(function (item) { return item.type === 'image' || item.type === 'video'; })) {
        say('Text copied. This post has no picture or video.');
        return null;
      }
      say('Text copied. Loading the media ...', true);
      return mediaFiles(post).then(function (loaded) {
        if (!loaded.length) {
          say('Text copied. The media is still being processed, try again in a minute.');
          return;
        }
        if (touchDevice() && navigator.canShare && navigator.canShare({ files: loaded })) {
          label(button, 'share media', loaded);
          say('Text copied. Tap "share media", pick the app, paste the text.', true);
        } else {
          label(button, 'download media', loaded);
          say('Text copied. Click "download media" to save the files.', true);
        }
      });
    }).catch(function (error) {
      label(button, 'social');
      say(error && error.message && error.message !== 'copy failed' ? error.message : 'The text could not be copied.', true);
    });
  }

  // ---------- Ist es schon live? ----------

  // GitHub hat die Aenderung sofort, die Website erst nach dem Neubau. sync() fragt
  // die Website alle paar Sekunden, bis sie dieselben Posts zeigt wie GitHub, und
  // markiert solange jeden Post, der dort noch fehlt oder noch den alten Text hat.
  // Woran der Abgleich erkennt, dass die Website den Post schon so zeigt wie GitHub.
  function mark(post) {
    return [post.title || '', JSON.stringify(post.cover || ''), post.text, post.draft ? 'draft' : ''].concat((post.media || []).map(function (item) { return item.src; })).join('\n');
  }

  function isProcessing(post) {
    var i;
    for (i = 0; i < (post.media || []).length; i++) { if (post.media[i].processing) { return true; } }
    return false;
  }

  // Das Video ist fertig umgerechnet: den Hinweis "being prepared" wegnehmen.
  function settle(article, post) {
    var note = article.querySelector('.post__note');
    var i;
    if (note) { note.parentNode.removeChild(note); }
    for (i = 0; i < (post.media || []).length; i++) { delete post.media[i].processing; }
  }

  function tick() {
    var seconds = Math.round((Date.now() - syncStart) / 1000);
    liveLine.textContent = 'updating the website ... ' + seconds + ' s' +
      (seconds > 180 ? ' (longer than usual)' : '');
  }

  function sync() {
    window.clearTimeout(syncTimer);
    fetch('../feed/posts.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (res) { return res.ok ? res.json() : { posts: [] }; })
      .catch(function () { return null; })
      .then(function (data) {
        var live = {};
        var mine = {};
        var waiting = 0;
        var seconds = Math.round((Date.now() - syncStart) / 1000);
        var articles = list.querySelectorAll('.post');
        var i, state, post, same;

        if (!data) {
          window.clearInterval(tickTimer);
          tickTimer = null;
          liveLine.textContent = 'cannot reach the website, trying again ...';
          syncTimer = window.setTimeout(sync, 5000);
          return;
        }
        for (i = 0; i < (data.posts || []).length; i++) { live[data.posts[i].id] = data.posts[i]; }
        for (i = 0; i < current.length; i++) { mine[current[i].id] = current[i]; }

        for (i = 0; i < articles.length; i++) {
          state = articles[i].querySelector('.post__state');
          post = live[articles[i].id];
          if (articles[i].className !== 'post' || state.className.indexOf('--error') !== -1) { continue; }
          same = post && mark(post) === mark(mine[articles[i].id]);
          if (same && isProcessing(post)) {
            state.textContent = 'compressing video ...';
            state.className = 'post__state';
            waiting++;
          } else if (same) {
            state.textContent = post.draft ? '' : 'live';
            state.className = 'post__state post__state--live';
            settle(articles[i], mine[articles[i].id]);
          } else {
            state.textContent = mine[articles[i].id].draft ? 'saving ...' : 'publishing ...';
            state.className = 'post__state';
            waiting++;
          }
        }
        // geloeschte Posts, die auf der Website noch stehen
        for (i = 0; i < (data.posts || []).length; i++) {
          if (!mine[data.posts[i].id]) { waiting++; }
        }

        if (!waiting) {
          window.clearInterval(tickTimer);
          tickTimer = null;
          liveLine.textContent = 'the website is up to date';
          return;
        }
        // Gefragt wird alle 3 Sekunden, die Anzeige zaehlt jede Sekunde.
        tick();
        if (!tickTimer) { tickTimer = window.setInterval(tick, 1000); }
        syncTimer = window.setTimeout(sync, seconds > 180 ? 10000 : 3000);
      });
  }

  // ---------- Neuere Fassung des Editors? ----------

  // Der Browser (und die App auf dem Homescreen) haelt die Seite eine Weile fest.
  // version.txt wird immer frisch geholt: steht dort eine andere Nummer als die
  // dieses Skripts, laedt sich der Editor unter neuer Adresse selbst neu.
  function checkVersion() {
    if (!VERSION) { return; }
    fetch('version.txt?t=' + Date.now(), { cache: 'no-store' })
      .then(function (res) { return res.ok ? res.text() : ''; })
      .then(function (text) {
        var latest = text.replace(/\s/g, '');
        if (!latest || latest === VERSION) { return; }
        if (window.location.search.indexOf('v=' + latest) !== -1) { return; }   // schon versucht
        if (busy || textInput.value || titleInput.value || attachments.length) { return; }          // nichts Ungespeichertes verlieren
        window.location.replace('./?v=' + encodeURIComponent(latest));
      })
      .catch(function () { /* ohne Netz: spaeter wieder */ });
  }

  // ---------- Anzeige ----------

  // quiet: nur die Liste auffrischen und eine Meldung, die gerade steht, stehen lassen.
  function showEditor(quiet) {
    tokenForm.hidden = true;
    postForm.hidden = false;
    forgetButton.hidden = false;
    refreshButton.hidden = false;
    grow();
    if (!quiet) { say('Loading ...'); }
    loadState()
      .then(function (state) {
        if (busy) { return; }             // inzwischen wird gepostet: die Liste kommt danach neu
        showList(state.data.posts, state.when);
        if (!quiet) { say(''); }
      })
      .catch(function (error) { if (!quiet) { say(explain(error), true); } });
  }

  function showTokenForm() {
    postForm.hidden = true;
    forgetButton.hidden = true;
    refreshButton.hidden = true;
    window.clearTimeout(syncTimer);
    window.clearInterval(tickTimer);
    tickTimer = null;
    liveLine.textContent = '';
    tokenForm.hidden = false;
    list.innerHTML = '';
    say('');
  }

  // ---------- Start ----------

  tokenForm.addEventListener('submit', function (event) {
    event.preventDefault();
    token = tokenInput.value.replace(/\s/g, '');
    tokenInput.value = '';
    if (!token) { return; }
    remember(TOKEN_KEY, token);
    showEditor();
  });

  // Zweimal tippen statt eines Dialogs: der erste Tipp fragt nach.
  forgetButton.addEventListener('click', function () {
    if (forgetButton.textContent !== 'really forget?') {
      forgetButton.textContent = 'really forget?';
      window.setTimeout(function () { forgetButton.textContent = 'forget token'; }, 4000);
      return;
    }
    forgetButton.textContent = 'forget token';
    token = '';
    remember(TOKEN_KEY, '');
    showTokenForm();
  });

  postForm.addEventListener('submit', function (event) {
    event.preventDefault();
    if (busy) { return; }
    if (editing) { saveEdit(); } else { publish(false); }
  });

  draftButton.addEventListener('click', function () { if (!busy && !editing) { publish(true); } });

  cancelButton.addEventListener('click', function () { clearEditor(); say(''); });
  statusLine.addEventListener('click', function () { say(''); });

  fileInput.addEventListener('change', function () {
    addFiles(fileInput.files || []);
    fileInput.value = '';
  });

  // Dateien auf den Editor ziehen oder aus der Zwischenablage einfuegen.
  postForm.addEventListener('dragover', function (event) { event.preventDefault(); });
  postForm.addEventListener('drop', function (event) {
    event.preventDefault();
    if (event.dataTransfer && event.dataTransfer.files.length) { addFiles(event.dataTransfer.files); }
  });
  textInput.addEventListener('paste', function (event) {
    var files = event.clipboardData && event.clipboardData.files;
    if (files && files.length) { event.preventDefault(); addFiles(files); }
  });

  textInput.addEventListener('input', changed);
  // Mit und ohne Titel: die Knoepfe "cover" am ersten Bild und "to text" kommen oder gehen.
  titleInput.addEventListener('input', function () {
    if (coverable() !== !!attachmentList.querySelector('.attachments__cover') ||
        !!(titleNow() && attachments.length) !== !!attachmentList.querySelector('.attachments__place')) { showAttachments(); }
    changed();
  });
  // Enter im Titel schickt nichts ab, es geht weiter zum Text.
  titleInput.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); textInput.focus(); }
  });
  textInput.addEventListener('keydown', function (event) {
    var key = (event.key || '').toLowerCase();
    if (!(event.metaKey || event.ctrlKey) || event.altKey) { return; }
    if (key === 'b') { event.preventDefault(); useTool('bold'); }
    if (key === 'i') { event.preventDefault(); useTool('italic'); }
    if (key === 'k') {
      event.preventDefault();
      setOpen(formatToggle, tools, true, 'feed-format');
      if (linkForm.hidden) { openLink(); }
    }
    if (key === 'enter') { event.preventDefault(); if (!busy) { if (editing) { saveEdit(); } else { publish(); } } }
  });

  tools.addEventListener('click', function (event) {
    var name = event.target.getAttribute && event.target.getAttribute('data-tool');
    if (name) { useTool(name); }
  });
  // Ein Tipp auf ein Werkzeug soll die Auswahl im Text nicht aufheben.
  tools.addEventListener('mousedown', function (event) {
    if (event.target.getAttribute && event.target.getAttribute('data-tool')) { event.preventDefault(); }
  });

  linkInsert.addEventListener('click', insertLink);
  linkForm.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') { event.preventDefault(); insertLink(); }
    if (event.key === 'Escape') { closeLink(); textInput.focus(); }
  });

  formatToggle.addEventListener('click', function () {
    setOpen(formatToggle, tools, tools.hidden, 'feed-format');
  });
  previewToggle.addEventListener('click', function () {
    setOpen(previewToggle, preview, preview.hidden, 'feed-preview');
    showPreview();
  });

  // Die App auf dem Homescreen hat keinen Knopf zum Neuladen: hier ist einer,
  // und beim Zurueckkommen in die App wird von selbst neu geladen.
  refreshButton.addEventListener('click', function () {
    checkVersion();
    if (token && !busy) { showEditor(); }
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { return; }
    checkVersion();
    if (token && !busy) { showEditor(true); }
  });

  // Werkzeuge: am grossen Bildschirm von Anfang an offen, am Telefon erst auf Wunsch.
  (function () {
    var format = recall('feed-format');
    var wide = window.matchMedia && window.matchMedia('(min-width: 641px)').matches;
    setOpen(formatToggle, tools, format ? format === 'open' : wide);
    setOpen(previewToggle, preview, recall('feed-preview') === 'open');
  })();

  checkVersion();
  token = recall(TOKEN_KEY);
  if (token) { showEditor(); } else { showTokenForm(); }
})();
