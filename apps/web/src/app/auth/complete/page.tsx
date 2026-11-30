import { CompleteSignup } from './CompleteSignup';

interface CompletePageProps {
  searchParams: Promise<{ return?: string | string[] }>;
}

/**
 * Where every finished sign-up lands. Rendering it changes nothing: the page
 * only mounts `CompleteSignup`, which calls the `completeSignup` Server Action
 * from the browser. A GET must be safe, and a link prefetch or preview unfurl
 * of this URL used to redeem the visitor's invite code (lane 9d finding 7).
 * The raw `?return=` is passed through untouched; the action sanitizes it.
 */
export default async function CompletePage({
  searchParams,
}: CompletePageProps) {
  const raw = (await searchParams).return;
  const returnTo = (Array.isArray(raw) ? raw[0] : raw) ?? null;
  return (
    <main className="flex min-h-dvh items-center justify-center">
      <CompleteSignup returnTo={returnTo} />
    </main>
  );
}
