import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  CLERK_PROXY_PATH,
  clerkProxyOptions,
  isClerkProxyPath,
} from './clerk-proxy';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('clerkProxyOptions', () => {
  it('leaves Clerk untouched when the proxy URL is unset or empty', () => {
    expect(clerkProxyOptions(undefined)).toEqual({});
    expect(clerkProxyOptions('')).toEqual({});
  });

  it('keeps forwarding on but logs a malformed URL, which the SDK uses regardless', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const bad of [
      CLERK_PROXY_PATH,
      'https://staging.concertcrawl.app/clerk',
      'http://staging.concertcrawl.app/__clerk',
      'not a url',
    ]) {
      expect(clerkProxyOptions(bad)).toEqual({
        frontendApiProxy: { enabled: true, path: CLERK_PROXY_PATH },
      });
    }
    expect(log).toHaveBeenCalledTimes(4);
  });

  it('accepts a trailing slash and a local http URL without a log', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const on = { frontendApiProxy: { enabled: true, path: CLERK_PROXY_PATH } };
    expect(
      clerkProxyOptions(`https://concertcrawl.app${CLERK_PROXY_PATH}/`),
    ).toEqual(on);
    expect(
      clerkProxyOptions(`http://localhost:3000${CLERK_PROXY_PATH}`),
    ).toEqual(on);
    expect(log).not.toHaveBeenCalled();
  });

  it('turns forwarding on at the proxy path when the URL is set', () => {
    expect(
      clerkProxyOptions(`https://staging.concertcrawl.app${CLERK_PROXY_PATH}`),
    ).toEqual({
      frontendApiProxy: { enabled: true, path: CLERK_PROXY_PATH },
    });
  });
});

describe('isClerkProxyPath', () => {
  it('matches the prefix and everything under it', () => {
    expect(isClerkProxyPath(CLERK_PROXY_PATH)).toBe(true);
    expect(isClerkProxyPath(`${CLERK_PROXY_PATH}/v1/client`)).toBe(true);
    expect(
      isClerkProxyPath(
        `${CLERK_PROXY_PATH}/npm/@clerk/clerk-js@6/dist/clerk.browser.js`,
      ),
    ).toBe(true);
  });

  it('does not match a look-alike or an ordinary route', () => {
    expect(isClerkProxyPath(`${CLERK_PROXY_PATH}x`)).toBe(false);
    expect(isClerkProxyPath(`/x${CLERK_PROXY_PATH}`)).toBe(false);
    expect(isClerkProxyPath('/sign-in')).toBe(false);
  });
});
