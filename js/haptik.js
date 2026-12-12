// Ein feines Ticken beim Antippen der Links auf der Startseite.
// iPhone: Safari kennt keine Vibration API, aber sein Schalter (<input type="checkbox" switch>)
// tickt, wenn ein Finger ihn umlegt. Seit iOS 26.5 nur noch bei einem echten Tippen, nicht per
// label.click() aus dem Skript. Darum liegt ueber jedem Link ein unsichtbares <label> mit einem
// versteckten Schalter: der Finger trifft das Label, Safari tickt, und das Label reicht den Klick
// an den Link weiter. Android: navigator.vibrate. Desktop und "Bewegung reduzieren": nichts.
// Technik nach robin.build ("Why web-haptics broke on iOS 26.5").
(function () {
  var links = document.querySelectorAll('.card__links a');
  if (!links.length) { return; }
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) { return; }

  var ios = 'switch' in HTMLInputElement.prototype && navigator.maxTouchPoints > 0 &&
    /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);

  function schalter(link) {
    var label = document.createElement('label');
    var input = document.createElement('input');
    label.setAttribute('aria-hidden', 'true');
    label.style.cssText = 'position:absolute;top:0;right:0;bottom:0;left:0;cursor:pointer;-webkit-tap-highlight-color:transparent';
    input.type = 'checkbox';
    input.tabIndex = -1;
    input.setAttribute('switch', '');
    input.style.cssText = 'position:absolute;width:1px;height:1px;margin:0;opacity:0;pointer-events:none';
    label.appendChild(input);

    // Maus, Trackpad (iPad) oder Klick mit Taste: das Label kurz durchlaessig machen, damit der
    // Klick den Link selbst trifft und z. B. cmd + Klick weiter einen neuen Tab oeffnet.
    label.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) { return; }
      label.style.pointerEvents = 'none';
      function zurueck() {
        document.removeEventListener('pointerup', zurueck, true);
        document.removeEventListener('pointercancel', zurueck, true);
        setTimeout(function () { label.style.pointerEvents = ''; }, 0);
      }
      document.addEventListener('pointerup', zurueck, true);
      document.addEventListener('pointercancel', zurueck, true);
    });

    // Den Klick des Fingers an den Link weiterreichen; den des Schalters, der hochsteigt, schlucken.
    label.addEventListener('click', function (e) {
      e.stopPropagation();
      if (e.target === label) { link.click(); }
    });

    link.style.position = 'relative';
    link.appendChild(label);
  }

  for (var i = 0; i < links.length; i++) {
    if (ios) {
      schalter(links[i]);
    } else if (typeof navigator.vibrate === 'function') {
      links[i].addEventListener('click', function () {
        if (window.matchMedia('(pointer: coarse)').matches) {
          try { navigator.vibrate(12); } catch (e) { /* Haptik darf nie den Link stoeren */ }
        }
      });
    }
  }
})();
