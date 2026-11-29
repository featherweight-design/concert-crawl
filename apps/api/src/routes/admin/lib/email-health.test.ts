import { describe, expect, it } from 'vitest';
import { deriveEmailHealth, isBounced } from './email-health.js';

const NOW = Date.parse('2026-11-29T18:00:00Z');
const HOUR_MS = 3_600_000;

const row = (status: string, hoursAgo: number) => ({
  status,
  createdAt: new Date(NOW - hoursAgo * HOUR_MS),
});

describe('isBounced', () => {
  it('counts suppressed and unknown statuses, not sent or failed', () => {
    expect(isBounced('suppressed')).toBe(true);
    expect(isBounced('queued')).toBe(true);
    expect(isBounced('sent')).toBe(false);
    expect(isBounced('failed')).toBe(false);
  });
});

describe('deriveEmailHealth', () => {
  it('is Quiet with no sends at all', () => {
    expect(deriveEmailHealth([], NOW)).toEqual({
      state: 'quiet',
      recentBounced: 0,
      recentTotal: 0,
    });
  });

  it('is Quiet when the newest sent is older than 48 hours', () => {
    expect(deriveEmailHealth([row('sent', 49)], NOW).state).toBe('quiet');
  });

  it('is Failing when the newest three failed, newest first', () => {
    const rows = [row('failed', 1), row('failed', 2), row('failed', 3)];
    expect(deriveEmailHealth(rows, NOW).state).toBe('failing');
  });

  it('is not Failing when a sent sits among the newest three', () => {
    const rows = [row('failed', 1), row('sent', 2), row('failed', 3)];
    expect(deriveEmailHealth(rows, NOW).state).toBe('sending');
  });

  it('is not Failing with fewer than three sends', () => {
    const rows = [row('failed', 1), row('failed', 2)];
    expect(deriveEmailHealth(rows, NOW).state).toBe('quiet');
  });

  it('is Bouncing at exactly 20% and Sending just under it', () => {
    const sent = Array.from({ length: 16 }, (_, index) =>
      row('sent', index + 1),
    );
    const bouncing = [
      ...sent,
      row('suppressed', 17),
      row('suppressed', 18),
      row('suppressed', 19),
      row('suppressed', 20),
    ];
    expect(deriveEmailHealth(bouncing, NOW)).toMatchObject({
      state: 'bouncing',
      recentBounced: 4,
      recentTotal: 20,
    });
    const sending = [
      ...sent,
      row('sent', 17),
      row('sent', 18),
      row('sent', 19),
      row('suppressed', 20),
    ];
    expect(deriveEmailHealth(sending, NOW).state).toBe('sending');
  });

  it('reads only the newest 20 rows', () => {
    const rows = [
      ...Array.from({ length: 20 }, (_, index) => row('sent', index + 1)),
      row('suppressed', 21),
    ];
    expect(deriveEmailHealth(rows, NOW).recentTotal).toBe(20);
  });
});
