// @vitest-environment jsdom

// Ported from The 99's `use-password-strength.test.tsx` (Hugh ruling 2026-11-28: match The 99).
// `usePasswordStrength`: the estimator loads only on the field's first focus (and a failed chunk stays unscored), and the
// polite line speaks only when the word or the count changes, once typing pauses for 1s, never while a refusal's alert shows.
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocked = { loads: 0 };
/**
 * The estimator's chunk, registered per case with `vi.doMock` (a `vi.mock` factory's first result is cached past
 * `vi.resetModules`, so a count or a failure set by a later case would never be seen). After `vi.resetModules`, the hook's
 * next `import()` runs the factory registered last: each run is one load, and `fail` makes that load throw.
 */
function mockEstimator(fail: boolean) {
  vi.doMock('@/lib/auth/strength-estimator', () => {
    mocked.loads++;
    if (fail) throw new Error('chunk failed');
    return {
      estimate: (pw: string, inputs: readonly string[]) => ({
        strength:
          pw.length < 8
            ? 'short'
            : inputs.some((word) => pw.includes(word))
              ? 'weak'
              : 'good',
        commonOk: pw.length >= 8,
        guides: {
          length: pw.length >= 8,
          numberOrSymbol: /\d/.test(pw),
          common: pw.length >= 8,
        },
      }),
    };
  });
}

import {
  ANNOUNCE_MS,
  RETRY_MS,
  usePasswordStrength,
} from './use-password-strength';

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  mocked.loads = 0;
  mockEstimator(false);
});
afterEach(() => {
  vi.useRealTimers();
});

type Props = { pw: string; quiet: boolean };
/** Renders of the hook's host: a write to the polite line is one. */
let renders = 0;
const hook = (pw = '', quiet = false) =>
  renderHook(
    ({ pw: typed, quiet: hush }: Props) => {
      renders++;
      return usePasswordStrength(typed, ['colin'], hush);
    },
    { initialProps: { pw, quiet } },
  );
const flush = () => act(() => vi.advanceTimersByTimeAsync(0));
/**
 * The estimator loads through a real `import()`, which fake timers cannot drain: on a busy runner it lands after a fixed
 * flush, so a case read the count (and the reading) too early and left its load pending for the next case to count.
 * Wait for the load itself.
 */
const loaded = (count: number) =>
  act(() => vi.waitFor(() => expect(mocked.loads).toBe(count)));
const pause = (ms = ANNOUNCE_MS) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('usePasswordStrength: the lazy estimator', () => {
  it('does not load the estimator until the field is focused, and reads unscored until then', async () => {
    const host = hook('');
    await flush();
    expect(mocked.loads).toBe(0);
    expect(host.result.current.reading.strength).toBe('short');
    expect(host.result.current.reading.guides.common).toBe(false);
    act(() => host.result.current.prime());
    await loaded(1);
    host.rerender({ pw: 'longenough', quiet: false });
    await flush();
    expect(host.result.current.reading.strength).toBe('good');
    // A second focus loads nothing more.
    act(() => host.result.current.prime());
    await flush();
    expect(mocked.loads).toBe(1);
  });

  it('loads on the first character too, for a field filled without a focus', async () => {
    const host = hook('');
    await flush();
    expect(mocked.loads).toBe(0);
    host.rerender({ pw: 'longenough', quiet: false });
    await loaded(1);
    await flush();
    expect(host.result.current.reading.strength).toBe('good');
  });

  it('a failed load is tried again on a later focus or keystroke, at most once per RETRY_MS', async () => {
    mockEstimator(true);
    const host = hook('');
    act(() => host.result.current.prime());
    await loaded(1);
    await flush();
    expect(host.result.current.reading.strength).toBe('short');
    // Inside the backoff: neither a focus nor a keystroke tries again.
    vi.resetModules();
    mockEstimator(false);
    act(() => host.result.current.prime());
    host.rerender({ pw: 'longenough', quiet: false });
    await flush();
    expect(mocked.loads).toBe(1);
    expect(host.result.current.reading.strength).toBe('short');
    // Past it, the next keystroke loads it.
    await act(() => vi.advanceTimersByTimeAsync(RETRY_MS));
    host.rerender({ pw: 'longenough2', quiet: false });
    await loaded(2);
    await flush();
    expect(host.result.current.reading.strength).toBe('good');
  });

  it("passes the person's own words to the estimator", async () => {
    const host = hook('colin1994x');
    act(() => host.result.current.prime());
    await loaded(1);
    await flush();
    expect(host.result.current.reading.strength).toBe('weak');
  });

  it('a chunk that fails stays on the under-8 frame: no word, third guide open, number ticking live', async () => {
    mockEstimator(true);
    const host = hook('longenough1');
    act(() => host.result.current.prime());
    await loaded(1);
    await flush();
    expect(host.result.current.reading.strength).toBe('short');
    expect(host.result.current.reading.guides).toEqual({
      length: true,
      numberOrSymbol: true,
      common: false,
    });
  });
});

describe('usePasswordStrength: the polite line', () => {
  it("says nothing on the page's first reading", async () => {
    const host = hook();
    await pause();
    expect(host.result.current.live).toBe('');
  });

  it('speaks once typing pauses for 1s, and not before', async () => {
    const host = hook();
    host.rerender({ pw: 'a1', quiet: false });
    await pause(ANNOUNCE_MS - 10);
    expect(host.result.current.live).toBe('');
    // Another keystroke restarts the pause.
    host.rerender({ pw: 'a12', quiet: false });
    await pause(ANNOUNCE_MS - 10);
    expect(host.result.current.live).toBe('');
    await pause(10);
    expect(host.result.current.live).toBe('1 of 3 done.');
  });

  it('speaks only when the word or the count changes', async () => {
    const host = hook();
    act(() => host.result.current.prime());
    await flush();
    host.rerender({ pw: 'abcdefgh', quiet: false });
    await pause();
    expect(host.result.current.live).toBe('Good. 2 of 3 done.');
    // Same word, same count: the line is not written again, so the pause renders nothing.
    host.rerender({ pw: 'abcdefghi', quiet: false });
    const rendersBefore = renders;
    await pause();
    expect(renders).toBe(rendersBefore);
    expect(host.result.current.live).toBe('Good. 2 of 3 done.');
    host.rerender({ pw: 'abcdefghi1', quiet: false });
    await pause();
    expect(host.result.current.live).toBe('Good. 3 of 3 done.');
  });

  it('an emptied field resets the line: the reset step, the email screen, then the reset step again speaks as the first time', async () => {
    const host = hook();
    host.rerender({ pw: 'a1', quiet: false });
    await pause();
    expect(host.result.current.live).toBe('1 of 3 done.');
    // The email screen: The reset step's field is gone, so the hook reads "". Nothing speaks and the line is cleared.
    host.rerender({ pw: '', quiet: false });
    await pause();
    expect(host.result.current.live).toBe('');
    // Back on the reset step, the same reading as before speaks again, since it is compared with the empty field.
    host.rerender({ pw: 'b2', quiet: false });
    const before = renders;
    await pause();
    expect(renders).toBeGreaterThan(before);
    expect(host.result.current.live).toBe('1 of 3 done.');
  });

  it("stays quiet while a refusal's alert shows, and speaks again once it clears", async () => {
    const host = hook();
    host.rerender({ pw: 'a1', quiet: true });
    await pause(ANNOUNCE_MS * 3);
    expect(host.result.current.live).toBe('');
    host.rerender({ pw: 'a1b', quiet: false });
    await pause();
    expect(host.result.current.live).toBe('1 of 3 done.');
  });
});
