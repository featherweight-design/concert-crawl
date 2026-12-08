import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { isProbeThrowEnabled } from '@/lib/definitions/probe-throw';

// A test fixture, not a product page: the in-app twin of `/probe-throw`. It
// sits under (main), so its error reaches `(main)/error.tsx` and the in-app
// error page, which `apps/e2e/probes/in-app-error-breakpoints.mjs` measures.
// Signed in only (the path is not public); production answers 404.
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function ProbeThrowInAppPage() {
  if (!isProbeThrowEnabled()) notFound();
  throw new Error('probe-throw: deliberate error for the in-app error probe');
}
