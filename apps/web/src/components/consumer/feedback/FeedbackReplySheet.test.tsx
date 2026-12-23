// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { feedbackReplyOf } from '@/lib/feedback-reply-sheet';
import type { ConsumerNotification } from '@/lib/notifications';
import { FeedbackReplySheet } from './FeedbackReplySheet';

const COPY = CONSUMER_COPY.feedback.reply;

const notice = (
  over: Partial<ConsumerNotification> = {},
): ConsumerNotification => ({
  id: 'n1',
  category: 'feedback.reply',
  title: 'Hugh replied to your feedback',
  body: 'Thanks Mira.\nFixed tonight.',
  actionUrl: null,
  readAt: null,
  createdAt: '2026-11-09T18:00:00Z',
  metadata: {
    senderName: 'Hugh',
    message: 'Tried twice.',
    messageSentAt: '2026-11-09T04:14:00Z',
  },
  ...over,
});

const open = (item: ConsumerNotification, now = '2026-11-09T20:00:00Z') => {
  const onClose = vi.fn();
  render(
    <FeedbackReplySheet
      reply={feedbackReplyOf(item)}
      onClose={onClose}
      onSendMore={vi.fn()}
      now={new Date(now)}
    />,
  );
  return onClose;
};

beforeEach(() => {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  });
});

afterEach(cleanup);

describe('FeedbackReplySheet', () => {
  it('names who replied and quotes what the fan wrote, by its Mountain Time day', () => {
    const onClose = open(notice());
    expect(
      screen.getByRole('dialog', { name: 'Hugh from Concert Crawl' }),
    ).toBeVisible();
    expect(screen.getByText(/Fixed tonight\./)).toHaveStyle({
      whiteSpace: 'pre-line',
    });
    // 04:14 UTC on the 9th is still the 8th in Denver.
    expect(screen.getByText('You wrote · Nov 8')).toBeVisible();
    expect(screen.getByTestId('feedback-reply-sheet')).toHaveClass(
      'ph-no-capture',
    );
    fireEvent.click(screen.getByRole('button', { name: COPY.done }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each([
    ['2026-11-09T20:00:00Z', COPY.repliedToday],
    ['2026-11-10T08:00:00Z', COPY.repliedYesterday],
    ['2026-11-12T20:00:00Z', 'Replied Nov 9'],
    ['2027-11-09T20:00:00Z', 'Replied Nov 9'],
  ])('at %s reads "%s"', (now, label) => {
    open(notice(), now);
    expect(screen.getByText(label)).toBeVisible();
  });

  it('still opens when the notice names nobody and quotes nothing', () => {
    open(notice({ metadata: { senderName: 7, message: 'x' } }));
    expect(screen.getByRole('dialog', { name: COPY.us })).toBeVisible();
    expect(screen.queryByText(/^You wrote/)).toBeNull();
  });

  it('is only for replies', () => {
    expect(feedbackReplyOf(notice({ category: 'watch.cancelled' }))).toBeNull();
  });
});
