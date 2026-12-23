// Integration tests for GET /v1/email/unsubscribe — the signed one-click
// opt-out for the digest family (#763 spec §8.2) and the product family
// (#967). No auth (email links have to work logged-out).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_c: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => null,
}));

import { eq } from 'drizzle-orm';
import {
  db,
  userNotificationPreferences,
  userSpotifyConnections,
} from '@concert-crawl/db';
import { createApp } from '../app.js';
import { testDb } from '../test/helpers/db.js';
import { setFeatureFlag } from '../test/helpers/feature-flags.js';
import { clearTables } from '../test/helpers/seed.js';
import { buildUnsubscribeToken } from '../lib/email-unsubscribe.js';
import { UNSUBSCRIBE_COPY } from '../emails/unsubscribe-page.js';

const app = createApp();

const seedConnection = async (userId: string): Promise<void> => {
  await testDb.insert(userSpotifyConnections).values({
    userId,
    spotifyUserId: `spotify_${userId}`,
    status: 'connected',
    digestEnabled: true,
  });
};

const getDigestEnabled = async (userId: string): Promise<boolean | null> => {
  const rows = await testDb
    .select({ digestEnabled: userSpotifyConnections.digestEnabled })
    .from(userSpotifyConnections)
    .where(eq(userSpotifyConnections.userId, userId));
  return rows[0]?.digestEnabled ?? null;
};

describe('GET /v1/email/unsubscribe — integration', () => {
  beforeEach(async () => {
    process.env['EMAIL_UNSUBSCRIBE_SECRET'] = 'integration-secret';
    await clearTables();
  });

  afterEach(() => {
    delete process.env['EMAIL_UNSUBSCRIBE_SECRET'];
  });

  it('flips digestEnabled off with a valid token and confirms in HTML', async () => {
    await seedConnection('user_unsub_1');
    const token = buildUnsubscribeToken('user_unsub_1', 'digest');
    const res = await app.request(
      `/v1/email/unsubscribe?uid=user_unsub_1&family=digest&token=${token}`,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain(UNSUBSCRIBE_COPY.off.digest.title);
    // The URL carries the signed token: no Referer may leave the page.
    expect(html).toContain('<meta name="referrer" content="no-referrer">');
    expect(await getDigestEnabled('user_unsub_1')).toBe(false);
  });

  it('offers the digest again only while its flag is on', async () => {
    const page = async (family: 'digest' | 'product'): Promise<string> => {
      const token = buildUnsubscribeToken('user_unsub_back', family);
      const res = await app.request(
        `/v1/email/unsubscribe?uid=user_unsub_back&family=${family}&token=${token}`,
      );
      return res.text();
    };

    const held = await page('digest');
    expect(held).toContain(UNSUBSCRIBE_COPY.off.digest.title);
    expect(held).not.toContain(UNSUBSCRIBE_COPY.off.digest.back);
    expect(await page('product')).toContain(UNSUBSCRIBE_COPY.off.product.back);

    await setFeatureFlag('weekly-digest', true);
    expect(await page('digest')).toContain(UNSUBSCRIBE_COPY.off.digest.back);
  });

  it('is idempotent — second click still succeeds', async () => {
    await seedConnection('user_unsub_2');
    const token = buildUnsubscribeToken('user_unsub_2', 'digest');
    const url = `/v1/email/unsubscribe?uid=user_unsub_2&family=digest&token=${token}`;
    expect((await app.request(url)).status).toBe(200);
    expect((await app.request(url)).status).toBe(200);
    expect(await getDigestEnabled('user_unsub_2')).toBe(false);
  });

  // The generalized digest reads user_notification_preferences, so writing
  // only the connection column would leave the link visibly broken for a
  // follower who never connected Spotify.
  it('turns weekly_digest_enabled off for a user with no connection', async () => {
    const token = buildUnsubscribeToken('user_native_unsub', 'digest');
    const res = await app.request(
      `/v1/email/unsubscribe?uid=user_native_unsub&family=digest&token=${token}`,
    );
    expect(res.status).toBe(200);
    const rows = await testDb
      .select()
      .from(userNotificationPreferences)
      .where(eq(userNotificationPreferences.userId, 'user_native_unsub'));
    expect(rows[0]?.weeklyDigestEnabled).toBe(false);
    // Untouched defaults must survive the upsert.
    expect(rows[0]?.artistAlertsEnabled).toBe(true);
  });

  it('succeeds without leaking whether a connection exists', async () => {
    const token = buildUnsubscribeToken('user_no_conn', 'digest');
    const res = await app.request(
      `/v1/email/unsubscribe?uid=user_no_conn&family=digest&token=${token}`,
    );
    expect(res.status).toBe(200);
  });

  it('rejects a bad token and leaves digestEnabled on', async () => {
    await seedConnection('user_unsub_3');
    const res = await app.request(
      '/v1/email/unsubscribe?uid=user_unsub_3&family=digest&token=deadbeef',
    );
    expect(res.status).toBe(400);
    expect(await getDigestEnabled('user_unsub_3')).toBe(true);
  });

  it('rejects a token issued for another user', async () => {
    await seedConnection('user_unsub_4');
    const token = buildUnsubscribeToken('user_someone_else', 'digest');
    const res = await app.request(
      `/v1/email/unsubscribe?uid=user_unsub_4&family=digest&token=${token}`,
    );
    expect(res.status).toBe(400);
    expect(await getDigestEnabled('user_unsub_4')).toBe(true);
  });

  it('rejects a stale token after secret rotation', async () => {
    await seedConnection('user_unsub_5');
    const stale = buildUnsubscribeToken('user_unsub_5', 'digest');
    process.env['EMAIL_UNSUBSCRIBE_SECRET'] = 'rotated-secret';
    const res = await app.request(
      `/v1/email/unsubscribe?uid=user_unsub_5&family=digest&token=${stale}`,
    );
    expect(res.status).toBe(400);
    expect(await getDigestEnabled('user_unsub_5')).toBe(true);
  });

  it('rejects an unknown family with a 400 HTML page', async () => {
    const token = buildUnsubscribeToken('user_unsub_6', 'digest');
    const res = await app.request(
      `/v1/email/unsubscribe?uid=user_unsub_6&family=billing&token=${token}`,
    );
    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toContain(UNSUBSCRIBE_COPY.badTitle);
  });

  it('rejects missing params with a 400 HTML page', async () => {
    const res = await app.request('/v1/email/unsubscribe?family=digest');
    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toContain(UNSUBSCRIBE_COPY.badTitle);
  });

  it('returns 503 when EMAIL_UNSUBSCRIBE_SECRET is not configured', async () => {
    await seedConnection('user_unsub_7');
    const token = buildUnsubscribeToken('user_unsub_7', 'digest');
    delete process.env['EMAIL_UNSUBSCRIBE_SECRET'];
    const res = await app.request(
      `/v1/email/unsubscribe?uid=user_unsub_7&family=digest&token=${token}`,
    );
    expect(res.status).toBe(503);
    expect(await getDigestEnabled('user_unsub_7')).toBe(true);
  });

  it('renders the HTML error shell when the DB update throws', async () => {
    await seedConnection('user_unsub_db');
    const token = buildUnsubscribeToken('user_unsub_db', 'digest');
    // The digest writes run in a transaction, so failing it is the DB down.
    const txSpy = vi.spyOn(db, 'transaction').mockImplementationOnce(() => {
      throw new Error('db down');
    });
    try {
      const res = await app.request(
        `/v1/email/unsubscribe?uid=user_unsub_db&family=digest&token=${token}`,
      );
      expect(res.status).toBe(500);
      expect(res.headers.get('content-type')).toContain('text/html');
      expect(await res.text()).toContain(UNSUBSCRIBE_COPY.downTitle);
      expect(await getDigestEnabled('user_unsub_db')).toBe(true);
    } finally {
      txSpy.mockRestore();
    }
  });

  it('rolls back the legacy column when the preferences write fails', async () => {
    await seedConnection('user_unsub_atomic');
    const token = buildUnsubscribeToken('user_unsub_atomic', 'digest');
    const realTransaction = db.transaction.bind(db);
    const txSpy = vi
      .spyOn(db, 'transaction')
      .mockImplementationOnce((run, config) =>
        realTransaction(async (tx) => {
          vi.spyOn(tx, 'insert').mockImplementationOnce(() => {
            throw new Error('insert failed');
          });
          return run(tx);
        }, config),
      );
    try {
      const res = await app.request(
        `/v1/email/unsubscribe?uid=user_unsub_atomic&family=digest&token=${token}`,
      );
      expect(res.status).toBe(500);
      // The update ran first inside the transaction and was rolled back.
      expect(await getDigestEnabled('user_unsub_atomic')).toBe(true);
    } finally {
      txSpy.mockRestore();
    }
  });

  it('returns 503 when EMAIL_UNSUBSCRIBE_SECRET is set but empty', async () => {
    await seedConnection('user_unsub_8');
    const token = buildUnsubscribeToken('user_unsub_8', 'digest');
    process.env['EMAIL_UNSUBSCRIBE_SECRET'] = '';
    const res = await app.request(
      `/v1/email/unsubscribe?uid=user_unsub_8&family=digest&token=${token}`,
    );
    expect(res.status).toBe(503);
    expect(await getDigestEnabled('user_unsub_8')).toBe(true);
  });

  it('turns product_emails_enabled off and promises no billing email', async () => {
    // Opted in first: the digest defaults off (migration 0124), so a fresh
    // row would pass the assertion below without proving anything.
    await testDb
      .insert(userNotificationPreferences)
      .values({ userId: 'user_product_1', weeklyDigestEnabled: true });
    const token = buildUnsubscribeToken('user_product_1', 'product');
    const res = await app.request(
      `/v1/email/unsubscribe?uid=user_product_1&family=product&token=${token}`,
    );
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain(UNSUBSCRIBE_COPY.off.product.title);
    // Concert Crawl is free: no billing email exists to promise.
    expect(body).not.toMatch(/billing|receipt/i);
    const rows = await testDb
      .select()
      .from(userNotificationPreferences)
      .where(eq(userNotificationPreferences.userId, 'user_product_1'));
    expect(rows[0]?.productEmailsEnabled).toBe(false);
    // The product opt-out must not silently take the digest with it.
    expect(rows[0]?.weeklyDigestEnabled).toBe(true);
  });

  // The token is bound to the family, so a digest footer link cannot be
  // replayed to switch product emails off, or the reverse.
  it('rejects a digest token replayed against the product family', async () => {
    const token = buildUnsubscribeToken('user_product_2', 'digest');
    const res = await app.request(
      `/v1/email/unsubscribe?uid=user_product_2&family=product&token=${token}`,
    );
    expect(res.status).toBe(400);
    const rows = await testDb
      .select()
      .from(userNotificationPreferences)
      .where(eq(userNotificationPreferences.userId, 'user_product_2'));
    expect(rows).toHaveLength(0);
  });
});

// RFC 8058 one-click: the mail client POSTs `List-Unsubscribe=One-Click` to
// the URL from the digest's List-Unsubscribe header and reads only the status.
describe('POST /v1/email/unsubscribe (one-click) — integration', () => {
  const ONE_CLICK = 'List-Unsubscribe=One-Click';

  const postOneClick = (query: string, body: string | null = ONE_CLICK) =>
    app.request(`/v1/email/unsubscribe?${query}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      ...(body === null ? {} : { body }),
    });

  beforeEach(async () => {
    process.env['EMAIL_UNSUBSCRIBE_SECRET'] = 'integration-secret';
    await clearTables();
  });

  afterEach(() => {
    delete process.env['EMAIL_UNSUBSCRIBE_SECRET'];
  });

  it('turns the digest off with a valid token and returns 200', async () => {
    await seedConnection('user_oneclick_1');
    const token = buildUnsubscribeToken('user_oneclick_1', 'digest');
    const res = await postOneClick(
      `uid=user_oneclick_1&family=digest&token=${token}`,
    );
    expect(res.status).toBe(200);
    expect(await getDigestEnabled('user_oneclick_1')).toBe(false);
    const rows = await testDb
      .select()
      .from(userNotificationPreferences)
      .where(eq(userNotificationPreferences.userId, 'user_oneclick_1'));
    expect(rows[0]?.weeklyDigestEnabled).toBe(false);
  });

  it('rejects a bad token with 400 and leaves the digest on', async () => {
    await seedConnection('user_oneclick_2');
    const res = await postOneClick(
      'uid=user_oneclick_2&family=digest&token=deadbeef',
    );
    expect(res.status).toBe(400);
    expect(await getDigestEnabled('user_oneclick_2')).toBe(true);
  });

  it('rejects a POST without the one-click body', async () => {
    await seedConnection('user_oneclick_3');
    const token = buildUnsubscribeToken('user_oneclick_3', 'digest');
    const query = `uid=user_oneclick_3&family=digest&token=${token}`;
    expect((await postOneClick(query, null)).status).toBe(400);
    expect(
      (await postOneClick(query, 'List-Unsubscribe=Something-Else')).status,
    ).toBe(400);
    expect(await getDigestEnabled('user_oneclick_3')).toBe(true);
  });

  it('rejects missing params with 400', async () => {
    const res = await postOneClick('family=digest');
    expect(res.status).toBe(400);
  });

  it('turns product emails off for the product family', async () => {
    const token = buildUnsubscribeToken('user_oneclick_p', 'product');
    const res = await postOneClick(
      `uid=user_oneclick_p&family=product&token=${token}`,
    );
    expect(res.status).toBe(200);
    const rows = await testDb
      .select()
      .from(userNotificationPreferences)
      .where(eq(userNotificationPreferences.userId, 'user_oneclick_p'));
    expect(rows[0]?.productEmailsEnabled).toBe(false);
  });

  it("rejects one user's token replayed against another uid", async () => {
    await seedConnection('user_oneclick_b');
    const token = buildUnsubscribeToken('user_oneclick_a', 'digest');
    const res = await postOneClick(
      `uid=user_oneclick_b&family=digest&token=${token}`,
    );
    expect(res.status).toBe(400);
    expect(await getDigestEnabled('user_oneclick_b')).toBe(true);
  });

  it('returns 500 with an empty body when the DB write fails', async () => {
    await seedConnection('user_oneclick_db');
    const token = buildUnsubscribeToken('user_oneclick_db', 'digest');
    const txSpy = vi.spyOn(db, 'transaction').mockImplementationOnce(() => {
      throw new Error('db down');
    });
    try {
      const res = await postOneClick(
        `uid=user_oneclick_db&family=digest&token=${token}`,
      );
      expect(res.status).toBe(500);
      expect(await res.text()).toBe('');
    } finally {
      txSpy.mockRestore();
    }
  });

  it('returns 503 when EMAIL_UNSUBSCRIBE_SECRET is not configured', async () => {
    await seedConnection('user_oneclick_4');
    const token = buildUnsubscribeToken('user_oneclick_4', 'digest');
    delete process.env['EMAIL_UNSUBSCRIBE_SECRET'];
    const res = await postOneClick(
      `uid=user_oneclick_4&family=digest&token=${token}`,
    );
    expect(res.status).toBe(503);
    expect(await getDigestEnabled('user_oneclick_4')).toBe(true);
  });
});
