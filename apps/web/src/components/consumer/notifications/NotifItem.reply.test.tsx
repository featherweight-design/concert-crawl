// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ConsumerNotification } from '@/lib/notifications';
import { NotifItem } from './NotifItem';
import { tabFor } from './definitions/categories';

afterEach(cleanup);

const REPLY: ConsumerNotification = {
  id: 'n1',
  category: 'feedback.reply',
  title: 'Hugh replied to your feedback',
  body: 'Thanks Mira, found it.',
  actionUrl: null,
  readAt: null,
  createdAt: '2026-12-23T18:10:00Z',
  metadata: null,
};

describe('NotifItem: a reply to feedback', () => {
  it('sits under Alerts, from Concert Crawl', () => {
    render(<NotifItem item={REPLY} />);
    expect(tabFor(REPLY.category)).toBe('alerts');
    expect(screen.getByText('From Concert Crawl')).toBeInTheDocument();
  });

  it('keeps the private words out of analytics', () => {
    render(<NotifItem item={REPLY} onOpen={() => {}} />);
    const row = screen.getByRole('button');
    expect(row).not.toHaveAttribute('aria-label');
    expect(row).toHaveAccessibleName(/Thanks Mira, found it\./);
    expect(screen.getByText('Hugh replied to your feedback')).toHaveClass(
      'ph-no-capture',
    );
    expect(screen.getByText('“Thanks Mira, found it.”')).toHaveClass(
      'ph-no-capture',
    );
    const labelId = row.getAttribute('aria-labelledby') ?? '';
    expect(document.getElementById(labelId)).toHaveClass('ph-no-capture');
  });
});
