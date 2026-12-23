// A signed-in visitor used to see Sign up, Sign in and the anonymous disc for a
// moment on every full page load, because `useAuth` answers only once Clerk's
// script has loaded. The page is on screen before that.
//
// `SIGNED_IN_HINT_DETECT` is an inline script in the root layout's head. It
// runs before the first paint and marks `<html>` when Clerk's own
// `__client_uat` cookie holds a time, which it does while a session exists (it
// is 0 or absent otherwise). globals.css uses the mark to hide whatever carries
// `data-auth-pending`, and components set that only until Clerk has loaded. So
// a stale cookie can hide the links for that moment and no longer, and a
// signed-out visitor sees them from the first paint as before.
//
// It decides nothing but this first look. Access is always checked by Clerk.

export const SIGNED_IN_HINT_ATTR = 'data-signed-in-hint';

export const SIGNED_IN_HINT_DETECT = `
  (function() {
    try {
      if (/(?:^|; )__client_uat(?:_[^=]+)?=[1-9]/.test(document.cookie)) {
        document.documentElement.setAttribute('${SIGNED_IN_HINT_ATTR}', '');
      }
    } catch (e) {}
  })();
`;

/** What to hide until Clerk has loaded: the whole element, or just the glyph. */
export type AuthPending = 'element' | 'glyph';

/** Spread onto an element that only a signed-out visitor should see. */
export const authPendingProps = (
  isLoaded: boolean,
  kind: AuthPending = 'element',
): { 'data-auth-pending'?: AuthPending } =>
  isLoaded ? {} : { 'data-auth-pending': kind };
