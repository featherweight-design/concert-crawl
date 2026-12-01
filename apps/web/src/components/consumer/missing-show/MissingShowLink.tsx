'use client';

import { useAuth } from '@clerk/nextjs';
import { useSignInRedirect } from '@/lib/auth/use-sign-in-redirect';
import {
  requestMissingShow,
  type MissingShowPrefill,
} from '@/lib/missing-show-sheet';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';

const copy = CONSUMER_COPY;

/**
 * What an entry point does when pressed. A signed-in fan opens the sheet with
 * the venue or artist carried; a guest goes to sign-in, and a venue rides the
 * return seam as the `missing-show:<venueId>` intent (an artist alone has no
 * intent, so it is not carried).
 */
export const useMissingShowEntry = (prefill: MissingShowPrefill = {}) => {
  const { isLoaded, isSignedIn } = useAuth();
  const goToSignIn = useSignInRedirect();
  const { venueId } = prefill;
  return () => {
    // Clerk still loading is neither a fan nor a guest: do nothing yet.
    if (!isLoaded) return;
    if (isSignedIn === true) {
      requestMissingShow(prefill);
      return;
    }
    goToSignIn(
      venueId ? { intent: { action: 'missing-show', venueId } } : undefined,
    );
  };
};

/** The dashed link the empty states already use, as a standalone entry. */
export function MissingShowLink({
  prefill,
  centered = false,
  onOpen,
}: {
  prefill?: MissingShowPrefill;
  centered?: boolean;
  /** Runs first, so the ⌘K palette can close before the sheet opens. */
  onOpen?: () => void;
}) {
  const open = useMissingShowEntry(prefill);
  return (
    <div className={centered ? 'flex justify-center' : undefined}>
      <button
        type="button"
        onClick={() => {
          onOpen?.();
          open();
        }}
        className="inline-flex min-h-11 cursor-pointer items-center border-0 border-b border-dashed border-border-strong bg-transparent p-0 text-[13px] font-semibold tracking-[-0.005em] text-fg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal focus-visible:ring-offset-1"
      >
        {copy.missingShowLink}
      </button>
    </div>
  );
}
