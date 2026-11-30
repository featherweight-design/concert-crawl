import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

// The chip's robots check must not fetch the typed URL from the web server:
// it forwards to the API route that guards it, and only for an admin.

const { mockAuth } = vi.hoisted(() => ({ mockAuth: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));

import { GET } from './route';

const fetchMock = vi.fn();

const call = (url: string) =>
  GET(
    new NextRequest(
      `http://localhost:3000/api/admin/robots-check?url=${encodeURIComponent(url)}`,
    ),
  );

const signedIn = (role: string | undefined) =>
  mockAuth.mockResolvedValue({
    getToken: async () => 'tok',
    sessionClaims: { metadata: { role } },
  });

beforeEach(() => {
  mockAuth.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GET /api/admin/robots-check', () => {
  it('answers 401 with no session and fetches nothing', async () => {
    mockAuth.mockResolvedValue({
      getToken: async () => null,
      sessionClaims: null,
    });
    const res = await call('http://169.254.169.254/');
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 403 to a signed-in non-admin and fetches nothing', async () => {
    signedIn('user');
    const res = await call('http://169.254.169.254/');
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards an admin check to the guarded API route', async () => {
    signedIn('admin');
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ allowed: true }), { status: 200 }),
    );
    const res = await call('https://www.ogdentheatre.com/?a=1&b=2');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ allowed: true });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [target, init]: unknown[] = fetchMock.mock.calls[0] ?? [];
    expect(String(target)).toMatch(
      /\/v1\/admin\/venues\/robots-check\?url=https%3A%2F%2Fwww\.ogdentheatre\.com%2F%3Fa%3D1%26b%3D2$/,
    );
    expect(init).toMatchObject({ headers: { Authorization: 'Bearer tok' } });
    expect(init).toHaveProperty('signal');
  });

  it('answers 502 when the API does not answer', async () => {
    signedIn('admin');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    const res = await call('https://www.ogdentheatre.com');
    expect(res.status).toBe(502);
  });

  it('passes the API refusal through', async () => {
    signedIn('admin');
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ success: false }), { status: 400 }),
    );
    const res = await call('file:///etc/passwd');
    expect(res.status).toBe(400);
  });
});
