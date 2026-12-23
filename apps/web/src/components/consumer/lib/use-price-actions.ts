'use client';

import { useCallback } from 'react';
import { useAuth } from '@clerk/nextjs';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { z } from 'zod';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';

const API_URL = process.env['NEXT_PUBLIC_API_URL'] ?? '';
const copy = CONSUMER_COPY.priceActions;

// One at a time: a second failure replaces the first instead of stacking.
const PRICE_ACTION_TOAST_ID = 'price-action';

const refusalSchema = z.object({ code: z.string() });

/** The price a fan is looking at when they confirm it. */
export interface SeenPrice {
  id: string;
  priceMin: string;
  priceMax: string | null;
  tier: string;
}

type ConfirmMethod = 'same-vendor' | 'other-vendor' | 'box-office';

/**
 * Confirm a waiting price, and withdraw one's own. Both resolve true when the
 * API took it, and say why in an error toast when it did not. A refusal means
 * the page is out of date, so it is refreshed too; a failed request is not.
 */
export function usePriceActions(eventId: string) {
  const { getToken } = useAuth();
  const router = useRouter();

  const confirmPrice = useCallback(
    async (seen: SeenPrice, method: ConfirmMethod): Promise<boolean> => {
      const fail = (message: string) => {
        toast.error(message, { id: PRICE_ACTION_TOAST_ID });
        return false;
      };
      try {
        const token = await getToken();
        if (!token) return fail(copy.confirmFailed);
        const res = await fetch(
          `${API_URL}/v1/events/${eventId}/price-submissions/${seen.id}/confirm`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              method,
              seen: {
                priceMin: Number(seen.priceMin),
                priceMax: seen.priceMax === null ? null : Number(seen.priceMax),
                tier: seen.tier,
              },
            }),
          },
        );
        if (res.ok) return true;
        console.error('Price confirm failed', res.status);
        if (!isRefusal(res.status)) return fail(copy.confirmFailed);
        const refusal = refusalSchema.safeParse(
          await res.json().catch(() => null),
        );
        router.refresh();
        const code = refusal.success ? refusal.data.code : null;
        if (code === 'price_edited') return fail(copy.confirmEdited);
        if (code === 'already_confirmed') return fail(copy.confirmAlready);
        return fail(copy.confirmRefused);
      } catch (err) {
        console.error('Price confirm failed', err);
        return fail(copy.confirmFailed);
      }
    },
    [eventId, getToken, router],
  );

  const withdrawPrice = useCallback(
    async (submissionId: string): Promise<boolean> => {
      const fail = (message: string) => {
        toast.error(message, { id: PRICE_ACTION_TOAST_ID });
        return false;
      };
      try {
        const token = await getToken();
        if (!token) return fail(copy.withdrawFailed);
        const res = await fetch(`${API_URL}/v1/submissions/${submissionId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
        // Gone already (withdrawn in another tab) is what the fan asked for.
        if (res.ok || res.status === 404) return true;
        console.error('Price withdraw failed', res.status);
        if (!isRefusal(res.status)) return fail(copy.withdrawFailed);
        router.refresh();
        return fail(copy.withdrawRefused);
      } catch (err) {
        console.error('Price withdraw failed', err);
        return fail(copy.withdrawFailed);
      }
    },
    [getToken, router],
  );

  return { confirmPrice, withdrawPrice };
}

/** The API looked at the price and said no, rather than failing to answer. */
const isRefusal = (status: number): boolean =>
  status === 400 || status === 403 || status === 404 || status === 409;
