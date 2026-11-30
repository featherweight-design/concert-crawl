import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createApp } from '../../app.js';

// GET /v1/admin/venues/robots-check fetches the URL an admin typed, so it
// must refuse anything but a public http(s) website before any request goes
// out (SSRF), and hold each redirect hop to the same rule.

const { mockGetAuth, mockLookup, mockCheckRobots } = vi.hoisted(() => ({
  mockGetAuth: vi.fn(),
  mockLookup: vi.fn(),
  mockCheckRobots: vi.fn(),
}));

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_ctx: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => mockGetAuth(),
}));

vi.mock('node:dns/promises', () => ({ lookup: mockLookup }));

vi.mock('@concert-crawl/crawler-core/robots', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@concert-crawl/crawler-core/robots')
  >()),
  checkRobots: mockCheckRobots,
}));

vi.mock('@concert-crawl/db', () => ({
  db: {},
  feedback: {},
  userProfiles: {},
  auditLog: {},
  inviteCodes: {},
  crawlRuns: {},
  notifications: {},
  venues: {},
  events: { id: 'id', verified: 'verified' },
  priceSubmissions: { id: 'id', status: 'status' },
}));

function adminAuth() {
  mockGetAuth.mockReturnValue({
    userId: 'admin_123',
    sessionClaims: { metadata: { role: 'admin' } },
  });
}

const UNKNOWN = { allowed: null, error: 'Could not fetch robots.txt' };

const check = (url: string) =>
  createApp().request(
    `/v1/admin/venues/robots-check?url=${encodeURIComponent(url)}`,
  );

describe('GET /v1/admin/venues/robots-check', () => {
  beforeEach(() => {
    mockGetAuth.mockReset();
    mockLookup.mockReset();
    mockCheckRobots.mockReset();
    adminAuth();
  });

  it('returns 403 for a non-admin', async () => {
    mockGetAuth.mockReturnValue({
      userId: 'user_123',
      sessionClaims: { metadata: { role: 'user' } },
    });
    const res = await check('https://www.ogdentheatre.com');
    expect(res.status).toBe(403);
    expect(mockCheckRobots).not.toHaveBeenCalled();
  });

  it.each([
    'file:///etc/passwd',
    'ftp://example.com/',
    'https://example.com:6379/',
  ])('refuses %s with a 400 and fetches nothing', async (url) => {
    const res = await check(url);
    expect(res.status).toBe(400);
    expect(mockCheckRobots).not.toHaveBeenCalled();
  });

  // A refused address answers as an unreachable site does, so the check is
  // no oracle for which internal names exist.
  it.each([
    'http://127.0.0.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://10.0.0.5/',
  ])('answers unknown for %s and fetches nothing', async (url) => {
    const res = await check(url);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(UNKNOWN);
    expect(mockCheckRobots).not.toHaveBeenCalled();
  });

  it('answers a private name exactly as a missing one', async () => {
    mockLookup.mockResolvedValueOnce([{ address: '192.168.1.10', family: 4 }]);
    const privateName = await check('http://router.example/');
    mockLookup.mockRejectedValueOnce(new Error('getaddrinfo ENOTFOUND'));
    const missingName = await check('http://nowhere.invalid/');
    expect(privateName.status).toBe(missingName.status);
    expect(await privateName.json()).toEqual(await missingName.json());
    expect(mockCheckRobots).not.toHaveBeenCalled();
  });

  it('never requests a redirect hop into a private address', async () => {
    const actual = await vi.importActual<
      typeof import('@concert-crawl/crawler-core/robots')
    >('@concert-crawl/crawler-core/robots');
    mockCheckRobots.mockImplementation(actual.checkRobots);
    mockLookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: 'http://169.254.169.254/latest/meta-data/' },
      }),
    );
    try {
      const res = await check('https://rebound.example/');
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(UNKNOWN);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(
        'https://rebound.example/robots.txt',
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('answers unknown for a name that does not resolve', async () => {
    mockLookup.mockRejectedValue(new Error('getaddrinfo ENOTFOUND'));
    const res = await check('https://nowhere.invalid/');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(UNKNOWN);
    expect(mockCheckRobots).not.toHaveBeenCalled();
  });

  it('checks a public website with every redirect hop guarded', async () => {
    mockLookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    mockCheckRobots.mockResolvedValue({ status: 'allowed' });
    const res = await check('https://www.ogdentheatre.com');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ allowed: true });

    const options: unknown = mockCheckRobots.mock.calls[0]?.[2];
    const onRedirect =
      typeof options === 'object' && options !== null && 'onRedirect' in options
        ? options.onRedirect
        : undefined;
    expect(typeof onRedirect).toBe('function');
    if (typeof onRedirect !== 'function') return;
    // The guard handed to the robots fetch refuses a hop into the metadata
    // service and clears a public one.
    await expect(
      onRedirect('http://169.254.169.254/latest/meta-data/'),
    ).rejects.toThrow();
    await expect(
      onRedirect('https://ogdentheatre.com/robots.txt'),
    ).resolves.toBeUndefined();
  });
});
