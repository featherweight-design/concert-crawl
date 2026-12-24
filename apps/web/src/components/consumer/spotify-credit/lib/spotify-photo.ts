/** The image fields of any payload that can fall back to an artist photo. */
export interface PhotoSources {
  /** The show's own artwork, which is drawn first. */
  imageUrl?: string | null | undefined;
  artistPhotoUrl?: string | null | undefined;
  /** The same photo on the payloads that describe an artist. */
  photoUrl?: string | null | undefined;
}

/**
 * Whether this draws a Spotify photo. Every stored artist photo comes from
 * Spotify, and a show's own artwork is always drawn ahead of it.
 */
export const drawsSpotifyPhoto = ({
  imageUrl,
  artistPhotoUrl,
  photoUrl,
}: PhotoSources): boolean => !imageUrl && Boolean(artistPhotoUrl || photoUrl);

/**
 * For Concerts surfaces, which file a night under who played it and draw the
 * artist's photo even when the show has artwork.
 */
export const artistPhotoOnly = ({
  artistPhotoUrl,
}: Pick<PhotoSources, 'artistPhotoUrl'>): PhotoSources => ({ artistPhotoUrl });
