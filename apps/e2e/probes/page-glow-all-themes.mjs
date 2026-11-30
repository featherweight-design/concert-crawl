// Every theme draws its own soft glow behind the page (addendum 14, 3b): a tint
// top-left and a second bottom-right, values from `02/page-glow-d`, on a fixed
// layer that covers the viewport. Light's ramp starts at white. The layer
// stays behind the content and never takes a press.
//
// Reads the resolved `::before` of the shell's `.page-ambient`, so a theme that
// only changed `--bg` (the flat ground it had before) fails.
const GLOW = {
  electric: ['rgba(188, 119, 242, 0.15)', 'rgba(122, 230, 255, 0.09)'],
  light: ['rgba(224, 41, 122, 0.07)', 'rgba(0, 128, 160, 0.05)'],
  jade: ['rgba(155, 92, 255, 0.14)', 'rgba(31, 255, 194, 0.07)'],
  pulse: ['rgba(255, 46, 200, 0.15)', 'rgba(200, 255, 46, 0.06)'],
  forge: ['rgba(200, 33, 26, 0.16)', 'rgba(236, 220, 196, 0.05)'],
  bluenote: ['rgba(232, 58, 110, 0.12)', 'rgba(77, 163, 255, 0.1)'],
  drip: ['rgba(255, 122, 26, 0.12)', 'rgba(46, 255, 107, 0.06)'],
  cedar: ['rgba(200, 160, 74, 0.12)', 'rgba(216, 154, 138, 0.08)'],
  gloss: ['rgba(255, 91, 161, 0.14)', 'rgba(200, 212, 224, 0.06)'],
};

export default async function ({ goto, page, check }) {
  await goto('/events');
  for (const [theme, [one, two]] of Object.entries(GLOW)) {
    await page.evaluate(
      (name) => localStorage.setItem('cc-theme', name),
      theme,
    );
    await page.reload();
    await page.waitForFunction(
      (name) => document.documentElement.dataset.theme === name,
      theme,
    );
    const layer = await page.evaluate(() => {
      const shell = document.querySelector('.page-ambient');
      if (!shell) return null;
      const style = getComputedStyle(shell, '::before');
      return {
        image: style.backgroundImage,
        position: style.position,
        zIndex: style.zIndex,
        events: style.pointerEvents,
        wide: shell.getBoundingClientRect().width,
        // The fixed layer is the viewport, not the shell's own (taller) box.
        viewport: window.innerWidth,
      };
    });
    check(layer !== null, `${theme}: the shell carries the glow layer`);
    if (layer === null) continue;
    check(
      layer.image.includes(one),
      `${theme}: top-left tint ${one}`,
      layer.image.slice(0, 160),
    );
    check(
      layer.image.includes(two),
      `${theme}: bottom-right tint ${two}`,
      layer.image.slice(0, 260),
    );
    check(
      layer.position === 'fixed' &&
        layer.zIndex === '-1' &&
        layer.events === 'none',
      `${theme}: the layer is fixed, behind and inert`,
      `${layer.position} z${layer.zIndex} ${layer.events}`,
    );
    if (theme === 'light') {
      check(
        layer.image.includes('rgb(255, 255, 255)'),
        'light: the ramp starts at white',
        layer.image.slice(-120),
      );
    }
  }
}
