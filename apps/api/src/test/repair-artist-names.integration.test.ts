import { beforeEach, describe, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { artists } from '@concert-crawl/db';
import { repairArtistNames } from '@concert-crawl/db/scripts/repair-artist-names';
import { testDb } from './helpers/db.js';
import { clearTables, seedEvent, seedVenue } from './helpers/seed.js';

// The projection is insert-only, so a row keeps whatever display name it was
// born with. Rows created before the derivation ladder split a title into
// headliners carry the whole title as their name — `Dogstar: ALL IN NOW TOUR`
// — while their canonical name is already correct.
//
// The safety property under test is directional: the repair may shorten or
// re-case a name, never lengthen it. Adopting a longer billing is how the bad
// rows were made, so a rule that could do it would be the bug rather than the
// fix.
describe('repair-artist-names integration', () => {
  beforeEach(async () => {
    await clearTables();
  });

  const listArtists = async () =>
    testDb.select().from(artists).orderBy(asc(artists.canonicalName));

  /** A single-act bill: one raw headliner, one canonical headliner. */
  const seedSingleActBill = async (billed: string, canonical: string) => {
    const venue = await seedVenue({
      slug: `repair-${Date.now()}-${canonical}`,
    });
    return seedEvent(venue.id, {
      artist: billed,
      canonicalArtist: canonical,
      headliners: [billed],
      canonicalHeadliners: [canonical],
    });
  };

  const seedArtist = async (name: string, canonicalName: string) =>
    testDb.insert(artists).values({
      name,
      canonicalName,
      slug: canonicalName.replace(/[^a-z0-9]+/g, '-'),
    });

  /**
   * An artist matched to Spotify, whose snapshot carries Spotify's own
   * spelling under the matched id, as the match job writes it.
   */
  const seedMatchedArtist = async (
    name: string,
    canonicalName: string,
    spotifyName: string,
    matchStatus: 'matched' | 'ambiguous' = 'matched',
  ) =>
    testDb.insert(artists).values({
      name,
      canonicalName,
      slug: canonicalName.replace(/[^a-z0-9]+/g, '-'),
      matchStatus,
      // Kept on a non-matched row too, so the match-status guard is what
      // keeps its candidates out, not a missing id.
      spotifyArtistId: `sp-${canonicalName}`,
      spotifyCandidates: [
        {
          id: `sp-${canonicalName}`,
          name: spotifyName,
          imageUrl: null,
          genres: null,
          spotifyUrl: null,
        },
      ],
    });

  it('gives a support act the spelling it was billed with, not the headliner', async () => {
    const venue = await seedVenue({ slug: `repair-support-${Date.now()}` });
    await seedEvent(venue.id, {
      artist: 'Exodus',
      canonicalArtist: 'exodus',
      headliners: ['Exodus'],
      canonicalHeadliners: ['exodus'],
      supportingArtists: ['Anthrax', 'Biohazard'],
      canonicalSupporting: ['anthrax', 'biohazard'],
    });
    await seedArtist('anthrax', 'anthrax');
    await seedArtist('Biohazard', 'biohazard');

    const result = await repairArtistNames(testDb, { dryRun: false });

    expect(result.repaired).toBe(1);
    expect((await listArtists()).map((row) => row.name)).toEqual([
      'Anthrax',
      'Biohazard',
    ]);
  });

  it('reads a headliner whose supporting list is missing', async () => {
    const venue = await seedVenue({ slug: `repair-null-${Date.now()}` });
    await seedEvent(venue.id, {
      artist: 'Clipse & J.I.D',
      canonicalArtist: 'clipse',
      headliners: ['Clipse', 'J.I.D'],
      canonicalHeadliners: ['clipse', 'j.i.d'],
      supportingArtists: null,
      canonicalSupporting: null,
    });
    await seedArtist('j.i.d', 'j.i.d');

    await repairArtistNames(testDb, { dryRun: false });

    expect((await listArtists())[0]?.name).toBe('J.I.D');
  });

  it('strips a tour suffix the billing does not carry', async () => {
    await seedSingleActBill('Dogstar', 'dogstar');
    await seedArtist('Dogstar: ALL IN NOW TOUR', 'dogstar');

    const result = await repairArtistNames(testDb, { dryRun: false });

    expect(result.repaired).toBe(1);
    expect(result.byKind).toEqual({ shorten: 1 });
    const [row] = await listArtists();
    expect(row?.name).toBe('Dogstar');
  });

  it('fixes casing the venue billing disagrees with', async () => {
    await seedSingleActBill('Chief Keef', 'chief keef');
    await seedArtist('chief keef', 'chief keef');

    const result = await repairArtistNames(testDb, { dryRun: false });

    expect(result.repaired).toBe(1);
    expect(result.byKind).toEqual({ recase: 1 });
    const [row] = await listArtists();
    expect(row?.name).toBe('Chief Keef');
  });

  // The whole point of the rule. A billing longer than the stored name is the
  // failure mode being repaired, not evidence about the act's name.
  it('never lengthens a name, even when the billing is longer', async () => {
    await seedSingleActBill('Dogstar: ALL IN NOW TOUR', 'dogstar');
    await seedArtist('Dogstar', 'dogstar');

    const result = await repairArtistNames(testDb, { dryRun: false });

    expect(result.candidates).toBe(0);
    const [row] = await listArtists();
    expect(row?.name).toBe('Dogstar');
  });

  // A different spelling is not a suffix strip and not a casing fix, so there
  // is no evidence about which one is right. It goes to a human.
  it('leaves an unrelated billing alone', async () => {
    await seedSingleActBill('Ministry', 'acid bath');
    await seedArtist('Acid Bath', 'acid bath');

    const result = await repairArtistNames(testDb, { dryRun: false });

    expect(result.candidates).toBe(0);
    const [row] = await listArtists();
    expect(row?.name).toBe('Acid Bath');
  });

  // A multi-act bill is paired by value, not position: canonical_headliners is
  // deduped and sorted, so headliners[1] is not guaranteed to be the same act,
  // but a raw headliner that folds to the canonical name is.
  it('repairs each act on a co-headline bill from its own billing', async () => {
    // Regression: "Clipse & J.I.D". The primary act was born with the whole
    // billing as its name and the second act with its lowercase canonical.
    const venue = await seedVenue({ slug: `repair-multi-${Date.now()}` });
    await seedEvent(venue.id, {
      artist: 'Clipse & J.I.D',
      canonicalArtist: 'clipse',
      headliners: ['Clipse', 'J.I.D'],
      canonicalHeadliners: ['clipse', 'j.i.d'],
    });
    await seedArtist('Clipse & J.I.D', 'clipse');
    await seedArtist('j.i.d', 'j.i.d');

    const result = await repairArtistNames(testDb, { dryRun: false });

    expect(result.byKind).toEqual({ shorten: 1, recase: 1 });
    expect((await listArtists()).map((row) => row.name)).toEqual([
      'Clipse',
      'J.I.D',
    ]);
  });

  it('still shortens a tour title to a single-case billing', async () => {
    await seedSingleActBill('DOGSTAR', 'dogstar');
    await seedArtist('Dogstar: ALL IN NOW TOUR', 'dogstar');

    await repairArtistNames(testDb, { dryRun: false });

    expect((await listArtists())[0]?.name).toBe('DOGSTAR');
  });

  it('pairs a co-headliner whose billing carries accents', async () => {
    const venue = await seedVenue({ slug: `repair-accent-${Date.now()}` });
    await seedEvent(venue.id, {
      artist: 'Beyoncé & JAY-Z',
      canonicalArtist: 'beyonce',
      headliners: ['Beyoncé', 'JAY-Z'],
      canonicalHeadliners: ['beyonce', 'jay-z'],
    });
    await seedArtist('beyonce', 'beyonce');

    await repairArtistNames(testDb, { dryRun: false });

    expect((await listArtists())[0]?.name).toBe('Beyoncé');
  });

  // Without a Spotify spelling, only a lowercase name is re-cased. A mixed-case
  // name was cased by someone, and a venue's capitalisation is no better
  // evidence (regression: "Book of Love" became "Book Of Love"). An all-caps
  // name may be the act's styling (regression: SIIXNIGHTS became Siixnights,
  // HAM became Ham), so it keeps its caps. This reverses the earlier rule that
  // let CHIEF KEEF take a mixed-case billing.
  it.each([
    ['Book of Love', 'book of love', 'Book Of Love'],
    ['Rezz', 'rezz', 'ReZZ'],
    ['Rezz', 'rezz', 'REZZ'],
    ['Maná', 'mana', 'MANÁ'],
    ['Ivri', 'ivri', 'ivri'],
    ['Chief Keef', 'chief keef', 'CHIEF Keef'],
    ['REZZ', 'rezz', 'rezz'],
    ['CHIEF KEEF', 'chief keef', 'Chief Keef'],
    ['SIIXNIGHTS', 'siixnights', 'Siixnights'],
    ['HAM', 'ham', 'Ham'],
  ])('never re-cases %s to %s', async (name, canonical, billed) => {
    await seedSingleActBill(billed, canonical);
    await seedArtist(name, canonical);

    const result = await repairArtistNames(testDb, { dryRun: false });

    expect(result.candidates).toBe(0);
    expect((await listArtists())[0]?.name).toBe(name);
  });

  it.each([
    ['j.i.d', 'j.i.d', 'J.I.D'],
    ['ivri', 'ivri', 'Ivri'],
  ])('re-cases the lowercase %s to %s', async (name, canonical, billed) => {
    await seedSingleActBill(billed, canonical);
    await seedArtist(name, canonical);

    await repairArtistNames(testDb, { dryRun: false });

    expect((await listArtists())[0]?.name).toBe(billed);
  });

  // A shorten, because a re-case can never swap back: lowercase may move to
  // all-caps or mixed case, and nothing else moves, so a later run can never
  // take it back. Only a shorten
  // can meet a rival billing it would trade places with on every run.
  it('settles: the current name votes, so a second run never shortens it again', async () => {
    for (let i = 0; i < 5; i += 1)
      await seedSingleActBill('Dogstar: ALL IN', 'dogstar');
    for (let i = 0; i < 2; i += 1)
      await seedSingleActBill('Dogstar', 'dogstar');
    await seedArtist('Dogstar: ALL IN NOW TOUR', 'dogstar');

    await repairArtistNames(testDb, { dryRun: false });
    expect((await listArtists())[0]?.name).toBe('Dogstar: ALL IN');
    const second = await repairArtistNames(testDb, { dryRun: false });

    expect(second.candidates).toBe(0);
    expect((await listArtists())[0]?.name).toBe('Dogstar: ALL IN');
  });

  it('fixes a lowercase name with a cased billing even when the venue mostly shouts it', async () => {
    for (let i = 0; i < 5; i += 1) await seedSingleActBill('REZZ', 'rezz');
    await seedSingleActBill('Rezz', 'rezz');
    await seedArtist('rezz', 'rezz');

    await repairArtistNames(testDb, { dryRun: false });

    expect((await listArtists())[0]?.name).toBe('Rezz');
  });

  it('reads a one-act bill whose raw array repeats the act', async () => {
    const venue = await seedVenue({ slug: `repair-ewf-${Date.now()}` });
    await seedEvent(venue.id, {
      artist: 'Earth, Wind & Fire',
      canonicalArtist: 'earth, wind',
      headliners: ['Earth, Wind & Fire', 'Earth, Wind & Fire'],
      canonicalHeadliners: ['earth, wind'],
    });
    await seedArtist('Earth, Wind & Fire: Final Tour', 'earth, wind');

    await repairArtistNames(testDb, { dryRun: false });

    expect((await listArtists())[0]?.name).toBe('Earth, Wind & Fire');
  });

  it('skips an event an admin has hidden', async () => {
    const venue = await seedVenue({ slug: `repair-hidden-${Date.now()}` });
    await seedEvent(venue.id, {
      artist: 'Bingo Night',
      canonicalArtist: 'bingo night',
      headliners: ['Bingo Night'],
      canonicalHeadliners: ['bingo night'],
      hiddenFromConsumer: true,
    });
    await seedArtist('Bingo Night: Every Tuesday', 'bingo night');

    const result = await repairArtistNames(testDb, { dryRun: false });

    expect(result.candidates).toBe(0);
  });

  it('reports candidates without writing on a dry run', async () => {
    await seedSingleActBill('Baby Keem', 'baby keem');
    await seedArtist('Baby Keem - The Ca$ino Tour', 'baby keem');

    const result = await repairArtistNames(testDb, { dryRun: true });

    expect(result.candidates).toBe(1);
    expect(result.repaired).toBe(0);
    expect(result.sample).toEqual([
      {
        slug: 'baby-keem',
        from: 'Baby Keem - The Ca$ino Tour',
        to: 'Baby Keem',
        kind: 'shorten',
        source: 'billing',
      },
    ]);
    const [row] = await listArtists();
    expect(row?.name).toBe('Baby Keem - The Ca$ino Tour');
  });

  // Billing strings are raw venue data. A name carrying a LIKE wildcard must
  // be compared literally, or it matches rows it has no business matching.
  it('treats a billing containing a LIKE wildcard literally', async () => {
    await seedSingleActBill('Just_Graham', 'just_graham');
    await seedArtist('JustXGraham and Friends', 'just_graham');

    const result = await repairArtistNames(testDb, { dryRun: false });

    expect(result.candidates).toBe(0);
    const [row] = await listArtists();
    expect(row?.name).toBe('JustXGraham and Friends');
  });

  // Two events can bill the same act two ways. Whichever wins, it must be the
  // same one on every run.
  it('picks the most frequent billing deterministically', async () => {
    const venue = await seedVenue({ slug: `repair-dupe-${Date.now()}` });
    for (const showTime of ['19:00:00', '20:00:00']) {
      await seedEvent(venue.id, {
        artist: 'Rezz',
        canonicalArtist: 'rezz',
        headliners: ['Rezz'],
        canonicalHeadliners: ['rezz'],
        showTime,
      });
    }
    // Mixed case too, so count decides rather than the cased-first rank.
    await seedEvent(venue.id, {
      artist: 'ReZZ',
      canonicalArtist: 'rezz',
      headliners: ['ReZZ'],
      canonicalHeadliners: ['rezz'],
      showTime: '21:00:00',
    });
    await seedArtist('rezz', 'rezz');

    const result = await repairArtistNames(testDb, { dryRun: false });

    expect(result.repaired).toBe(1);
    const [row] = await listArtists();
    expect(row?.name).toBe('Rezz');
  });

  // canonical_name is uniquely indexed and slug is derived from it, so a
  // rename that touched either could collide or break a live artist URL.
  it('leaves canonical name and slug untouched', async () => {
    await seedSingleActBill('Baby Keem', 'baby keem');
    await seedArtist('Baby Keem - The Ca$ino Tour', 'baby keem');

    await repairArtistNames(testDb, { dryRun: false });

    const [row] = await listArtists();
    expect(row?.canonicalName).toBe('baby keem');
    expect(row?.slug).toBe('baby-keem');
  });

  describe('a row matched to Spotify takes its casing from Spotify', () => {
    it('keeps an all-caps Spotify styling the venue lowers', async () => {
      await seedSingleActBill('Mvtant', 'mvtant');
      await seedMatchedArtist('MVTANT', 'mvtant', 'MVTANT');

      const result = await repairArtistNames(testDb, { dryRun: false });

      expect(result.candidates).toBe(0);
      expect((await listArtists())[0]?.name).toBe('MVTANT');
    });

    it('keeps a lowercase Spotify styling the venue shouts', async () => {
      await seedSingleActBill('BBNO$', 'bbno$');
      await seedMatchedArtist('bbno$', 'bbno$', 'bbno$');

      const result = await repairArtistNames(testDb, { dryRun: false });

      expect(result.candidates).toBe(0);
      expect((await listArtists())[0]?.name).toBe('bbno$');
    });

    it('shortens but never re-cases a matched act whose saved search was cleared', async () => {
      // The match job clears snapshots past 30 days, so `bbno$` can no longer
      // be told apart from an unstyled fallback name.
      await seedSingleActBill('BBNO$', 'bbno$');
      await seedMatchedArtist('bbno$', 'bbno$', 'bbno$');
      await seedSingleActBill('Dogstar', 'dogstar');
      await seedMatchedArtist('Dogstar: ALL IN NOW TOUR', 'dogstar', 'Dogstar');
      await testDb.update(artists).set({ spotifyCandidates: null });

      await repairArtistNames(testDb, { dryRun: false });

      expect((await listArtists()).map((row) => row.name)).toEqual([
        'bbno$',
        'Dogstar',
      ]);
    });

    it('re-cases a cleared act from a cased billing only when told to', async () => {
      await seedSingleActBill('Anthrax', 'anthrax');
      await seedMatchedArtist('anthrax', 'anthrax', 'Anthrax');
      // Shouted: the venue's capitals say nothing about the act's own.
      await seedSingleActBill('BBNO$', 'bbno$');
      await seedMatchedArtist('bbno$', 'bbno$', 'bbno$');
      await testDb.update(artists).set({ spotifyCandidates: null });

      const held = await repairArtistNames(testDb, { dryRun: true });
      expect(held.candidates).toBe(0);

      await repairArtistNames(testDb, { dryRun: false, trustBilledCase: true });
      expect((await listArtists()).map((row) => row.name)).toEqual([
        'Anthrax',
        'bbno$',
      ]);
    });

    it('shortens nothing when asked to re-case only', async () => {
      await seedSingleActBill('Milk', 'milk');
      await seedArtist('Milk & Bone', 'milk');

      const result = await repairArtistNames(testDb, {
        dryRun: false,
        recaseOnly: true,
      });

      expect(result.candidates).toBe(0);
      expect((await listArtists())[0]?.name).toBe('Milk & Bone');
    });

    it('re-cases a mixed-case name to Spotify, which billing alone may not', async () => {
      await seedSingleActBill('Book Of Love', 'book of love');
      await seedMatchedArtist('Book Of Love', 'book of love', 'Book of Love');

      await repairArtistNames(testDb, { dryRun: false });

      expect((await listArtists())[0]?.name).toBe('Book of Love');
    });

    it('fixes both acts of the Clipse & J.I.D bill to their Spotify names', async () => {
      const venue = await seedVenue({ slug: `repair-spotify-${Date.now()}` });
      await seedEvent(venue.id, {
        artist: 'Clipse & J.I.D',
        canonicalArtist: 'clipse',
        headliners: ['CLIPSE', 'j.i.d'],
        canonicalHeadliners: ['clipse', 'j.i.d'],
      });
      await seedMatchedArtist('Clipse & J.I.D', 'clipse', 'Clipse');
      await seedMatchedArtist('j.i.d', 'j.i.d', 'J.I.D');

      const result = await repairArtistNames(testDb, { dryRun: false });

      expect(result.sample).toEqual([
        {
          slug: 'clipse',
          from: 'Clipse & J.I.D',
          to: 'Clipse',
          kind: 'shorten',
          source: 'spotify',
        },
        {
          slug: 'j-i-d',
          from: 'j.i.d',
          to: 'J.I.D',
          kind: 'recase',
          source: 'spotify',
        },
      ]);
      expect((await listArtists()).map((row) => row.name)).toEqual([
        'Clipse',
        'J.I.D',
      ]);
    });

    it('falls back to the billing rules when Spotify names the act differently', async () => {
      await seedSingleActBill('Beatles', 'beatles');
      await seedMatchedArtist(
        'Beatles: Farewell Tour',
        'beatles',
        'The Beatles',
      );

      const result = await repairArtistNames(testDb, { dryRun: false });

      expect(result.sample).toEqual([
        {
          slug: 'beatles',
          from: 'Beatles: Farewell Tour',
          to: 'Beatles',
          kind: 'shorten',
          source: 'billing',
        },
      ]);
    });

    it("restores Spotify's accents on a mixed-case name", async () => {
      await seedSingleActBill('Sigur Rós', 'sigur ros');
      await seedMatchedArtist('Sigur Ros', 'sigur ros', 'Sigur Rós');

      const result = await repairArtistNames(testDb, { dryRun: false });

      expect(result.byKind).toEqual({ recase: 1 });
      expect((await listArtists())[0]?.name).toBe('Sigur Rós');
    });

    it('reads a repeated Spotify id in snapshot order', async () => {
      await seedSingleActBill('Foo Fighters', 'foo fighters');
      await testDb.insert(artists).values({
        name: 'foo fighters',
        canonicalName: 'foo fighters',
        slug: 'foo-fighters',
        matchStatus: 'matched',
        spotifyArtistId: 'sp-foo',
        spotifyCandidates: [
          {
            id: 'sp-foo',
            name: 'FOO FIGHTERS',
            imageUrl: null,
            genres: null,
            spotifyUrl: null,
          },
          {
            id: 'sp-foo',
            name: 'Foo Fighters',
            imageUrl: null,
            genres: null,
            spotifyUrl: null,
          },
        ],
      });

      await repairArtistNames(testDb, { dryRun: false });

      expect((await listArtists())[0]?.name).toBe('FOO FIGHTERS');
    });

    it('ignores the candidates of a row that is not matched', async () => {
      await seedSingleActBill('Ivri', 'ivri');
      await seedMatchedArtist('ivri', 'ivri', 'IVRI', 'ambiguous');

      await repairArtistNames(testDb, { dryRun: false });

      expect((await listArtists())[0]?.name).toBe('Ivri');
    });
  });
  describe('a name an admin locked is never rewritten', () => {
    it('skips the billing repair on a locked row', async () => {
      await seedSingleActBill('J.I.D', 'j.i.d');
      await testDb.insert(artists).values({
        name: 'j.i.d',
        canonicalName: 'j.i.d',
        slug: 'j-i-d',
        nameLockedAt: new Date(),
      });

      const result = await repairArtistNames(testDb, { dryRun: false });

      expect(result.candidates).toBe(0);
      expect((await listArtists())[0]?.name).toBe('j.i.d');
    });

    it('skips the Spotify respell on a locked row', async () => {
      await seedSingleActBill('Book Of Love', 'book of love');
      await seedMatchedArtist('Book Of Love', 'book of love', 'Book of Love');
      await testDb
        .update(artists)
        .set({ nameLockedAt: new Date() })
        .where(eq(artists.canonicalName, 'book of love'));

      const result = await repairArtistNames(testDb, { dryRun: false });

      expect(result.candidates).toBe(0);
      expect((await listArtists())[0]?.name).toBe('Book Of Love');
    });

    it('repairs the row again once the lock is released', async () => {
      await seedSingleActBill('Book Of Love', 'book of love');
      await seedMatchedArtist('Book Of Love', 'book of love', 'Book of Love');
      await testDb
        .update(artists)
        .set({ nameLockedAt: new Date() })
        .where(eq(artists.canonicalName, 'book of love'));
      expect(
        (await repairArtistNames(testDb, { dryRun: true })).candidates,
      ).toBe(0);
      await testDb
        .update(artists)
        .set({ nameLockedAt: null })
        .where(eq(artists.canonicalName, 'book of love'));

      await repairArtistNames(testDb, { dryRun: false });

      expect((await listArtists())[0]?.name).toBe('Book of Love');
    });
  });
});
