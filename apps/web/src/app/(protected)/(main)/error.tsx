'use client';

// The route error boundary for every page in the app shell (addendum-2 §18,
// board 18-error-page/error-in-app-m). Living at (main) means the boundary
// renders inside MainLayout, so the app header and bottom nav stay; an error
// the layout itself throws still reaches the bare (protected)/error.tsx.
//
// Desktop is drawn in addendum-11 (boards 01/in-app-d and 01/in-app-1024-d):
// the standalone page's desktop layout under the app header, from 1024px, the
// shell's own breakpoint. Below it the phone layout holds.
import { InAppError } from '@/components/standalone-error/InAppError';
import { useErrorBoundaryRetry } from '@/lib/hooks/useErrorBoundaryRetry';

export default function MainError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const retry = useErrorBoundaryRetry(reset);
  return <InAppError error={error} onRetry={retry} logLabel="[app error]" />;
}
