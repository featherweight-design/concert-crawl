'use client';

import { useEffect } from 'react';
import { markAboutSeen } from '@/lib/about-seen';

/**
 * Clears the account menu's About pill once this page has been opened, from
 * the row or from anywhere else (B+ addendum 16). Renders nothing.
 */
export function MarkAboutSeen() {
  useEffect(() => {
    markAboutSeen();
  }, []);
  return null;
}
