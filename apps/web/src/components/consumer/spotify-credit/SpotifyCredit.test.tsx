// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SpotifyCredit,
  SpotifyListCredit,
  SpotifyPageCredit,
  artistPhotoOnly,
} from '.';

afterEach(cleanup);

const PHOTO = 'https://i.scdn.co/image/abc';
const ART = 'https://venue.example/show.jpg';

describe('SpotifyCredit', () => {
  it('links to the artist on Spotify', () => {
    render(<SpotifyCredit artistId="4Z8W4fKeB5YxbusRsdQVPb" />);
    expect(screen.getByRole('link').getAttribute('href')).toBe(
      'https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb',
    );
  });

  it('keeps the credit, unlinked, when the artist id is unknown', () => {
    render(<SpotifyCredit artistId={null} />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByTestId('spotify-credit').textContent).toBe('Photo');
  });
});

describe('SpotifyListCredit', () => {
  it('draws one credit when any row falls back to a Spotify photo', () => {
    render(
      <SpotifyListCredit
        items={[
          { imageUrl: ART, artistPhotoUrl: PHOTO },
          { imageUrl: null, artistPhotoUrl: PHOTO },
          { photoUrl: PHOTO },
        ]}
      />,
    );
    expect(screen.getAllByTestId('spotify-list-credit')).toHaveLength(1);
  });

  it('draws nothing when every show has its own artwork or no photo', () => {
    render(
      <SpotifyListCredit
        items={[
          { imageUrl: ART, artistPhotoUrl: PHOTO },
          { imageUrl: null, artistPhotoUrl: null },
        ]}
      />,
    );
    expect(screen.queryByTestId('spotify-list-credit')).toBeNull();
  });

  it('credits a Concerts row even when the show has artwork', () => {
    const show = { imageUrl: ART, artistPhotoUrl: PHOTO };
    render(<SpotifyListCredit items={[artistPhotoOnly(show)]} />);
    expect(screen.queryByTestId('spotify-list-credit')).not.toBeNull();
  });
});

describe('SpotifyPageCredit', () => {
  const row = { imageUrl: null, artistPhotoUrl: PHOTO };

  it('draws one linked credit for the page photo and its rows', () => {
    render(<SpotifyPageCredit page={row} artistId="abc" items={[row]} />);
    expect(screen.getByRole('link').textContent).toBe('Photos');
    expect(screen.queryByTestId('spotify-list-credit')).toBeNull();
  });

  it('says one photo when no row draws one', () => {
    render(<SpotifyPageCredit page={row} artistId="abc" items={[]} />);
    expect(screen.getByRole('link').textContent).toBe('Photo');
  });

  it('credits the rows alone when the show has its own artwork', () => {
    render(
      <SpotifyPageCredit
        page={{ imageUrl: ART, artistPhotoUrl: PHOTO }}
        artistId="abc"
        items={[row]}
      />,
    );
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByTestId('spotify-list-credit')).not.toBeNull();
  });

  it('draws nothing when no Spotify photo is on the page', () => {
    const { container } = render(
      <SpotifyPageCredit page={{ imageUrl: ART }} artistId="abc" items={[]} />,
    );
    expect(container.innerHTML).toBe('');
  });
});
