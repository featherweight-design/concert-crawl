import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  isSuggestionCandidate,
  meetsSeriesRule,
  SERIES_SUGGESTION,
} from './series-suggestion.js';

const group = (over: { nights?: number; weekday?: number | null } = {}) => ({
  venueName: 'Hi-Dive',
  weekday: 7 as number | null,
  nights: 4,
  nextDate: '2026-12-06',
  ...over,
});

describe('series suggestion rule', () => {
  it('needs the minimum nights on one shared weekday', () => {
    expect(meetsSeriesRule(group())).toBe(true);
    expect(
      meetsSeriesRule(group({ nights: SERIES_SUGGESTION.minNights })),
    ).toBe(true);
    expect(
      meetsSeriesRule(group({ nights: SERIES_SUGGESTION.minNights - 1 })),
    ).toBe(false);
    expect(meetsSeriesRule(group({ weekday: null }))).toBe(false);
  });

  it('suggests only unresolved rows with no Spotify id', () => {
    const base = {
      canonicalName: 'sunday jazz jam',
      matchStatus: 'unmatched',
      spotifyArtistId: null,
    };
    expect(isSuggestionCandidate(base)).toBe(true);
    expect(isSuggestionCandidate({ ...base, matchStatus: 'ambiguous' })).toBe(
      true,
    );
    expect(isSuggestionCandidate({ ...base, matchStatus: 'matched' })).toBe(
      false,
    );
    expect(isSuggestionCandidate({ ...base, matchStatus: 'series' })).toBe(
      false,
    );
    expect(
      isSuggestionCandidate({ ...base, matchStatus: 'not_an_artist' }),
    ).toBe(false);
    expect(isSuggestionCandidate({ ...base, spotifyArtistId: 'sp1' })).toBe(
      false,
    );
  });

  it('imports no fetch helper and queues no crawl', () => {
    const source = readFileSync(
      new URL('./series-suggestion.ts', import.meta.url),
      'utf8',
    );
    const imports = source
      .split('\n')
      .filter((line) => /^\s*(import|\} from)/.test(line))
      .join('\n')
      .replaceAll('@concert-crawl/', '');
    expect(imports).not.toMatch(/fetch|crawl|http|axios|robots/i);
    expect(source).not.toMatch(/\bfetch\s*\(/);
  });
});
