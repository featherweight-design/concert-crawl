// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { VenueHero } from './VenueHero';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
}));

afterEach(cleanup);

describe('VenueHero', () => {
  it('draws the neon glyph for a venue with one', () => {
    const { container } = render(
      <VenueHero slug="the-church-nightclub" name="The Church Nightclub" />,
    );
    expect(
      container.querySelector('[data-venue-neon="church"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('svg[data-venue-glyph="church"]'),
    ).not.toBeNull();
  });

  it('draws the phone sign at about 140pt (addendum 5 item 11), and the desktop sign at its own size', () => {
    const { container } = render(
      <VenueHero slug="the-church-nightclub" name="The Church Nightclub" />,
    );
    const glyph = container.querySelector(
      'svg[data-venue-glyph="church"]',
    ) as SVGElement;
    // The svg is 28 glyph units across, so a 140pt grid is a 163pt svg.
    expect(glyph.style.getPropertyValue('--vn-size')).toBe('163px');
    expect(glyph.style.getPropertyValue('--vn-size-sm')).toBe('245px');
  });

  it('keeps the identity art for a venue without one', () => {
    const { container } = render(
      <VenueHero slug="new-room-denver" name="New Room" />,
    );
    expect(container.querySelector('[data-venue-neon]')).toBeNull();
    // Scoped to the identity wrapper: the BackChip's own chevron svg would
    // satisfy a page-wide query even with the fallback art gone.
    expect(
      container.querySelector('[data-testid="venue-hero-identity"]')
        ?.childElementCount,
    ).toBeGreaterThan(0);
  });

  const OWN =
    '<svg viewBox="0 0 24 24"><path d="M4 12h16"/><circle cx="12" cy="12" r="6"/></svg>';

  it('hangs the venue’s own icon in the backdrop picked for it, over any drawn sign', () => {
    const { container } = render(
      <VenueHero
        slug="the-church-nightclub"
        name="The Church Nightclub"
        glyphSvg={OWN}
        heroSetting="gallery"
      />,
    );
    const art = container.querySelector('[data-venue-neon]');
    expect(art).toHaveAttribute('data-venue-neon', 'custom');
    expect(art).toHaveAttribute('data-venue-setting', 'gallery');
    const glyph = container.querySelector<SVGElement>(
      'svg[data-venue-glyph="custom"]',
    );
    expect(glyph?.style.getPropertyValue('--vn-size-sm')).toBe('245px');
    expect(glyph?.querySelectorAll('path')).toHaveLength(1);
  });

  it.each([
    ['new-room-denver', 'street'],
    ['red-rocks-amphitheatre', 'outdoor'],
  ])('hangs an icon with no backdrop picked for %s in %s', (slug, setting) => {
    const { container } = render(
      <VenueHero slug={slug} name="Room" glyphSvg={OWN} />,
    );
    expect(
      container.querySelector('[data-venue-neon="custom"]'),
    ).toHaveAttribute('data-venue-setting', setting);
  });

  it('moves a drawn sign to the backdrop picked for it', () => {
    const { container } = render(
      <VenueHero
        slug="the-church-nightclub"
        name="Church"
        heroSetting="club"
      />,
    );
    const art = container.querySelector('[data-venue-neon="church"]');
    expect(art).toHaveAttribute('data-venue-setting', 'club');
  });

  it('shows a picked backdrop with no icon, and drops an icon that fails the style check', () => {
    const { container, rerender } = render(
      <VenueHero slug="new-room-denver" name="New Room" heroSetting="arena" />,
    );
    expect(
      container.querySelector('[data-venue-setting="arena"]'),
    ).toBeVisible();
    expect(container.querySelector('[data-venue-glyph]')).toBeNull();
    rerender(
      <VenueHero
        slug="new-room-denver"
        name="New Room"
        glyphSvg="<svg><script>1</script></svg>"
      />,
    );
    expect(
      container.querySelector('[data-testid="venue-hero-identity"]'),
    ).not.toBeNull();
  });

  // Addendum 2 item 16: on Light the backdrop goes pale; the glyph is not
  // recoloured. The wash is gated on the Light theme alone.
  it('washes the backdrop pale on the Light theme only', () => {
    const { container } = render(
      <VenueHero slug="the-church-nightclub" name="The Church Nightclub" />,
    );
    const wash = container.querySelector(
      '[data-testid="venue-hero-light-wash"]',
    );
    expect(wash).not.toBeNull();
    expect(wash).toHaveClass('hidden', '[[data-theme=light]_&]:block');
    expect(wash?.getAttribute('style')).toContain('var(--bg) 45%');
    // The glyph is drawn in its own gradient, not a theme colour.
    expect(
      container
        .querySelector('svg[data-venue-glyph="church"]')
        ?.innerHTML.includes('var(--'),
    ).toBe(false);
  });
});
