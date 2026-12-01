// The account menu's About row wears a New pill until this device has opened
// /about once (B+ addendum 16). The About page marks it on mount, so a visit
// from anywhere clears the pill, not only one from the row.
const KEY = 'cc.about-seen';

/** Blocked storage reads as unseen, so the pill shows, as feedback's does. */
export function hasSeenAbout(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch (err) {
    console.warn('about-seen: storage read blocked', err);
    return false;
  }
}

export function markAboutSeen(): void {
  try {
    window.localStorage.setItem(KEY, '1');
  } catch (err) {
    console.warn('about-seen: storage write blocked', err);
  }
}
