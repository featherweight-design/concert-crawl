import { describe, expect, it } from 'vitest';
import {
  EMPTY_MISSING_SHOW,
  buildMissingShowPayload,
  mountainToday,
  normalizeLink,
  validateMissingShow,
} from './missing-show';

const VENUE = '3f1a9c62-8d4b-4e17-9f2a-1b6c7d8e9f01';
const TODAY = '2026-12-01';
const filled = {
  venueId: VENUE,
  artist: ' Fontaines D.C. ',
  date: '2026-12-05',
  link: '',
};

describe('mountainToday', () => {
  it('reads the Mountain calendar day, not the UTC one', () => {
    // 03:00 UTC on the 2nd is still the evening of the 1st in Denver.
    expect(mountainToday(new Date('2026-12-02T03:00:00Z'))).toBe('2026-12-01');
  });
});

describe('normalizeLink', () => {
  it.each([
    ['dice.fm/event/x', 'https://dice.fm/event/x'],
    ['  http://venue.com/a ', 'http://venue.com/a'],
  ])('accepts %s', (raw, out) => {
    expect(normalizeLink(raw)).toBe(out);
  });

  it.each(['', 'javascript:alert(1)', 'ftp://a.com/x', 'localhost', 'a b'])(
    'rejects %j',
    (raw) => {
      expect(normalizeLink(raw)).toBeNull();
    },
  );

  it('rejects a link past the API cap', () => {
    expect(normalizeLink(`https://a.com/${'x'.repeat(2048)}`)).toBeNull();
  });
});

describe('validateMissingShow', () => {
  it('flags every empty required field', () => {
    expect(validateMissingShow(EMPTY_MISSING_SHOW, TODAY)).toEqual({
      venue: 'required',
      artist: 'required',
      date: 'required',
    });
  });

  it('passes a filled form with no link', () => {
    expect(validateMissingShow(filled, TODAY)).toEqual({});
  });

  it('allows today and flags a past date', () => {
    expect(validateMissingShow({ ...filled, date: TODAY }, TODAY)).toEqual({});
    expect(
      validateMissingShow({ ...filled, date: '2026-11-30' }, TODAY),
    ).toEqual({ date: 'past' });
  });

  it('flags a bad link only when one was typed', () => {
    expect(validateMissingShow({ ...filled, link: 'nope' }, TODAY)).toEqual({
      link: 'invalid',
    });
  });

  it('treats a whitespace artist as empty', () => {
    expect(validateMissingShow({ ...filled, artist: '   ' }, TODAY)).toEqual({
      artist: 'required',
    });
  });
});

describe('buildMissingShowPayload', () => {
  it('trims the artist and leaves the link out when empty', () => {
    expect(buildMissingShowPayload(filled)).toEqual({
      venueId: VENUE,
      artist: 'Fontaines D.C.',
      eventDate: '2026-12-05',
    });
  });

  it('carries a normalized link', () => {
    expect(
      buildMissingShowPayload({ ...filled, link: 'dice.fm/e/1' })?.link,
    ).toBe('https://dice.fm/e/1');
  });

  it('is null without a venue', () => {
    expect(buildMissingShowPayload(EMPTY_MISSING_SHOW)).toBeNull();
  });
});
