import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import * as webPush from 'web-push';

// web-push 4 is ESM-only with named exports and no default. send-push.test.ts
// replaces the module with a mock, so these tests load the real one.
vi.mock('@concert-crawl/db', () => ({
  db: {},
  pushSubscriptions: {},
  userNotificationPreferences: {},
}));
vi.mock('@concert-crawl/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

describe('web-push (real module)', () => {
  it('exposes the named exports the push code imports', () => {
    expect(typeof webPush.sendNotification).toBe('function');
    expect(typeof webPush.setVapidDetails).toBe('function');
    expect(typeof webPush.generateVAPIDKeys).toBe('function');
    expect(typeof webPush.WebPushError).toBe('function');
    expect('default' in webPush).toBe(false);
  });

  it('generates a VAPID key pair through the named export', () => {
    const keys = webPush.generateVAPIDKeys();
    expect(keys.publicKey.length).toBeGreaterThan(0);
    expect(keys.privateKey.length).toBeGreaterThan(0);
  });

  it('loads send-push against the real module', async () => {
    // A default import of web-push 4 fails when this module links.
    const sendPush = await import('./send-push.js');
    expect(typeof sendPush.sendPushForNotification).toBe('function');
  });

  it('keeps the VAPID key script on named imports', () => {
    const source = readFileSync(
      new URL('../../../scripts/generate-vapid-keys.ts', import.meta.url),
      'utf8',
    );
    expect(source).toMatch(
      /import \{[^}]*generateVAPIDKeys[^}]*\} from 'web-push'/,
    );
  });
});
