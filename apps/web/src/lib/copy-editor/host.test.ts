// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const currentUser = vi.fn();
vi.mock('@clerk/nextjs/server', () => ({ currentUser }));
vi.mock('server-only', () => ({}));

const request = (host: string, method = 'GET', path = 'rows') =>
  new Request(`https://${host}/api/copy-editor/${path}`, { method });

const load = async (environment: string | undefined) => {
  vi.resetModules();
  if (environment === undefined)
    delete process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT;
  else process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT = environment;
  return (await import('./host')).copyEditorHandlers;
};

describe('copy editor gate', () => {
  beforeEach(() => {
    currentUser.mockReset();
  });

  it('answers an admin on the staging host and environment', async () => {
    currentUser.mockResolvedValue({
      id: 'u1',
      publicMetadata: { role: 'admin' },
    });
    const handlers = await load('staging');
    const res = await handlers.rows(request('staging.concertcrawl.app'));
    expect(res.status).toBe(200);
  });

  it.each([
    [
      'production environment',
      'production',
      'staging.concertcrawl.app',
      'admin',
    ],
    ['unset environment', undefined, 'staging.concertcrawl.app', 'admin'],
    ['other host', 'staging', 'concertcrawl.app', 'admin'],
    ['sub_admin role', 'staging', 'staging.concertcrawl.app', 'sub_admin'],
    ['user role', 'staging', 'staging.concertcrawl.app', 'user'],
  ])('is an empty 404 for %s', async (_label, environment, hostname, role) => {
    currentUser.mockResolvedValue({ id: 'u1', publicMetadata: { role } });
    const handlers = await load(environment);
    const res = await handlers.rows(request(hostname));
    expect(res.status).toBe(404);
    expect(await res.text()).toBe('');
  });

  it('is a 404 when signed out, and submit re-checks the role server side', async () => {
    currentUser.mockResolvedValue(null);
    const handlers = await load('staging');
    expect(
      (await handlers.rows(request('staging.concertcrawl.app'))).status,
    ).toBe(404);
    currentUser.mockResolvedValue({
      id: 'u1',
      publicMetadata: { role: 'user' },
    });
    const res = await handlers.submit(
      new Request('https://staging.concertcrawl.app/api/copy-editor/submit', {
        method: 'POST',
        body: JSON.stringify({ edits: [] }),
      }),
    );
    expect(res.status).toBe(404);
  });
});
