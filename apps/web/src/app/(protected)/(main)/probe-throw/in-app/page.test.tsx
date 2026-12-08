import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

import ProbeThrowInAppPage from './page';

afterEach(() => {
  vi.unstubAllEnvs();
});

const setEnv = (sentryEnvironment: string, nodeEnv: string) => {
  vi.stubEnv('NEXT_PUBLIC_SENTRY_ENVIRONMENT', sentryEnvironment);
  vi.stubEnv('NODE_ENV', nodeEnv);
};

describe('probe-throw in-app page', () => {
  it('is a 404 in production', () => {
    setEnv('production', 'production');
    expect(() => ProbeThrowInAppPage()).toThrow('NEXT_NOT_FOUND');
  });

  it.each([
    ['staging', 'production'],
    ['', 'development'],
  ])(
    'throws on purpose for environment "%s" on a %s build',
    (sentryEnv, nodeEnv) => {
      setEnv(sentryEnv, nodeEnv);
      expect(() => ProbeThrowInAppPage()).toThrow(
        'probe-throw: deliberate error',
      );
    },
  );
});
