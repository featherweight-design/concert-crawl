import { describe, it, expect, beforeEach, vi } from 'vitest';

interface TestAuth {
  userId: string;
  sessionClaims: { metadata?: { role?: string } };
}

const { authState } = vi.hoisted(() => {
  const state: { current: TestAuth | null } = { current: null };
  return { authState: state };
});

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_c: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => authState.current,
}));

import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { auditLog } from '@concert-crawl/db';
import { createApp } from '../../app.js';
import { clearTables } from '../../test/helpers/seed.js';
import { testDb } from '../../test/helpers/db.js';
import {
  PRICE_SETTINGS_UPDATE_ACTION,
  SETTINGS_UPDATE_ACTION,
} from './lib/settings-audit.js';

const app = createApp();

function setAuth(role: 'admin' | 'user', userId = 'test-admin-1'): void {
  authState.current = { userId, sessionClaims: { metadata: { role } } };
}

const get = (): Promise<Response> => app.request('/v1/admin/settings');
const patch = (body: unknown): Promise<Response> =>
  app.request('/v1/admin/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

interface SettingsBody {
  data: {
    llmMonthlyBudgetUsd: number | null;
    llmBudgetWarnAtPercent: number;
    llmBudgetFallbackToStructured: boolean;
    approvePricesMyself: boolean;
    updatedAt: string | null;
    updatedBy: string | null;
  };
}

const budgetControlsSchema = z.object({
  success: z.literal(true),
  data: z.object({
    llmMonthlyBudgetUsd: z.number().nullable(),
    llmBudgetWarnAtPercent: z.number(),
    llmBudgetFallbackToStructured: z.boolean(),
  }),
});

describe('admin settings', () => {
  beforeEach(async () => {
    authState.current = null;
    await clearTables();
  });

  it('refuses non-admins on both verbs', async () => {
    setAuth('user');
    expect((await get()).status).toBe(403);
    expect((await patch({ approvePricesMyself: true })).status).toBe(403);
  });

  it('reads the defaults before anything is saved', async () => {
    setAuth('admin');
    const res = await get();
    expect(res.status).toBe(200);
    expect(((await res.json()) as SettingsBody).data).toEqual({
      llmMonthlyBudgetUsd: null,
      llmBudgetWarnAtPercent: 75,
      // "If it runs out" is off by default: keep using the LLM, and warn.
      llmBudgetFallbackToStructured: false,
      approvePricesMyself: false,
      approveReportsMyself: false,
      updatedAt: null,
      updatedBy: null,
    });
  });

  it('rejects a bad budget, an unknown key and an empty body', async () => {
    setAuth('admin');
    for (const body of [
      { llmMonthlyBudgetUsd: -5 },
      { llmMonthlyBudgetUsd: 0 },
      { llmMonthlyBudgetUsd: 1000.01 },
      { llmMonthlyBudgetUsd: '50' },
      { approvePricesMyself: 'yes' },
      { llmBudgetWarnAtPercent: 80 },
      { llmBudgetWarnAtPercent: '75' },
      { llmBudgetWarnAtPercent: null },
      { llmBudgetFallbackToStructured: 'on' },
      { llmBudgetFallbackToStructured: null },
      { somethingElse: true },
      {},
    ]) {
      expect((await patch(body)).status).toBe(400);
    }
    expect(await testDb.select().from(auditLog)).toHaveLength(0);
  });

  it('saves a partial patch, keeps the rest, and audits before and after', async () => {
    setAuth('admin', 'admin-a');
    expect((await patch({ llmMonthlyBudgetUsd: 40 })).status).toBe(200);

    const res = await patch({ approvePricesMyself: true });
    expect(res.status).toBe(200);
    expect(((await res.json()) as SettingsBody).data).toMatchObject({
      llmMonthlyBudgetUsd: 40,
      approvePricesMyself: true,
      updatedBy: 'admin-a',
    });

    // A toggle saved on Prices is audited as a Prices action.
    const [row] = await testDb
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, PRICE_SETTINGS_UPDATE_ACTION))
      .orderBy(desc(auditLog.createdAt))
      .limit(1);
    expect(row?.actorId).toBe('admin-a');
    expect(row?.metadata).toEqual({
      before: {
        llmMonthlyBudgetUsd: 40,
        llmBudgetWarnAtPercent: 75,
        llmBudgetFallbackToStructured: false,
        approvePricesMyself: false,
        approveReportsMyself: false,
      },
      after: {
        llmMonthlyBudgetUsd: 40,
        llmBudgetWarnAtPercent: 75,
        llmBudgetFallbackToStructured: false,
        approvePricesMyself: true,
        approveReportsMyself: false,
      },
    });
  });

  it('saves the budget panel controls, keeps the budget, and audits them', async () => {
    setAuth('admin', 'admin-b');
    expect((await patch({ llmMonthlyBudgetUsd: 25 })).status).toBe(200);

    const res = await patch({
      llmBudgetWarnAtPercent: 90,
      llmBudgetFallbackToStructured: true,
    });
    expect(res.status).toBe(200);
    expect(budgetControlsSchema.parse(await res.json()).data).toEqual({
      llmMonthlyBudgetUsd: 25,
      llmBudgetWarnAtPercent: 90,
      llmBudgetFallbackToStructured: true,
    });
    expect(budgetControlsSchema.parse(await (await get()).json()).data).toEqual(
      {
        llmMonthlyBudgetUsd: 25,
        llmBudgetWarnAtPercent: 90,
        llmBudgetFallbackToStructured: true,
      },
    );

    const [row] = await testDb
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, SETTINGS_UPDATE_ACTION))
      .orderBy(desc(auditLog.createdAt))
      .limit(1);
    expect(row?.metadata).toMatchObject({
      before: {
        llmBudgetWarnAtPercent: 75,
        llmBudgetFallbackToStructured: false,
      },
      after: {
        llmBudgetWarnAtPercent: 90,
        llmBudgetFallbackToStructured: true,
      },
    });
  });

  it('audits a save under the page its sent keys belong to, changed or not', async () => {
    setAuth('admin');
    const actionOf = async (body: unknown): Promise<string | undefined> => {
      expect((await patch(body)).status).toBe(200);
      const [row] = await testDb
        .select({ action: auditLog.action })
        .from(auditLog)
        .orderBy(desc(auditLog.createdAt))
        .limit(1);
      return row?.action;
    };

    expect(await actionOf({ approvePricesMyself: true })).toBe(
      PRICE_SETTINGS_UPDATE_ACTION,
    );
    // The toggle is already on: a save that changed nothing is still Prices.
    expect(await actionOf({ approvePricesMyself: true })).toBe(
      PRICE_SETTINGS_UPDATE_ACTION,
    );
    expect(await actionOf({ approveReportsMyself: true })).toBe(
      'event.settings.update',
    );
    expect(await actionOf({ llmMonthlyBudgetUsd: 30 })).toBe(
      SETTINGS_UPDATE_ACTION,
    );
    expect(
      await actionOf({ approvePricesMyself: false, llmMonthlyBudgetUsd: 40 }),
    ).toBe(SETTINGS_UPDATE_ACTION);
  });

  it('clears the budget with null', async () => {
    setAuth('admin');
    await patch({ llmMonthlyBudgetUsd: 25.5 });
    const res = await patch({ llmMonthlyBudgetUsd: null });
    expect(((await res.json()) as SettingsBody).data.llmMonthlyBudgetUsd).toBe(
      null,
    );
    expect(
      ((await (await get()).json()) as SettingsBody).data.llmMonthlyBudgetUsd,
    ).toBeNull();
  });
});
