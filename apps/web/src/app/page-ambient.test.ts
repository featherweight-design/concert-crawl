import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEMES } from '@/theme/themes';
import { PHONE_SHELL_CLASS } from '@/components/consumer/app-shell/phone-shell';

// Whitespace-collapsed, so Prettier's line breaks never fail the pin.
const flat = (text: string): string =>
  text.replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')');

const css = flat(readFileSync(resolve(__dirname, 'globals.css'), 'utf8'));
const shell = readFileSync(
  resolve(__dirname, '(protected)/(main)/layout.tsx'),
  'utf8',
);

// B+ rule 1: the ambient page background, value for value from the Electric
// boards' root frame (`shelf-see-all-m`, `nll-row-browse-d`).
describe('page-ambient', () => {
  it('draws the glow layer on every theme from the two glow tokens', () => {
    const rule = css.slice(css.indexOf('.page-ambient::before {'));
    expect(rule).toContain(
      ".page-ambient::before { content: ''; position: fixed; inset: 0; z-index: -1; pointer-events: none;",
    );
    expect(rule).toContain(
      'radial-gradient(1100px 650px at 0% 0%, var(--glow-1), transparent 65%), radial-gradient(900px 650px at 100% 100%, var(--glow-2), transparent 60%), linear-gradient(180deg, color-mix(in srgb, var(--fg) 3%, var(--bg)), var(--bg))',
    );
  });

  it('ramps Light from white and no other theme is special-cased', () => {
    expect(css).toContain(
      ":root[data-theme='light'] .page-ambient::before { background: radial-gradient(1100px 650px at 0% 0%, var(--glow-1), transparent 65%), radial-gradient(900px 650px at 100% 100%, var(--glow-2), transparent 60%), linear-gradient(180deg, #fff, var(--bg)); }",
    );
    const themed = [
      ...css.matchAll(/\[data-theme='([^']+)'\][^{}]*\.page-ambient/g),
    ].map((match) => match[1]);
    expect(new Set(themed)).toEqual(new Set(['light']));
  });

  it('keeps Electric as the SSR fallback for the glow tokens', () => {
    expect(css).toContain('--glow-1: rgba(188, 119, 242, 0.15);');
    expect(css).toContain('--glow-2: rgba(122, 230, 255, 0.09);');
  });

  // `02/page-glow-d` prints one pair per theme: tint, then its alpha.
  it.each([
    ['electric', '#BC77F2', 0.15, '#7AE6FF', 0.09],
    ['light', '#E0297A', 0.07, '#0080A0', 0.05],
    ['jade', '#9B5CFF', 0.14, '#1FFFC2', 0.07],
    ['pulse', '#FF2EC8', 0.15, '#C8FF2E', 0.06],
    ['forge', '#C8211A', 0.16, '#ECDCC4', 0.05],
    ['bluenote', '#E83A6E', 0.12, '#4DA3FF', 0.1],
    ['drip', '#FF7A1A', 0.12, '#2EFF6B', 0.06],
    ['cedar', '#C8A04A', 0.12, '#D89A8A', 0.08],
    ['gloss', '#FF5BA1', 0.14, '#C8D4E0', 0.06],
  ] as const)('%s glows %s at %s and %s at %s', (name, one, a1, two, a2) => {
    const rgba = (hex: string, alpha: number): string => {
      const [red, green, blue] = [1, 3, 5].map((at) =>
        parseInt(hex.slice(at, at + 2), 16),
      );
      return `rgba(${red},${green},${blue},${alpha})`;
    };
    expect(THEMES[name]['glow-1']).toBe(rgba(one, a1));
    expect(THEMES[name]['glow-2']).toBe(rgba(two, a2));
  });

  it('is the background of the main shell', () => {
    expect(shell).toContain('className={PHONE_SHELL_CLASS}');
    const tokens = PHONE_SHELL_CLASS.split(/\s+/);
    expect(tokens[0]).toBe('page-ambient');
    expect(tokens).not.toContain('bg-bg');
  });

  // These routes sit outside (main), so each phone page brings its own glow.
  it.each(['page.tsx', 'edit/page.tsx', 'submissions/page.tsx'])(
    'is the background of the phone page at /me: %s',
    (file) => {
      const page = readFileSync(
        resolve(__dirname, '(protected)/me', file),
        'utf8',
      );
      expect(page).toContain('className="page-ambient');
    },
  );
});
