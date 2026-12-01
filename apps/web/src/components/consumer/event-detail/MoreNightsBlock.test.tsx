// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { RelatedEvent } from '@concert-crawl/types';
import { MoreNightsBlock } from './MoreNightsBlock';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';

const copy = CONSUMER_COPY.eventDetail;

const night = (id: string): RelatedEvent => ({
  id,
  venueId: 'venue-1',
  title: 'Swing Nights',
  artist: 'Swing Nights',
  supportingArtists: null,
  tourName: null,
  date: '2099-06-10',
  doorsTime: null,
  showTime: '19:00:00',
  ticketUrl: null,
  eventUrl: null,
  ticketLinks: null,
  ticketPriceMin: null,
  ticketPriceMax: null,
  priceSource: null,
  pipelineExhaustedAt: null,
  description: null,
  imageUrl: null,
  genre: [],
  status: 'upcoming',
  confidenceScore: null,
  verified: false,
  sourceUrl: null,
  createdAt: '2099-01-01T00:00:00.000Z',
  updatedAt: '2099-01-01T00:00:00.000Z',
  venue: {
    id: 'venue-1',
    name: 'Globe Hall',
    slug: 'globe-hall',
    city: 'Denver',
    timezone: 'America/Denver',
    websiteUrl: 'https://example.com',
  },
  priceVendor: null,
  series: { name: 'Swing Nights', weekday: 3 },
  isWatching: false,
});

describe('MoreNightsBlock', () => {
  it('draws nothing without a series', () => {
    const { container } = render(
      <MoreNightsBlock series={null} nights={[night('a')]} signedIn={false} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('draws nothing at zero nights', () => {
    const { container } = render(
      <MoreNightsBlock
        series={{ name: 'Swing Nights', weekday: 3 }}
        nights={[]}
        signedIn={false}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('says "1 night" for a single night and names the series once', () => {
    render(
      <MoreNightsBlock
        series={{ name: 'Swing Nights', weekday: 3 }}
        nights={[night('a')]}
        signedIn={false}
      />,
    );
    expect(
      screen.getByText(copy.moreNightsHeading('Swing Nights')),
    ).toBeInTheDocument();
    expect(screen.getByText(`1 ${copy.nightSingular}`)).toBeInTheDocument();
  });

  it('states no count when the list is full, since more may exist', () => {
    render(
      <MoreNightsBlock
        series={{ name: 'Swing Nights', weekday: 3 }}
        nights={[night('a'), night('b'), night('c')]}
        signedIn={false}
      />,
    );
    expect(screen.queryByText(`3 ${copy.nightPlural}`)).toBeNull();
  });
});
