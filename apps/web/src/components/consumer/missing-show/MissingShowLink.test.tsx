// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { MissingShowLink } from './MissingShowLink';

const auth = vi.hoisted(() => ({ isLoaded: true, isSignedIn: true }));
const requestMissingShow = vi.hoisted(() => vi.fn());
const goToSignIn = vi.hoisted(() => vi.fn());

vi.mock('@clerk/nextjs', () => ({ useAuth: () => auth }));
vi.mock('@/lib/missing-show-sheet', () => ({ requestMissingShow }));
vi.mock('@/lib/auth/use-sign-in-redirect', () => ({
  useSignInRedirect: () => goToSignIn,
}));

const label = CONSUMER_COPY.missingShowLink;

describe('MissingShowLink', () => {
  beforeEach(() => {
    auth.isLoaded = true;
    auth.isSignedIn = true;
    requestMissingShow.mockClear();
    goToSignIn.mockClear();
  });
  afterEach(cleanup);

  it('opens the sheet with the venue for a signed-in fan', () => {
    render(<MissingShowLink prefill={{ venueId: 'venue-1' }} />);
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(requestMissingShow).toHaveBeenCalledWith({ venueId: 'venue-1' });
    expect(goToSignIn).not.toHaveBeenCalled();
  });

  it('does nothing while Clerk is still loading', () => {
    auth.isLoaded = false;
    auth.isSignedIn = false;
    render(<MissingShowLink prefill={{ venueId: 'venue-1' }} />);
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(requestMissingShow).not.toHaveBeenCalled();
    expect(goToSignIn).not.toHaveBeenCalled();
  });

  it('carries the artist from a search', () => {
    render(<MissingShowLink prefill={{ artist: 'Dry Cleaning' }} />);
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(requestMissingShow).toHaveBeenCalledWith({ artist: 'Dry Cleaning' });
  });

  it('sends a guest to sign-in with the venue intent', () => {
    auth.isSignedIn = false;
    render(<MissingShowLink prefill={{ venueId: 'venue-1' }} />);
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(goToSignIn).toHaveBeenCalledWith({
      intent: { action: 'missing-show', venueId: 'venue-1' },
    });
    expect(requestMissingShow).not.toHaveBeenCalled();
  });

  it('sends a guest with no venue to a plain sign-in', () => {
    auth.isSignedIn = false;
    render(<MissingShowLink />);
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(goToSignIn).toHaveBeenCalledWith(undefined);
  });

  it('runs onOpen first so the palette can close', () => {
    const order: string[] = [];
    requestMissingShow.mockImplementationOnce(() => order.push('sheet'));
    render(<MissingShowLink onOpen={() => order.push('close')} />);
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(order).toEqual(['close', 'sheet']);
  });
});
