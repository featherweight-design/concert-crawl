// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { render } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import { VENUE_GLYPH_KEYS } from './definitions/glyphs';
import {
  VENUE_SLUG_GLYPHS,
  venueGlyphKey,
} from './definitions/venue-glyph-keys';
import { VenueGlyph } from './VenueGlyph';
import { VenueTile } from './VenueTile';

/**
 * The web app doesn't depend on `@concert-crawl/db`, so the drift check reads
 * the venue slugs straight out of the seed's `SEED_VENUES` block.
 */
function seedVenueSlugs(): string[] {
  const seed = readFileSync(
    path.resolve(__dirname, '../../../../../../packages/db/seed.ts'),
    'utf8',
  );
  const block = /export const SEED_VENUES[\s\S]*?\n\];/.exec(seed)?.[0] ?? '';
  return [...block.matchAll(/slug: '([a-z0-9-]+)'/g)].map((match) => match[1]!);
}

/** Onboarded straight to prod, so the seed never had them (checked 2026-11-10). */
const PROD_ONLY_SLUGS = ['ball-arena', 'the-black-box', 'the-church-nightclub'];

describe('venue slug to glyph map', () => {
  it('gives every seed venue a glyph', () => {
    const slugs = seedVenueSlugs();
    // A seed format the extraction can't read would shrink this silently.
    expect(slugs.length).toBeGreaterThanOrEqual(18);
    expect(slugs.filter((slug) => venueGlyphKey(slug) === null)).toEqual([]);
  });

  it('gives the prod-only venues a glyph', () => {
    for (const slug of PROD_ONLY_SLUGS) {
      expect(venueGlyphKey(slug)).not.toBeNull();
    }
  });

  it('uses every glyph exactly once', () => {
    expect(Object.values(VENUE_SLUG_GLYPHS).sort()).toEqual(
      [...VENUE_GLYPH_KEYS].sort(),
    );
  });

  it('returns null for an unknown slug, including Object prototype keys', () => {
    expect(venueGlyphKey('a-venue-we-add-later')).toBeNull();
    expect(venueGlyphKey('constructor')).toBeNull();
  });
});

describe('VenueTile', () => {
  it('draws the glyph for a known venue', () => {
    const { container } = render(
      <VenueTile slug="red-rocks-amphitheatre" name="Red Rocks Amphitheatre" />,
    );
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('data-venue-tile')).toBe('redrocks');
    expect(svg?.querySelectorAll('path').length).toBeGreaterThan(0);
  });

  it('draws a neutral glyphless tile for a venue with no glyph', () => {
    const { container } = render(
      <VenueTile slug="new-venue" name="The New Room" />,
    );
    const tile = container.querySelector('[data-venue-tile]');
    expect(tile?.getAttribute('data-venue-tile')).toBe('fallback');
    expect(tile?.getAttribute('aria-hidden')).toBe('true');
    expect(tile?.getAttribute('viewBox')).toBe('0 0 96 96');
    const rect = tile?.querySelector('rect');
    expect(rect?.getAttribute('rx')).toBe('22.2');
    expect(rect?.getAttribute('fill')).toBe('#11162E');
    expect(tile?.querySelector('path')).toBeNull();
  });

  it('keeps the glyph ground the art was drawn on, whatever the theme', () => {
    const { container } = render(<VenueTile slug="hi-dive" name="Hi-Dive" />);
    expect(container.querySelector('rect')?.getAttribute('fill')).toBe(
      '#11162E',
    );
  });

  it('keeps the 1.6-unit edge by default', () => {
    const { container } = render(<VenueTile slug="hi-dive" name="Hi-Dive" />);
    const rect = container.querySelector('rect');
    expect(rect?.getAttribute('stroke-width')).toBe('1.6');
    expect(rect?.getAttribute('rx')).toBe('22.2');
  });

  it('renders a 1.2px edge at 30px when edgeWeight is 1.2', () => {
    const { container } = render(
      <VenueTile slug="hi-dive" name="Hi-Dive" size={30} edgeWeight={1.2} />,
    );
    const rect = container.querySelector('rect');
    const units = Number(rect?.getAttribute('stroke-width'));
    expect((units * 30) / 96).toBeCloseTo(1.2, 5);
    expect(Number(rect?.getAttribute('rx')) * (30 / 96)).toBeCloseTo(6.6, 5);
  });

  it('is decorative by default', () => {
    const { container } = render(<VenueTile slug="hi-dive" name="Hi-Dive" />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('role')).toBeNull();
  });

  it('names the venue when labelled', () => {
    const { getByRole } = render(
      <VenueTile slug="hi-dive" name="Hi-Dive" labelled />,
    );
    expect(getByRole('img', { name: 'Hi-Dive' })).toBeTruthy();
  });

  it('gives each tile its own gradient ids', () => {
    const { container } = render(
      <>
        <VenueTile slug="hi-dive" name="Hi-Dive" />
        <VenueTile slug="hi-dive" name="Hi-Dive" />
      </>,
    );
    const ids = [...container.querySelectorAll('linearGradient')].map(
      (gradient) => gradient.id,
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('strokes each shape in its own neon colour when multicolour', () => {
    const flat = render(<VenueTile slug="ogden-theatre" name="Ogden" />);
    const flatStrokes = [...flat.container.querySelectorAll('g g > *')].map(
      (shape) => shape.getAttribute('stroke'),
    );
    flat.unmount();
    const neon = render(
      <VenueTile slug="ogden-theatre" name="Ogden" multicolour />,
    );
    const neonStrokes = [...neon.container.querySelectorAll('g g > *')]
      .map((shape) => shape.getAttribute('stroke'))
      .filter((stroke) => stroke !== null && stroke !== 'none');
    expect(neonStrokes.length).toBeGreaterThan(0);
    expect(neonStrokes.every((stroke) => /^#/.test(stroke ?? ''))).toBe(true);
    expect(flatStrokes.every((stroke) => stroke === null)).toBe(true);
  });
});

describe('VenueGlyph', () => {
  it('fills the Bluebird bird and strokes everything else', () => {
    const { container } = render(<VenueGlyph glyphKey="bluebird" />);
    const path = container.querySelector('path');
    expect(path?.getAttribute('stroke')).toBe('none');
    expect(path?.getAttribute('fill')).toMatch(/^url\(#/);
  });

  it('draws circles for the Church rose window', () => {
    const { container } = render(<VenueGlyph glyphKey="church" />);
    expect(container.querySelectorAll('circle').length).toBe(8);
  });

  const CUSTOM =
    '<svg viewBox="0 0 24 24" fill="none"><path d="M4 20 L12 4 L20 20" onclick="x()"/></svg>';

  it('draws a venue outside the set from its glyph_svg, parsed rather than injected', () => {
    const { container } = render(
      <VenueGlyph
        glyphKey={null}
        glyphSvg='<svg viewBox="0 0 24 24" fill="none"><path d="M4 20 L12 4 L20 20"/><circle cx="12" cy="14" r="2"/></svg>'
      />,
    );
    const glyph = container.querySelector('[data-venue-glyph="custom"]');
    expect(glyph?.getAttribute('stroke')).toBe('currentColor');
    expect(glyph?.getAttribute('stroke-width')).toBe('1.6');
    expect(container.querySelector('path')?.getAttribute('d')).toBe(
      'M4 20 L12 4 L20 20',
    );
    expect(container.querySelectorAll('circle').length).toBe(1);
  });

  it('renders nothing for a glyph_svg that fails the style check, or none', () => {
    expect(
      render(<VenueGlyph glyphKey={null} glyphSvg={CUSTOM} />).container
        .innerHTML,
    ).toBe('');
    expect(render(<VenueGlyph glyphKey={null} />).container.innerHTML).toBe('');
  });

  it('draws the venue’s own icon, over the one drawn for its slug', () => {
    const { container } = render(
      <VenueTile
        slug="red-rocks-amphitheatre"
        name="Red Rocks"
        glyphSvg='<svg viewBox="0 0 24 24"><path d="M4 12h16"/></svg>'
      />,
    );
    const tile = container.querySelector('svg');
    expect(tile?.getAttribute('data-venue-tile')).toBe('custom');
    expect(tile?.querySelectorAll('path')).toHaveLength(1);
  });

  it('keeps the drawn tile when an own icon fails the style check', () => {
    const { container } = render(
      <VenueTile
        slug="red-rocks-amphitheatre"
        name="Red Rocks"
        glyphSvg="<svg><script>1</script></svg>"
      />,
    );
    expect(
      container.querySelector('svg')?.getAttribute('data-venue-tile'),
    ).toBe('redrocks');
  });
});
