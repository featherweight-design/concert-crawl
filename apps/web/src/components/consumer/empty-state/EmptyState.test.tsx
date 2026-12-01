// @vitest-environment jsdom

import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EmptyState } from './EmptyState';

// Next.js Link renders as <a> in tests
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    style,
  }: {
    href: string;
    children: React.ReactNode;
    style?: React.CSSProperties;
  }) => (
    <a href={href} style={style}>
      {children}
    </a>
  ),
}));

describe('EmptyState', () => {
  it('renders eyebrow, title, and body', () => {
    render(
      <EmptyState
        eyebrow="Tonight"
        title="No shows tonight, grandpa."
        body="Slow night on the calendar."
      />,
    );
    expect(screen.getByText('Tonight')).toBeTruthy();
    expect(screen.getByText('No shows tonight, grandpa.')).toBeTruthy();
    expect(screen.getByText('Slow night on the calendar.')).toBeTruthy();
  });

  it('omits the eyebrow but keeps the rail when none is passed', () => {
    // The rail is dot + [eyebrow] + rule + right-hand label, so its child
    // count is what proves the eyebrow node is absent rather than empty.
    const withEyebrow = render(
      <EmptyState eyebrow="Tonight" title="No shows" body="Nothing here." />,
    );
    const railWith = withEyebrow.container.firstElementChild?.firstElementChild;
    expect(railWith?.children.length).toBe(4);
    withEyebrow.unmount();

    const { container } = render(
      <EmptyState title="No shows" body="Nothing here." />,
    );
    const rail = container.firstElementChild?.firstElementChild;
    expect(rail?.children.length).toBe(3);
    expect(screen.queryByText('Tonight')).toBeNull();
    expect(screen.getByText('0 / 0')).toBeTruthy();
  });

  it('renders rail-right as "0 / 0" for no-data state', () => {
    render(
      <EmptyState
        state="no-data"
        eyebrow="Tonight"
        title="No shows"
        body="Nothing here."
      />,
    );
    expect(screen.getByText('0 / 0')).toBeTruthy();
  });

  it('renders rail-right as "0 hits" for filtered state', () => {
    render(
      <EmptyState
        state="filtered"
        eyebrow="Filtered"
        title="Crickets."
        body="Try widening your filters."
      />,
    );
    expect(screen.getByText('0 hits')).toBeTruthy();
  });

  it('renders rail-right as "err" for error state', () => {
    render(
      <EmptyState
        state="error"
        eyebrow="Failed to load"
        title="Signal lost."
        body="Try again."
      />,
    );
    expect(screen.getByText('err')).toBeTruthy();
  });

  it('renders primaryCta as Link', () => {
    render(
      <EmptyState
        eyebrow="Watching"
        title="Empty queue."
        body="Nothing saved."
        primaryCta={{ label: 'Browse tonight', href: '/events' }}
      />,
    );
    const link = screen.getByRole('link', { name: 'Browse tonight' });
    expect(link.getAttribute('href')).toBe('/events');
  });

  it('renders secondaryCta as Link', () => {
    render(
      <EmptyState
        eyebrow="Filtered"
        title="Crickets."
        body="Try widening."
        secondaryCta={{ label: 'Clear filters', href: '/events' }}
      />,
    );
    const link = screen.getByRole('link', { name: 'Clear filters' });
    expect(link.getAttribute('href')).toBe('/events');
  });

  it('renders secondarySlot in place of secondaryCta when both are given', () => {
    render(
      <EmptyState
        eyebrow="Filtered"
        title="Crickets."
        body="Try widening."
        secondaryCta={{ label: 'Clear filters', href: '/events' }}
        secondarySlot={<button type="button">Slot entry</button>}
      />,
    );
    expect(screen.getByRole('button', { name: 'Slot entry' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Clear filters' })).toBeNull();
  });

  it('renders no links when no CTAs are given', () => {
    render(
      <EmptyState
        eyebrow="Search"
        title="Type something."
        body="Artist or venue."
      />,
    );
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('applies className to wrapper', () => {
    const { container } = render(
      <EmptyState
        eyebrow="Test"
        title="Test"
        body="Test"
        className="test-class"
      />,
    );
    expect(container.firstChild).toBeTruthy();
    expect(
      (container.firstChild as HTMLElement).classList.contains('test-class'),
    ).toBe(true);
  });
});

describe('EmptyState card layout (B+)', () => {
  it('renders the dashed card with a medallion and no status rail', () => {
    render(
      <EmptyState
        layout="card"
        eyebrow="Filtered"
        title="Crickets."
        body="Nothing found with these filters."
        primaryCta={{ label: 'Clear filters', href: '/events' }}
      />,
    );
    expect(screen.getByTestId('empty-state-card')).toBeTruthy();
    expect(screen.getByTestId('empty-state-medallion')).toBeTruthy();
    expect(screen.getByText('Filtered')).toBeTruthy();
    expect(screen.getByText('Crickets.')).toBeTruthy();
    // The rail's right-hand count belongs to the old layout only.
    expect(screen.queryByText('0 hits')).toBeNull();
    const cta = screen.getByText('Clear filters');
    expect(cta.getAttribute('href')).toBe('/events');
    expect(cta.getAttribute('style')).toContain('linear-gradient');
  });

  it('draws the calendar glyph when asked', () => {
    const { container } = render(
      <EmptyState
        layout="card"
        glyph="calendar"
        title="Nothing on this day."
        body="Try a different day or drop a filter."
      />,
    );
    const medallion = screen.getByTestId('empty-state-medallion');
    expect(medallion.querySelector('rect')).not.toBeNull();
    expect(container.querySelectorAll('circle')).toHaveLength(0);
  });

  it('defaults to the dots glyph', () => {
    render(<EmptyState layout="card" title="Crickets." body="Nothing." />);
    const medallion = screen.getByTestId('empty-state-medallion');
    expect(medallion.querySelectorAll('circle').length).toBeGreaterThan(0);
  });
});
