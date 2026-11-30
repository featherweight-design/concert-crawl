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
  userEvents: { name: 'userEvents' },
  venues: { name: 'venues' },
}));

import type { Tier } from '@concert-crawl/types';
import type { CurrentPriceRow } from './price-aggregation/build-price-by-tier.js';
import {
  detectTierPriceDrop,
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

describe('detectTierPriceDrop', () => {
  // Hugh, 2026-11-30 (Noga Erez): one submission's three tiers approved
  // highest first. Each approval adds a tier, so none is a drop, even the
  // last, which is the cheapest price on the event.
  it('is never a drop when approving tiers high first, then low', () => {
    const vip = row('vip', 'VIP', '120.00');
    const reserved = row('res', 'Reserved', '80.00');
    const ga = row('ga', 'GA', '45.00');

    expect(
      detectTierPriceDrop({
        eventId: 'evt',
        tier: 'Reserved',
        snapshot: [vip],
        after: [vip, reserved],
        touchedIds: ['res'],
      }),
    ).toBeUndefined();
    expect(
      detectTierPriceDrop({
        eventId: 'evt',
        tier: 'GA',
        snapshot: [vip, reserved],
        after: [vip, reserved, ga],
        touchedIds: ['ga'],
      }),
    ).toBeUndefined();
  });

  it('is a drop when a tier that had a price gets a lower one and leads', () => {
    const vip = row('vip', 'VIP', '120.00');
    const oldGa = row('ga1', 'GA', '45.00');
    const newGa = row('ga2', 'GA', '35.00');

    expect(
      detectTierPriceDrop({
        eventId: 'evt',
        tier: 'GA',
        snapshot: [vip, oldGa],
        after: [vip, oldGa, newGa],
        touchedIds: ['ga2'],
      }),
    ).toEqual({ eventId: 'evt', oldPriceMin: '45.00', newPriceMin: '35.00' });
  });

  it('is a drop when a price check replaces a tier price with a lower one', () => {
    const parent = { ...row('parent', 'GA', '45.00'), contested: true };
    const counter = row('counter', 'GA', '30.00');

    expect(
      detectTierPriceDrop({
        eventId: 'evt',
        tier: 'GA',
        snapshot: [parent],
        after: [counter],
        touchedIds: ['parent', 'counter'],
      }),
    ).toEqual({ eventId: 'evt', oldPriceMin: '45.00', newPriceMin: '30.00' });
  });

  it('is not a drop when the tier fell but the cheapest price did not', () => {
    const ga = row('ga', 'GA', '45.00');
    const oldVip = row('vip1', 'VIP', '120.00');
    const newVip = row('vip2', 'VIP', '100.00');

    expect(
      detectTierPriceDrop({
        eventId: 'evt',
        tier: 'VIP',
        snapshot: [ga, oldVip],
        after: [ga, oldVip, newVip],
        touchedIds: ['vip2'],
      }),
    ).toBeUndefined();
  });

  it('is not a drop for an equal or higher price in the same tier', () => {
    const ga = row('ga1', 'GA', '45.00');

    for (const price of ['45', '50.00']) {
      expect(
        detectTierPriceDrop({
          eventId: 'evt',
          tier: 'GA',
          snapshot: [ga],
          after: [ga, row('ga2', 'GA', price)],
          touchedIds: ['ga2'],
        }),
      ).toBeUndefined();
    }
  });

  it('measures only its own rows when another writer committed in between', () => {
    // Another tier landed between this writer's snapshot and its re-read;
    // it is in both "before" and "after", so it is not this write's change.
    const ga = row('ga', 'GA', '45.00');
    const lawn = row('lawn', 'Lawn', '25.00');
    const vip = row('vip', 'VIP', '120.00');

    expect(
      detectTierPriceDrop({
        eventId: 'evt',
        tier: 'VIP',
        snapshot: [ga],
        after: [ga, lawn, vip],
        touchedIds: ['vip'],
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
