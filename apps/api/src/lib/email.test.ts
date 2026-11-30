import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock the resend SDK before importing the module under test
const mockSend = vi.fn();
vi.mock('resend', () => ({
  Resend: vi.fn().mockImplementation(
    class {
      emails = { send: mockSend };
    },
  ),
}));

const mockGetUser = vi.fn();
vi.mock('@clerk/backend', () => ({
  createClerkClient: vi.fn(() => ({ users: { getUser: mockGetUser } })),
}));

const mockGetTemplateRenderer = vi.fn();
vi.mock('../emails/registry.js', () => ({
  getTemplateRenderer: mockGetTemplateRenderer,
}));

// The send limits (email-limits.ts, tested on their own): open by default,
// steered per test.
const mockRelease = vi.fn().mockResolvedValue(undefined);
const mockLimitsRelease = vi.fn().mockResolvedValue(undefined);
const mockClaimDailySend = vi.fn();
const mockCheckRecipientLimits = vi.fn();
const mockCountAlertSend = vi.fn().mockResolvedValue(undefined);
vi.mock('./email-limits.js', () => ({
  claimDailySend: () => mockClaimDailySend(),
  checkRecipientLimits: (...args: unknown[]) =>
    mockCheckRecipientLimits(...args),
  countAlertSend: () => mockCountAlertSend(),
}));
// The invite's live venue count (live-venue-count.ts): steered per test.
const mockCountLiveVenues = vi.fn();
vi.mock('./live-venue-count.js', () => ({
  countLiveVenues: () => mockCountLiveVenues(),
}));
beforeEach(() => {
  mockCountLiveVenues.mockResolvedValue(21);
  mockClaimDailySend.mockResolvedValue({
    allowed: true,
    release: mockRelease,
  });
  mockCheckRecipientLimits.mockResolvedValue({
    allowed: true,
    release: mockLimitsRelease,
  });
});

// Chainable Drizzle mocks — each terminal step is a named mock so tests can
// steer results per scenario. Tables/types come from the real module.
const mockSelectLimit = vi.fn();
const mockInsertValues = vi.fn();
const mockInsertReturning = vi.fn();
const mockUpdateSet = vi.fn();
const mockUpdateWhere = vi.fn();
const mockInsertOnConflictDoUpdate = vi.fn();
vi.mock('@concert-crawl/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@concert-crawl/db')>();
  return {
    ...actual,
    db: {
      select: () => ({
        from: () => ({ where: () => ({ limit: mockSelectLimit }) }),
      }),
      insert: () => ({ values: mockInsertValues }),
      update: () => ({ set: mockUpdateSet }),
    },
  };
});

// Imported once, at module scope, rather than per test.
//
// It has to be a dynamic import: the `vi.mock` factories above close over the
// `mock*` consts, and `vi.mock` is hoisted above them — a static import would
// evaluate email.ts before those consts initialise and throw a TDZ
// ReferenceError. Awaiting it here instead runs it after they are assigned.
//
// Once is enough: every env read and `new Resend()` in email.ts happens inside
// the exported functions, so the module holds no load-time state worth
// resetting. Importing it per test behind a `vi.resetModules()` re-resolved the
// whole graph (Sentry, Clerk, resend, the built db package) 19 times — ~2.6s on
// the first test alone, which crossed the 5s limit under full-suite load and
// timed the file out.
const { INVITE_COPY } = await import('../emails/templates/invite-code.js');
const {
  resendFailureReason,
  sendAdminAlertEmail,
  sendInviteCodeEmail,
  sendTransactionalEmail,
} = await import('./email.js');

describe('sendInviteCodeEmail', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv, RESEND_API_KEY: 're_test_key' };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('sends within the limits and says so', async () => {
    mockSend.mockResolvedValueOnce({ data: { id: 'e1' }, error: null });
    await expect(
      sendInviteCodeEmail('fan@example.com', 'CODE', null, '203.0.113.9'),
    ).resolves.toBe('sent');
    expect(mockCheckRecipientLimits).toHaveBeenCalledWith(
      'fan@example.com',
      '203.0.113.9',
    );
    expect(mockRelease).not.toHaveBeenCalled();
  });

  it('sends the branded template, html and text, with the expiry and no Reply-To by default', async () => {
    mockSend.mockResolvedValueOnce({ data: { id: 'e1' }, error: null });
    await sendInviteCodeEmail(
      'fan@example.com',
      'BETA-7KQ2-M9XD',
      new Date('2026-12-01T19:00:00Z'),
      '203.0.113.9',
    );
    const call = mockSend.mock.calls[0]![0];
    expect(call.from).toBe('Concert Crawl <noreply@concertcrawl.app>');
    expect(call.to).toBe('fan@example.com');
    expect(call.subject).toBe(INVITE_COPY.subject);
    expect(call.html).toContain('BETA-7KQ2-M9XD');
    expect(call.html).toContain(INVITE_COPY.stubExpires('Dec 1'));
    expect(call.text).toContain('/auth/code?code=BETA-7KQ2-M9XD');
    expect(call).not.toHaveProperty('replyTo');
  });

  it('prints the live venue count read at send time', async () => {
    mockCountLiveVenues.mockResolvedValueOnce(24);
    mockSend.mockResolvedValueOnce({ data: { id: 'e1' }, error: null });
    await sendInviteCodeEmail('fan@example.com', 'CODE', null, '203.0.113.9');
    expect(mockSend.mock.calls[0]![0].text).toContain(INVITE_COPY.body(24));
  });

  it('sets Reply-To on the invite when EMAIL_REPLY_TO is set', async () => {
    process.env.EMAIL_REPLY_TO = 'hello@concertcrawl.app';
    mockSend.mockResolvedValueOnce({ data: { id: 'e1' }, error: null });
    await sendInviteCodeEmail('fan@example.com', 'CODE', null, '203.0.113.9');
    expect(mockSend.mock.calls[0]![0].replyTo).toBe('hello@concertcrawl.app');
  });

  it('refuses past a recipient or network limit, without spending the day', async () => {
    mockCheckRecipientLimits.mockResolvedValueOnce({
      allowed: false,
      reason: 'recipient',
    });
    await expect(
      sendInviteCodeEmail('fan@example.com', 'CODE', null, '203.0.113.9'),
    ).resolves.toBe('refused');
    expect(mockClaimDailySend).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("refuses at the daily cap, handing the recipient's budget back", async () => {
    mockClaimDailySend.mockResolvedValueOnce({ allowed: false });
    await expect(
      sendInviteCodeEmail('fan@example.com', 'CODE', null, '203.0.113.9'),
    ).resolves.toBe('refused');
    expect(mockSend).not.toHaveBeenCalled();
    expect(mockLimitsRelease).toHaveBeenCalledOnce();
  });

  it('says failed, and hands every claim back, when Resend rejects it', async () => {
    mockSend.mockResolvedValueOnce({
      data: null,
      error: { name: 'validation_error', message: 'nope' },
    });
    await expect(
      sendInviteCodeEmail('fan@example.com', 'CODE', null, '203.0.113.9'),
    ).resolves.toBe('failed');
    expect(mockRelease).toHaveBeenCalledOnce();
    expect(mockLimitsRelease).toHaveBeenCalledOnce();
  });

  it('says failed, and hands every claim back, when the send throws', async () => {
    mockSend.mockRejectedValueOnce(new Error('network'));
    await expect(
      sendInviteCodeEmail('fan@example.com', 'CODE', null, '203.0.113.9'),
    ).resolves.toBe('failed');
    expect(mockRelease).toHaveBeenCalledOnce();
    expect(mockLimitsRelease).toHaveBeenCalledOnce();
  });
});

describe('sendAdminAlertEmail', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      ...originalEnv,
      RESEND_API_KEY: 're_test_key',
      ADMIN_EMAIL: 'admin@example.com',
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('sends an email with the provided subject + html and returns sent: true + resend id', async () => {
    mockSend.mockResolvedValueOnce({ data: { id: 'email-123' }, error: null });

    const result = await sendAdminAlertEmail({
      subject: 'Test alert',
      html: '<p>Hello</p>',
    });

    expect(result).toEqual({ sent: true, resendId: 'email-123' });
    expect(mockSend).toHaveBeenCalledOnce();
    const call = mockSend.mock.calls[0]![0];
    expect(call.to).toBe('admin@example.com');
    expect(call.subject).toBe('Test alert');
    expect(call.html).toBe('<p>Hello</p>');
    expect(call.from).toContain('alerts@concertcrawl.app');
    // Counted toward the day, never refused by it.
    expect(mockCountAlertSend).toHaveBeenCalledOnce();
    expect(mockClaimDailySend).not.toHaveBeenCalled();
  });

  it('passes through optional text body when provided', async () => {
    mockSend.mockResolvedValueOnce({ data: { id: 'email-456' }, error: null });

    await sendAdminAlertEmail({
      subject: 'Test',
      html: '<p>html</p>',
      text: 'plain text',
    });

    const call = mockSend.mock.calls[0]![0];
    expect(call.text).toBe('plain text');
  });

  it('returns missing_api_key without calling resend when RESEND_API_KEY is unset', async () => {
    delete process.env.RESEND_API_KEY;

    const result = await sendAdminAlertEmail({ subject: 's', html: 'h' });

    expect(result).toEqual({ sent: false, reason: 'missing_api_key' });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('returns missing_admin_email without calling resend when ADMIN_EMAIL is unset', async () => {
    delete process.env.ADMIN_EMAIL;

    const result = await sendAdminAlertEmail({ subject: 's', html: 'h' });

    expect(result).toEqual({ sent: false, reason: 'missing_admin_email' });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('returns send_failed when Resend returns a structured error', async () => {
    mockSend.mockResolvedValueOnce({
      data: null,
      error: { message: 'Invalid sender', name: 'validation_error' },
    });

    const result = await sendAdminAlertEmail({ subject: 's', html: 'h' });

    expect(result.sent).toBe(false);
    if (!result.sent) {
      expect(result.reason).toBe('send_failed');
      expect(result.error).toEqual({
        message: 'Invalid sender',
        name: 'validation_error',
      });
    }
  });

  it('returns send_failed when Resend throws', async () => {
    mockSend.mockRejectedValueOnce(new Error('network timeout'));

    const result = await sendAdminAlertEmail({ subject: 's', html: 'h' });

    expect(result.sent).toBe(false);
    if (!result.sent) {
      expect(result.reason).toBe('send_failed');
      expect((result.error as Error).message).toBe('network timeout');
    }
  });
});

describe('sendTransactionalEmail', () => {
  const originalEnv = process.env;

  const sendParams = {
    templateKey: 'spotify_digest' as const,
    userId: 'user_1',
    dedupeKey: 'digest:2026-W45',
    vars: { shows: [], tastePicks: [], unsubscribeUrl: null },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      ...originalEnv,
      RESEND_API_KEY: 're_test_key',
      CLERK_SECRET_KEY: 'sk_test_key',
    };
    delete process.env.SENTRY_ENVIRONMENT;

    mockGetTemplateRenderer.mockReturnValue(() => ({
      subject: 'Test subject',
      preheader: 'Test preheader',
      html: '<p>hi</p>',
      text: 'hi',
    }));
    mockSelectLimit.mockResolvedValue([{ enabled: true }]);
    mockInsertValues.mockImplementation(() => ({
      onConflictDoNothing: () => ({
        returning: mockInsertReturning,
        then: (onFulfilled?: (value: unknown) => unknown) =>
          Promise.resolve(undefined).then(onFulfilled),
      }),
      onConflictDoUpdate: mockInsertOnConflictDoUpdate,
    }));
    mockInsertOnConflictDoUpdate.mockResolvedValue(undefined);
    mockInsertReturning.mockResolvedValue([{ id: 'log-row-1' }]);
    mockUpdateSet.mockImplementation(() => ({ where: mockUpdateWhere }));
    mockUpdateWhere.mockResolvedValue(undefined);
    mockGetUser.mockResolvedValue({
      primaryEmailAddressId: 'idn_primary',
      emailAddresses: [
        { id: 'idn_other', emailAddress: 'other@example.com' },
        { id: 'idn_primary', emailAddress: 'primary@example.com' },
      ],
    });
    mockSend.mockResolvedValue({ data: { id: 're_email_1' }, error: null });
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  // Gmail and Yahoo expect one-click unsubscribe on subscribed mail (RFC 8058).
  it('sends List-Unsubscribe and List-Unsubscribe-Post with an unsubscribe URL', async () => {
    const url =
      'https://api.example.com/v1/email/unsubscribe?uid=u&family=digest&token=t';
    await expect(
      sendTransactionalEmail({ ...sendParams, listUnsubscribeUrl: url }),
    ).resolves.toBe('sent');
    expect(mockSend.mock.calls[0]?.[0]?.headers).toEqual({
      'List-Unsubscribe': `<${url}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
  });

  it('sends no List-Unsubscribe headers without an unsubscribe URL', async () => {
    await expect(sendTransactionalEmail(sendParams)).resolves.toBe('sent');
    expect(mockSend.mock.calls[0]?.[0]).not.toHaveProperty('headers');
  });

  // Staging crons run the same schedule against their own database, so without
  // this gate a user present in both environments gets every email twice.
  it.each(['staging', 'STAGING', ' preview '])(
    'suppresses the send in a non-production environment (%s)',
    async (environment) => {
      process.env.SENTRY_ENVIRONMENT = environment;

      await expect(sendTransactionalEmail(sendParams)).resolves.toBe(
        'suppressed',
      );

      expect(mockSend).not.toHaveBeenCalled();
      // The dedupe key belongs to production's database — staging must not
      // record a claim against it.
      expect(mockInsertValues).not.toHaveBeenCalled();
    },
  );

  it.each(['production', '', '   '])(
    'still sends when the environment reads as production (%s)',
    async (environment) => {
      process.env.SENTRY_ENVIRONMENT = environment;

      await expect(sendTransactionalEmail(sendParams)).resolves.toBe('sent');
      expect(mockSend).toHaveBeenCalledOnce();
    },
  );

  it('skips an unregistered template without writing a send-log row', async () => {
    mockGetTemplateRenderer.mockReturnValue(null);

    await expect(sendTransactionalEmail(sendParams)).resolves.toBe(
      'not-registered',
    );

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('records a suppressed row and skips the send when the kill switch is off', async () => {
    mockSelectLimit.mockResolvedValue([{ enabled: false }]);

    await expect(sendTransactionalEmail(sendParams)).resolves.toBe(
      'suppressed',
    );

    expect(mockInsertValues).toHaveBeenCalledOnce();
    expect(mockInsertValues.mock.calls[0]![0]).toMatchObject({
      templateKey: 'spotify_digest',
      userId: 'user_1',
      dedupeKey: 'digest:2026-W45',
      status: 'suppressed',
    });
    // A pre-existing 'failed' claim flips to 'suppressed' on conflict.
    expect(mockInsertOnConflictDoUpdate).toHaveBeenCalledOnce();
    expect(mockInsertOnConflictDoUpdate.mock.calls[0]![0]).toMatchObject({
      // And drops the old claim's failure reason: a suppressed row has none.
      set: { status: 'suppressed', errorReason: null },
    });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('skips the send when the dedupe key is already consumed', async () => {
    mockInsertReturning.mockResolvedValue([]);

    await expect(sendTransactionalEmail(sendParams)).resolves.toBe('deduped');

    expect(mockSend).not.toHaveBeenCalled();
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it('claims the row as failed, sends to the primary Clerk email, and flips the row to sent', async () => {
    await expect(sendTransactionalEmail(sendParams)).resolves.toBe('sent');

    expect(mockInsertValues.mock.calls[0]![0]).toMatchObject({
      templateKey: 'spotify_digest',
      dedupeKey: 'digest:2026-W45',
      status: 'failed',
    });
    expect(mockSend).toHaveBeenCalledOnce();
    const call = mockSend.mock.calls[0]![0];
    expect(call.from).toBe('Concert Crawl <hello@concertcrawl.app>');
    expect(call.replyTo).toBe('support@concertcrawl.app');
    expect(call.to).toBe('primary@example.com');
    expect(call.subject).toBe('Test subject');
    expect(mockUpdateSet).toHaveBeenCalledOnce();
    expect(mockUpdateSet.mock.calls[0]![0]).toMatchObject({
      status: 'sent',
      resendId: 're_email_1',
    });
  });

  it('takes EMAIL_REPLY_TO over support@ for the digest when set', async () => {
    process.env.EMAIL_REPLY_TO = 'hello@concertcrawl.app';
    await expect(sendTransactionalEmail(sendParams)).resolves.toBe('sent');
    expect(mockSend.mock.calls[0]![0].replyTo).toBe('hello@concertcrawl.app');
  });

  it('ignores a malformed EMAIL_REPLY_TO and keeps support@ for the digest', async () => {
    process.env.EMAIL_REPLY_TO = 'not an address';
    await expect(sendTransactionalEmail(sendParams)).resolves.toBe('sent');
    expect(mockSend.mock.calls[0]![0].replyTo).toBe('support@concertcrawl.app');
  });

  it('falls back to the first Clerk email address when no primary is set', async () => {
    mockGetUser.mockResolvedValue({
      primaryEmailAddressId: null,
      emailAddresses: [{ id: 'idn_only', emailAddress: 'only@example.com' }],
    });

    await sendTransactionalEmail(sendParams);

    expect(mockSend.mock.calls[0]![0].to).toBe('only@example.com');
  });

  it('leaves the row failed and does not throw when Resend throws', async () => {
    mockSend.mockRejectedValueOnce(new TypeError('network down'));

    await expect(sendTransactionalEmail(sendParams)).resolves.toBe('failed');
    // Only the reason is written: the row is never flipped to sent, and the
    // thrown message (which can carry anything) is not stored.
    expect(mockUpdateSet).toHaveBeenCalledOnce();
    expect(mockUpdateSet.mock.calls[0]![0]).toEqual({
      errorReason: 'Send threw (TypeError)',
    });
  });

  it('leaves the row failed when Resend returns a structured error', async () => {
    mockSend.mockResolvedValueOnce({
      data: null,
      error: {
        message: 'invalid sender primary@example.com',
        name: 'rate_limit_exceeded',
        statusCode: 429,
      },
    });

    await expect(sendTransactionalEmail(sendParams)).resolves.toBe('failed');

    // The reason names Resend's status and error, never its message, which
    // can quote the recipient back.
    expect(mockUpdateSet).toHaveBeenCalledOnce();
    expect(mockUpdateSet.mock.calls[0]![0]).toEqual({
      errorReason: 'Resend said 429 (rate_limit_exceeded)',
    });
    // Only mail Resend accepted spends the day's cap.
    expect(mockRelease).toHaveBeenCalledOnce();
  });

  it('stops at the daily cap before spending the dedupe key', async () => {
    mockClaimDailySend.mockResolvedValueOnce({ allowed: false });

    await expect(sendTransactionalEmail(sendParams)).resolves.toBe('capped');
    expect(mockSend).not.toHaveBeenCalled();
    // No send-log claim, so a later run can still deliver it.
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it('hands the day back when the dedupe key was already spent', async () => {
    mockInsertReturning.mockResolvedValueOnce([]);

    await expect(sendTransactionalEmail(sendParams)).resolves.toBe('deduped');
    expect(mockRelease).toHaveBeenCalledOnce();
  });

  it('keeps the day spent once Resend accepts the send', async () => {
    await expect(sendTransactionalEmail(sendParams)).resolves.toBe('sent');
    expect(mockRelease).not.toHaveBeenCalled();
  });

  it('hands the day back when Resend throws', async () => {
    mockSend.mockRejectedValueOnce(new Error('network down'));

    await expect(sendTransactionalEmail(sendParams)).resolves.toBe('failed');
    expect(mockRelease).toHaveBeenCalledOnce();
  });

  it('leaves the row failed and does not throw when the Clerk user has no email', async () => {
    mockGetUser.mockResolvedValue({
      primaryEmailAddressId: null,
      emailAddresses: [],
    });

    await expect(sendTransactionalEmail(sendParams)).resolves.toBe('failed');
    expect(mockSend).not.toHaveBeenCalled();
    expect(mockUpdateSet.mock.calls).toEqual([
      [{ errorReason: 'No email address on the account' }],
    ]);
  });

  it.each([
    ['RESEND_API_KEY', 'Resend API key not set'],
    ['CLERK_SECRET_KEY', 'Clerk secret key not set'],
  ])(
    'records why when %s is unset, after claiming the row',
    async (envName, reason) => {
      delete process.env[envName];

      await expect(sendTransactionalEmail(sendParams)).resolves.toBe('failed');
      expect(mockSend).not.toHaveBeenCalled();
      expect(mockUpdateSet.mock.calls).toEqual([[{ errorReason: reason }]]);
    },
  );

  it('writes no failure reason when the sent flip throws after Resend accepted', async () => {
    mockUpdateWhere.mockRejectedValueOnce(new Error('db down'));

    await expect(sendTransactionalEmail(sendParams)).resolves.toBe('failed');
    expect(mockSend).toHaveBeenCalledOnce();
    // Delivered, so the only write is the sent flip that failed.
    expect(mockUpdateSet.mock.calls).toEqual([
      [{ status: 'sent', resendId: 're_email_1' }],
    ]);
  });

  it('still says failed when recording the reason itself fails', async () => {
    mockSend.mockRejectedValueOnce(new Error('network down'));
    mockUpdateWhere.mockRejectedValueOnce(new Error('db down'));

    await expect(sendTransactionalEmail(sendParams)).resolves.toBe('failed');
    expect(mockRelease).toHaveBeenCalledOnce();
  });

  it('writes no reason when the send fails before a row is claimed', async () => {
    mockSelectLimit.mockRejectedValueOnce(new Error('db down'));

    await expect(sendTransactionalEmail(sendParams)).resolves.toBe('failed');
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });
});

describe('resendFailureReason', () => {
  it('says which status Resend answered, or that it gave none', () => {
    expect(
      resendFailureReason({ name: 'rate_limit_exceeded', statusCode: 429 }),
    ).toBe('Resend said 429 (rate_limit_exceeded)');
    expect(
      resendFailureReason({ name: 'application_error', statusCode: null }),
    ).toBe('Resend refused (application_error)');
  });
});
