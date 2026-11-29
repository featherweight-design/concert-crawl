// @vitest-environment jsdom

// Ported from The 99's `strength-panel.test.tsx` (Hugh ruling 2026-11-28: match The 99). The panel in each drawn state:
// empty, under 8, Weak, Weak with every guide ticked, Good, Strong, a refusal in the slot, and the estimator not loaded.
// The readings are built here, so the panel is tested apart from the estimator (`lib/auth/strength-estimator.test.ts`).

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  unscored,
  type Strength,
  type StrengthReading,
} from '@/lib/auth/password';
import { SIGN_UP_COPY } from '@/app/sign-up/definitions/copy';
import { AUTH_FLOW_COPY } from './definitions/copy';
import {
  STRENGTH_ID,
  STRENGTH_LINE_ID,
  StrengthPanel,
  strengthDescribedBy,
} from './StrengthPanel';

const COPY = AUTH_FLOW_COPY.strength;
const REFUSED = SIGN_UP_COPY.errors;

afterEach(cleanup);

const reading = (strength: Strength, met: string): StrengthReading => ({
  strength,
  commonOk: met.includes('c'),
  guides: {
    length: met.includes('l'),
    numberOrSymbol: met.includes('m'),
    common: met.includes('c'),
  },
});

function draw(read: StrengthReading, line?: string) {
  render(<StrengthPanel reading={read} line={line} live="" />);
  const segments = [...document.querySelectorAll('[data-strength] > span')];
  return {
    lit: segments.filter((seg) => seg.hasAttribute('data-on')).length,
    segments,
    word:
      document.querySelector('[data-strength]')?.nextElementSibling
        ?.textContent ?? null,
    met: [...document.querySelectorAll(`#${STRENGTH_ID} li`)].map((li) =>
      li.hasAttribute('data-met'),
    ),
    // What a screen reader reads of each row: its text without the aria-hidden mark.
    rows: [...document.querySelectorAll(`#${STRENGTH_ID} li`)].map((li) => {
      const read = li.cloneNode(true);
      if (!(read instanceof Element)) return null;
      read.querySelectorAll('[aria-hidden]').forEach((node) => node.remove());
      return read.textContent;
    }),
  };
}

describe('StrengthPanel', () => {
  it('empty: all three guides open, a real list, each read as not yet, and no word', () => {
    const panel = draw(unscored(''));
    expect(panel.lit).toBe(0);
    expect(panel.word).toBe('');
    expect(panel.met).toEqual([false, false, false]);
    expect(screen.getByRole('list').id).toBe(STRENGTH_ID);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(panel.rows).toEqual([
      COPY.guides.length + COPY.guideNotYet,
      COPY.guides.mix + COPY.guideNotYet,
      COPY.guides.common + COPY.guideNotYet,
    ]);
    // Round marks, drawn and not read: never a checkbox.
    expect(document.querySelectorAll('[data-mark]')).toHaveLength(3);
    expect(
      document.querySelector('[role="checkbox"], input[type="checkbox"]'),
    ).toBeNull();
  });

  it('under 8: the number guide ticks live, the meter is empty and has no word', () => {
    const panel = draw(unscored('colin9'));
    expect(panel.lit).toBe(0);
    expect(panel.word).toBe('');
    expect(panel.met).toEqual([false, true, false]);
    expect(panel.rows[1]).toBe(COPY.guides.mix + COPY.guideDone);
  });

  it('Weak: one segment in quiet ink, the word in --fg-muted, never --danger', () => {
    const panel = draw(reading('weak', 'l'));
    expect(panel.lit).toBe(1);
    expect(panel.segments[0]?.className).toContain(
      'bg-[color:var(--fg-muted)]',
    );
    expect(panel.word).toBe(COPY.word.weak);
    expect(
      document.querySelector('[data-strength]')?.nextElementSibling?.className,
    ).toContain('text-[color:var(--fg-muted)]');
    expect(document.body.innerHTML).not.toContain('--danger');
    expect(screen.queryByText(COPY.stillWeak)).toBeNull();
  });

  it('Weak with every guide ticked draws the still-weak line', () => {
    const panel = draw(reading('weak', 'lmc'));
    expect(panel.met).toEqual([true, true, true]);
    expect(screen.getByText(COPY.stillWeak)).toBeTruthy();
  });

  it('Good: two segments in --accent, the word in --accent-text', () => {
    const panel = draw(reading('good', 'lmc'));
    expect(panel.lit).toBe(2);
    expect(panel.segments[1]?.className).toContain('bg-[color:var(--accent)]');
    expect(panel.segments[2]?.className).toContain(
      'bg-[color:var(--border-strong)]',
    );
    expect(panel.word).toBe(COPY.word.good);
    expect(
      document.querySelector('[data-strength]')?.nextElementSibling?.className,
    ).toContain('text-[color:var(--accent-text)]');
    expect(screen.queryByText(COPY.stillWeak)).toBeNull();
  });

  it('Strong: three segments, with the number guide open (a passphrase needs none)', () => {
    const panel = draw(reading('strong', 'lc'));
    expect(panel.lit).toBe(3);
    expect(panel.word).toBe(COPY.word.strong);
    expect(panel.met).toEqual([true, false, true]);
  });

  it.each([
    ['too short', REFUSED.tooShort, unscored('colin9')],
    ['too weak', REFUSED.weak, reading('weak', 'l')],
    ['breached', REFUSED.breached, reading('good', 'lmc')],
  ])(
    '%s: the line takes the slot under the meter, the meter empties, the guides stay',
    (_label, want, read) => {
      const panel = draw(read, want);
      expect(panel.lit).toBe(0);
      expect(panel.word).toBe('');
      const line = document.getElementById(STRENGTH_LINE_ID);
      expect(line?.textContent).toContain(want);
      // Announced: the line mounts as an alert, as The 99's does.
      expect(line?.getAttribute('role')).toBe('alert');
      // The line sits between the meter and the guides.
      expect(line?.parentElement?.nextElementSibling?.id).toBe(STRENGTH_ID);
      expect(panel.met).toEqual([
        read.guides.length,
        read.guides.numberOrSymbol,
        read.guides.common,
      ]);
    },
  );

  it('a line in the slot hides the still-weak line, even with every guide ticked', () => {
    draw(reading('weak', 'lmc'), REFUSED.weak);
    expect(document.getElementById(STRENGTH_LINE_ID)).not.toBeNull();
    expect(screen.queryByText(COPY.stillWeak)).toBeNull();
  });

  it('not loaded (or the chunk failed): the under-8 frame at any length, the third guide open', () => {
    const panel = draw(unscored('copper fox casts ninety'));
    expect(panel.lit).toBe(0);
    expect(panel.word).toBe('');
    expect(panel.met).toEqual([true, false, false]);
  });

  it('carries one polite live line', () => {
    render(
      <StrengthPanel
        reading={reading('weak', 'l')}
        line={undefined}
        live="Weak. 1 of 3 done."
      />,
    );
    const live = document.querySelector('[data-strength-live]');
    expect(live?.textContent).toBe('Weak. 1 of 3 done.');
    expect(live?.getAttribute('aria-live')).toBe('polite');
    expect(live?.className).toContain('sr-only');
  });

  it('drops its ids in a gallery, so several panels on one page never share one', () => {
    const { container } = render(
      <>
        <StrengthPanel reading={unscored('')} line="x" live="" ids={false} />
        <StrengthPanel reading={unscored('')} line="x" live="" ids={false} />
      </>,
    );
    expect(container.querySelector(`#${STRENGTH_ID}`)).toBeNull();
    expect(container.querySelector(`#${STRENGTH_LINE_ID}`)).toBeNull();
  });

  it('names the line first while it shows, then the guides', () => {
    expect(strengthDescribedBy(undefined)).toBe(STRENGTH_ID);
    expect(strengthDescribedBy('x')).toBe(`${STRENGTH_LINE_ID} ${STRENGTH_ID}`);
  });
});
