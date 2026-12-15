// NA-1: das Abspielgeraet zu "Am Strand" von Notausgäng (echt und 8-Bit). Das Geraet ist eine
// eigene kleine Seite in feed/apps/na1/ und steht hier in einem iframe; "?feed=frei" zeigt es als
// Post: nur das Geraet, ohne Grund, ganz im Rahmen 4:5. Im Hellen liegt sein Schatten auf dem
// Papier der Seite, im Dunkeln auf einer etwas helleren Platte (.na1 in css/style.css).
//
// Nachrichten zwischen dem Geraet und diesem Skript (postMessage, nur dieselbe Herkunft):
//   vom Geraet:   'na-ready'                          es ist bereit, das Vorschaubild darf weg
//                 { na: 'schliessen' }                Escape im Geraet: Vollbild schliessen
//   zum Geraet:   { na: 'vollbild', an: true|false }  bildschirmfuellend oder wieder als Post
//
// Es laeuft hoechstens ein Geraet je Seite: zwei zugleich (im Editor etwa Liste und Vorschau)
// sind dem iPhone zu viel. Ein zweites Feld zeigt sein Vorschaubild und bekommt das Geraet, wenn
// es ins Bild kommt und das erste nicht mehr zu sehen ist, oder auf einen Tipp. feed.js ruft end(), bevor es Posts entfernt oder neu aufbaut.
(function () {
  var skript = (document.currentScript && document.currentScript.src) || '';
  var ORT = skript.replace(/[?#].*$/, '').replace(/[^\/]*$/, '') + 'na1/index.html?feed=frei';
  var V = /[?&]v=(\w+)/.exec(skript);
  var da = null;   // das Feld, in dem das Geraet gerade steckt

  function mount(box) {
    var ich = { frame: null, bereit: false, voll: false, weg: weg, zuSehen: zuSehen };
    var seher = [];

    function zuSehen() {
      var r = box.getBoundingClientRect();
      return r.bottom > 0 && r.top < window.innerHeight;
    }

    function holen() {
      var f;
      if (ich.frame || (da && da.voll)) { return; }
      if (da) { da.weg(); }
      da = ich;
      f = ich.frame = document.createElement('iframe');
      f.className = 'na1__frame';
      f.title = 'NA-1';
      f.allow = 'autoplay';
      f.src = ORT + (V ? '&v=' + V[1] : '');
      box.appendChild(f);
    }

    // Den iframe zu entfernen beendet die Seite darin (pagehide): Ton und Speicher sind frei.
    function weg() {
      if (!ich.frame) { return; }
      box.classList.remove('na1--da');
      if (ich.frame.parentNode) { ich.frame.parentNode.removeChild(ich.frame); }
      ich.frame = null;
      ich.bereit = false;
      if (da === ich) { da = null; }
    }

    function sage(an) {
      if (ich.bereit) { ich.frame.contentWindow.postMessage({ na: 'vollbild', an: an }, window.location.origin); }
    }

    ich.hoert = function (daten) {
      if (daten === 'na-ready') {
        ich.bereit = true;
        if (ich.voll) { sage(true); }
        box.classList.add('na1--da');
      } else if (daten && daten.na === 'schliessen' && ich.voll) {
        window.feedFull.close();
      }
    };

    box.classList.add('na1');
    box.addEventListener('click', holen);   // ein Vorschaubild, dessen Geraet gerade woanders steckt
    if (window.IntersectionObserver) {
      seher = ['300px', '0px'].map(function (rand, sichtbar) {   // kurz vor dem Bild, im Bild
        var o = new IntersectionObserver(function (es) {
          if (es[es.length - 1].isIntersecting && (!da || (sichtbar && !da.zuSehen()))) { holen(); }
        }, { rootMargin: rand });
        o.observe(box);
        return o;
      });
    } else { holen(); }

    return {
      full: function (an) {
        ich.voll = an;
        if (an) { holen(); }
        sage(an);
      },
      // Der Browser meldet dem iframe seine neue Groesse oft erst ein Bild spaeter: so lange staende das
      // Geraet falsch im Feld (und hielte sich fuer weggescrollt). Darum gleich.
      resized: function () {
        if (ich.bereit) { ich.frame.contentWindow.dispatchEvent(new Event('resize')); }
      },
      focus: function () {
        if (!ich.bereit) { return false; }
        ich.frame.focus({ preventScroll: true });
        return true;
      },
      end: function () {
        seher.forEach(function (o) { o.disconnect(); });
        weg();
      }
    };
  }

  window.addEventListener('message', function (e) {
    if (da && e.origin === window.location.origin && e.source === da.frame.contentWindow) { da.hoert(e.data); }
  });

  window.feedApps = window.feedApps || {};
  window.feedApps.na1 = mount;
})();
