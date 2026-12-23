// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SIGNED_IN_HINT_ATTR,
  SIGNED_IN_HINT_DETECT,
  authPendingProps,
} from './signed-in-hint';

const runWith = (cookie: string): boolean => {
  vi.spyOn(document, 'cookie', 'get').mockReturnValue(cookie);
  new Function(SIGNED_IN_HINT_DETECT)();
  return document.documentElement.hasAttribute(SIGNED_IN_HINT_ATTR);
};

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.removeAttribute(SIGNED_IN_HINT_ATTR);
});

describe('SIGNED_IN_HINT_DETECT', () => {
  it.each(['__client_uat=1766500000', 'a=b; __client_uat_x1Y2=1766500000'])(
    'marks the page for a session cookie (%s)',
    (cookie) => {
      expect(runWith(cookie)).toBe(true);
    },
  );

  it.each(['', '__client_uat=0', 'x__client_uat=1766500000'])(
    'leaves the page alone without one (%s)',
    (cookie) => {
      expect(runWith(cookie)).toBe(false);
    },
  );
});

describe('authPendingProps', () => {
  it('marks an element only until Clerk has loaded', () => {
    expect(authPendingProps(false)).toEqual({ 'data-auth-pending': 'element' });
    expect(authPendingProps(true)).toEqual({});
  });
});
