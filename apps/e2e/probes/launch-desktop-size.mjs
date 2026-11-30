// The launch animation is sized to the window it plays in (addendum 14, 3f,
// boards `06/install-desktop`): from 600px wide up it starts at 128px centred,
// grows until the mark's box is half the shorter side, and lands on the
// header's own mark; under 600 it keeps the phone sizes (4.2x, 403px).
//
// A normal tab never plays it (cold standalone start only), so the probe
// reports `display-mode: standalone` before the page loads, then freezes the
// overlay's animations at three moments and reads the mark's box. Frozen, not
// timed: the harness clock cannot hit a frame.
export const widths = ['desktop'];

const WINDOWS = [
  { w: 800, h: 600, name: '800x600' },
  { w: 1920, h: 1080, name: '1920x1080' },
  { w: 390, h: 844, name: '390x844 phone' },
  { w: 320, h: 568, name: '320x568 phone' },
];

const near = (a, b, tol) => Math.abs(a - b) <= tol;

export default async function ({ goto, page, check }) {
  await page.addInitScript(() => {
    // The signed-in load before this one already used up this session's launch.
    try {
      sessionStorage.removeItem('cc-launch-played');
    } catch {}
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const found = real(query);
      if (!query.includes('display-mode: standalone')) return found;
      return new Proxy(found, {
        get: (target, key) =>
          key === 'matches' ? true : Reflect.get(target, key),
      });
    };
  });

  for (const win of WINDOWS) {
    await page.setViewportSize({ width: win.w, height: win.h });
    await goto('/events');
    // The head script has set the viewport variables; show the overlay again
    // from frame 0 whatever the load took, and freeze it.
    const frame = (share) =>
      page.evaluate((at) => {
        const html = document.documentElement;
        html.removeAttribute('data-launch');
        html.setAttribute('data-launch', '1');
        const box = (el) => {
          const r = el.getBoundingClientRect();
          return { x: r.left, y: r.top, w: r.width, h: r.height };
        };
        for (const anim of document.getAnimations()) {
          const total = anim.effect.getComputedTiming().duration;
          anim.pause();
          anim.currentTime = at * total;
        }
        const mark = document.querySelector('[data-testid="launch-mark"]');
        const tile = [
          ...document.querySelectorAll('[data-testid="header-mark-tile"] svg'),
        ].find((svg) => svg.getBoundingClientRect().width > 0);
        return {
          mark: box(mark),
          header: tile ? box(tile) : null,
          vw: window.innerWidth,
          vh: window.innerHeight,
        };
      }, share);

    const start = await frame(0);
    const text0 = JSON.stringify(start.mark);
    check(
      near(start.mark.w, 128, 1) &&
        near(start.mark.x + 64, win.w / 2, 1) &&
        near(start.mark.y + 64, win.h / 2, 1),
      `${win.name}: starts 128px, centred in the window`,
      text0,
    );

    const grown = await frame(0.346154);
    const short = Math.min(win.w, win.h);
    const wantBox = win.w >= 600 ? short / 2 : 96 * 4.2;
    check(
      near(grown.mark.w, wantBox, 1.5),
      `${win.name}: grows to ${wantBox.toFixed(0)}px (${win.w >= 600 ? 'half the shorter side' : 'phone 4.2x'})`,
      JSON.stringify(grown.mark),
    );

    const wordBelow = await page.evaluate(() => {
      const word = document.querySelector('.ll-word');
      return word ? word.getBoundingClientRect().top : null;
    });
    check(
      // Under 600 the phone's own placement is untouched, so not measured.
      win.w < 600 ||
        (wordBelow !== null && wordBelow >= grown.mark.y + grown.mark.h + 20),
      `${win.name}: wordmark sits below the full-size mark`,
      `word top=${wordBelow} mark bottom=${grown.mark.y + grown.mark.h}`,
    );

    const end = await frame(1);
    check(
      near(end.mark.w, 28, 1),
      `${win.name}: lands as a 28px mark`,
      JSON.stringify(end.mark),
    );
    if (win.w >= 1024) {
      check(
        end.header !== null &&
          near(
            end.mark.x + end.mark.w / 2,
            end.header.x + end.header.w / 2,
            2,
          ) &&
          near(end.mark.y + end.mark.h / 2, end.header.y + end.header.h / 2, 2),
        `${win.name}: lands on the desktop header mark`,
        `mark=${JSON.stringify(end.mark)} header=${JSON.stringify(end.header)}`,
      );
    } else {
      // The phone header is showing: the phone's own landing spot, unchanged.
      check(
        near(end.mark.x, 16, 1) && near(end.mark.y, 15, 1),
        `${win.name}: lands where the phone header's mark does`,
        JSON.stringify(end.mark),
      );
    }
  }
}
