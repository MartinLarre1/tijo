// Aplica el tema y el idioma guardados ANTES de pintar, para evitar el parpadeo.
// Va como archivo externo (no en línea) porque la CSP `script-src 'self'` bloquea los scripts en línea.
// Mantén sincronizado con src/config.ts (DEFAULT_THEME = 'dark') y src/ui/state/preferences.ts.
(function () {
  var root = document.documentElement;
  try {
    var pref = localStorage.getItem('tijo.theme');
    var theme = 'dark';
    if (pref === 'light') theme = 'light';
    else if (pref === 'system' && window.matchMedia('(prefers-color-scheme: light)').matches) theme = 'light';
    root.setAttribute('data-theme', theme);
    var lang = localStorage.getItem('tijo.locale');
    if (lang === 'es' || lang === 'en') root.setAttribute('lang', lang);
  } catch (e) {
    root.setAttribute('data-theme', 'dark');
  }
})();
