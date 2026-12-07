import { describe, it, expect } from 'vitest';
import * as webPush from 'web-push';

// web-push 4 is ESM-only with named exports and no default. send-push.test.ts
// mocks the module, so a stale default import would pass there and break at
// runtime. This file loads the real module.
describe('web-push (real module)', () => {
  it('exposes the named exports send-push and generate-vapid-keys import', () => {
    expect(typeof webPush.sendNotification).toBe('function');
    expect(typeof webPush.setVapidDetails).toBe('function');
    expect(typeof webPush.generateVAPIDKeys).toBe('function');
    expect(typeof webPush.WebPushError).toBe('function');
  });

  it('has no default export', () => {
    expect('default' in webPush).toBe(false);
  });

  it('generates a VAPID key pair through the named export', () => {
    const keys = webPush.generateVAPIDKeys();
    expect(keys.publicKey.length).toBeGreaterThan(0);
    expect(keys.privateKey.length).toBeGreaterThan(0);
  });
});
