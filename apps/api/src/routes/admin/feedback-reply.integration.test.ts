import { beforeEach, describe, expect, it, vi } from 'vitest';

interface TestAuth {
  userId: string;
  sessionClaims: { metadata?: { role?: string } };
}

interface FakeUser {
  id: string;
  firstName: string | null;
  primaryEmailAddressId: string | null;
  emailAddresses: { id: string; emailAddress: string }[];
}

const { authState, clerk, resend } = vi.hoisted(() => {
  const auth: { current: TestAuth | null } = { current: null };
  const users: { list: FakeUser[]; down: boolean } = { list: [], down: false };
  const mail: { sent: Record<string, unknown>[]; refuses: boolean } = {
    sent: [],
    refuses: false,
  };
  return { authState: auth, clerk: users, resend: mail };
});

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_ctx: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => authState.current,
}));

vi.mock('@clerk/backend', () => ({
  createClerkClient: () => ({
    users: {
      getUser: async (id: string) => {
        if (clerk.down) throw new Error('clerk is down');
        const user = clerk.list.find((each) => each.id === id);
        if (!user) throw Object.assign(new Error('not found'), { status: 404 });
        return user;
      },
    },
  }),
}));

vi.mock('resend', () => ({
  Resend: class {
    emails = {
      send: async (message: Record<string, unknown>) => {
        if (resend.refuses) {
          return {
            data: null,
            error: { name: 'rate_limit_exceeded', statusCode: 429 },
          };
        }
        resend.sent.push(message);
        return { data: { id: 're_1' }, error: null };
      },
    };
  },
}));

const emails = vi.hoisted(() => ({ on: false }));
vi.mock('@concert-crawl/types', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@concert-crawl/types')>()),
  get FEEDBACK_REPLY_EMAILS() {
    return emails.on;
  },
}));

import { auditLog, feedback, notifications } from '@concert-crawl/db';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { createApp } from '../../app.js';
import { clearTables, seedUserProfile } from '../../test/helpers/seed.js';
import { deleteUserData } from '../../lib/user-data.js';
import { testDb } from '../../test/helpers/db.js';

const app = createApp();
const ADMIN_ID = 'user_admin_reply';
const FAN_ID = 'user_fan_reply';

const replySchema = z
  .object({
    body: z.string(),
    sentAt: z.string(),
    sentBy: z.string().nullable(),
    emailed: z.boolean(),
  })
  .nullable();
const answerSchema = z.object({
  success: z.boolean(),
  reason: z.string().optional(),
  data: z
    .object({
      status: z.string(),
      resolvedBy: z.string().nullable(),
      reply: replySchema,
    })
    .optional(),
});

const fakeUser = (
  id: string,
  firstName: string | null,
  email: string | null,
): FakeUser => ({
  id,
  firstName,
  primaryEmailAddressId: email === null ? null : 'em_1',
  emailAddresses: email === null ? [] : [{ id: 'em_1', emailAddress: email }],
});

const seedItem = async (
  extra: Partial<typeof feedback.$inferInsert> = {},
): Promise<string> => {
  const [row] = await testDb
    .insert(feedback)
    .values({
      userId: FAN_ID,
      pageUrl: 'https://concertcrawl.app/events',
      category: 'bug',
      message: 'Map button does nothing on iPhone',
      status: 'read',
      ...extra,
    })
    .returning({ id: feedback.id });
  if (!row) throw new Error('seed failed');
  return row.id;
};

const send = async (id: string, body: unknown) => {
  const res = await app.request(`/v1/admin/feedback/${id}/reply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: answerSchema.parse(await res.json()) };
};

const readRow = async (id: string) => {
  const [row] = await testDb.select().from(feedback).where(eq(feedback.id, id));
  return row;
};
const readNotices = () => testDb.select().from(notifications);

const REPLY = { body: '  Fixed in tonight’s update.  ', markDone: true };

describe('POST /v1/admin/feedback/:id/reply', () => {
  beforeEach(async () => {
    await clearTables();
    authState.current = {
      userId: ADMIN_ID,
      sessionClaims: { metadata: { role: 'admin' } },
    };
    clerk.down = false;
    clerk.list = [
      fakeUser(ADMIN_ID, 'Hugh', 'admin@example.com'),
      fakeUser(FAN_ID, 'Mira', 'mira@example.com'),
    ];
    resend.sent = [];
    resend.refuses = false;
    // The switch is off in the app; most of these check the send behind it.
    emails.on = true;
    vi.stubEnv('RESEND_API_KEY', 'test');
    vi.stubEnv('CLERK_SECRET_KEY', 'test');
    vi.stubEnv('SENTRY_ENVIRONMENT', 'production');
    await seedUserProfile(ADMIN_ID, { handle: 'huey' });
    await seedUserProfile(FAN_ID, { handle: 'mira.k' });
  });

  it('stores the reply, marks it done, and delivers one notice and one email', async () => {
    const id = await seedItem();
    const res = await send(id, REPLY);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'resolved',
      resolvedBy: 'huey',
      reply: {
        body: 'Fixed in tonight’s update.',
        sentBy: 'huey',
        emailed: true,
      },
    });

    const notices = await readNotices();
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      userId: FAN_ID,
      type: 'user_notification',
      category: 'feedback.reply',
      title: 'Hugh replied to your feedback',
      body: 'Fixed in tonight’s update.',
      actionUrl: null,
    });
    expect(JSON.parse(notices[0]?.metadata ?? '')).toMatchObject({
      feedbackId: id,
      senderName: 'Hugh',
      message: 'Map button does nothing on iPhone',
    });

    expect(resend.sent).toHaveLength(1);
    expect(resend.sent[0]).toMatchObject({
      to: 'mira@example.com',
      subject: 'Hugh replied to your feedback',
    });
  });

  it('is in the app only while reply emails are off, even with no address', async () => {
    emails.on = false;
    clerk.list = [
      fakeUser(ADMIN_ID, 'Hugh', 'admin@example.com'),
      fakeUser(FAN_ID, 'Mira', null),
    ];
    const res = await send(await seedItem(), REPLY);
    expect(res.status).toBe(200);
    expect(res.body.data?.reply?.emailed).toBe(false);
    expect(await readNotices()).toHaveLength(1);
    expect(resend.sent).toHaveLength(0);
    const [entry] = await testDb
      .select({ meta: auditLog.metadata })
      .from(auditLog)
      .orderBy(desc(auditLog.createdAt))
      .limit(1);
    expect(entry?.meta).not.toHaveProperty('email');
  });

  it('audits the send without the words of the reply', async () => {
    const id = await seedItem();
    await send(id, REPLY);
    const [row] = await testDb
      .select()
      .from(auditLog)
      .orderBy(desc(auditLog.createdAt))
      .limit(1);
    expect(row).toMatchObject({
      action: 'feedback.reply',
      targetId: id,
      metadata: {
        email: 'sent',
        status: { from: 'read', to: 'resolved' },
      },
    });
    expect(JSON.stringify(row)).not.toContain('tonight');
  });

  it('leaves the item to read when Also mark this done is off', async () => {
    const id = await seedItem();
    const res = await send(id, { ...REPLY, markDone: false });
    expect(res.body.data?.status).toBe('read');
    expect(res.body.data?.resolvedBy).toBeNull();
  });

  it('refuses a second reply and sends nothing more', async () => {
    const id = await seedItem();
    await send(id, REPLY);
    const again = await send(id, { body: 'Another', markDone: true });
    expect(again.status).toBe(409);
    expect(again.body.reason).toBe('already_replied');
    expect(await readNotices()).toHaveLength(1);
    expect(resend.sent).toHaveLength(1);
    expect((await readRow(id))?.replyBody).toBe('Fixed in tonight’s update.');
  });

  it('delivers one of two replies sent at once', async () => {
    const id = await seedItem();
    const both = await Promise.all([send(id, REPLY), send(id, REPLY)]);
    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await readNotices()).toHaveLength(1);
    expect(resend.sent).toHaveLength(1);
  });

  it('keeps the reply through a reopen, so it still cannot be sent twice', async () => {
    const id = await seedItem();
    await send(id, REPLY);
    await app.request(`/v1/admin/feedback/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'unread' }),
    });
    expect((await readRow(id))?.repliedAt).not.toBeNull();
    expect((await send(id, REPLY)).status).toBe(409);
  });

  it('refuses a reporter who left, by a null id or a missing account', async () => {
    const anonymized = await seedItem({ userId: null });
    const deleted = await seedItem({ userId: 'user_gone' });
    for (const id of [anonymized, deleted]) {
      const res = await send(id, REPLY);
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('reporter_left');
      expect((await readRow(id))?.repliedAt).toBeNull();
    }
  });

  it('refuses an account with no email', async () => {
    clerk.list = [
      fakeUser(ADMIN_ID, 'Hugh', 'admin@example.com'),
      fakeUser(FAN_ID, 'Mira', null),
    ];
    const id = await seedItem();
    const res = await send(id, REPLY);
    expect(res.status).toBe(409);
    expect(res.body.reason).toBe('no_email');
    expect(await readNotices()).toHaveLength(0);
  });

  it('sends nothing and stores nothing when the account cannot be read', async () => {
    clerk.down = true;
    const id = await seedItem();
    const res = await send(id, REPLY);
    expect(res.status).toBe(502);
    expect((await readRow(id))?.repliedAt).toBeNull();
    expect(await readNotices()).toHaveLength(0);
  });

  it('still counts as sent when only the email fails, and says so', async () => {
    resend.refuses = true;
    const id = await seedItem();
    const res = await send(id, REPLY);
    expect(res.status).toBe(200);
    expect(res.body.data?.reply?.emailed).toBe(false);
    expect(await readNotices()).toHaveLength(1);
  });

  it('says the email did not go out when the send is held back', async () => {
    // Staging holds every transactional email back.
    vi.stubEnv('SENTRY_ENVIRONMENT', 'staging');
    const res = await send(await seedItem(), REPLY);
    expect(res.status).toBe(200);
    expect(res.body.data?.reply?.emailed).toBe(false);
    expect(resend.sent).toHaveLength(0);
    expect(await readNotices()).toHaveLength(1);
  });

  it('clears the words of the reply when the fan deletes their account', async () => {
    const id = await seedItem();
    await send(id, REPLY);
    await deleteUserData(FAN_ID);
    expect(await readRow(id)).toMatchObject({
      userId: null,
      replyBody: null,
      message: 'Map button does nothing on iPhone',
    });
    expect(await readNotices()).toHaveLength(0);
  });

  it('refuses a blank, oversized or NUL reply', async () => {
    const id = await seedItem();
    for (const body of ['   ', 'x'.repeat(2001), 'a\u0000b']) {
      const res = await app.request(`/v1/admin/feedback/${id}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body, markDone: true }),
      });
      expect([400, 422]).toContain(res.status);
    }
    expect((await readRow(id))?.repliedAt).toBeNull();
  });

  it('answers 404 for no such item and 403 for a fan', async () => {
    const missing = '99999999-9999-4999-8999-999999999999';
    expect((await send(missing, REPLY)).status).toBe(404);
    authState.current = {
      userId: FAN_ID,
      sessionClaims: { metadata: { role: 'user' } },
    };
    expect((await send(await seedItem(), REPLY)).status).toBe(403);
  });
});
