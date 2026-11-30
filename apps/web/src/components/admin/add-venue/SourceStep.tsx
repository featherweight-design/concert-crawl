'use client';

/**
 * Add a venue, step 2: Source (`05/step-2-source` and its state boards). The
 * page is tested the moment the step opens, with the real crawler and the real
 * rules, and nothing it finds is published (plan decision 3). A robots.txt
 * refusal stops here and offers Ask the venue.
 */

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { AdminButton, StatusBadge } from '@/components/admin/primitives';
import {
  Card,
  FeedFields,
  ModeRadio,
  errorStyle,
  fieldLabel,
  inputStyle,
  linkButton,
} from '@/components/admin/venues/source/source-parts';
import {
  FEED_SELLERS,
  READ_MODES,
  feedColumnsOf,
  sellerName,
  type FeedSeller,
  type ReadMode,
} from '@/components/admin/venues/source/source-rules';
import {
  readTestCrawl,
  testCrawlVenue,
  updateVenue,
} from '@/lib/actions/venues';
import {
  hostAndPath,
  normalizeWebsite,
  sampleDateLabel,
  viaOf,
} from './add-venue-rules';
import {
  SAMPLE_LIMIT,
  feedSellerOfStrategy,
  testStateOf,
  type TestState,
} from './source-test-rules';

const COPY = ADMIN_COPY.addVenue;
const SOURCE = COPY.source;
// The radios and feed fields are the venue Source tab's, so the two never drift.
const READ = ADMIN_COPY.venueSource.read;
const FEED_KEYS = [
  'platform',
  'platformVenueId',
  'apiProvider',
  'apiAccountId',
] as const;
const POLL_MS = 2000;
// A test crawl waits its turn in the crawler's queue; past this it is called
// slow rather than watched forever.
const POLL_MAX_MS = 180_000;
const PAGE_ID = 'add-venue-source-page';
const MODE_NAME = 'add-venue-source-mode';

/** The feed a test reads: its seller and the ID typed for it. */
interface Feed {
  seller: FeedSeller;
  id: string;
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const lineStyle: CSSProperties = {
  fontSize: 13,
  color: 'var(--fg-muted)',
  lineHeight: 1.45,
  margin: 0,
};

interface SourceStepProps {
  phone: boolean;
  venueId: string;
  venueName: string;
  /** The saved calendar page, a full link. */
  pageUrl: string;
  /** The page link as saved by this step, so the flow keeps Basics in step. */
  onPageSaved: (url: string) => void;
  /** Opens Ask the venue, offered on a robots.txt refusal. */
  onAsk: () => void;
  /** Every state the test card shows, so the flow knows when Review is ready. */
  onStateChange: (state: TestState) => void;
}

const costLabel = (usd: number): string =>
  usd > 0 ? `$${usd.toFixed(2)}` : SOURCE.test.noCost;

const TestBody = ({
  state,
  pageUrl,
  phone,
  feed,
  onAsk,
}: {
  state: TestState;
  pageUrl: string;
  phone: boolean;
  /** The feed being tested, or null on the calendar page. */
  feed: Feed | null;
  onAsk: () => void;
}) => {
  const test = SOURCE.test;
  if (state.kind === 'idle') {
    return <p style={lineStyle}>{feed === null ? test.idle : test.idleFeed}</p>;
  }
  if (state.kind === 'running') {
    return (
      <>
        <StatusBadge kind="signal" dot>
          {test.running}
        </StatusBadge>
        <p style={{ ...lineStyle, color: 'var(--fg)' }}>{test.runningSub}</p>
      </>
    );
  }
  if (state.kind === 'found') {
    const { result } = state;
    const resultSeller = feedSellerOfStrategy(result.strategy);
    const via =
      resultSeller === null
        ? SOURCE.via[viaOf(result.counts)]
        : SOURCE.viaFeed(sellerName(resultSeller));
    const samples = result.samples.slice(0, SAMPLE_LIMIT);
    const more = result.found - samples.length;
    // Desktop only: the phone board draws the crawl rules without a duration.
    // Older results carry none: show nothing rather than a guess.
    const took = (line: string): string =>
      result.durationMs === undefined
        ? line
        : test.withTook(line, result.durationMs);
    return (
      <>
        {phone ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <StatusBadge kind="success" dot>
              {test.passedCount(result.found)}
            </StatusBadge>
            <span style={lineStyle}>
              {resultSeller === null
                ? test.rules
                : `${sellerName(resultSeller)} · ${costLabel(result.costUsd)}`}
            </span>
          </div>
        ) : (
          <>
            <StatusBadge kind="success" dot>
              {test.passed}
            </StatusBadge>
            <p style={{ ...lineStyle, color: 'var(--fg)' }}>
              {took(test.found(result.found, via, costLabel(result.costUsd)))}
            </p>
          </>
        )}
        <ul
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          {samples.map((sample) => (
            <li
              key={`${sample.date}-${sample.artist}`}
              style={{ display: 'flex', gap: 12, fontSize: 13 }}
            >
              <span style={{ color: 'var(--fg-muted)', minWidth: 78 }}>
                {sampleDateLabel(sample.date)}
              </span>
              <span style={{ overflowWrap: 'anywhere' }}>{sample.artist}</span>
            </li>
          ))}
        </ul>
        {more > 0 && <p style={lineStyle}>{test.more(more)}</p>}
      </>
    );
  }
  if (state.kind === 'none' && feed !== null) {
    const seller = sellerName(feed.seller);
    return (
      <>
        <StatusBadge kind="danger" dot>
          {SOURCE.feedNone.badge}
        </StatusBadge>
        <strong style={{ fontSize: 14 }}>
          {SOURCE.feedNone.sub(seller, state.durationMs)}
        </strong>
        <p style={lineStyle}>{SOURCE.feedNone.body(seller, feed.id)}</p>
      </>
    );
  }
  if (state.kind === 'none') {
    return (
      <>
        <StatusBadge kind="warning" dot>
          {test.noneBadge}
        </StatusBadge>
        <strong style={{ fontSize: 14 }}>{test.noneTitle}</strong>
        <p style={lineStyle}>{test.noneBody}</p>
      </>
    );
  }
  if (state.kind === 'robots') {
    const { host, path } = hostAndPath(pageUrl);
    return (
      <>
        <StatusBadge kind="warning" dot>
          {SOURCE.robots.badge}
        </StatusBadge>
        <strong style={{ fontSize: 14 }}>{SOURCE.robots.title}</strong>
        <p style={lineStyle}>{SOURCE.robots.body(host, path)}</p>
        <div
          style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--fg-muted)' }}
        >
          {SOURCE.robots.what}
        </div>
        <div>
          <AdminButton
            variant="outline"
            onClick={onAsk}
            data-testid="add-venue-ask"
          >
            {SOURCE.robots.ask}
          </AdminButton>
        </div>
      </>
    );
  }
  if (state.kind === 'refused') {
    return <p style={lineStyle}>{SOURCE.refused[state.code]}</p>;
  }
  if (state.kind === 'timedOut') {
    return <p style={lineStyle}>{test.timedOut}</p>;
  }
  return (
    <>
      <StatusBadge kind="warning" dot>
        {test.noneBadge}
      </StatusBadge>
      <strong style={{ fontSize: 14 }}>{test.failedTitle}</strong>
      <p style={lineStyle}>{test.failedBody}</p>
    </>
  );
};

export const SourceStep = ({
  phone,
  venueId,
  venueName,
  pageUrl,
  onPageSaved,
  onAsk,
  onStateChange,
}: SourceStepProps) => {
  const [page, setPage] = useState(pageUrl);
  const [saved, setSaved] = useState(pageUrl);
  const [pageError, setPageError] = useState<string | null>(null);
  // The feed fields hold their own draft, so toggling back keeps the page typed.
  const [mode, setMode] = useState<ReadMode>('page');
  const [seller, setSeller] = useState<FeedSeller | null>(null);
  const [feedId, setFeedId] = useState('');
  const [feedError, setFeedError] = useState<string | null>(null);
  const feed: Feed | null =
    mode === 'feed' && seller !== null ? { seller, id: feedId.trim() } : null;
  // The feed's test needs a seller and an ID before it can run.
  const feedReady = mode === 'page' || (feed !== null && feed.id !== '');
  const [state, setState] = useState<TestState>(
    // An unusable saved link has nothing to test until the admin fixes it.
    normalizeWebsite(pageUrl) === null ? { kind: 'idle' } : { kind: 'running' },
  );
  const running = useRef(false);
  const cancelled = useRef(false);

  const run = async () => {
    if (running.current) return;
    if (mode === 'feed') {
      if (feed === null || feed.id === '') {
        setFeedError(
          seller === null
            ? READ.seller.required
            : READ.feedId.required(sellerName(seller)),
        );
        setState({ kind: 'idle' });
        return;
      }
    }
    const url = normalizeWebsite(page);
    if (url === null && mode === 'page') {
      setPageError(COPY.errors.websiteInvalid);
      setState({ kind: 'idle' });
      return;
    }
    running.current = true;
    setPageError(null);
    setFeedError(null);
    setState({ kind: 'running' });
    try {
      if (mode === 'feed' && feed !== null) {
        // The same columns the venue's Source tab writes, so the test and the
        // saved venue read one feed.
        const columns = feedColumnsOf(feed.seller, feed.id);
        const formData = new FormData();
        formData.set('websiteUrl', saved);
        formData.set('extractionStrategy', '');
        for (const key of FEED_KEYS) formData.set(key, columns[key] ?? '');
        const outcome = await updateVenue(venueId, formData);
        if (!outcome.success) {
          setFeedError(COPY.errors.saveFailed);
          setState({ kind: 'idle' });
          return;
        }
      } else if (url !== null && url !== saved) {
        const formData = new FormData();
        formData.set('websiteUrl', url);
        const outcome = await updateVenue(venueId, formData);
        if (!outcome.success) {
          setPageError(COPY.errors.saveFailed);
          setState({ kind: 'idle' });
          return;
        }
        setSaved(url);
        setPage(url);
        onPageSaved(url);
      }
      // Back during the save: nothing is reading the test, so do not queue one.
      if (cancelled.current) return;
      const started = await testCrawlVenue(venueId);
      if (!started.ok) {
        setState(
          started.code === 'robots_disallowed'
            ? { kind: 'robots' }
            : { kind: 'refused', code: started.code },
        );
        return;
      }
      const deadline = Date.now() + POLL_MAX_MS;
      while (!cancelled.current && Date.now() < deadline) {
        await sleep(POLL_MS);
        const trigger = await readTestCrawl(started.triggerId);
        if (trigger?.status === 'done' || trigger?.status === 'failed') {
          setState(testStateOf(trigger.testResult ?? null));
          return;
        }
      }
      if (!cancelled.current) setState({ kind: 'timedOut' });
    } catch (err: unknown) {
      console.error('SourceStep: test crawl failed', { venueId, err });
      setState({ kind: 'failed' });
    } finally {
      running.current = false;
    }
  };

  // The test starts when the step opens. The cleanup only stops the poll;
  // StrictMode's second mount clears the flag again.
  useEffect(() => {
    cancelled.current = false;
    void run();
    return () => {
      cancelled.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open: `run` reads the page as first shown
  }, []);

  useEffect(() => {
    onStateChange(state);
  }, [state, onStateChange]);

  const busy = state.kind === 'running';
  return (
    <>
      <div>
        <h1 style={{ margin: 0, fontSize: phone ? 20 : 22, fontWeight: 800 }}>
          {SOURCE.title(venueName.trim() || COPY.rail.unnamed)}
        </h1>
        <p style={{ ...lineStyle, marginTop: 6 }}>{SOURCE.sub}</p>
      </div>
      <Card
        title={SOURCE.where}
        phone={phone}
        testId="add-venue-source-where"
        actions={
          <button
            type="button"
            onClick={() => void run()}
            disabled={busy || !feedReady}
            data-testid="add-venue-test-again"
            style={{
              ...linkButton,
              opacity: busy || !feedReady ? 0.5 : 1,
              cursor: busy || !feedReady ? 'not-allowed' : 'pointer',
            }}
          >
            {SOURCE.testAgain}
          </button>
        }
      >
        <div>
          <label htmlFor={PAGE_ID} style={fieldLabel}>
            {SOURCE.calendarPage}
          </label>
          <input
            id={PAGE_ID}
            type="url"
            value={page}
            disabled={busy}
            aria-invalid={pageError !== null}
            aria-describedby={
              pageError === null ? undefined : `${PAGE_ID}-error`
            }
            onChange={(event) => {
              setPage(event.target.value);
              setPageError(null);
            }}
            style={{
              ...inputStyle(pageError !== null, true),
              // iOS Safari zooms a focused input under 16px.
              ...(phone ? { fontSize: 16 } : {}),
            }}
          />
          {pageError !== null && (
            <div id={`${PAGE_ID}-error`} role="alert" style={errorStyle}>
              {pageError}
            </div>
          )}
        </div>
        <div
          role="radiogroup"
          aria-label={SOURCE.where}
          style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
        >
          {READ_MODES.map((value) => (
            <ModeRadio
              key={value}
              name={MODE_NAME}
              mode={value}
              checked={mode === value}
              sub={
                value === 'page'
                  ? READ.modes.page.sub
                  : READ.modes.feed.sub(FEED_SELLERS.map(sellerName))
              }
              disabled={busy}
              onPick={(next) => {
                setMode(next);
                setFeedError(null);
                setState({ kind: 'idle' });
              }}
            />
          ))}
        </div>
        {mode === 'feed' && (
          <div
            data-testid="add-venue-source-feed-fields"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              ...(phone ? {} : { paddingLeft: 30 }),
            }}
          >
            <FeedFields
              ids="add-venue-source"
              venueName={venueName.trim() || COPY.rail.unnamed}
              seller={seller}
              feedId={feedId}
              error={feedError ?? undefined}
              disabled={busy}
              onSeller={(next) => {
                setSeller(next);
                setFeedId('');
                setFeedError(null);
                setState({ kind: 'idle' });
              }}
              onFeedId={(next) => {
                setFeedId(next);
                setFeedError(null);
                setState({ kind: 'idle' });
              }}
            />
          </div>
        )}
      </Card>
      <Card
        title={
          state.kind === 'running'
            ? SOURCE.test.runningTitle(venueName.trim() || COPY.rail.unnamed)
            : SOURCE.test.title
        }
        phone={phone}
        testId="add-venue-source-test"
        warning={state.kind === 'robots'}
        danger={state.kind === 'none' && feed !== null}
      >
        <div
          aria-live="polite"
          data-state={state.kind}
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          <TestBody
            state={state}
            pageUrl={saved}
            phone={phone}
            feed={feed}
            onAsk={onAsk}
          />
        </div>
      </Card>
    </>
  );
};
