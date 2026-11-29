import { redirect } from 'next/navigation';

/**
 * Sends a leftover Clerk stock sub-path (`/sign-up/verify-email-address`,
 * `/sign-in/factor-one`, a bookmarked `/sign-up/new`) to the flow's root with
 * its query string intact. Before the cutover Clerk's `[[...sign-in]]` and
 * `[[...sign-up]]` catch-alls served every such path; the custom flows keep
 * their state client-side and have no sub-path of their own to resume, so the
 * root is the right landing. The root page sanitises the params it reads.
 */
export function redirectToAuthRoot(
  root: '/sign-in' | '/sign-up',
  params: Record<string, string | string[] | undefined>,
): never {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'string') query.append(key, value);
    else value?.forEach((item) => query.append(key, item));
  }
  const search = query.toString();
  redirect(search ? `${root}?${search}` : root);
}
