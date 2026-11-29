import { describe, expect, it, vi } from 'vitest';

const redirect = vi.hoisted(() =>
  vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  }),
);
vi.mock('next/navigation', () => ({ redirect }));

import { redirectToAuthRoot } from './stale-auth-path';

// The cutover deleted Clerk's stock catch-alls, so an old sub-path would 404.
describe('redirectToAuthRoot', () => {
  it('sends a stock sub-path to the flow root, keeping its query', () => {
    expect(() =>
      redirectToAuthRoot('/sign-up', {
        redirect_url: '/events/1',
        tier: 'premium',
        multi: ['a', 'b'],
      }),
    ).toThrow(
      'NEXT_REDIRECT:/sign-up?redirect_url=%2Fevents%2F1&tier=premium&multi=a&multi=b',
    );
  });

  it('lands on the bare root when there is no query', () => {
    expect(() => redirectToAuthRoot('/sign-in', {})).toThrow(
      'NEXT_REDIRECT:/sign-in',
    );
  });
});
