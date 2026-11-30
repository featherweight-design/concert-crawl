import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createApp } from '../../app.js';

const mockSendAdminAlertEmail = vi.fn();
const mockSendTestEmail = vi.fn();
vi.mock('../../lib/email.js', () => ({
  sendAdminAlertEmail: (...args: unknown[]) => mockSendAdminAlertEmail(...args),
  sendTestEmail: (...args: unknown[]) => mockSendTestEmail(...args),
}));

const mockGetAuth = vi.fn();
vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_ctx: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => mockGetAuth(),
}));

// Spread the real module so a new drizzle-orm import elsewhere in the app
// doesn't break this suite; only the operators it inspects are mocked.
vi.mock('drizzle-orm', async (importOriginal) => ({
  ...(await importOriginal<typeof import('drizzle-orm')>()),
  eq: vi.fn(),
  desc: vi.fn(),
  and: vi.fn(),
  isNull: vi.fn(),
  lt: vi.fn(),
}));

vi.mock('@concert-crawl/db', () => ({
  db: {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue([]),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
    returning: vi.fn().mockResolvedValue([]),
    insert: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
  },
  notifications: {
    id: 'id',
    type: 'type',
    readAt: 'readAt',
    createdAt: 'createdAt',
  },
  auditLog: {},
  emailSendLog: {},
  venues: {},
  inviteCodes: {},
  crawlRuns: {},
  events: {},
}));

function adminAuth() {
  mockGetAuth.mockReturnValue({
    userId: 'admin_123',
    sessionClaims: { metadata: { role: 'admin' } },
  });
}

describe('POST /v1/admin/notifications/test-email', () => {
  beforeEach(() => {
    mockGetAuth.mockReset();
    mockSendAdminAlertEmail.mockReset();
    mockSendTestEmail.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns 401 for unauthenticated requests', async () => {
    mockGetAuth.mockReturnValue(null);
    const res = await createApp().request(
      '/v1/admin/notifications/test-email',
      { method: 'POST' },
    );
    expect(res.status).toBe(401);
    expect(mockSendAdminAlertEmail).not.toHaveBeenCalled();
  });

  it('returns 403 for non-admin users', async () => {
    mockGetAuth.mockReturnValue({
      userId: 'user_123',
      sessionClaims: { metadata: { role: 'user' } },
    });
    const res = await createApp().request(
      '/v1/admin/notifications/test-email',
      { method: 'POST' },
    );
    expect(res.status).toBe(403);
    expect(mockSendAdminAlertEmail).not.toHaveBeenCalled();
  });

  it('returns 200 with sent:true and the masked recipient when email helper succeeds', async () => {
    adminAuth();
    vi.stubEnv('ADMIN_EMAIL', 'hugh@example.com');
    mockSendAdminAlertEmail.mockResolvedValueOnce({
      sent: true,
      resendId: 'resend_abc123',
    });

    const res = await createApp().request(
      '/v1/admin/notifications/test-email',
      { method: 'POST' },
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data).toEqual({
      sent: true,
      resendId: 'resend_abc123',
      sentTo: 'h***@example.com',
    });
    expect(JSON.stringify(body)).not.toContain('hugh@example.com');
    expect(mockSendAdminAlertEmail).toHaveBeenCalledTimes(1);
    const [payload] = mockSendAdminAlertEmail.mock.calls[0];
    expect(payload.subject).toBe('Concert Crawl — test alert');
    expect(payload.html).toContain('admin user admin_123');
    expect(payload.text).toContain('admin user admin_123');
  });

  it('returns 200 with sent:false reason when helper signals missing config', async () => {
    adminAuth();
    mockSendAdminAlertEmail.mockResolvedValueOnce({
      sent: false,
      reason: 'missing_api_key',
    });

    const res = await createApp().request(
      '/v1/admin/notifications/test-email',
      { method: 'POST' },
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data).toEqual({ sent: false, reason: 'missing_api_key' });
  });

  it('returns 200 with send_failed when helper returns an Error in result.error', async () => {
    adminAuth();
    mockSendAdminAlertEmail.mockResolvedValueOnce({
      sent: false,
      reason: 'send_failed',
      error: new Error('network timeout'),
    });

    const res = await createApp().request(
      '/v1/admin/notifications/test-email',
      { method: 'POST' },
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.sent).toBe(false);
    expect(body.data.reason).toBe('send_failed');
    expect(body.data.error).toEqual({
      name: 'Error',
      message: 'network timeout',
    });
  });

  it('masks each address when ADMIN_EMAIL lists several', async () => {
    adminAuth();
    vi.stubEnv('ADMIN_EMAIL', 'hugh@gmail.com, Ops <ops@concertcrawl.app>');
    mockSendAdminAlertEmail.mockResolvedValueOnce({
      sent: true,
      resendId: 'resend_many',
    });

    const res = await createApp().request(
      '/v1/admin/notifications/test-email',
      { method: 'POST' },
    );

    const body = await res.json();
    expect(body.data.sentTo).toBe('h***@gmail.com, o***@concertcrawl.app');
  });

  it("returns only the name and message of Resend's own rejection", async () => {
    adminAuth();
    mockSendAdminAlertEmail.mockResolvedValueOnce({
      sent: false,
      reason: 'send_failed',
      error: {
        name: 'validation_error',
        message: 'Invalid from',
        statusCode: 422,
      },
    });

    const res = await createApp().request(
      '/v1/admin/notifications/test-email',
      { method: 'POST' },
    );

    const body = await res.json();
    expect(body.data.error).toEqual({
      name: 'validation_error',
      message: 'Invalid from',
    });
  });

  it('defaults to the generic admin alert when no emailKey is given', async () => {
    adminAuth();
    mockSendAdminAlertEmail.mockResolvedValueOnce({
      sent: true,
      resendId: 'resend_default',
    });

    const res = await createApp().request(
      '/v1/admin/notifications/test-email',
      { method: 'POST' },
    );

    expect(res.status).toBe(200);
    expect(mockSendAdminAlertEmail).toHaveBeenCalledTimes(1);
    expect(mockSendTestEmail).not.toHaveBeenCalled();
  });

  it('routes a template key through sendTestEmail', async () => {
    adminAuth();
    mockSendTestEmail.mockResolvedValueOnce({
      sent: true,
      resendId: 'resend_digest',
    });

    const res = await createApp().request(
      '/v1/admin/notifications/test-email',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ emailKey: 'spotify_digest' }),
      },
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toMatchObject({ sent: true, resendId: 'resend_digest' });
    expect(typeof body.data.sentTo).toBe('string');
    expect(mockSendTestEmail).toHaveBeenCalledWith('spotify_digest');
    expect(mockSendAdminAlertEmail).not.toHaveBeenCalled();
  });

  it('rejects an unknown emailKey with 400', async () => {
    adminAuth();

    const res = await createApp().request(
      '/v1/admin/notifications/test-email',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ emailKey: 'not_a_real_key' }),
      },
    );

    expect(res.status).toBe(400);
    expect(mockSendTestEmail).not.toHaveBeenCalled();
    expect(mockSendAdminAlertEmail).not.toHaveBeenCalled();
  });

  // Retired 2026-11-10 (go-free): the key stays in the db enum for old rows,
  // but there is no template left to send.
  it('rejects a retired template key with 400', async () => {
    adminAuth();

    const res = await createApp().request(
      '/v1/admin/notifications/test-email',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ emailKey: 'welcome_paid' }),
      },
    );

    expect(res.status).toBe(400);
    expect(mockSendTestEmail).not.toHaveBeenCalled();
  });
});

describe('GET /v1/admin/notifications/test-email/options', () => {
  beforeEach(() => {
    mockGetAuth.mockReset();
  });

  it('returns 401 for unauthenticated requests', async () => {
    mockGetAuth.mockReturnValue(null);
    const res = await createApp().request(
      '/v1/admin/notifications/test-email/options',
    );
    expect(res.status).toBe(401);
  });

  it('returns the grouped picker options for admins', async () => {
    adminAuth();
    const res = await createApp().request(
      '/v1/admin/notifications/test-email/options',
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data.length).toBeGreaterThan(0);
    const groups = new Set(
      body.data.map((opt: { group: string }) => opt.group),
    );
    expect(groups).toContain('Customer');
    expect(groups).toContain('Operational');
    for (const opt of body.data) {
      expect(typeof opt.key).toBe('string');
      expect(typeof opt.label).toBe('string');
    }
  });
});

describe('GET /v1/admin/notifications/test-email/:emailKey/preview', () => {
  beforeEach(() => {
    mockGetAuth.mockReset();
    mockSendAdminAlertEmail.mockReset();
    mockSendTestEmail.mockReset();
  });

  const preview = (key: string) =>
    createApp().request(`/v1/admin/notifications/test-email/${key}/preview`);

  it('returns 401 for unauthenticated requests', async () => {
    mockGetAuth.mockReturnValue(null);
    expect((await preview('crawl_failure')).status).toBe(401);
  });

  it('returns 403 for non-admin users', async () => {
    mockGetAuth.mockReturnValue({
      userId: 'user_1',
      sessionClaims: { metadata: { role: 'user' } },
    });
    expect((await preview('crawl_failure')).status).toBe(403);
  });

  it('builds the sample email without sending anything', async () => {
    adminAuth();
    const res = await preview('crawl_failure');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual({
      emailKey: 'crawl_failure',
      subject: '[TEST] Crawl failing: Ogden Theatre',
      html: expect.stringContaining('failed 3 consecutive crawls'),
      text: expect.stringContaining('failed 3 consecutive crawls'),
    });
    expect(mockSendTestEmail).not.toHaveBeenCalled();
    expect(mockSendAdminAlertEmail).not.toHaveBeenCalled();
  });

  it('previews every listed email', async () => {
    adminAuth();
    const options = await (
      await createApp().request('/v1/admin/notifications/test-email/options')
    ).json();
    for (const { key } of options.data as { key: string }[]) {
      const res = await preview(key);
      expect(res.status, key).toBe(200);
      const body = await res.json();
      expect(body.data.subject.length, key).toBeGreaterThan(0);
      expect(body.data.text.length, key).toBeGreaterThan(0);
    }
  });

  it('previews the generic admin alert exactly as the send builds it', async () => {
    adminAuth();
    // Freeze the clock so both builds carry the same "Triggered at".
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-14T12:00:00Z'));
    try {
      const body = await (await preview('admin_alert')).json();
      mockSendAdminAlertEmail.mockResolvedValueOnce({
        sent: true,
        resendId: null,
      });
      await createApp().request('/v1/admin/notifications/test-email', {
        method: 'POST',
      });
      const [sent] = mockSendAdminAlertEmail.mock.calls[0];
      expect(body.data).toEqual({
        emailKey: 'admin_alert',
        subject: sent.subject,
        html: sent.html,
        text: sent.text,
      });
      expect(body.data.text).toContain('admin user admin_123');
    } finally {
      vi.useRealTimers();
    }
  });

  it('previews the invite as the branded template, html and text', async () => {
    adminAuth();
    const body = await (await preview('invite_code')).json();
    expect(body.data.html).toContain('BETA-7KQ2-M9XD');
    expect(body.data.text).toContain('BETA-7KQ2-M9XD');
  });

  it.each(['not_a_real_key', 'welcome_paid'])(
    'rejects %s with 400',
    async (key) => {
      adminAuth();
      expect((await preview(key)).status).toBe(400);
    },
  );
});
