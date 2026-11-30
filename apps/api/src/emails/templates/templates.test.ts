import { describe, expect, it } from 'vitest';

import {
  MAILING_ADDRESS,
  LEGAL_LINE,
  notificationsUrl,
  renderTextShell,
} from '../layout.js';
import { footerRows } from '../atoms.js';
import { ELECTRIC } from '../palette.js';
import { getTemplateRenderer } from '../registry.js';
import type { DigestEmailShow, RenderedEmail } from '../types.js';
import { renderSpotifyDigest } from './spotify-digest.js';

const WEEK_LABEL = 'Jul 17–23';

const DIGEST_SHOW: DigestEmailShow = {
  artist: 'Sleep Token',
  tourName: 'Even In Arcadia Tour',
  venue: 'Fillmore Auditorium',
  dateLabel: 'Thu, Jul 17',
  timeLabel: '8 PM',
  priceLabel: '$42',
  url: 'https://concertcrawl.app/events/sample-1',
  imageUrl: 'https://images.example/sleep-token.jpg',
  genreBucket: 'metal',
  watching: false,
  soldOut: false,
};

const digestShows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    ...DIGEST_SHOW,
    artist: `Artist ${i + 1}`,
    url: `https://concertcrawl.app/events/sample-${i + 1}`,
  }));

// Bounds relaxed for the #783 branded voice — subjects and preheaders are more
// conversational than the old system's terse lines. The footer now reads
// "Turn off {family} emails" (per-family unsubscribe), not "Manage emails".
const assertShellContract = (rendered: RenderedEmail): void => {
  expect(rendered.subject.length).toBeGreaterThanOrEqual(20);
  expect(rendered.subject.length).toBeLessThanOrEqual(65);
  expect(rendered.preheader.length).toBeGreaterThanOrEqual(40);
  expect(rendered.preheader.length).toBeLessThanOrEqual(120);
  expect(rendered.subject).not.toMatch(/\p{Extended_Pictographic}/u);
  expect(rendered.subject).not.toMatch(/\[concert crawl\]/i);
  expect(rendered.html).toContain('<!doctype html>');
  expect(rendered.html).toContain('Turn off');
  expect(rendered.text).toContain(LEGAL_LINE);
};

describe('shell contract across all templates', () => {
  const renderedEmails: [string, RenderedEmail][] = [
    [
      'spotify_digest',
      renderSpotifyDigest({
        shows: digestShows(6),
        tastePicks: [],
        unsubscribeUrl: 'https://api.example.com/v1/email/unsubscribe?x=y',
        weekLabel: WEEK_LABEL,
      }),
    ],
    [
      'spotify_digest (zero week)',
      renderSpotifyDigest({
        shows: [],
        tastePicks: digestShows(2),
        unsubscribeUrl: null,
        weekLabel: WEEK_LABEL,
      }),
    ],
  ];

  it.each(renderedEmails)(
    '%s meets subject/preheader/html/text requirements',
    (_key, rendered) => {
      assertShellContract(rendered);
    },
  );
});

describe('registry', () => {
  it('returns a renderer for each live template', () => {
    expect(getTemplateRenderer('spotify_digest')).toBeTypeOf('function');
  });
});

describe('spotify_digest (#763 §8.2)', () => {
  it('features at most 5 shows and collapses the rest into "+N more"', () => {
    const rendered = renderSpotifyDigest({
      shows: digestShows(7),
      tastePicks: [],
      unsubscribeUrl: null,
      weekLabel: WEEK_LABEL,
    });
    expect(rendered.subject).toContain('7 shows');
    expect(rendered.html).toContain('Artist 5');
    expect(rendered.html).not.toContain('Artist 6');
    expect(rendered.html).toContain('+2 more this week');
    expect(rendered.text).toContain('+2 more this week');
  });

  it('omits the "+N more" link when 5 or fewer shows match', () => {
    const rendered = renderSpotifyDigest({
      shows: digestShows(3),
      tastePicks: [],
      unsubscribeUrl: null,
      weekLabel: WEEK_LABEL,
    });
    expect(rendered.html).not.toContain('more this week');
    expect(rendered.text).not.toContain('more this week');
  });

  it('uses singular copy for a one-show week', () => {
    const rendered = renderSpotifyDigest({
      shows: digestShows(1),
      tastePicks: [],
      unsubscribeUrl: null,
      weekLabel: WEEK_LABEL,
    });
    expect(rendered.subject).toBe('1 show this week by an artist you follow');
    expect(rendered.text).toContain('1 show by an artist you follow.');
    expect(rendered.html).toContain('1 show');
  });

  it('renders the zero-week light variant with up to 2 taste picks', () => {
    const rendered = renderSpotifyDigest({
      shows: [],
      tastePicks: digestShows(3),
      unsubscribeUrl: null,
      weekLabel: WEEK_LABEL,
    });
    expect(rendered.html).toContain('A quiet one for your artists.');
    expect(rendered.html).toContain('Based on your taste');
    expect(rendered.html).toContain('Artist 2');
    expect(rendered.html).not.toContain('Artist 3');
  });

  // The zero variant used to exist only in the HTML branch's full form: the
  // plain-text intro dropped the masthead line the non-zero branch carries,
  // so a text-only client got a headerless email nobody ever looked at.
  it('renders the zero-week variant in the plain-text part too', () => {
    const rendered = renderSpotifyDigest({
      shows: [],
      tastePicks: digestShows(2),
      unsubscribeUrl: null,
      weekLabel: WEEK_LABEL,
    });
    for (const line of [
      `CONCERT CRAWL: This week in Denver · ${WEEK_LABEL}`,
      'A quiet one for your artists.',
      'BASED ON YOUR TASTE',
      'Artist 1',
      'Artist 2',
    ]) {
      expect(rendered.text).toContain(line);
    }
    expect(rendered.html).toContain('This week in Denver');
  });

  // PR 9 generalized the digest to every follow source. Naming Spotify would
  // make it read as a lie to a native follower who never connected it.
  it('names no follow source in either part', () => {
    for (const rendered of [
      renderSpotifyDigest({
        shows: digestShows(2),
        tastePicks: [],
        unsubscribeUrl: null,
        weekLabel: WEEK_LABEL,
      }),
      renderSpotifyDigest({
        shows: [],
        tastePicks: digestShows(2),
        unsubscribeUrl: null,
        weekLabel: WEEK_LABEL,
      }),
    ]) {
      expect(rendered.html).not.toContain('Spotify');
      expect(rendered.text).not.toContain('Spotify');
      expect(rendered.subject).not.toContain('Spotify');
    }
  });

  it('explains the send in both parts without naming a source', () => {
    const rendered = renderSpotifyDigest({
      shows: digestShows(2),
      tastePicks: [],
      unsubscribeUrl: null,
      weekLabel: WEEK_LABEL,
    });
    const note =
      'You get this because you follow artists and turned on the weekly digest.';
    expect(rendered.html).toContain(note);
    expect(rendered.text).toContain(note);
    expect(rendered.text).toContain('2 shows by artists you follow.');
    expect(rendered.text).toContain(
      'All of them playing Denver in the next 7 days.',
    );
    expect(rendered.html).toContain(
      'All of them playing Denver in the next 7 days.',
    );
  });

  it('links the digest-family footer to the signed unsubscribe URL', () => {
    const unsubscribeUrl =
      'https://api.example.com/v1/email/unsubscribe?uid=u1&family=digest&token=abc';
    const rendered = renderSpotifyDigest({
      shows: digestShows(2),
      tastePicks: [],
      unsubscribeUrl,
      weekLabel: WEEK_LABEL,
    });
    expect(rendered.html).toContain('Turn off the weekly digest');
    expect(rendered.html).toContain(
      'https://api.example.com/v1/email/unsubscribe?uid=u1&amp;family=digest&amp;token=abc',
    );
    expect(rendered.text).toContain(
      `Turn off the weekly digest: ${unsubscribeUrl}`,
    );
  });

  it('falls back to the Settings link when no unsubscribe URL is available', () => {
    const rendered = renderSpotifyDigest({
      shows: digestShows(2),
      tastePicks: [],
      unsubscribeUrl: null,
      weekLabel: WEEK_LABEL,
    });
    expect(rendered.html).toContain('Turn off the weekly digest');
    expect(rendered.html).toContain('/me');
  });

  it('escapes artist-controlled strings', () => {
    const rendered = renderSpotifyDigest({
      shows: [
        {
          ...DIGEST_SHOW,
          artist: '<script>alert(1)</script>',
          tourName: 'Tour & <b>Bold</b>',
        },
      ],
      tastePicks: [],
      unsubscribeUrl: null,
      weekLabel: WEEK_LABEL,
    });
    expect(rendered.html).not.toContain('<script>alert(1)</script>');
    expect(rendered.html).toContain('&lt;script&gt;');
  });
});

describe('Emails v2 shell', () => {
  const render = (
    shows: DigestEmailShow[],
    tastePicks: DigestEmailShow[] = [],
  ) =>
    renderSpotifyDigest({
      shows,
      tastePicks,
      unsubscribeUrl: null,
      weekLabel: WEEK_LABEL,
    });

  it('carries the Electric palette in the dark-mode style block', () => {
    const { html } = render(digestShows(2));
    expect(html).toContain('@media (prefers-color-scheme:dark)');
    expect(html).toContain('[data-ogsc]');
    expect(html).toContain('[data-ogsb]');
    for (const hex of [
      ELECTRIC.page,
      ELECTRIC.card,
      ELECTRIC.fg,
      ELECTRIC.signal,
    ]) {
      expect(html).toContain(hex);
    }
  });

  it('renders the wordmark as concert + crawl. with no space', () => {
    const { html } = render(digestShows(1));
    expect(html).toMatch(/concert<span[^>]*>crawl\.<\/span>/);
  });

  it('hosts the CCMark PNG with size, alt and a background color', () => {
    const { html } = render(digestShows(1));
    expect(html).toMatch(
      /<img src="[^"]*\/email\/cc-mark-96\.png" width="32" height="32" alt="Concert Crawl"[^>]*background-color:#/,
    );
  });

  it('points Email settings at the notifications section', () => {
    expect(notificationsUrl()).toMatch(/\/me\?section=notifications$/);
    const { html, text } = render(digestShows(1));
    expect(html).toContain('/me?section=notifications');
    expect(text).toContain(`Email settings: ${notificationsUrl()}`);
  });

  it('shows the Watching and Sold out chips only when true', () => {
    const plain = render([DIGEST_SHOW]);
    expect(plain.html).not.toContain('>Watching<');
    expect(plain.html).not.toContain('>Sold out<');
    expect(plain.text).not.toContain('[Watching]');

    const flagged = render([{ ...DIGEST_SHOW, watching: true, soldOut: true }]);
    expect(flagged.html).toContain('>Watching<');
    expect(flagged.html).toContain('>Sold out<');
    expect(flagged.text).toContain('[Watching] [Sold out]');
  });

  it('draws a genre tile with the initial and alt text when there is no image', () => {
    const { html } = render([
      { ...DIGEST_SHOW, artist: 'sleep token', imageUrl: null },
    ]);
    expect(html).not.toContain('images.example');
    expect(html).toContain('role="img" aria-label="sleep token"');
    expect(html).toMatch(/line-height:56px;[^"]*"[^>]*>S<\/div>/);
  });

  it('rings a photo in its genre and links the whole artist name', () => {
    const { html } = render([DIGEST_SHOW]);
    expect(html).toContain('src="https://images.example/sleep-token.jpg"');
    expect(html).toContain('alt="Sleep Token"');
    expect(html).toContain('cc-gi-metal');
    expect(html).toMatch(
      /<a href="https:\/\/concertcrawl\.app\/events\/sample-1"[^>]*>Sleep Token<\/a>/,
    );
  });

  it('escapes the image URL and venue', () => {
    const { html } = render([
      {
        ...DIGEST_SHOW,
        imageUrl: 'https://x.test/a.jpg?b=1&c="2"',
        venue: '<i>Hall</i>',
      },
    ]);
    expect(html).toContain('a.jpg?b=1&amp;c=&quot;2&quot;');
    expect(html).not.toContain('<i>Hall</i>');
  });

  it('has the same show lines in the text part', () => {
    const { text } = render([DIGEST_SHOW]);
    expect(text).toContain('- Sleep Token: Even In Arcadia Tour');
    expect(text).toContain('  Thu, Jul 17 · 8 PM · Fillmore Auditorium · $42');
  });
});

describe('digest footer mailing address', () => {
  it('is unset until Hugh picks one', () => {
    expect(MAILING_ADDRESS).toBeNull();
  });

  it('renders no address line, and no placeholder, when null', () => {
    const rendered = renderSpotifyDigest({
      shows: digestShows(1),
      tastePicks: [],
      unsubscribeUrl: null,
      weekLabel: WEEK_LABEL,
    });
    expect(rendered.html).not.toContain('{mailing address}');
    expect(rendered.text).not.toContain('{mailing address}');
    expect(rendered.text.trimEnd().split('\n').pop()).toBe(LEGAL_LINE);
    const footer = footerRows({ kind: 'digest', note: 'n' }, null);
    expect(footer).not.toContain('<br>');
  });

  it('renders the line in the digest footer when set, and never in account or invite', () => {
    const address = 'PO Box 123, Denver, CO 80202';
    expect(footerRows({ kind: 'digest', note: 'n' }, address)).toContain(
      address,
    );
    expect(footerRows({ kind: 'account' }, address)).not.toContain(address);
    expect(
      renderTextShell({
        body: 'b',
        footer: { kind: 'digest', note: 'n' },
        mailingAddress: address,
      }),
    ).toMatch(new RegExp(`${address}$`));
    expect(
      renderTextShell({
        body: 'b',
        footer: { kind: 'invite', email: 'a@b.co' },
        mailingAddress: address,
      }),
    ).not.toContain(address);
  });
});
