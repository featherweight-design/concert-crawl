import { describe, it, expect } from 'vitest';
import {
  CLERK_PROXY_PATH,
  clerkProxyOptions,
  isClerkProxyPath,
} from './clerk-proxy';

describe('clerkProxyOptions', () => {
  it('leaves Clerk untouched when the proxy URL is unset or empty', () => {
    expect(clerkProxyOptions(undefined)).toEqual({});
    expect(clerkProxyOptions('')).toEqual({});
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
