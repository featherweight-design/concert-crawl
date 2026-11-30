import { describe, expect, it } from 'vitest';
import {
  deriveEmailHealth,
  failureHttpStatus,
  isBounced,
} from './email-health.js';

const NOW = Date.parse('2026-11-29T18:00:00Z');
const HOUR_MS = 3_600_000;

const row = (status: string, hoursAgo: number) => ({
  status,
  createdAt: new Date(NOW - hoursAgo * HOUR_MS),
});

const newest = (rows: Array<{ status: string; createdAt: Date }>) =>
  rows.find((entry) => entry.status === 'sent')?.createdAt ?? null;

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
    expect(deriveEmailHealth([], null, NOW)).toEqual({
      state: 'quiet',
      recentBounced: 0,
      recentTotal: 0,
    });
  });

  it('is Quiet when the newest sent is older than 48 hours', () => {
    expect(
      deriveEmailHealth([row('sent', 49)], row('sent', 49).createdAt, NOW)
        .state,
    ).toBe('quiet');
  });

  it('is Failing when the newest three failed, newest first', () => {
    const rows = [row('failed', 1), row('failed', 2), row('failed', 3)];
    expect(deriveEmailHealth(rows, newest(rows), NOW).state).toBe('failing');
  });

  it('is not Failing when a sent sits among the newest three', () => {
    const rows = [row('failed', 1), row('sent', 2), row('failed', 3)];
    expect(deriveEmailHealth(rows, newest(rows), NOW).state).toBe('sending');
  });

  it('is not Failing with fewer than three sends', () => {
    const rows = [row('failed', 1), row('failed', 2)];
    expect(deriveEmailHealth(rows, newest(rows), NOW).state).toBe('quiet');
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
    expect(deriveEmailHealth(bouncing, newest(bouncing), NOW)).toMatchObject({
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
    expect(deriveEmailHealth(sending, newest(sending), NOW).state).toBe(
      'sending',
    );
  });

  it('is not Quiet when a burst of bounces hides an older send', () => {
    const rows = Array.from({ length: 20 }, (_, index) =>
      row('suppressed', index / 10),
    );
    expect(deriveEmailHealth(rows, row('sent', 10).createdAt, NOW).state).toBe(
      'bouncing',
    );
  });

  it('reads only the newest 20 rows', () => {
    const rows = [
      ...Array.from({ length: 20 }, (_, index) => row('sent', index + 1)),
      row('suppressed', 21),
    ];
    expect(deriveEmailHealth(rows, newest(rows), NOW).recentTotal).toBe(20);
  });
});

describe('failureHttpStatus', () => {
  it("reads the code out of Resend's reason", () => {
    expect(failureHttpStatus('Resend said 429 (rate_limit_exceeded)')).toBe(
      429,
    );
    expect(failureHttpStatus('Resend said 401')).toBe(401);
  });

  it('is null when no code was stored', () => {
    expect(failureHttpStatus(null)).toBeNull();
    expect(failureHttpStatus('timed out')).toBeNull();
  });
});
