// @vitest-environment jsdom

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  GRABBER_DRAG_OPACITY,
  GRABBER_REST_OPACITY,
  SheetGrabber,
} from './SheetGrabber';

const SRC = resolve(__dirname, '../../..');

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });

const bar = (container: HTMLElement) => {
  const span = container.querySelector<HTMLElement>(
    '[data-sheet-grabber] > span',
  );
  if (span === null) throw new Error('no grabber bar');
  return span;
};

describe('SheetGrabber', () => {
  it('draws the 36x4 radius-2 bar in --fg-muted at 45%', () => {
    const { container } = render(<SheetGrabber />);
    const span = bar(container);
    expect(span.style.width).toBe('36px');
    expect(span.style.height).toBe('4px');
    expect(span.style.borderRadius).toBe('2px');
    expect(span.style.background).toContain('var(--fg-muted)');
    expect(span.style.opacity).toBe(String(GRABBER_REST_OPACITY));
  });

  it('firms up to 70% while dragging', () => {
    const { container } = render(<SheetGrabber dragging />);
    expect(bar(container).style.opacity).toBe(String(GRABBER_DRAG_OPACITY));
  });

  it('is hidden from assistive tech and sits 8px from the top', () => {
    const { container } = render(<SheetGrabber />);
    const strip = container.querySelector<HTMLElement>('[data-sheet-grabber]');
    expect(strip?.getAttribute('aria-hidden')).toBe('true');
    expect(strip?.style.paddingTop).toBe('8px');
  });

  // Import-equality (addendum 14, 3c): a sheet that drags shows the grabber.
  it('is rendered by every file that uses useSheetDrag', () => {
    const draggers = sourceFiles(SRC).filter((path) => {
      // The hook itself, and the grabber's own doc comment naming it.
      if (/(useSheetDrag|SheetGrabber)\.tsx?$/.test(path)) return false;
      return /\buseSheetDrag\(/.test(readFileSync(path, 'utf8'));
    });
    expect(draggers.length).toBeGreaterThanOrEqual(7);
    const missing = draggers.filter(
      (path) => !readFileSync(path, 'utf8').includes('<SheetGrabber'),
    );
    expect(missing).toEqual([]);
  });

  // The sheets draw no grabber of their own: the shared strip comes from
  // BottomSheet (ShareSheet, ShareAppSheet) or none at all (VerifySheet).
  it('does not hand-draw a grabber in these sheets', () => {
    for (const name of [
      'consumer/share/ShareSheet.tsx',
      'consumer/share-app/ShareAppSheet.tsx',
      'consumer/VerifySheet.tsx',
    ]) {
      const text = readFileSync(join(SRC, 'components', name), 'utf8');
      expect(text, name).not.toMatch(/Grabber|bg-border-strong/);
    }
  });
});
