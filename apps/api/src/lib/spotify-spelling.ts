import { normalizeArtistName } from '@concert-crawl/types';

const fold = (name: string): string => normalizeArtistName(name).trim();

/**
 * The name to write when Spotify spells a matched artist differently, or null
 * to leave the row alone.
 *
 * The act styles its own name on Spotify, so its spelling wins over a venue's:
 * `almost monday` stays lowercase however a venue bills it, and `mvtant`
 * becomes `MVTANT`. Only casing, accents and spacing are taken. A Spotify name
 * that reads differently (`Earth, Wind & Fire` for `earth, wind`) is left for a
 * person, and a name an admin set by hand is never touched.
 */
export const spotifySpelling = (
  row: { name: string; nameLockedAt: Date | null },
  spotifyName: string | null | undefined,
): string | null => {
  const spelled = spotifyName?.trim() ?? '';
  if (row.nameLockedAt !== null || spelled === '' || spelled === row.name) {
    return null;
  }
  return fold(spelled) === fold(row.name) ? spelled : null;
};
