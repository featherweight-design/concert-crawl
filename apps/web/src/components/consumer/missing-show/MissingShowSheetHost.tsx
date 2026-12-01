'use client';

import { useAuth } from '@clerk/nextjs';
import { useEffect, useState } from 'react';
import { FeedbackModal } from '@/components/consumer/feedback/FeedbackModal';
import {
  MISSING_SHOW_EVENT,
  takeMissingShowRequest,
  type MissingShowPrefill,
} from '@/lib/missing-show-sheet';

/**
 * The Missing a show? sheet for a page with no account menu. The menu hosts the
 * sheet everywhere else; /search sits outside the app header, so without this
 * its entry point would ask and nothing would open.
 */
export function MissingShowSheetHost() {
  const { isSignedIn } = useAuth();
  const [prefill, setPrefill] = useState<MissingShowPrefill | null>(null);
  const [open, setOpen] = useState(false);
  const available = isSignedIn === true;
  useEffect(() => {
    if (!available) return;
    const take = () => {
      const request = takeMissingShowRequest();
      if (!request) return;
      setPrefill(request);
      setOpen(true);
    };
    take();
    window.addEventListener(MISSING_SHOW_EVENT, take);
    return () => window.removeEventListener(MISSING_SHOW_EVENT, take);
  }, [available]);
  if (!available) return null;
  return (
    <FeedbackModal
      open={open}
      onClose={() => {
        setOpen(false);
        setPrefill(null);
      }}
      prefill={prefill}
    />
  );
}
