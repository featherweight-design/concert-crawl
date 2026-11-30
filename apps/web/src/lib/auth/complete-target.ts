import { isSafeReturnPath } from '@/lib/auth/intent';

/**
 * Where a new account goes once Clerk has made it: `/auth/complete`, which
 * redeems the invite and sends the visitor on to onboarding. One source for the
 * stock sign-up page and the custom one.
 *
 * Clerk's `forceRedirectUrl` outranks its own `redirect_url` param, and Clerk
 * drops every param it does not own, so the destination is forwarded here by
 * hand. It arrives in the query string, so it is attacker-controllable: it is
 * sanitised here as well as on read (`/auth/complete` is a redirect). Before
 * launch the destination also rides a signed cookie set by
 * `/auth/code`; that cookie wins on the other side.
 */
export function completeTarget(
  params: Record<string, string | string[] | undefined>,
): string {
  const raw = params['redirect_url'];
  const requested = typeof raw === 'string' ? raw : null;

  const forwarded = new URLSearchParams();
  if (isSafeReturnPath(requested) && requested) {
    forwarded.set('return', requested);
  }

  const query = forwarded.toString();
  return query ? `/auth/complete?${query}` : '/auth/complete';
}
