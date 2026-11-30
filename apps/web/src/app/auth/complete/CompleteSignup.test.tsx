// @vitest-environment jsdom
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  completeSignup: vi.fn(async (_rawReturn: string | null) => {}),
  captureException: vi.fn(),
}));

vi.mock('./actions', () => ({ completeSignup: mocks.completeSignup }));
vi.mock('@sentry/nextjs', () => ({
  captureException: mocks.captureException,
}));

import { CompleteSignup } from './CompleteSignup';

afterEach(() => {
  cleanup();
  mocks.completeSignup.mockReset().mockResolvedValue(undefined);
  mocks.captureException.mockReset();
});

describe('CompleteSignup', () => {
  it('calls the hand-off once from the browser, with the raw return param', async () => {
    // StrictMode runs the effect twice in development: the redeem must not.
    render(
      <StrictMode>
        <CompleteSignup returnTo="/e/abc" />
      </StrictMode>,
    );
    await waitFor(() => expect(mocks.completeSignup).toHaveBeenCalledTimes(1));
    expect(mocks.completeSignup).toHaveBeenCalledWith('/e/abc');
  });

  it('reports a hand-off that throws, and keeps the loading state up', async () => {
    const boom = new Error('action failed');
    mocks.completeSignup.mockRejectedValueOnce(boom);
    const { getByRole } = render(<CompleteSignup returnTo={null} />);
    await waitFor(() =>
      expect(mocks.captureException).toHaveBeenCalledWith(
        boom,
        expect.anything(),
      ),
    );
    expect(getByRole('status')).toBeTruthy();
  });
});
