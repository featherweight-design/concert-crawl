import { describe, expect, it } from 'vitest';
import { spotifySpelling } from './spotify-spelling.js';

const unlocked = (name: string) => ({ name, nameLockedAt: null });

describe('spotifySpelling', () => {
  it.each([
    ['Almost Monday', 'almost monday'],
    ['mvtant', 'MVTANT'],
    ['me n u', 'me n ü'],
    ['Book Of Love', 'Book of Love'],
  ])('respells %s as %s', (stored, spotify) => {
    expect(spotifySpelling(unlocked(stored), spotify)).toBe(spotify);
  });

  it.each([
    ['earth, wind', 'Earth, Wind & Fire'],
    ['Beatles', 'The Beatles'],
    ['almost monday', 'almost monday'],
    ['almost monday', '  '],
    ['almost monday', null],
  ])('leaves %s alone when Spotify says %s', (stored, spotify) => {
    expect(spotifySpelling(unlocked(stored), spotify)).toBeNull();
  });

  it('never touches a name an admin locked', () => {
    const row = { name: 'Almost Monday', nameLockedAt: new Date() };
    expect(spotifySpelling(row, 'almost monday')).toBeNull();
  });
});
