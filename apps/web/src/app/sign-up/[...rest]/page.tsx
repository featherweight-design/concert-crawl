import { redirectToAuthRoot } from '@/lib/auth/stale-auth-path';

interface StalePathPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** A leftover Clerk stock sub-path under /sign-up: back to the flow's start. */
export default async function StalePathPage({
  searchParams,
}: StalePathPageProps): Promise<never> {
  redirectToAuthRoot('/sign-up', await searchParams);
}
