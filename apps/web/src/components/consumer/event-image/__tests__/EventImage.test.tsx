// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';

import { EventImage } from '../EventImage';

afterEach(cleanup);

// The fallback is an inline SVG that also carries role="img", so these assert
// on the <img> element itself rather than the role.
const photo = (root: HTMLElement) => root.querySelector('img');

describe('<EventImage />', () => {
  it('falls back to identity art when the photo fails', () => {
    const { container } = render(
      <EventImage src="https://example.test/a.jpg" alt="Show A" />,
    );
    const img = photo(container);
    expect(img).not.toBeNull();
    fireEvent.error(img!);
    expect(photo(container)).toBeNull();
  });

  // React reuses an instance when a list re-renders the same position with a
  // different event, so a failure must not outlive the URL that caused it.
  it('retries when the photo url changes', () => {
    const { container, rerender } = render(
      <EventImage src="https://example.test/a.jpg" alt="Show A" />,
    );
    fireEvent.error(photo(container)!);
    expect(photo(container)).toBeNull();

    rerender(<EventImage src="https://example.test/b.jpg" alt="Show B" />);

    expect(photo(container)?.getAttribute('src')).toBe(
      'https://example.test/b.jpg',
    );
  });

  const venue = 'https://example.test/venue.jpg';
  const portrait = 'https://example.test/artist.jpg';
  const srcOf = (root: HTMLElement) => photo(root)?.getAttribute('src') ?? null;

  it('prefers the event image over the artist photo', () => {
    const { container } = render(
      <EventImage src={venue} artistPhotoUrl={portrait} alt="Show A" />,
    );
    expect(srcOf(container)).toBe(venue);
  });

  it('uses the artist photo when there is no event image', () => {
    const { container } = render(
      <EventImage src={null} artistPhotoUrl={portrait} alt="Show A" />,
    );
    expect(srcOf(container)).toBe(portrait);
  });

  it('falls to identity art when neither source is present', () => {
    const { container } = render(
      <EventImage src={null} artistPhotoUrl={null} alt="Show A" />,
    );
    expect(photo(container)).toBeNull();
  });

  // A 404 on the venue image is the common case the chain exists for — it must
  // not skip past real imagery straight to the placeholder.
  it('walks from a failed event image to the artist photo, then identity art', () => {
    const { container } = render(
      <EventImage src={venue} artistPhotoUrl={portrait} alt="Show A" />,
    );
    fireEvent.error(photo(container)!);
    expect(srcOf(container)).toBe(portrait);

    fireEvent.error(photo(container)!);
    expect(photo(container)).toBeNull();
  });

  it('retries the whole chain when the event changes', () => {
    const { container, rerender } = render(
      <EventImage src={venue} artistPhotoUrl={portrait} alt="Show A" />,
    );
    fireEvent.error(photo(container)!);
    fireEvent.error(photo(container)!);
    expect(photo(container)).toBeNull();

    rerender(
      <EventImage
        src="https://example.test/b.jpg"
        artistPhotoUrl={portrait}
        alt="Show B"
      />,
    );

    expect(srcOf(container)).toBe('https://example.test/b.jpg');
  });

  // B+ loading state: an unloaded tile shows the skeleton block, never an
  // empty pale box.
  const skeleton = (root: HTMLElement) =>
    root.querySelector('[data-testid="event-image-skeleton"]');

  it('shows the skeleton until the photo loads', () => {
    const { container } = render(<EventImage src={venue} alt="Show A" />);
    expect(skeleton(container)).not.toBeNull();
    fireEvent.load(photo(container)!);
    expect(skeleton(container)).toBeNull();
  });

  it('brings the skeleton back for a new url on a reused instance', () => {
    const { container, rerender } = render(
      <EventImage src={venue} alt="Show A" />,
    );
    fireEvent.load(photo(container)!);
    expect(skeleton(container)).toBeNull();

    rerender(<EventImage src="https://example.test/b.jpg" alt="Show B" />);
    expect(skeleton(container)).not.toBeNull();
  });

  it('drops the skeleton for identity art once the chain runs out', () => {
    const { container } = render(<EventImage src={venue} alt="Show A" />);
    fireEvent.error(photo(container)!);
    expect(photo(container)).toBeNull();
    expect(skeleton(container)).toBeNull();
  });

  // An image that settled before hydration never fires onLoad or onError into
  // React, so the ref has to read its state.
  describe('an image that settled before hydration', () => {
    const settle = (naturalWidth: number) => {
      const proto = HTMLImageElement.prototype;
      const complete = vi.spyOn(proto, 'complete', 'get').mockReturnValue(true);
      const width = vi
        .spyOn(proto, 'naturalWidth', 'get')
        .mockReturnValue(naturalWidth);
      return () => {
        complete.mockRestore();
        width.mockRestore();
      };
    };

    it('drops the skeleton for one that already painted', () => {
      const restore = settle(640);
      try {
        const { container } = render(<EventImage src={venue} alt="Show A" />);
        expect(srcOf(container)).toBe(venue);
        expect(skeleton(container)).toBeNull();
      } finally {
        restore();
      }
    });

    it('walks the chain for one that already failed', () => {
      const restore = settle(0);
      try {
        const { container } = render(
          <EventImage src={venue} artistPhotoUrl={portrait} alt="Show A" />,
        );
        // Both sources settled broken, so the chain ends at identity art and
        // no skeleton is left standing.
        expect(photo(container)).toBeNull();
        expect(skeleton(container)).toBeNull();
      } finally {
        restore();
      }
    });

    // Firefox reports naturalWidth 0 for a loaded SVG with no intrinsic size,
    // so a zero width asks decode() before it gives the image up.
    const withDecode = (decode: () => Promise<void>) => {
      Object.defineProperty(HTMLImageElement.prototype, 'decode', {
        value: decode,
        configurable: true,
      });
      return () => {
        Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
      };
    };

    it('keeps a zero-width image that decodes', async () => {
      const restore = settle(0);
      const restoreDecode = withDecode(() => Promise.resolve());
      try {
        const { container } = render(
          <EventImage src={venue} artistPhotoUrl={portrait} alt="Show A" />,
        );
        await waitFor(() => expect(skeleton(container)).toBeNull());
        expect(srcOf(container)).toBe(venue);
      } finally {
        restoreDecode();
        restore();
      }
    });

    it('walks the chain for a zero-width image that will not decode', async () => {
      const restore = settle(0);
      const restoreDecode = withDecode(() => Promise.reject(new Error('x')));
      try {
        const { container } = render(
          <EventImage src={venue} artistPhotoUrl={portrait} alt="Show A" />,
        );
        await waitFor(() => expect(photo(container)).toBeNull());
      } finally {
        restoreDecode();
        restore();
      }
    });
  });
  // B+ addendum 14, 3d: the generated art sits behind the image and the image
  // fades in over it, in place of the loading skeleton.
  describe('with artBehind', () => {
    it('draws the art, no skeleton, and fades the photo in on load', () => {
      const { container, queryByTestId } = render(
        <EventImage src="https://example.test/a.jpg" alt="Show A" artBehind />,
      );
      expect(queryByTestId('event-image-art')).not.toBeNull();
      expect(queryByTestId('event-image-skeleton')).toBeNull();
      const img = photo(container)!;
      expect(img.style.opacity).toBe('0');
      fireEvent.load(img);
      expect(photo(container)!.style.opacity).toBe('1');
    });

    it('shows the art alone, at hero scale, when there is no image', () => {
      const count = (props: Partial<Parameters<typeof EventImage>[0]>) => {
        const { container } = render(
          <EventImage src={null} alt="Show A" artist="Show A" {...props} />,
        );
        const total = container.querySelectorAll('*').length;
        cleanup();
        return total;
      };
      const hero = count({ identityScale: 'hero' });
      const tile = count({ identityScale: 'tile' });
      expect(hero).not.toBe(tile);
      // Even asked for the tile scale, artBehind draws the hero art.
      expect(count({ artBehind: true, identityScale: 'tile' })).toBe(hero);
    });

    it('keeps the skeleton and no art layer by default', () => {
      const { queryByTestId } = render(
        <EventImage src="https://example.test/a.jpg" alt="Show A" />,
      );
      expect(queryByTestId('event-image-skeleton')).not.toBeNull();
      expect(queryByTestId('event-image-art')).toBeNull();
    });
  });
});
