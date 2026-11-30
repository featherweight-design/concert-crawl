import { THEMES } from './themes';

/**
 * The inline script that paints the theme before hydration. A stored value is
 * trusted only when it is one of the theme names (an own key: `in` also
 * accepts `constructor` and `__proto__`). When storage or `matchMedia` is
 * blocked, the page follows the system setting that can still be read, and
 * lands on light only when nothing can be.
 */
export const themeScript = `
  (function() {
    var themes = ${JSON.stringify(THEMES)};
    var root = document.documentElement;
    var stored = null;
    var system = 'light';
    try { stored = localStorage.getItem('cc-theme'); } catch (e) {}
    try {
      if (window.matchMedia('(prefers-color-scheme: dark)').matches) system = 'electric';
    } catch (e) {}
    var theme = (stored && Object.prototype.hasOwnProperty.call(themes, stored)) ? stored : system;
    var tokens = themes[theme];
    Object.keys(tokens).forEach(function(k) { root.style.setProperty('--' + k, tokens[k]); });
    root.setAttribute('data-theme', theme);
  })();
`;
