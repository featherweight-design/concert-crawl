import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, inviteCodes } from '@concert-crawl/db';
import { scanCodeRouter } from './scan-code.js';

const scan = (code: string, key = 'secret') =>
  scanCodeRouter.request('/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-service-key': key },
    body: JSON.stringify({ code }),
  });

const scansOf = async (code: string) => {
  const [row] = await db
    .select({ scans: inviteCodes.scanCount })
    .from(inviteCodes)
    .where(eq(inviteCodes.code, code));
  return row?.scans;
};

describe('POST /v1/auth/scan-code', () => {
  beforeEach(async () => {
    vi.stubEnv('INTERNAL_API_SECRET', 'secret');
    await db.delete(inviteCodes);
    await db.insert(inviteCodes).values([
      { code: 'BETA-SCAN-0001', createdBy: 'admin', maxUses: 500 },
      { code: 'BETA-MATE-0001', createdBy: 'fan', kind: 'member' },
    ]);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('counts each scan of a poster, whatever the case', async () => {
    expect((await scan('BETA-SCAN-0001')).status).toBe(200);
    expect((await scan('beta-scan-0001')).status).toBe(200);
    expect(await scansOf('BETA-SCAN-0001')).toBe(2);
  });

  it('never counts a member share code, and says nothing about it', async () => {
    expect((await scan('BETA-MATE-0001')).status).toBe(200);
    expect(await scansOf('BETA-MATE-0001')).toBe(0);
  });

  it('refuses a caller without the service key', async () => {
    expect((await scan('BETA-SCAN-0001', 'wrong')).status).toBe(403);
    expect(await scansOf('BETA-SCAN-0001')).toBe(0);
  });
});
