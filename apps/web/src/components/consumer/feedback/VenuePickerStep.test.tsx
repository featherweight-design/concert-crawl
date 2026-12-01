// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { VenuePickerStep } from './VenuePickerStep';

const COPY = CONSUMER_COPY.feedback.modal.missingShow.picker;

const venue = (id: string, name: string, active = true) => ({
  id,
  slug: name.toLowerCase().replace(/\s+/g, '-'),
  name,
  city: 'Denver',
  active,
});

const picks = vi.hoisted(() => ({
  value: {
    data: undefined as unknown,
    isError: false,
    isPending: false,
    refetch: () => undefined,
  },
}));
vi.mock('@/lib/queries/use-venue-picks', () => ({
  useVenuePicks: () => picks.value,
}));
vi.mock('@/components/consumer/venue-glyph', () => ({
  VenueTile: () => null,
}));

afterEach(() => {
  cleanup();
  picks.value = {
    data: undefined,
    isError: false,
    isPending: false,
    refetch: () => undefined,
  };
});

const setup = () => {
  const onPick = vi.fn();
  const onSuggest = vi.fn();
  render(
    <VenuePickerStep
      isMobile
      onPick={onPick}
      onBack={() => undefined}
      onSuggest={onSuggest}
    />,
  );
  return { onPick, onSuggest };
};

describe('VenuePickerStep', () => {
  it('lists only active venues and picks by id', () => {
    picks.value.data = [
      venue('a', 'Cervantes'),
      venue('b', 'Gone Venue', false),
    ];
    const { onPick } = setup();
    expect(screen.queryByText('Gone Venue')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Cervantes'));
    expect(onPick).toHaveBeenCalledWith('a');
  });

  it('filters by the search text', () => {
    picks.value.data = [venue('a', 'Cervantes'), venue('b', 'Globe Hall')];
    setup();
    fireEvent.change(screen.getByLabelText(COPY.searchLabel), {
      target: { value: 'globe' },
    });
    expect(screen.queryByText('Cervantes')).not.toBeInTheDocument();
    expect(screen.getByText('Globe Hall')).toBeInTheDocument();
  });

  it('offers Suggest a venue as the way out', () => {
    picks.value.data = [];
    const { onSuggest } = setup();
    fireEvent.click(screen.getByText(COPY.suggestLink));
    expect(onSuggest).toHaveBeenCalled();
  });
});
