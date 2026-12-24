import { SPOTIFY_ARTIST_URL, SPOTIFY_LOGO } from './definitions/constants';
import { SPOTIFY_CREDIT_COPY } from './definitions/copy';
import { drawsSpotifyPhoto, type PhotoSources } from './lib/spotify-photo';

const LOGO_SIZE = { width: SPOTIFY_LOGO.width, height: SPOTIFY_LOGO.height };

/** The logo is black on Light and white on every other theme. */
const Logo = () => (
  <>
    <img
      src={SPOTIFY_LOGO.onDark}
      alt={SPOTIFY_CREDIT_COPY.spotify}
      {...LOGO_SIZE}
      className="block [[data-theme=light]_&]:hidden"
    />
    <img
      src={SPOTIFY_LOGO.onLight}
      alt={SPOTIFY_CREDIT_COPY.spotify}
      {...LOGO_SIZE}
      className="hidden [[data-theme=light]_&]:block"
    />
  </>
);

const LINE_CLASS =
  'inline-flex min-h-11 items-center gap-2.5 whitespace-nowrap text-[11px] font-medium text-fg-muted no-underline';

interface SpotifyCreditProps {
  /** Null when we hold the photo but not the id: the credit is not a link. */
  artistId: string | null;
  /** The page draws other Spotify photos too, so the word is plural. */
  many?: boolean;
  className?: string;
}

/**
 * The credit for the page's own Spotify photo, linking to the artist on Spotify.
 * Their developer policy asks for the logo and a link back. It sits at the end
 * of the page, away from the photo, to stay out of the way.
 */
export const SpotifyCredit = ({
  artistId,
  many = false,
  className = 'mt-3',
}: SpotifyCreditProps) => {
  const line = (
    <>
      <span className="text-fg-muted">
        {many ? SPOTIFY_CREDIT_COPY.list : SPOTIFY_CREDIT_COPY.photo}
      </span>
      <Logo />
    </>
  );
  return (
    <div
      data-testid="spotify-credit"
      className={`flex justify-center ${className}`}
    >
      {artistId ? (
        <a
          href={`${SPOTIFY_ARTIST_URL}${encodeURIComponent(artistId)}`}
          target="_blank"
          rel="noopener noreferrer"
          className={`${LINE_CLASS} rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal`}
        >
          {line}
        </a>
      ) : (
        <span className={LINE_CLASS}>{line}</span>
      )}
    </div>
  );
};

/**
 * One credit under a list whose tiles are too small to carry their own. Draws
 * nothing unless one of `items` falls back to a Spotify photo. Each row leads
 * to a page with the full credit and link.
 */
export const SpotifyListCredit = ({
  items,
  className = 'mt-1',
}: {
  items: readonly PhotoSources[];
  className?: string;
}) =>
  items.some(drawsSpotifyPhoto) ? (
    <div
      data-testid="spotify-list-credit"
      className={`flex justify-center ${className}`}
    >
      <span className={LINE_CLASS}>
        {SPOTIFY_CREDIT_COPY.list}
        <Logo />
      </span>
    </div>
  ) : null;

/**
 * The one credit at the end of an event page. It covers the page's own photo
 * and the rows under it, and links to the artist when the page's photo is
 * Spotify's.
 */
export const SpotifyPageCredit = ({
  page,
  artistId,
  items,
}: {
  page: PhotoSources;
  artistId: string | null;
  items: readonly PhotoSources[];
}) =>
  drawsSpotifyPhoto(page) ? (
    <SpotifyCredit artistId={artistId} many={items.some(drawsSpotifyPhoto)} />
  ) : (
    <SpotifyListCredit items={items} />
  );
