import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGet } = vi.hoisted(() => ({
  mockGet: vi.fn<(path: string, token: string) => Promise<unknown>>(),
}));

vi.mock('@/lib/auth', () => ({
  requireAdminUser: vi.fn(async () => ({ role: 'admin' })),
  auth: vi.fn(async () => ({ getToken: async () => 'token' })),
}));
vi.mock('@/lib/api', () => ({
  apiClient: { get: (path: string, token: string) => mockGet(path, token) },
}));

const fixtures: Record<string, unknown> = {
  '/v1/admin/crawl/status': [],
  '/v1/admin/venues': [],
  '/v1/admin/settings': { llmMonthlyBudgetUsd: 15 },
  '/v1/admin/artists/counts': {
    matched: 1,
    auto_matched: 0,
    to_check: 0,
    to_check_soon: 0,
    to_check_later: 0,
    to_check_none: 0,
    no_match: 0,
  },
  '/v1/admin/audit-log': [],
  '/v1/admin/notifications/delivery': {
    lastSentAt: null,
    sent: 0,
    failed: 0,
    suppressed: 0,
    other: 0,
    hours: 24,
    state: 'quiet',
    recentBounced: 0,
    recentTotal: 0,
    lastFailedAt: null,
    lastFailureReason: null,
    recentSends: [],
    sentToday: 0,
    bouncedToday: 0,
  },
  '/v1/admin/needs-you/count': { decisions: 2 },
};

const answer = (failing: string[] = []) =>
  mockGet.mockImplementation(async (path) => {
    const key = path.split('?')[0] ?? path;
    if (failing.includes(key)) throw new Error(`boom: ${key}`);
    if (key === '/v1/admin/costs/daily') return { days: [], totalUsd: 0 };
    return fixtures[key];
  });

describe('/admin Health page', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Nov 12 2026, 10:00 MT.
    vi.setSystemTime(new Date('2026-11-12T17:00:00Z'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    mockGet.mockReset();
  });

  it('asks for the month to date and all of last month, in Mountain Time', async () => {
    answer();
    const { default: AdminHealthPage } = await import('./page');
    await AdminHealthPage();
    // 12 days of November plus October's 31.
    expect(mockGet).toHaveBeenCalledWith(
      '/v1/admin/costs/daily?days=43',
      'token',
    );
  });

  it('throws to the error boundary when the tiles cannot load', async () => {
    answer(['/v1/admin/crawl/status']);
    const { default: AdminHealthPage } = await import('./page');
    await expect(AdminHealthPage()).rejects.toThrow(/crawl\/status/);
  });

  it('still renders when only the Needs you count fails', async () => {
    answer(['/v1/admin/needs-you/count']);
    const { default: AdminHealthPage } = await import('./page');
    await expect(AdminHealthPage()).resolves.not.toBeNull();
  });

  it('reads the system audit rows since last night, a full page at most', async () => {
    answer();
    const { default: AdminHealthPage } = await import('./page');
    await AdminHealthPage();
    // Nov 12 10:00 MT is after the crawl, so last night's window starts at
    // Nov 12 00:00 MT = 07:00Z.
    expect(mockGet).toHaveBeenCalledWith(
      '/v1/admin/audit-log?actor=system&since=2026-11-12T07%3A00%3A00.000Z&limit=100',
      'token',
    );
  });

  it('still renders when only Done for you fails to load', async () => {
    answer(['/v1/admin/audit-log']);
    const { default: AdminHealthPage } = await import('./page');
    await expect(AdminHealthPage()).resolves.not.toBeNull();
  });

  it('reads the newest nightly and the Needs you queue once, unfiltered', async () => {
    answer();
    const { default: AdminHealthPage } = await import('./page');
    await AdminHealthPage();
    expect(mockGet).toHaveBeenCalledWith(
      '/v1/admin/crawl/batches?kind=nightly&limit=1',
      'token',
    );
    // The API loads the whole queue for any ?kind=, so one read, no filter.
    const queueReads = mockGet.mock.calls.filter(
      ([path]) => path.split('?')[0] === '/v1/admin/needs-you',
    );
    expect(queueReads).toEqual([['/v1/admin/needs-you', 'token']]);
  });

  it('still renders when the nightly and Needs you reads fail', async () => {
    answer(['/v1/admin/crawl/batches', '/v1/admin/needs-you']);
    const { default: AdminHealthPage } = await import('./page');
    await expect(AdminHealthPage()).resolves.not.toBeNull();
  });

  it('does not load the undrawn triage block', async () => {
    answer();
    const { default: AdminHealthPage } = await import('./page');
    await AdminHealthPage();
    expect(mockGet).not.toHaveBeenCalledWith(
      '/v1/admin/triage',
      expect.anything(),
    );
  });
});
