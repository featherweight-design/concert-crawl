// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@clerk/nextjs', () => ({
  SignIn: () => <div data-testid="clerk-sign-in" />,
  ClerkLoaded: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  ClerkLoading: () => null,
}));

// The custom flows send a pending session task to /sign-in/tasks/<key>. The
// cutover deleted the stock catch-all that used to serve it, so this route
// must keep rendering Clerk's task screen or the hand-off lands on a 404.
describe('sign-in task page', () => {
  it("renders Clerk's sign-in, which draws the pending task", async () => {
    const { default: SignInTaskPage } = await import('./page');
    render(<SignInTaskPage />);
    expect(screen.getByTestId('clerk-sign-in')).toBeInTheDocument();
  });
});
