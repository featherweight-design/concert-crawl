import { SignIn, ClerkLoaded, ClerkLoading } from '@clerk/nextjs';
import { AuthLoadingState } from '../../AuthLoadingState';

/**
 * A pending session task (`/sign-in/tasks/<key>`, e.g. a forced password
 * reset). The custom sign-in, forgot and SSO-callback flows hand off here with
 * a full load. Clerk's own <SignIn /> renders the task: before the cutover the
 * stock `[[...sign-in]]` catch-all served this path, and the custom flows have
 * no task screens of their own.
 */
export default function SignInTaskPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center">
      {/* Without a <ClerkLoading> branch this page is an empty box whenever
          clerk-js does not arrive (Brave Shields or any other blocker). */}
      <ClerkLoading>
        <AuthLoadingState />
      </ClerkLoading>
      <ClerkLoaded>
        <SignIn />
      </ClerkLoaded>
    </main>
  );
}
