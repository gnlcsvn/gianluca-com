// autogram-letter: ein Teil des Artikels "A letter that counts itself". Der Feed (js/feed.js,
// buildApp) laedt diese Datei und ruft window.feedApps['autogram-letter'](box). Alles Weitere
// steht im gemeinsamen Kern feed/apps/autogram/core.js, der hier einmal nachgeladen wird.
(function () {
  'use strict';
  var me = document.currentScript ? document.currentScript.src : '';
  var dir = me.replace(/[?#].*$/, '').replace(/[^\/]*$/, '') + 'autogram/';
  var v = (/[?&]v=\d+/.exec(me) || [''])[0].replace('&', '?');
  function kern() {
    if (!window.autogramLaden) {
      window.autogramLaden = new Promise(function (ok, nein) {
        var s = document.createElement('script');
        s.src = dir + 'core.js' + v;
        s.onload = ok;
        s.onerror = nein;
        document.head.appendChild(s);
      });
    }
    return window.autogramLaden;
  }
  window.feedApps = window.feedApps || {};
  window.feedApps['autogram-letter'] = function (box) {
    var lebt = true, app = null;
    kern().then(function () { if (lebt && box.isConnected) { app = window.autogram.letter(box); } });
    return {
      end: function () { lebt = false; if (app && app.end) { app.end(); } },
      focus: function () { return !!(app && app.focus && app.focus()); }
    };
  };
})();
