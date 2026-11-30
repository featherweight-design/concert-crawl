import { describe, expect, it } from 'vitest';
import { arcFontFraction, fitArtistName } from '../arc';

describe('fitArtistName', () => {
  it('uppercases and keeps a name of 24 or fewer', () => {
    expect(fitArtistName('Khruangbin')).toBe('KHRUANGBIN');
    expect(fitArtistName('x'.repeat(24))).toBe('X'.repeat(24));
  });

  it('cuts a longer name at the last space before character 23', () => {
    expect(fitArtistName('Wolfgang Amadeus Mozart Orchestra')).toBe(
      'WOLFGANG AMADEUS…',
    );
  });

  it('cuts mid-word only when one word is longer than 23', () => {
    expect(fitArtistName('Pneumonoultramicroscopicsilicovolcano')).toBe(
      'PNEUMONOULTRAMICROSCOPI…',
    );
  });
});

describe('arcFontFraction', () => {
  it('is 7.5% up to 18 characters', () => {
    expect(arcFontFraction(1)).toBeCloseTo(0.075);
    expect(arcFontFraction(18)).toBeCloseTo(0.075);
  });

  it('shrinks to fit from 19 and never goes below 5.5%', () => {
    expect(arcFontFraction(24)).toBeCloseTo(0.075 * (18 / 24));
    expect(arcFontFraction(24)).toBeGreaterThanOrEqual(0.055);
    expect(arcFontFraction(60)).toBeCloseTo(0.055);
  });
});

describe('fitArtistName by code point', () => {
  it('never splits an astral character when it cuts', () => {
    const name = `${'A'.repeat(22)}😀😀 tail`;
    const fitted = fitArtistName(name);
    expect(fitted).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u);
    expect(Array.from(fitted).length).toBeLessThanOrEqual(24);
  });
});
