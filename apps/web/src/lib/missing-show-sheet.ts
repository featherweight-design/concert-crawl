/**
 * Opens the Missing a show? sheet from anywhere, since the sheet is mounted
 * once, in the account menu. The sign-in return seam and the entry points ask;
 * the menu listens.
 *
 * A request made before the menu has mounted (the seam can run first, right
 * after sign-in) waits in `pending`, and the menu takes it when it mounts.
 */
export interface MissingShowPrefill {
  /** A venue we check, picked in the form. An id we do not list shows as unpicked. */
  venueId?: string;
  /** The artist the fan searched for, so they need not type it again. */
  artist?: string;
}

export const MISSING_SHOW_EVENT = 'concertcrawl:missing-show';

let pending: MissingShowPrefill | null = null;

export const requestMissingShow = (prefill: MissingShowPrefill = {}): void => {
  pending = prefill;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(MISSING_SHOW_EVENT));
  }
};

/** Returns the waiting request, once. */
export const takeMissingShowRequest = (): MissingShowPrefill | null => {
  const request = pending;
  pending = null;
  return request;
};
