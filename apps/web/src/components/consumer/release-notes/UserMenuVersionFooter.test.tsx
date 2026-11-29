// @vitest-environment jsdom

import { render, screen, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { UserMenuVersionFooter } from './UserMenuVersionFooter';

const mockPush = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

// Hoisted: `vi.mock` runs before module-scope consts, so the spy has to be
// created inside the hoisted block to be visible to the factory.
const { useFeatureFlag } = vi.hoisted(() => ({ useFeatureFlag: vi.fn() }));
vi.mock('@/lib/queries/use-feature-flags', () => ({ useFeatureFlag }));

const mockFeatureFlag = (key: string, enabled: boolean) =>
  useFeatureFlag.mockImplementation((requested: string) => ({
    isLoading: false,
    enabled: requested === key ? enabled : true,
  }));

beforeEach(() => {
  // Flags on by default, so every pre-flag assertion keeps asserting the
  // behaviour it was written for.
  mockFeatureFlag('release-notes', true);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('UserMenuVersionFooter', () => {
  it('renders the build label', () => {
    render(<UserMenuVersionFooter build="v0.5.0-beta" />);
    expect(screen.getByText('v0.5.0-beta')).toBeTruthy();
  });

  it('labels the row', () => {
    render(<UserMenuVersionFooter build="v0.5.0-beta" />);
    expect(
      screen.getByText(CONSUMER_COPY.releaseNotes.versionFooter.label),
    ).toBeTruthy();
  });

  it('navigates to the feature page, /about, when clicked', () => {
    render(<UserMenuVersionFooter build="v0.5.0-beta" />);
    fireEvent.click(screen.getByRole('button'));
    expect(mockPush).toHaveBeenCalledWith('/about');
  });

  it('renders nothing when the release-notes flag is off', () => {
    mockFeatureFlag('release-notes', false);
    const { container } = render(<UserMenuVersionFooter build="v0.5.0-beta" />);
    expect(container.innerHTML).toBe('');
  });

  it('renders the footer as before when the flag is on', () => {
    mockFeatureFlag('release-notes', true);
    render(<UserMenuVersionFooter build="v0.5.0-beta" />);
    expect(screen.getByRole('button')).toBeTruthy();
  });
});
