/**
 * Runs the derivation ladder over events already in the database.
 *
 * The ladder decides who is on a bill from what the extractor OBSERVED, and
 * every path now reports that. But a row crawled before the ladder existed
 * carries a NULL `canonical_headliners`, which the artist projection reads as
 * "never derived" and falls back to `canonical_artist` on — the fallback that
 * put 222 event titles into the artists table. Waiting for each row's next
 * crawl would leave that fallback load-bearing for as long as the slowest
 * venue's cycle, and a past-dated row is never crawled again at all.
 *
 * So this walks the whole table once and writes the ladder's answer. After it
 * has run everywhere, a NULL headliner set means only "the adjudicator was
 * down", and the projection's fallback arm can be retired.
 *
 * **`artist`, `canonical_artist` and `canonical_title` are never written.**
 * `canonical_artist` is the live dedup key behind the partial UNIQUE index the
 * crawler's ON CONFLICT targets; moving it would split every affected show into
 * a duplicate row on its next crawl. `artist` is the event's display string and
 * the input `canonical_artist` is derived from. The pass reads them and leaves
 * them byte-identical, and the integration test asserts exactly that.
 *
 * Lives in crawler-core rather than `packages/db/src/scripts` alongside the
 * other one-offs because the ladder and the adjudicator are both here, and
 * crawler-core already depends on db — the reverse import would be a circular
 * workspace dependency. `apps/crawler/scripts/backfill-ticket-links.ts` was
 * moved out of db for the same reason.
 *
 * A row that re-derives to what it already stores is not written at all, so a
 * re-run costs nothing and does not stale-date the table through `updated_at`.
 *
 * Deliberately a one-off, not a cron. Once the backlog is derived, the crawl
 * keeps every row current.
 */

import { and, asc, eq, gt, isNull, like, or } from 'drizzle-orm';
import { db, events, syncEventArtists, venues } from '@concert-crawl/db';
import { reportFailure } from '@concert-crawl/logger';
import {
  CRAWLER_USER_AGENT,
  canonicalizeSupporting,
} from '@concert-crawl/types';
import {
  deriveArtists,
  isTributeTitle,
  wouldAdjudicate,
  type Adjudicator,
} from './lib/derive-artists.js';
import type { JoinedEvidence } from './lib/joined-names.js';
import { classifyBillChange, type SkipReason } from './lib/repair-evidence.js';
import { isAiUseAllowed } from './lib/robots.js';
import { endpointUrl as aegEndpointUrl } from './lib/fetchers/aeg.js';
import { ENDPOINT as VENUEPILOT_ENDPOINT } from './lib/fetchers/venuepilot.js';

/** How each row's answer was reached. Counted so a run reports where it went. */
export type RederiveStrategy =
  /** The stored `artist` is a name the ladder trusted. No LLM call. */
  | 'observed'
  /** The stored `artist` echoed the title, so the adjudicator ruled. */
  | 'adjudicated'
  /** Already settled by an earlier run of this pass. No LLM call. */
  | 'settled'
  /** The adjudicator was unreachable. The row is left exactly as it was. */
  | 'adjudicator-unavailable'
  /**
   * The row needed the adjudicator, but robots.txt for its venue's site or its
   * source page refuses AI use. Left exactly as it was, as the crawl does.
   */
  | 'ai-use-refused'
  /**
   * The row needed the adjudicator, but its venue's adapter reads several
   * pages (and follows redirects) without recording which ones, so this pass
   * cannot check every page the row's text came from. Left as it was; the
   * nightly crawl re-derives it with full provenance.
   */
  | 'provenance-unknown'
  /**
   * The adjudicator ruled the listing a cover or tribute night whose names are
   * the artists being covered. A real artist must never be attached to it, so
   * the bill is written empty ("tribute/cover → bill cleared"); the title stays
   * and the row stays visible.
   */
  | 'tribute-or-cover'
  /**
   * The ladder ruled "not a concert" and hiding is off (the default). The row is
   * left exactly as it was: this pass repairs bills, and reclassifying a show
   * is the crawl's call on its first sight of a row, not a repair's.
   */
  | 'non-concert-left'
  /**
   * A joined name ("A & B") the evidence could not settle as one act or two.
   * The row is left exactly as it was; the name is listed for an admin.
   */
  | 'joined-unresolved'
  /**
   * The ladder's bill differs from the stored one in a way nothing stored
   * evidences: it would drop a stored act, add an artist, or the row has no
   * stored bill to compare with. Left exactly as it was and listed with the
   * reason and the derived guess (see lib/repair-evidence.ts).
   */
  | 'not-evidenced';

/** A row whose derived bill was not written, with why. */
export interface NotWritten {
  eventId: string;
  title: string;
  reason: SkipReason;
  before: { headliners: string[]; supportingArtists: string[] };
  /** What the ladder would have written; a guess for a human to read. */
  guess: { headliners: string[]; supportingArtists: string[] };
}

export interface RederiveChange {
  eventId: string;
  title: string;
  strategy: RederiveStrategy;
  headliners: string[];
  supportingArtists: string[];
  /** The bill the row stores now, so a change list reads as before and after. */
  before: { headliners: string[]; supportingArtists: string[] };
  /** True when the verdict was "not a concert" and the row gets hidden. */
  hides: boolean;
}

export interface RederiveEventArtistsResult {
  /** Rows read. */
  scanned: number;
  /** Rows the pass reached a verdict for. */
  derived: number;
  /**
   * Rows the pass writes — artist columns, the hide flag, or both. A row hidden
   * with the bill it already stored still counts, because it is still a write.
   *
   * Counted on a dry run too, which is the whole point of a dry run: "how much
   * of the table does this pass rewrite" is the number the decision to apply
   * turns on, and a sample capped at 25 cannot answer it.
   */
  updated: number;
  /** Rows this run newly hid because the verdict was "not a concert". */
  hidden: number;
  /** True when `shouldStop` ended the pass before every row was read. */
  stopped: boolean;
  strategies: Record<RederiveStrategy, number>;
  /** Up to 25 changes, for eyeballing before an apply run. */
  sample: RederiveChange[];
  /** Joined names left unwritten for lack of evidence, with the model's guess. */
  unresolvedJoined: UnresolvedJoined[];
  /** Derived bills not written because nothing stored evidences them. */
  notWritten: NotWritten[];
}

export interface UnresolvedJoined {
  eventId: string;
  title: string;
  name: string;
  /** What the adjudicator answered; evidence, not a decision. */
  guess: string[];
}

export interface RederiveEventArtistsOptions {
  dryRun: boolean;
  /** Injected so the integration test can rule without reaching Anthropic. */
  adjudicate: Adjudicator;
  /** Cap on rows read. Left undefined, the whole table is walked. */
  limit?: number | undefined;
  /**
   * Reads only rows whose stored `artist` joins names with " & " or " + ": the
   * rows the flattened-billing rule can change. Filtered in SQL, so the other
   * rows are never read and the count of rows read is the count of rows that
   * can cost a call.
   */
  onlyFlattenedBillings?: boolean;
  /** Evidence for joined names and presenters. Left out, the ladder is as it was. */
  joinedEvidence?: JoinedEvidence;
  /**
   * Hide rows the ladder rules "not a concert", as the crawl's INSERT path
   * does. Off by default: a model answer that varies run to run must not hide a
   * real show from a repair pass, so such a row is left untouched instead.
   */
  hideNonConcerts?: boolean;
  /**
   * Checked before each row. Returning true ends the pass at once, leaving the
   * remaining rows untouched. How the runner enforces a spend cap.
   */
  shouldStop?: () => boolean;
  /** How many changes the result lists. Defaults to 25. */
  sampleSize?: number;
  /**
   * Paced between adjudications only — the free paths cost nothing to run
   * flat out. Anthropic's limit is far above this; the interval exists so a
   * pass over the whole table cannot crowd out the live crawl's own calls.
   */
  adjudicationIntervalMs?: number;
  sleepImpl?: (ms: number) => Promise<void>;
  /** Injected so the test can refuse AI use without fetching robots.txt. */
  aiUseAllowed?: (url: string) => Promise<boolean>;
}

const BATCH_SIZE = 500;
const SAMPLE_SIZE = 25;
const DEFAULT_ADJUDICATION_INTERVAL_MS = 250;

const sameBill = (stored: string[] | null, next: string[]): boolean =>
  stored !== null &&
  stored.length === next.length &&
  stored.every((name, i) => name === next[i]);

interface ProvenanceRow {
  extractionStrategy: string | null;
  platform: string | null;
  platformVenueId: string | null;
  apiProvider: string | null;
}

// Which adapter produced the row. The row's own recorded strategy wins, since
// a venue can change adapters after its rows were written; a legacy row with
// none falls back to the venue's current settings.
const sourceAdapter = (row: ProvenanceRow): string | null => {
  if (row.extractionStrategy?.startsWith('platform:'))
    return row.extractionStrategy.slice('platform:'.length);
  if (row.extractionStrategy !== null) return null;
  if (row.apiProvider === 'venuepilot') return 'venuepilot';
  return row.platform;
};

// Adapters that read a series of pages (Live Nation's sitemap and calendars,
// detail-page's listing and each event page, Plot's listing pages), following redirects, record
// none of them on the row. The crawl checks every page it read; this pass
// cannot, so it does not adjudicate those rows at all. Ticketmaster names its
// acts, and the crawl never adjudicates them either. An AEG row whose
// venue no longer names the shard it came from is in the same position.
const provenanceUnknown = (row: ProvenanceRow): boolean => {
  const adapter = sourceAdapter(row);
  if (
    adapter === 'livenation' ||
    adapter === 'detail-page' ||
    adapter === 'plot' ||
    adapter === 'ticketmaster'
  )
    return true;
  return adapter === 'aeg' && !(row.platform === 'aeg' && row.platformVenueId);
};

// The payload host a platform adapter reads from, when it is not the venue's
// own site.
const platformPayloadUrl = (row: ProvenanceRow): string | null => {
  const adapter = sourceAdapter(row);
  if (adapter === 'venuepilot') return VENUEPILOT_ENDPOINT;
  if (adapter === 'aeg' && row.platformVenueId)
    return aegEndpointUrl(row.platformVenueId);
  return null;
};

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export async function rederiveEventArtists(
  options: RederiveEventArtistsOptions,
): Promise<RederiveEventArtistsResult> {
  const intervalMs =
    options.adjudicationIntervalMs ?? DEFAULT_ADJUDICATION_INTERVAL_MS;
  const sleep = options.sleepImpl ?? defaultSleep;
  const aiUseAllowed =
    options.aiUseAllowed ??
    ((url: string) => isAiUseAllowed(url, CRAWLER_USER_AGENT));
  // The same rule the crawl applies before adjudicating: the venue's own site,
  // the page the row came from, and the platform payload it was read from
  // must all allow AI use. Verdicts are cached per origin inside robots.ts,
  // so this costs one lookup per host.
  const mayAdjudicate = async (
    urls: readonly (string | null)[],
  ): Promise<boolean> => {
    for (const url of urls) {
      if (url !== null && !(await aiUseAllowed(url))) return false;
    }
    return true;
  };

  const strategies: Record<RederiveStrategy, number> = {
    observed: 0,
    adjudicated: 0,
    settled: 0,
    'adjudicator-unavailable': 0,
    'ai-use-refused': 0,
    'provenance-unknown': 0,
    'tribute-or-cover': 0,
    'non-concert-left': 0,
    'joined-unresolved': 0,
    'not-evidenced': 0,
  };
  const sample: RederiveChange[] = [];
  const unresolvedJoined: UnresolvedJoined[] = [];
  const notWritten: NotWritten[] = [];
  let scanned = 0;
  let derived = 0;
  let updated = 0;
  let hidden = 0;
  let stopped = false;

  // Keyset-paginated on id so memory stays bounded and a run interrupted
  // partway resumes predictably rather than re-walking a random slice.
  let cursor: string | null = null;
  for (;;) {
    const remaining =
      options.limit === undefined ? BATCH_SIZE : options.limit - scanned;
    if (remaining <= 0) break;

    const batch = await db
      .select({
        id: events.id,
        title: events.title,
        artist: events.artist,
        description: events.description,
        headliners: events.headliners,
        supportingArtists: events.supportingArtists,
        canonicalHeadliners: events.canonicalHeadliners,
        canonicalSupporting: events.canonicalSupporting,
        hiddenFromConsumer: events.hiddenFromConsumer,
        sourceUrl: events.sourceUrl,
        extractionStrategy: events.extractionStrategy,
        websiteUrl: venues.websiteUrl,
        platform: venues.platform,
        platformVenueId: venues.platformVenueId,
        apiProvider: venues.apiProvider,
      })
      .from(events)
      .leftJoin(venues, eq(events.venueId, venues.id))
      .where(
        and(
          cursor === null ? undefined : gt(events.id, cursor),
          // Admin 4a: a show added by hand and a lineup an admin saved keep
          // their bill; skipping them here also spends no Haiku on them.
          eq(events.manual, false),
          isNull(events.lineupEditedAt),
          options.onlyFlattenedBillings
            ? or(like(events.artist, '% & %'), like(events.artist, '% + %'))
            : undefined,
        ),
      )
      .orderBy(asc(events.id))
      .limit(Math.min(BATCH_SIZE, remaining));

    if (batch.length === 0) break;
    cursor = batch[batch.length - 1]!.id;
    const rewrittenIds: string[] = [];

    for (const row of batch) {
      if (options.shouldStop?.()) {
        stopped = true;
        break;
      }
      scanned += 1;

      // `artist` is the DISPLAY string. When it merely repeats the title it
      // carries no observation, which is the shape every title-as-artist bug
      // takes — so it is reported as nothing seen and the ladder escalates.
      // Anything else is a name some extractor actually put in a performer
      // field, and step 1 trusts it exactly as a live crawl would.
      const observedPerformers =
        row.artist.trim().toLowerCase() === row.title.trim().toLowerCase()
          ? []
          : [row.artist];
      const input = {
        title: row.title,
        ...(row.description === null ? {} : { description: row.description }),
        observedPerformers,
        observedSupportingArtists: row.supportingArtists ?? [],
      };

      // A row an earlier run already hid with an empty bill is one this run
      // would spend a call to re-confirm. Gated on `wouldAdjudicate` so the
      // skip only covers rows whose answer came from the LLM in the first
      // place — a row with a real observed performer is always re-derived,
      // because step 1 is free and its answer could have changed. Same
      // reasoning as the crawl's verdict-reuse gate, which shares the helper.
      if (
        row.hiddenFromConsumer &&
        row.canonicalHeadliners?.length === 0 &&
        wouldAdjudicate(input)
      ) {
        strategies.settled += 1;
        continue;
      }

      const willAdjudicate = wouldAdjudicate(input);
      if (willAdjudicate && provenanceUnknown(row)) {
        strategies['provenance-unknown'] += 1;
        continue;
      }
      if (
        willAdjudicate &&
        !(await mayAdjudicate([
          row.websiteUrl ?? null,
          row.sourceUrl,
          platformPayloadUrl(row),
        ]))
      ) {
        strategies['ai-use-refused'] += 1;
        continue;
      }
      if (willAdjudicate && intervalMs > 0) await sleep(intervalMs);

      const result = await deriveArtists(
        input,
        options.adjudicate,
        options.joinedEvidence,
      );

      // A joined name the evidence cannot settle: nothing is written for the
      // event, and the name goes in the summary for an admin to rule on.
      if (result.unresolvedJoined !== undefined) {
        strategies['joined-unresolved'] += 1;
        for (const item of result.unresolvedJoined) {
          unresolvedJoined.push({ eventId: row.id, title: row.title, ...item });
        }
        continue;
      }

      // NULL is the ladder reaching no verdict, which only an adjudicator
      // outage produces. Writing it would read as "nobody is billed" and erase
      // a correct stored bill, so the row is left alone for the next run.
      if (result.headliners === null || result.supportingArtists === null) {
        strategies['adjudicator-unavailable'] += 1;
        continue;
      }

      // "Not a concert" is a classification, not a bill. Unless hiding was
      // asked for, the row is left as it is (neither hidden nor re-billed).
      if (
        result.isConcert === false &&
        result.coversOtherArtists !== true &&
        options.hideNonConcerts !== true
      ) {
        strategies['non-concert-left'] += 1;
        continue;
      }

      // A cover or tribute night: the names in its title are the artists being
      // honored, so the bill is written EMPTY (never NULL: an empty array is the
      // ladder reporting "nobody billed", which every artist page, follow match
      // and search predicate reads as no act, where NULL falls back to the
      // title). The title stays and the row stays visible; a real artist
      // attached by an earlier live extraction is cleared.
      const strategy: RederiveStrategy =
        result.coversOtherArtists === true
          ? 'tribute-or-cover'
          : result.adjudicated
            ? 'adjudicated'
            : 'observed';

      // A verdict of "not a concert" hides the row, matching what the crawler's
      // INSERT path does with the same signal. Only ever set to `true`: an
      // admin's manual hide is never cleared, and neither is a hide this pass
      // made on a previous run. A cover night is a concert and is never hidden.
      const hides =
        result.coversOtherArtists !== true &&
        result.isConcert === false &&
        !row.hiddenFromConsumer;

      const canonicalHeadliners = canonicalizeSupporting(result.headliners);
      const canonicalSupporting = canonicalizeSupporting(
        result.supportingArtists,
      );

      // A row the ladder re-derived to exactly what it already stores needs no
      // write. Without this the pass touches `updated_at` on every row it
      // scans, which is both needless write load and a lie to any surface that
      // reads `updated_at` as "this show changed recently". Checked before the
      // sample so a dry run's sample shows only rows that would actually move.
      const unchanged =
        !hides &&
        sameBill(row.headliners, result.headliners) &&
        sameBill(row.canonicalHeadliners, canonicalHeadliners) &&
        sameBill(row.supportingArtists, result.supportingArtists) &&
        sameBill(row.canonicalSupporting, canonicalSupporting);

      // Only what the stored row evidences is written (lib/repair-evidence.ts):
      // a bill that would drop a stored act, add an artist, or has nothing
      // stored to compare with is left as it was and listed for a human.
      // A hide only happens when `hideNonConcerts` was asked for, which is its
      // own deliberate switch (off by default); the bill rule governs the rest.
      // `derived` counts every row the ladder produced a bill for, written or
      // not; the strategies below add up to it plus the rows listed as not
      // evidenced.
      derived += 1;
      if (!unchanged && !hides) {
        const verdict = classifyBillChange({
          stored: {
            headliners: row.headliners,
            supporting: row.supportingArtists,
          },
          next: {
            headliners: result.headliners,
            supporting: result.supportingArtists,
          },
          // Only the title word rule clears a bill here. A model verdict that a
          // title is a cover night varies run to run (the same title with a
          // trailing space was split once and emptied once), so it is not
          // evidence; the title is trimmed so one title always gets one answer.
          tribute:
            result.coversOtherArtists === true &&
            isTributeTitle(row.title.trim()),
        });
        if (!verdict.write) {
          strategies['not-evidenced'] += 1;
          notWritten.push({
            eventId: row.id,
            title: row.title,
            // A cover verdict from the model alone says so, so a reader can tell
            // a refused tribute from an ordinary drop.
            reason:
              result.coversOtherArtists === true &&
              !isTributeTitle(row.title.trim())
                ? 'model-cover-verdict-only'
                : verdict.reason,
            before: {
              headliners: row.headliners ?? [],
              supportingArtists: row.supportingArtists ?? [],
            },
            guess: {
              headliners: result.headliners,
              supportingArtists: result.supportingArtists,
            },
          });
          continue;
        }
      }

      strategies[strategy] += 1;
      if (hides) hidden += 1;
      if (unchanged) continue;

      if (sample.length < (options.sampleSize ?? SAMPLE_SIZE)) {
        sample.push({
          eventId: row.id,
          title: row.title,
          strategy,
          headliners: result.headliners,
          supportingArtists: result.supportingArtists,
          before: {
            headliners: row.headliners ?? [],
            supportingArtists: row.supportingArtists ?? [],
          },
          hides,
        });
      }

      updated += 1;
      if (options.dryRun) continue;

      // All four artist columns move together. The display arrays are written
      // as well as the canonical ones because the projection pairs each
      // canonical headliner with its raw spelling from `headliners`, the
      // casing and accents canonical form stripped: canonical-only would
      // project 'kokoroko'.
      const written = await db
        .update(events)
        .set({
          headliners: result.headliners,
          canonicalHeadliners,
          supportingArtists: result.supportingArtists,
          canonicalSupporting,
          ...(hides ? { hiddenFromConsumer: true } : {}),
          updatedAt: new Date(),
        })
        // Re-checked at write time: an admin may save the lineup while the
        // run is adjudicating this row.
        .where(
          and(
            eq(events.id, row.id),
            eq(events.manual, false),
            isNull(events.lineupEditedAt),
          ),
        )
        .returning({ id: events.id });
      // Only a row actually written is rebuilt: one whose lineup was locked
      // meanwhile keeps its rows, which whoever saved it maintains.
      if (written.length > 0) rewrittenIds.push(row.id);
    }

    // Admin 4a-2: one `event_artists` rebuild for the batch's rewritten rows,
    // after their writes committed. A failure never undoes a bill: it is
    // reported, and the next crawl of the row or the backfill rebuilds them.
    if (rewrittenIds.length > 0) {
      try {
        await syncEventArtists(db, rewrittenIds);
      } catch (err) {
        reportFailure({
          event: 'rederive.event_artists_sync_failed',
          severity: 'warn',
          eventCount: rewrittenIds.length,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    if (stopped) break;
  }

  return {
    scanned,
    derived,
    updated,
    hidden,
    stopped,
    strategies,
    sample,
    unresolvedJoined,
    notWritten,
  };
}
