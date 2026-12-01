// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestMissingShow } from '@/lib/missing-show-sheet';
import { MissingShowSheetHost } from './MissingShowSheetHost';

const auth = vi.hoisted(() => ({ isSignedIn: true }));

vi.mock('@clerk/nextjs', () => ({ useAuth: () => auth }));
vi.mock('@/components/consumer/feedback/FeedbackModal', () => ({
  FeedbackModal: ({
    open,
    prefill,
  }: {
    open: boolean;
    prefill?: { artist?: string } | null;
  }) => (open ? <div role="dialog">{prefill?.artist}</div> : null),
}));

describe('MissingShowSheetHost', () => {
  beforeEach(() => {
    auth.isSignedIn = true;
  });
  afterEach(cleanup);

  it('opens the sheet with the prefill when an entry point asks', () => {
    render(<MissingShowSheetHost />);
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => requestMissingShow({ artist: 'Dry Cleaning' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Dry Cleaning');
  });

  it('renders nothing for a guest', () => {
    auth.isSignedIn = false;
    render(<MissingShowSheetHost />);
    act(() => requestMissingShow({ artist: 'x' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
