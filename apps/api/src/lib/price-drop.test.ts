import { describe, expect, it, vi } from 'vitest';

const { fanoutWatchNotification } = vi.hoisted(() => ({
  fanoutWatchNotification: vi.fn().mockResolvedValue({
    watchersNotified: 0,
    pushDelivered: 0,
  }),
}));

vi.mock('@concert-crawl/push', () => ({ fanoutWatchNotification }));
// The query half needs the DB; these tests drive the decision with rows.
vi.mock('./price-aggregation/load-price-by-tier.js', () => ({
  selectCurrentPriceRows: vi.fn(),
}));
vi.mock('@concert-crawl/db', () => ({
  db: { name: 'db' },
  events: { name: 'events' },
  notifications: { name: 'notifications' },
  priceSubmissions: { name: 'priceSubmissions' },
  userEvents: { name: 'userEvents' },
  venues: { name: 'venues' },
}));

import type { Tier } from '@concert-crawl/types';
import type { CurrentPriceRow } from './price-aggregation/build-price-by-tier.js';
import {
  detectPriceDrop,
  fanoutPriceDrop,
  isStrictlyLowerNumeric,
} from './price-drop.js';

const row = (id: string, tier: Tier, priceMin: string): CurrentPriceRow => ({
  id,
  eventId: 'evt',
  tier,
  priceMin,
  priceMax: null,
  vendor: 'AXS',
  sourceCategory: 'standard',
  howFound: 'bought_myself',
  userId: 'user_1',
  createdAt: new Date('2026-11-01T00:00:00Z'),
  updatedAt: new Date('2026-11-01T00:00:00Z'),
  lastSeenAt: null,
  corroborationCount: 2,
  contested: false,
});

describe('isStrictlyLowerNumeric', () => {
  it('is true only for a strictly lower candidate', () => {
    expect(isStrictlyLowerNumeric('32.00', '48.00')).toBe(true);
    expect(isStrictlyLowerNumeric('47.99', '48')).toBe(true);
  });

  it('is false for equal prices, including differently formatted ones', () => {
    expect(isStrictlyLowerNumeric('35', '35.00')).toBe(false);
  });

  it('is false for a higher candidate', () => {
    expect(isStrictlyLowerNumeric('40.00', '30.00')).toBe(false);
  });

  it('is false when either side is unparseable', () => {
    expect(isStrictlyLowerNumeric('free', '30.00')).toBe(false);
    expect(isStrictlyLowerNumeric('20.00', '')).toBe(false);
  });
});

describe('detectPriceDrop', () => {
  const base = { eventId: 'evt', scalarBefore: null };

  // Hugh, 2026-11-30 (Noga Erez): one submission's three tiers approved
  // highest first. One submission adding tiers is never a drop.
  it('is never a drop when one submission is approved high first, then low', () => {
    const vip = row('vip', 'VIP', '120.00');
    const reserved = row('res', 'Reserved', '80.00');
    const ga = row('ga', 'GA', '45.00');
    const submissionIds = ['vip', 'res', 'ga'];

    expect(
      detectPriceDrop({
        ...base,
        snapshot: [],
        after: [vip],
        touchedIds: ['vip'],
        submissionIds,
      }),
    ).toBeUndefined();
    expect(
      detectPriceDrop({
        ...base,
        snapshot: [],
        after: [vip, reserved],
        touchedIds: ['res'],
        submissionIds,
      }),
    ).toBeUndefined();
    expect(
      detectPriceDrop({
        ...base,
        snapshot: [],
        after: [vip, reserved, ga],
        touchedIds: ['ga'],
        submissionIds,
      }),
    ).toBeUndefined();
  });

  it('ignores the scalar once a tier of the same submission is live', () => {
    // Crawled $60, then this submission's VIP at $120 was approved, which
    // wrote $120 into the scalar. The crawled price is gone, so GA at $45 has
    // no baseline and does not fire: a known gap, pinned on purpose
    // (orchestrator ruling, 2026-11-30).
    expect(
      detectPriceDrop({
        eventId: 'evt',
        scalarBefore: '120.00',
        snapshot: [],
        after: [row('vip', 'VIP', '120.00'), row('ga', 'GA', '45.00')],
        touchedIds: ['ga'],
        submissionIds: ['vip', 'ga'],
      }),
    ).toBeUndefined();
  });

  it('measures one submission against what was shown before it landed', () => {
    // Lawn at 50 was on the list; a submission's VIP then GA land. GA at 45
    // undercuts the 50 fans saw, so it is a drop.
    const lawn = { ...row('lawn', 'Lawn', '50.00'), userId: 'user_2' };
    const vip = row('vip', 'VIP', '120.00');
    const ga = row('ga', 'GA', '45.00');

    expect(
      detectPriceDrop({
        ...base,
        snapshot: [],
        after: [lawn, vip, ga],
        touchedIds: ['ga'],
        submissionIds: ['vip', 'ga'],
      }),
    ).toEqual({ eventId: 'evt', oldPriceMin: '50.00', newPriceMin: '45.00' });
  });

  it('is a drop when a first community price undercuts the crawled price', () => {
    expect(
      detectPriceDrop({
        eventId: 'evt',
        scalarBefore: '60.00',
        snapshot: [],
        after: [row('ga', 'GA', '45.00')],
        touchedIds: ['ga'],
        submissionIds: ['ga'],
      }),
    ).toEqual({ eventId: 'evt', oldPriceMin: '60.00', newPriceMin: '45.00' });
  });

  it('is not a drop when the first community price matches or tops the crawled price', () => {
    for (const price of ['60', '75.00']) {
      expect(
        detectPriceDrop({
          eventId: 'evt',
          scalarBefore: '60.00',
          snapshot: [],
          after: [row('ga', 'GA', price)],
          touchedIds: ['ga'],
          submissionIds: ['ga'],
        }),
      ).toBeUndefined();
    }
  });

  it('is not a drop for the first price on an event with no price', () => {
    expect(
      detectPriceDrop({
        ...base,
        snapshot: [],
        after: [row('ga', 'GA', '45.00')],
        touchedIds: ['ga'],
        submissionIds: ['ga'],
      }),
    ).toBeUndefined();
  });

  it('is a drop when a later submission lowers the cheapest price', () => {
    const vip = row('vip', 'VIP', '120.00');
    const oldGa = row('ga1', 'GA', '45.00');
    const lawn = { ...row('lawn', 'Lawn', '35.00'), userId: 'user_2' };

    expect(
      detectPriceDrop({
        ...base,
        snapshot: [],
        after: [vip, oldGa, lawn],
        touchedIds: ['lawn'],
        submissionIds: ['lawn'],
      }),
    ).toEqual({ eventId: 'evt', oldPriceMin: '45.00', newPriceMin: '35.00' });
  });

  it('is a drop when a price check replaces a tier price with a lower one', () => {
    const parent = { ...row('parent', 'GA', '45.00'), contested: true };
    const counter = row('counter', 'GA', '30.00');

    expect(
      detectPriceDrop({
        ...base,
        snapshot: [parent],
        after: [counter],
        touchedIds: ['parent', 'counter'],
        submissionIds: ['counter'],
      }),
    ).toEqual({ eventId: 'evt', oldPriceMin: '45.00', newPriceMin: '30.00' });
  });

  it('is not a drop when a tier fell but the cheapest price did not', () => {
    const ga = row('ga', 'GA', '45.00');
    const oldVip = row('vip1', 'VIP', '120.00');
    const newVip = row('vip2', 'VIP', '100.00');

    expect(
      detectPriceDrop({
        ...base,
        snapshot: [],
        after: [ga, oldVip, newVip],
        touchedIds: ['vip2'],
        submissionIds: ['vip2'],
      }),
    ).toBeUndefined();
  });

  it('is not a drop for an equal cheapest price', () => {
    const ga = row('ga1', 'GA', '45.00');

    expect(
      detectPriceDrop({
        ...base,
        snapshot: [],
        after: [ga, row('lawn', 'Lawn', '45')],
        touchedIds: ['lawn'],
        submissionIds: ['lawn'],
      }),
    ).toBeUndefined();
  });

  it('measures only its own rows when another writer committed in between', () => {
    // Lawn landed between this writer's snapshot and its re-read; it is in
    // both "before" and "after", so it is not this write's change.
    const ga = row('ga', 'GA', '45.00');
    const lawn = { ...row('lawn', 'Lawn', '25.00'), userId: 'user_2' };
    const vip = row('vip', 'VIP', '120.00');

    expect(
      detectPriceDrop({
        ...base,
        snapshot: [],
        after: [ga, lawn, vip],
        touchedIds: ['vip'],
        submissionIds: ['vip'],
      }),
    ).toBeUndefined();
  });
});

describe('fanoutPriceDrop', () => {
  it('fans out watch.pricedrop with the old and new minimums', async () => {
    await fanoutPriceDrop(
      {
        eventId: 'evt',
        oldPriceMin: '48.00',
        newPriceMin: '32.00',
      },
      'submission:sub_1:2026-10-01T00:00:00.000Z',
    );
    expect(fanoutWatchNotification).toHaveBeenCalledTimes(1);
    expect(fanoutWatchNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        db: { name: 'db' },
        notifications: { name: 'notifications' },
        userEvents: { name: 'userEvents' },
      }),
      {
        eventId: 'evt',
        category: 'watch.pricedrop',
        transition: 'submission:sub_1:2026-10-01T00:00:00.000Z',
        pricedrop: { newPriceMin: '32.00', oldPriceMin: '48.00' },
      },
    );
  });
});
