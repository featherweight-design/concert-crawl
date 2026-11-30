// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LAUNCH_ATTR,
  LAUNCH_DETECT,
  LAUNCH_DOT_MS,
  LAUNCH_END_MS,
  LAUNCH_MS,
  LAUNCH_PLAYED_KEY,
  LAUNCH_TOTAL_MS,
  endLaunch,
  launchDotDelayMs,
  markLaunchPlayed,
} from './launch';

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  document.documentElement.removeAttribute(LAUNCH_ATTR);
  document.documentElement.removeAttribute('style');
});

interface FakeWindow {
  matchMedia?: ((query: string) => { matches: boolean }) | undefined;
  navigator: { standalone?: boolean };
  sessionStorage: { getItem: (key: string) => string | null };
  innerWidth: number;
  innerHeight: number;
  setTimeout: (callback: () => void, ms: number) => unknown;
}

// Runs the head script the way the browser does: against a window, with the
// real document, so the attribute and the CSS variables land on <html>.
const detect = (over: Partial<FakeWindow> = {}) => {
  const win: FakeWindow = {
    matchMedia: (query) => ({ matches: query.includes('standalone') }),
    navigator: {},
    sessionStorage: { getItem: () => null },
    innerWidth: 390,
    innerHeight: 844,
    setTimeout: () => 0,
    ...over,
  };
  new Function('window', 'document', LAUNCH_DETECT)(win, document);
};

const launching = () => document.documentElement.hasAttribute(LAUNCH_ATTR);

describe('LAUNCH_DETECT', () => {
  it('marks a cold start of the installed app, with no switch to consult', () => {
    detect();
    expect(launching()).toBe(true);
  });

  // A document with no overlay (sign-in, onboarding, admin) leaves nobody to
  // end the launch; a stale attribute would play the cover mid-session on a
  // later client navigation into the shell.
  it('clears data-launch by itself once the animation has had its time', () => {
    const timers: { callback: () => void; ms: number }[] = [];
    detect({
      setTimeout: (callback, ms) => timers.push({ callback, ms }),
    });
    expect(launching()).toBe(true);
    expect(timers).toHaveLength(1);
    expect(timers[0]?.ms).toBe(LAUNCH_END_MS);
    expect(LAUNCH_END_MS).toBeGreaterThan(LAUNCH_MS.total);
    timers[0]?.callback();
    expect(launching()).toBe(false);
  });

  // Remove the script and every other test here stays green while the bug that
  // started this (no animation on a slow Android phone) comes straight back.
  it('is rendered in the root layout head, ahead of any app script', () => {
    const layout = readFileSync(
      resolve(__dirname, '../../app/layout.tsx'),
      'utf8',
    );
    const head = /<head>([\s\S]*?)<\/head>/.exec(layout)?.[1] ?? '';
    expect(head).toContain('__html: LAUNCH_DETECT');
  });

  it('hands the CSS the viewport as unitless pixels', () => {
    detect({ innerWidth: 320, innerHeight: 640 });
    const style = document.documentElement.style;
    expect(style.getPropertyValue('--ll-w')).toBe('320');
    expect(style.getPropertyValue('--ll-h')).toBe('640');
  });

  it('hands the CSS the durations from LAUNCH_MS, before it marks', () => {
    expect(LAUNCH_DETECT.indexOf('--ll-total')).toBeLessThan(
      LAUNCH_DETECT.indexOf('setAttribute'),
    );
    detect();
    const style = document.documentElement.style;
    expect(style.getPropertyValue('--ll-total')).toBe(`${LAUNCH_MS.total}ms`);
    expect(style.getPropertyValue('--ll-dot')).toBe(`${LAUNCH_DOT_MS}ms`);
  });

  it("counts the iOS home screen's navigator.standalone as installed", () => {
    detect({
      matchMedia: () => ({ matches: false }),
      navigator: { standalone: true },
    });
    expect(launching()).toBe(true);
  });

  it.each([
    ['a browser tab', { matchMedia: () => ({ matches: false }) }],
    [
      'reduced motion',
      {
        matchMedia: (query: string) => ({
          matches: query.includes('standalone') || query.includes('reduced'),
        }),
      },
    ],
    [
      'a session that has had its launch',
      { sessionStorage: { getItem: () => '1' } },
    ],
  ])('does not mark %s', (_label, override) => {
    detect(override);
    expect(launching()).toBe(false);
  });

  // The script runs before the app does, in every document: nothing it reads
  // may throw into the page.
  it.each([
    ['no matchMedia', { matchMedia: undefined }],
    [
      'blocked storage',
      {
        sessionStorage: {
          getItem: () => {
            throw new Error('blocked');
          },
        },
      },
    ],
  ])('never throws, with %s', (_label, override) => {
    expect(() => detect(override)).not.toThrow();
    expect(launching()).toBe(false);
  });

  it("only reads: the played flag is the overlay's to write", () => {
    detect();
    expect(window.sessionStorage.getItem(LAUNCH_PLAYED_KEY)).toBeNull();
  });
});

describe('markLaunchPlayed and endLaunch', () => {
  it('records the launch, and treats blocked storage as nothing to record', () => {
    markLaunchPlayed();
    expect(window.sessionStorage.getItem(LAUNCH_PLAYED_KEY)).toBe('1');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => markLaunchPlayed()).not.toThrow();
  });

  it('stops the overlay showing', () => {
    document.documentElement.setAttribute(LAUNCH_ATTR, '1');
    endLaunch();
    expect(launching()).toBe(false);
  });
});

describe('timeline', () => {
  it('runs its beats in order and ends at 2000ms', () => {
    const order = [
      LAUNCH_MS.tileFadeEnd,
      LAUNCH_MS.growEnd,
      LAUNCH_MS.trailEnd,
      LAUNCH_MS.coreBlueEnd,
      LAUNCH_MS.pulseEnd,
      LAUNCH_MS.shrinkStart,
      LAUNCH_MS.total,
    ];
    expect([...order].sort((left, right) => left - right)).toEqual(order);
    expect(LAUNCH_MS.total).toBe(LAUNCH_TOTAL_MS);
    expect(LAUNCH_TOTAL_MS).toBe(2000);
  });

  // Hugh's ruling: the board's 1040ms stretched evenly, so the choreography
  // keeps its proportions. These are the board's beats over its total.
  it('keeps the board choreography in proportion', () => {
    const share = (ms: number) => ms / LAUNCH_MS.total;
    expect(share(LAUNCH_MS.tileFadeEnd)).toBeCloseTo(110 / 1040, 10);
    expect(share(LAUNCH_MS.growEnd)).toBeCloseTo(360 / 1040, 10);
    expect(share(LAUNCH_MS.trailStart)).toBeCloseTo(300 / 1040, 10);
    expect(share(LAUNCH_MS.trailStep)).toBeCloseTo(32 / 1040, 10);
    expect(share(LAUNCH_MS.shrinkStart)).toBeCloseTo(860 / 1040, 10);
  });

  it('lights trail dots off the stretched step', () => {
    expect(LAUNCH_DOT_MS).toBeCloseTo(2 * LAUNCH_MS.trailStep, 10);
    expect(launchDotDelayMs(0)).toBeCloseTo(LAUNCH_MS.trailStart, 10);
    expect(launchDotDelayMs(3)).toBeCloseTo(
      LAUNCH_MS.trailStart + 3 * LAUNCH_MS.trailStep,
      10,
    );
  });

  // The head script's timer is the backstop for a document with no overlay:
  // it must not clear the attribute while the longer run is still playing.
  // The timer that uses it is asserted in LAUNCH_DETECT's own tests.
  it('leaves the backstop timer 1.5s of slack past the whole run', () => {
    expect(LAUNCH_END_MS - LAUNCH_MS.total).toBeGreaterThanOrEqual(1500);
  });
});

// launch.css cannot import the timeline, so its keyframe offsets are written
// out as percentages of the total. This is what stops them drifting from the
// handoff's beats in `LAUNCH_MS`.
describe('launch.css', () => {
  const css = readFileSync(
    resolve(__dirname, '../../components/pwa/launch.css'),
    'utf8',
  );
  const pct = (ms: number) =>
    String(Number(((ms / LAUNCH_MS.total) * 100).toFixed(4)));
  const offsets = (name: string): string[] => {
    const body = new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`).exec(
      css,
    )?.[1];
    return [...(body ?? '').matchAll(/^ {2}([\d.]+)% \{/gm)].map((match) =>
      String(Number(match[1])),
    );
  };

  // The CSS writes no duration of its own: the head script hands it the
  // timeline's, so LAUNCH_MS is the one place the length lives.
  it('runs every animation over the full timeline, from the head script', () => {
    for (const name of [
      'root',
      'tile',
      'bloom',
      'mark',
      'word',
      'core',
      'halo',
    ]) {
      expect(css).toContain(
        `animation: ll-${name} var(--ll-total) linear forwards`,
      );
    }
    expect(css).not.toMatch(/animation[\w-]*:[^;]*\d+m?s/);
  });

  it.each([
    ['ll-root', [LAUNCH_MS.shrinkStart]],
    ['ll-tile', [LAUNCH_MS.tileFadeEnd]],
    [
      'll-mark',
      [LAUNCH_MS.growStart, LAUNCH_MS.growEnd, LAUNCH_MS.shrinkStart],
    ],
    [
      'll-bloom',
      [
        LAUNCH_MS.pulseStart,
        (LAUNCH_MS.pulseStart + LAUNCH_MS.pulseEnd) / 2,
        Math.min(LAUNCH_MS.pulseEnd, LAUNCH_MS.shrinkStart),
      ],
    ],
    [
      'll-halo',
      [
        LAUNCH_MS.pulseStart,
        (LAUNCH_MS.pulseStart + LAUNCH_MS.pulseEnd) / 2,
        LAUNCH_MS.pulseEnd,
      ],
    ],
    [
      'll-word',
      [LAUNCH_MS.wordStart, LAUNCH_MS.wordEnd, LAUNCH_MS.shrinkStart],
    ],
  ])('%s keys its beats off LAUNCH_MS', (name, beats) => {
    const written = offsets(name);
    for (const beat of beats) expect(written).toContain(pct(beat));
  });

  it('keys the core off the trail landing, the blue and the pulse', () => {
    const landed = LAUNCH_MS.trailStart + LAUNCH_MS.trailStep * 7;
    const written = offsets('ll-core');
    for (const beat of [
      landed,
      landed + LAUNCH_MS.trailStep,
      LAUNCH_MS.trailEnd,
      LAUNCH_MS.coreBlueEnd,
      (LAUNCH_MS.pulseStart + LAUNCH_MS.pulseEnd) / 2,
      LAUNCH_MS.pulseEnd,
    ])
      expect(written).toContain(pct(beat));
  });

  it('lights each trail dot for two steps', () => {
    expect(css).toContain('animation: ll-dot var(--ll-dot) linear both');
  });

  // The overlay covers the whole screen and must never hold a tap or sit under
  // the app's own overlays.
  it('is fixed over everything and never takes a tap', () => {
    const rule = /\n\.launch-loader \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    expect(rule).toContain('display: none;');
    expect(rule).toContain('position: fixed;');
    expect(rule).toContain('inset: 0;');
    expect(rule).toContain('z-index: 10000;');
    expect(rule).toContain('pointer-events: none;');
  });

  // B+ addendum 14, 3f: from 600px wide the mark is sized to the window and
  // lands on the header's own mark; under 600 the phone sizes stay.
  describe('window sizing', () => {
    const block = (query: string): string =>
      new RegExp(
        `@media \\(min-width: ${query}px\\) \\{([\\s\\S]*?)\\n\\}`,
      ).exec(css)?.[1] ?? '';

    it('keeps the phone sizes outside any query', () => {
      const rule = /\n\.launch-loader \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
      expect(rule).toContain('--ll-full-scale: 4.2;');
      expect(rule).toContain('--ll-land-x: 16px;');
      expect(rule).toContain('--ll-land-y: 15px;');
    });

    it('sizes the full mark to half the shorter side from 600px wide', () => {
      const rule = block('600');
      expect(rule).toContain('--ll-short: min(var(--ll-vw), var(--ll-vh));');
      // The 96-unit box is half the short side: 96 * scale = short / 2.
      expect(rule).toContain('--ll-full-scale: calc(var(--ll-short) / 192);');
      expect(rule).toContain('--ll-word-y: calc(var(--ll-core-y)');
    });

    it('lands on the desktop header mark from 1024px wide', () => {
      const rule = block('1024');
      expect(rule).toContain('--ll-land-x: 33px;');
      expect(rule).toContain('--ll-land-y: 18px;');
    });

    it('keys the grow, the landing and the bloom to those variables', () => {
      expect(css).not.toContain('scale(4.2)');
      expect(css).toContain('scale(var(--ll-full-scale))');
      expect(css).toContain(
        'translate(var(--ll-land-x), var(--ll-land-y)) scale(0.291667)',
      );
      expect(css).toContain('scale(calc(var(--ll-full-scale) / 4.2))');
    });
  });

  it('is a straight cut under reduced motion', () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*html\[data-launch\] \.launch-loader \{\s*display: none;/,
    );
  });

  // A var() in a keyframe's animation-timing-function is dropped and the
  // segment goes linear: it cost the mark's grow its expo-out once.
  it('writes the expo-out curve out in the keyframes', () => {
    expect(css).not.toMatch(/animation-timing-function: var\(/);
    expect(
      css.match(
        /animation-timing-function: cubic-bezier\(0\.16, 1, 0\.3, 1\)/g,
      ),
    ).toHaveLength(2);
  });
});
