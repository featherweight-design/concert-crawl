// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { UserProfileResponse } from '@concert-crawl/types';

const { mockPatchMe } = vi.hoisted(() => ({ mockPatchMe: vi.fn() }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({
    getToken: () => Promise.resolve('token'),
    userId: 'user_1',
  }),
}));
vi.mock('@/lib/users', () => ({
  patchMe: mockPatchMe,
  checkHandleAvailability: vi.fn(),
}));

import { ApiError } from '@/lib/api';
import { EditProfileForm } from './EditProfileForm';
import { analyticsHandleQueryKey } from '@/lib/analytics/PostHogProvider';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';

const PROFILE: UserProfileResponse = {
  id: 'user_1',
  email: 'ada@example.com',
  handle: 'adal',
  city: null,
  avatarColor: 'signal',
  avatarSecondColor: null,
  photoUrl: null,
  theme: 'electric',
  planState: {
    plan: 'free',
    onTrial: false,
    trialEndsAt: null,
    status: null,
    cancelAtPeriodEnd: false,
    currentPeriodEnd: null,
    roleComped: false,
  },
  displayRole: 'fan',
  roleBadge: null,
  joined: 'Apr 2026',
  submissionCount: 0,
  submissionCounts: {
    total: 0,
    live: 0,
    pending: 0,
    priceChecks: 0,
    closed: 0,
  },
  cred: 0,
};

describe('EditProfileForm and the analytics name', () => {
  afterEach(cleanup);

  it('hands a cleared handle to the analytics provider after a save', async () => {
    mockPatchMe.mockResolvedValue(undefined);
    const client = new QueryClient();
    client.setQueryData(analyticsHandleQueryKey('user_1'), 'adal');
    render(
      <QueryClientProvider client={client}>
        <EditProfileForm profile={PROFILE} onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.change(
      screen.getByLabelText(CONSUMER_COPY.settings.handleLabel),
      { target: { value: '' } },
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: CONSUMER_COPY.settings.editSaveButton,
      }),
    );
    await waitFor(() => expect(mockPatchMe).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(client.getQueryData(analyticsHandleQueryKey('user_1'))).toBeNull(),
    );
  });

  it('does not let a profile read sent before the save restore the old handle', async () => {
    mockPatchMe.mockResolvedValue(undefined);
    const client = new QueryClient();
    const key = analyticsHandleQueryKey('user_1');
    let answerLateRead: (handle: string) => void = () => {};
    void client.prefetchQuery({
      queryKey: key,
      queryFn: () =>
        new Promise<string>((resolve) => {
          answerLateRead = resolve;
        }),
    });
    render(
      <QueryClientProvider client={client}>
        <EditProfileForm profile={PROFILE} onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.change(
      screen.getByLabelText(CONSUMER_COPY.settings.handleLabel),
      { target: { value: '' } },
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: CONSUMER_COPY.settings.editSaveButton,
      }),
    );
    await waitFor(() => expect(client.getQueryData(key)).toBeNull());
    answerLateRead('adal');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(client.getQueryData(key)).toBeNull();
  });
});

describe('EditProfileForm when a save fails', () => {
  afterEach(cleanup);

  it.each([
    ['a dropped connection', new Error('Failed to fetch'), null],
    ['a 500', new ApiError(500, 'Internal server error'), null],
    ['an expired sign-in', new ApiError(401, 'Unauthorized'), null],
    ['a taken handle', new ApiError(409, 'Handle taken.'), 'Handle taken.'],
  ])('says it in our words after %s', async (_case, err, shown) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockPatchMe.mockRejectedValue(err);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <EditProfileForm profile={PROFILE} onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.change(screen.getByLabelText(CONSUMER_COPY.settings.cityLabel), {
      target: { value: 'Golden' },
    });
    fireEvent.click(
      screen.getByRole('button', {
        name: CONSUMER_COPY.settings.editSaveButton,
      }),
    );
    expect(
      await screen.findByText(
        shown ?? CONSUMER_COPY.settings.editSaveErrorFallback,
      ),
    ).toBeInTheDocument();
  });
});
