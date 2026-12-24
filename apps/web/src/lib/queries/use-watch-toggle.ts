'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import type { WatchingShow, WatchToggleResponse } from '@concert-crawl/types';
import { toast } from 'sonner';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { apiClient } from '@/lib/api';
import { DENVER_TIME_ZONE, localDateString } from '@/lib/time';
import { watchingQueryKey } from './use-watching';
import { eventWatchersEventKey } from './use-event-watchers';
import { OPTIMISTIC_ID_PREFIX } from './optimistic-watch-row';

const TOGGLE_COPY = CONSUMER_COPY.toggleFailures;

// One at a time: a second failure replaces the first instead of stacking.
const WATCH_TOAST_ID = 'watch-toggle';

export interface WatchToggleInput {
  eventId: string;
  /** The state the viewer asked for, so a stale page can never undo a watch. */
  watching: boolean;
}

/** `silent` is for a caller nobody pressed a button in: it handles failure. */
export function useWatchToggle({ silent = false }: { silent?: boolean } = {}) {
  const queryClient = useQueryClient();
  const { getToken, userId } = useAuth();

  return useMutation({
    // Identifies watch toggles in the mutation cache so the first-watch
    // nudge can subscribe to successful watches.
    mutationKey: ['watch-toggle'],
    mutationFn: async ({
      eventId,
      watching,
    }: WatchToggleInput): Promise<WatchToggleResponse> => {
      const token = await getToken();
      if (!token) throw new Error('Not authenticated');
      return apiClient.put<WatchToggleResponse>(
        `/v1/watching/${eventId}`,
        token,
        { watching },
      );
    },
    onMutate: async ({ eventId, watching }: WatchToggleInput) => {
      await queryClient.cancelQueries({ queryKey: watchingQueryKey(userId) });
      const previous = queryClient.getQueryData<WatchingShow[]>(
        watchingQueryKey(userId),
      );

      // Treat a cold cache (undefined) as empty so the optimistic change always
      // applies — even on first interaction before the watching query has loaded.
      const others = (previous ?? []).filter(
        (show) => show.eventId !== eventId,
      );

      // A prefixed, per-event userEventId placeholder: unique across concurrent
      // optimistic entries, and recognisable as not-yet-real via
      // isOptimisticWatchRow until the server's id replaces it.
      // Denver's date, not UTC's: in the evening UTC is already tomorrow.
      const todayIso = localDateString(DENVER_TIME_ZONE);
      const optimisticStub: WatchingShow = {
        userEventId: `${OPTIMISTIC_ID_PREFIX}${eventId}`,
        eventId,
        artist: '',
        venueName: '',
        venueSlug: '',
        // Use today's date so classifyDate() does not throw a RangeError when
        // it calls toLocaleDateString on the parsed date.
        date: todayIso,
        showTime: null,
        ticketUrl: null,
        ticketLinks: null,
        savedAt: new Date().toISOString(),
        savedPrice: null,
        currentPrice: null,
        priceSourceCategory: null,
        eventStatus: 'upcoming',
        watchStatus: 'live',
        updatedAt: new Date().toISOString(),
        priceObservedAt: null,
        imageUrl: null,
        artistPhotoUrl: null,
        // Nothing to report until the server's row replaces this one.
        genres: [],
        attendingAt: null,
      };
      const next = watching ? [...others, optimisticStub] : others;
      queryClient.setQueryData(watchingQueryKey(userId), next);

      return { previous };
    },
    onError: (_err, { watching }, context) => {
      // Restore the exact snapshot captured before the mutation began.
      // `previous` may be undefined when the cache was cold — in that case,
      // remove the optimistic entry rather than setting undefined.
      if (context !== undefined) {
        queryClient.setQueryData(watchingQueryKey(userId), context.previous);
      }
      if (silent) return;
      toast.error(
        watching ? TOGGLE_COPY.watchFailed : TOGGLE_COPY.unwatchFailed,
        { id: WATCH_TOAST_ID },
      );
    },
    onSettled: (_data, _error, { eventId }) => {
      void queryClient.invalidateQueries({
        queryKey: watchingQueryKey(userId),
      });
      // Self-exclusion means the viewer's own toggle doesn't change their own
      // numbers — but it changes what other viewers see, so refresh the roster
      // to keep a long-lived tab honest. Scoped to the toggled event: no other
      // event's roster changed.
      void queryClient.invalidateQueries({
        queryKey: eventWatchersEventKey(eventId),
      });
    },
  });
}
