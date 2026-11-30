import { z } from 'zod';
import { adminFetch } from '@/lib/api';
import {
  guideDraftsSchema,
  type GuideDraftSource,
} from '@/lib/admin/guide-drafts-schema';

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const REQUEST_TIMEOUT_MS = 5_000;

const progressSchema = z.object({
  success: z.literal(true),
  data: z.object({ sources: guideDraftsSchema.shape.sources.nullable() }),
});

/**
 * The pages a running guide draft has got through, or null when there is
 * nothing to show (no such run yet, or the poll failed: the card just waits).
 * A plain fetch, not a server action: those run one at a time, so a poll
 * through one would queue behind the draft call it is watching.
 */
export const fetchGuideDraftProgress = async (
  getToken: () => Promise<string | null>,
  venueId: string,
  runId: string,
): Promise<GuideDraftSource[] | null> => {
  try {
    const token = await getToken();
    if (!token) return null;
    const res = await adminFetch(
      `${API_BASE}/v1/admin/venues/${venueId}/guide-drafts/progress?runId=${encodeURIComponent(runId)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
    if (!res.ok) return null;
    const parsed = progressSchema.safeParse(await res.json());
    return parsed.success ? parsed.data.data.sources : null;
  } catch {
    return null;
  }
};
