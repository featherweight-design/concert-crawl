import { describe, expect, it } from 'vitest';
import { statedAges } from './stated-ages';

describe('statedAges', () => {
  it.each([
    ['Campground', 'Doors 7pm. Ages 21 and up.', '21+'],
    ['Gimme Gimme Disco (18+)', null, '18+'],
    ['Housewife', '21+ only', '21+'],
    ['Family Show', 'All ages welcome', 'All Ages'],
    ['MC4D', 'This event is 21+ - valid ID must be present', '21+'],
    ['Begging for Sax II - 18+ ', null, '18+'],
    ['Conrad Taylor', '360 In The Round; Ages 18 and up', '18+'],
    ['Andrew McMahon', 'All Ages | Rain or Shine Doors: 5PM', 'All Ages'],
    ['Slowdive', '21+ only. They have won fans of all ages.', '21+'],
    ['Slowdive', 'This is not an all ages show. 21+', '21+'],
    ['Slowdive', '18+, 21+ balcony', '18+'],
  ])('reads %s', (title, description, ages) => {
    expect(statedAges(title, description)).toBe(ages);
  });

  it.each([
    ['Swervedriver', null],
    ['Swervedriver', 'With support from The Veldt. 18 songs, 21 players.'],
    ['Swervedriver', 'All ages. 21+ to drink.'],
    ['Blink-182', 'Tickets $21+ fees'],
    ['Blink-182', 'Tickets $15-18+ fees, or $ 18+ at the door'],
    ['Blink-182', 'Sold 21+ million records'],
    ['Slowdive', 'Moved to Seattle at the age of 16 and moved on'],
  ])('claims nothing when the listing says nothing: %s, %s', (title, text) => {
    expect(statedAges(title, text)).toBeNull();
  });
});
