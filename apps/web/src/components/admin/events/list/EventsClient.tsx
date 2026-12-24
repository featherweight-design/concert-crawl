'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { Eye, Search } from 'lucide-react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import {
  AdminButton,
  AdminTabs,
  CouldntLoad,
  EmptyState,
  useIsPhone,
} from '@/components/admin/primitives';
import { StatusChip } from '@/components/consumer/StatusChip';
import { VenueTile } from '@/components/consumer/venue-glyph';
import { LoadMoreFooter, type LoadMoreState } from '../../crawl-runs/RunsList';
import { AddShow } from '../add/AddShow';
import { fieldDate } from '../edit/event-detail';
import {
  eventsListApi,
  type EventListCounts,
  type EventListPage,
  type VenueCount,
} from './events-api';
import { ApproveReports } from './ApproveReports';
import { EVENTS_HEADING_ID, EventsList } from './EventsList';
import { EventsSkeleton } from './EventsSkeleton';
import {
  EMPTY_FILTERS,
  EVENT_LIST_STATUSES,
  MAX_VENUE_FILTER,
  STATUS_CHIP,
  dateSpan,
  eventsListHref,
  filtersFromParams,
  hasFilters,
  isFilterStatusFor,
  statusFilterOptions,
  type EventFilters,
  type When,
} from './events-rules';
import { PastStatusMenu } from './PastStatusMenu';
import {
  ChipCount,
  ClearMark,
  FilterPicker,
  chipStyle,
  pickedChipStyle,
} from './FilterPicker';

const COPY = ADMIN_COPY.eventsList;
const ADD_COPY = ADMIN_COPY.addShow;
const RUNS_COPY = ADMIN_COPY.venueRuns;

/** `A3/09/load-more`: "Showing 25 of N", Load 25 more. */
export const EVENTS_PAGE_SIZE = 25;
const SEARCH_DEBOUNCE_MS = 300;
const WHENS = ['upcoming', 'past'] as const satisfies readonly When[];
const WHEN_PANEL_ID = 'events-when-panel';

interface Loaded {
  /** The filters' URL, so a page is only ever extended for its own filters. */
  key: string;
  when: When;
  data: EventListPage;
}

/**
 * 4b-1 Events (`06/events`, `06/events-mobile`, `06/past-shows`, with the
 * filters of `06/venue-filter` and `06/status-filter`; Past's filters and
 * footer from addendum 6 `36/past-d`, `36/past-status-menu-d`, `36/past-m`). Every filter lives in
 * the URL, so a filtered list can be linked and reloaded; the rows load in
 * the browser with the admin's token. Add a show (4b-3) opens over it.
 */
export const EventsClient = () => {
  const { getToken } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isPhone = useIsPhone();
  const api = useMemo(() => eventsListApi(getToken), [getToken]);

  const paramsKey = searchParams?.toString() ?? '';
  const filters = useMemo(
    () => filtersFromParams(new URLSearchParams(paramsKey)),
    [paramsKey],
  );

  const filtersKey = eventsListHref(filters);

  // The last page loaded, with the filters it was loaded for. Its rows are
  // drawn only under those exact filters, and Load more only extends it
  // there; its counts serve the chips while another load on the same side is
  // in flight.
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loadState, setLoadState] = useState<LoadMoreState>('idle');
  const [text, setText] = useState(filters.query);
  const [adding, setAdding] = useState(false);
  // The search this page last put in the URL. Only a URL search that differs
  // from it (Back, a link) rewrites the box, so typing during a pending
  // navigation is never dropped.
  const navigatedQuery = useRef(filters.query);

  const navigate = useCallback(
    (next: EventFilters) => {
      navigatedQuery.current = next.query.trim();
      router.replace(eventsListHref(next), { scroll: false });
    },
    [router],
  );

  // Every venue a load has named. The API lists each venue with a show in the
  // scope (side and search), at 0 when the other filters empty it; a ticked
  // venue with no show in the scope at all (the search leaves it out, or a
  // linked URL) is missing from `byVenue`, and still needs a row (at 0) to
  // untick in the picker.
  const knownVenues = useRef(new Map<string, VenueCount>());

  // Only the newest load may write: a slow older one must not overwrite it.
  const latestLoad = useRef(0);
  const load = useCallback(async () => {
    const mine = ++latestLoad.current;
    // A failure belongs to the load that hit it; a new load starts clean.
    setFailed(false);
    setLoadState('idle');
    setPending(true);
    try {
      const data = await api.list(filters, 0, EVENTS_PAGE_SIZE);
      if (mine !== latestLoad.current) return;
      for (const venue of data.counts.byVenue)
        knownVenues.current.set(venue.venueId, venue);
      setLoaded({ key: eventsListHref(filters), when: filters.when, data });
      setFailed(false);
    } catch (err) {
      console.error('[admin events] list failed', err);
      if (mine === latestLoad.current) setFailed(true);
    } finally {
      if (mine === latestLoad.current) setPending(false);
    }
  }, [api, filters]);

  useEffect(() => {
    void load();
  }, [load]);

  // Typing settles before it reaches the URL.
  useEffect(() => {
    if (text.trim() === filters.query) return undefined;
    const timer = setTimeout(
      () => navigate({ ...filters, query: text }),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [text, filters, navigate]);

  const urlQuery = filters.query;
  useEffect(() => {
    if (urlQuery === navigatedQuery.current) return;
    navigatedQuery.current = urlQuery;
    setText(urlQuery);
  }, [urlQuery]);

  const onLoadMore = async () => {
    // A page loaded for other filters, or a load still in flight, would
    // append the wrong rows at the wrong offset.
    if (loaded === null || pending || loaded.key !== filtersKey) return;
    const mine = latestLoad.current;
    const { key } = loaded;
    setLoadState('loading');
    try {
      // Offset paging: a show that crosses into Past between pages shifts the
      // offset by one (a known limit); the id dedupe below drops any repeat.
      const next = await api.list(
        filters,
        loaded.data.rows.length,
        EVENTS_PAGE_SIZE,
      );
      if (mine !== latestLoad.current) return;
      setLoaded((current) => {
        if (current === null || current.key !== key) return current;
        const seen = new Set(current.data.rows.map((row) => row.id));
        return {
          ...current,
          data: {
            ...next,
            rows: [
              ...current.data.rows,
              ...next.rows.filter((row) => !seen.has(row.id)),
            ],
          },
        };
      });
      setLoadState('idle');
    } catch (err) {
      console.error('[admin events] load more failed', err);
      if (mine === latestLoad.current) setLoadState('failed');
    }
  };

  const onWhen = (when: When) => {
    if (when !== filters.when)
      navigate({ ...EMPTY_FILTERS, when, query: filters.query });
  };

  const onClear = () => {
    setText('');
    navigate({ ...EMPTY_FILTERS, when: filters.when });
  };

  const past = filters.when === 'past';
  // Rows are drawn only under the filters they were loaded for. The counts
  // are faceted under every filter, so they are exact for the filters they
  // were loaded for; while a filter change on the same side loads, the last
  // ones stay up so the chips never blank, and the new load replaces them.
  const page =
    loaded !== null && loaded.key === filtersKey ? loaded.data : null;
  const counts =
    loaded !== null && loaded.when === filters.when
      ? loaded.data.counts
      : undefined;
  // Those last counts belong to other filters while this load is in flight,
  // so a picker's Show N waits for the new ones.
  const countsStale = pending && loaded !== null && loaded.key !== filtersKey;

  // `06/events`: Add a show, a secondary button at the title row's end.
  const addShowButton = !isPhone && (
    <AdminButton
      type="button"
      variant="outline"
      onClick={() => setAdding(true)}
      style={{ height: 36, flex: 'none' }}
    >
      {ADD_COPY.open}
    </AdminButton>
  );

  const header = (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12 }}>
      <header
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
          flex: 1,
          minWidth: 0,
        }}
      >
        {!isPhone && (
          <h1
            id={EVENTS_HEADING_ID}
            // Focus lands here after a delete leaves no row beside it.
            tabIndex={-1}
            style={{
              outline: 'none',
              margin: 0,
              fontSize: 28,
              fontWeight: 800,
              letterSpacing: '-0.02em',
              color: 'var(--fg)',
            }}
          >
            {COPY.title}
          </h1>
        )}
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--fg-muted)' }}>
          {past
            ? isPhone
              ? COPY.pastPhoneSubtitle
              : COPY.pastSubtitle
            : counts === undefined
              ? null
              : isPhone
                ? COPY.phoneSubtitle(counts.all)
                : COPY.subtitle(counts.all)}
        </p>
      </header>
      {addShowButton}
    </div>
  );

  // Rendered only while open, so closing drops the draft.
  const addShow = adding && (
    <AddShow phone={isPhone} onClose={() => setAdding(false)} />
  );

  // 4b#23: the phone's Add a show joins the chip row.
  const addShowChip = isPhone && (
    <button
      type="button"
      style={chipStyle(false)}
      onClick={() => setAdding(true)}
    >
      {ADD_COPY.open}
    </button>
  );

  if (failed && loaded === null) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {header}
        {/* The phone has no header button, so the chip stands alone here:
            adding a show doesn't need the list. */}
        {addShowChip && <div style={{ display: 'flex' }}>{addShowChip}</div>}
        <CouldntLoad page={COPY.title} onRetry={() => void load()} />
        {addShow}
      </div>
    );
  }

  if (loaded === null) {
    return <EventsSkeleton />;
  }

  const searchBox = (
    <label
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        height: 36,
        width: isPhone ? '100%' : 260,
        flex: 'none',
        padding: '0 12px',
        borderRadius: 10,
        border: '1px solid var(--border)',
        background: 'var(--surface-1)',
        color: 'var(--fg-subtle)',
      }}
    >
      <Search size={15} strokeWidth={1.7} aria-hidden="true" />
      <input
        type="search"
        value={text}
        onChange={(evt) => setText(evt.target.value)}
        placeholder={COPY.search}
        aria-label={COPY.search}
        style={{
          flex: 1,
          minWidth: 0,
          border: 'none',
          outline: 'none',
          background: 'transparent',
          fontSize: 13,
          color: 'var(--fg)',
        }}
      />
    </label>
  );

  // The phone's two-part Upcoming / Past toggle above search, on both sides
  // (`36/past-m`, superseding the Upcoming chip of `06/events-mobile`). Both
  // tabs control the one list panel below.
  const whenToggle = (
    <AdminTabs
      tabs={WHENS.map((when) => ({ key: when, label: COPY.when[when] }))}
      value={filters.when}
      onChange={onWhen}
      label={COPY.whenLabel}
      tabId={(when) => `events-when-${when}`}
      panelId={() => WHEN_PANEL_ID}
      variant="segments"
      phone
      testId="events-when"
    />
  );

  const whenChips = WHENS.map((when) => (
    <button
      key={when}
      type="button"
      aria-pressed={filters.when === when}
      style={chipStyle(filters.when === when)}
      onClick={() => onWhen(when)}
    >
      {COPY.when[when]}
    </button>
  ));

  // On, a count chip keeps its count and gains a × (`04/filter-chips-picked`);
  // the whole chip still toggles, so the × is drawn, not a second button.
  const toggleChip = (key: 'noPrice' | 'hidden', count: number) => {
    const on = filters[key];
    return (
      <button
        key={key}
        type="button"
        aria-pressed={on}
        style={on ? pickedChipStyle : chipStyle(false)}
        onClick={() => navigate({ ...filters, [key]: !on })}
      >
        {on && key === 'hidden' && (
          <Eye
            size={13}
            strokeWidth={1.6}
            aria-hidden="true"
            style={{ flex: 'none', display: 'block', color: 'var(--fg-muted)' }}
          />
        )}
        {COPY[key]}
        <ChipCount count={count} on={on} />
        {on && <ClearMark />}
      </button>
    );
  };

  // The venue chip's pick: the glyph and name, or the first two glyphs
  // stacked and "Red Rocks +1". A linked venue with no show in any load so
  // far has no name to show, so the chip counts them instead.
  const pickedVenues = (() => {
    const [firstId] = filters.venueIds;
    const first =
      firstId === undefined ? undefined : knownVenues.current.get(firstId);
    const more = filters.venueIds.length - 1;
    // "First name, then +N": with the first pick unnamed, count them all.
    if (first === undefined) {
      const text = COPY.venueCount(filters.venueIds.length);
      return { text, node: text };
    }
    const text = more === 0 ? first.name : COPY.venuesPicked(first.name, more);
    const glyphs = filters.venueIds.slice(0, 2).flatMap((id) => {
      const venue = knownVenues.current.get(id);
      return venue === undefined ? [] : [venue];
    });
    const node = (
      <>
        <span style={{ display: 'inline-flex', flex: 'none' }}>
          {glyphs.map((venue, index) => (
            <span
              key={venue.venueId}
              style={{
                display: 'inline-flex',
                marginLeft: index === 0 ? 0 : -6,
                borderRadius: 5,
                boxShadow: index === 0 ? 'none' : '0 0 0 2px var(--surface-2)',
              }}
            >
              <VenueTile slug={venue.slug} name={venue.name} size={18} />
            </span>
          ))}
        </span>
        {/* A long name ellipsises rather than push the row past 320px. */}
        <span
          style={{
            minWidth: 0,
            maxWidth: 180,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {text}
        </span>
      </>
    );
    return { text, node };
  })();

  // The status chip's pick: the StatusChip itself, or "2 statuses".
  const [onlyStatus] = filters.statuses;
  const pickedStatuses =
    filters.statuses.length === 1 && onlyStatus !== undefined
      ? {
          text: COPY.status[onlyStatus],
          node: (
            <StatusChip
              status={STATUS_CHIP[onlyStatus]}
              label={COPY.status[onlyStatus]}
            />
          ),
        }
      : (() => {
          const text = COPY.statusesPicked(filters.statuses.length);
          return { text, node: text };
        })();

  const withTicked = (byVenue: readonly VenueCount[]): VenueCount[] => {
    const listed = new Set(byVenue.map((venue) => venue.venueId));
    const ticked = filters.venueIds.flatMap((id) => {
      const known = knownVenues.current.get(id);
      return listed.has(id) || known === undefined
        ? []
        : [{ ...known, total: 0 }];
    });
    return [...byVenue, ...ticked];
  };

  const filterChipsFor = (shownCounts: EventListCounts) => ({
    venue: (
      <FilterPicker
        key="venue"
        label={COPY.anyVenue}
        picked={pickedVenues.node}
        pickedLabel={COPY.venuePickedLabel(pickedVenues.text)}
        clearLabel={COPY.clearVenues}
        testId="venue-filter"
        search={COPY.findVenue}
        max={MAX_VENUE_FILTER}
        stale={countsStale}
        unticked={shownCounts.byVenue.reduce(
          (sum, venue) => sum + venue.total,
          0,
        )}
        selected={filters.venueIds}
        options={withTicked(shownCounts.byVenue)
          .sort(
            (one, two) =>
              two.total - one.total || one.name.localeCompare(two.name),
          )
          .map((venue) => ({
            key: venue.venueId,
            label: venue.name,
            count: venue.total,
            icon: <VenueTile slug={venue.slug} name={venue.name} size={20} />,
          }))}
        onApply={(venueIds) => navigate({ ...filters, venueIds })}
      />
    ),
    status: (
      <FilterPicker
        key="status"
        label={COPY.anyStatus}
        picked={pickedStatuses.node}
        pickedLabel={COPY.statusPickedLabel(pickedStatuses.text)}
        clearLabel={COPY.clearStatuses}
        testId="status-filter"
        stale={countsStale}
        // Every status, not only the pickable ones: with nothing ticked,
        // No longer listed and Played rows show too.
        unticked={EVENT_LIST_STATUSES.reduce(
          (sum, status) => sum + (shownCounts.byStatus[status] ?? 0),
          0,
        )}
        selected={filters.statuses}
        options={statusFilterOptions(filters.when).map((status) => ({
          key: status,
          label: COPY.status[status],
          count: shownCounts.byStatus[status] ?? 0,
        }))}
        menu={
          past ? (
            <PastStatusMenu
              selected={filters.statuses}
              onPick={(statuses) => navigate({ ...filters, statuses })}
            />
          ) : undefined
        }
        onApply={(keys) =>
          navigate({
            ...filters,
            statuses: keys.filter(isFilterStatusFor(filters.when)),
          })
        }
      />
    ),
    noPrice: toggleChip('noPrice', shownCounts.noPrice),
    hidden: toggleChip('hidden', shownCounts.hidden),
  });

  // One night (`?date=`, from Add a show's "See all N on Events"): the picked
  // chip with its ×, clearing back to every night. Undrawn; follows
  // `04/filter-chips-picked`.
  const dayChip =
    filters.date === '' ? null : (
      <button
        key="date"
        type="button"
        aria-label={COPY.dayClear(fieldDate(filters.date, false))}
        style={pickedChipStyle}
        onClick={() => navigate({ ...filters, date: '' })}
      >
        {fieldDate(filters.date, false)}
        <ClearMark />
      </button>
    );

  // They wait for this side's first counts, which the skeleton below covers.
  // Past draws only venue and status (`36/past-d`, `36/past-m`).
  const filterChips = counts === undefined ? null : filterChipsFor(counts);

  // Desktop draws one row: search, the side, a rule, then the filters. The
  // phone stacks the side's toggle over search over a scrolling chip row in
  // the board's order (`36/past-m`; `06/events-mobile` for Upcoming's chips).
  const filterRow = isPhone ? (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ paddingBottom: 2 }}>{whenToggle}</div>
      {searchBox}
      <div style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>
        {filterChips &&
          (past
            ? [filterChips.venue, filterChips.status]
            : [
                filterChips.noPrice,
                filterChips.hidden,
                filterChips.venue,
                filterChips.status,
              ])}
        {dayChip}
        {addShowChip}
      </div>
    </div>
  ) : (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 8,
      }}
    >
      {searchBox}
      {whenChips}
      {filterChips && (
        <>
          <span
            aria-hidden="true"
            style={{ width: 1, height: 24, background: 'var(--border)' }}
          />
          {filterChips.venue}
          {filterChips.status}
          {dayChip}
          {!past && filterChips.noPrice}
          {!past && filterChips.hidden}
        </>
      )}
    </div>
  );

  // `36/past-d`: "Showing Nov 4–8 · newest first · Load older"; `36/past-m`
  // draws Load older alone, centred. Loading and a failure are undrawn, so
  // they follow `LoadMoreFooter`: its words while loading, its alert after.
  const pastFooter = (shownPage: EventListPage) => {
    const more = shownPage.rows.length < shownPage.total;
    const state = pending ? 'loading' : loadState;
    const newest = shownPage.rows[0]?.date;
    const oldest = shownPage.rows.at(-1)?.date;
    const span =
      newest === undefined || oldest === undefined
        ? null
        : dateSpan(oldest, newest);
    const loadOlder = more && (
      <button
        type="button"
        aria-disabled={state === 'loading' || undefined}
        onClick={() => {
          if (state !== 'loading') void onLoadMore();
        }}
        style={{
          padding: 0,
          border: 'none',
          background: 'transparent',
          font: 'inherit',
          fontWeight: 600,
          color: state === 'loading' ? 'var(--fg-muted)' : 'var(--signal)',
          cursor: state === 'loading' ? 'default' : 'pointer',
        }}
      >
        {state === 'loading' ? RUNS_COPY.loading : COPY.loadOlder}
      </button>
    );
    const failure = state === 'failed' && (
      <span role="alert" style={{ color: 'var(--danger)' }}>
        {COPY.loadMoreFailed}
      </span>
    );
    if (isPhone)
      return more || failure ? (
        <div
          data-testid="events-load-more"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 6,
            padding: '14px 0',
            fontSize: 13,
          }}
        >
          {failure}
          {loadOlder}
        </div>
      ) : null;
    return (
      <div
        data-testid="events-load-more"
        style={{
          padding: '12px 18px',
          borderTop: '1px solid var(--border)',
          fontSize: 12.5,
          color: 'var(--fg-subtle)',
        }}
      >
        {span !== null && COPY.pastShowing(span)}
        {span !== null && more && COPY.separator}
        {loadOlder}
        {failure && <span style={{ marginLeft: 12 }}>{failure}</span>}
      </div>
    );
  };

  const footer = (shownPage: EventListPage) => {
    if (past) return pastFooter(shownPage);
    const shown = shownPage.rows.length;
    return (
      <div style={{ padding: isPhone ? '0 0 12px' : '0 18px 14px' }}>
        <LoadMoreFooter
          shown={shown}
          total={shownPage.total}
          step={Math.min(
            EVENTS_PAGE_SIZE,
            Math.max(0, shownPage.total - shown),
          )}
          more={shown < shownPage.total}
          // Nothing more loads while a load for these filters is in flight.
          state={pending ? 'loading' : loadState}
          onLoadMore={() => void onLoadMore()}
          failedLabel={COPY.loadMoreFailed}
          testId="events-load-more"
        />
      </div>
    );
  };

  const content = failed ? (
    <CouldntLoad page={COPY.title} onRetry={() => void load()} />
  ) : page === null ? (
    // A page for other filters is still on hand: the rows' skeleton, under
    // the filter row, until these filters' page arrives (`07/loading-events`,
    // plain rows on the phone).
    <EventsSkeleton rowsOnly />
  ) : page.total === 0 ? (
    <EmptyState
      title={COPY.empty.title}
      body={COPY.empty.body}
      action={
        hasFilters(filters) ? (
          <AdminButton type="button" variant="outline" onClick={onClear}>
            {COPY.empty.clear}
          </AdminButton>
        ) : undefined
      }
    />
  ) : isPhone ? (
    <div>
      <EventsList rows={page.rows} when={filters.when} />
      {footer(page)}
    </div>
  ) : (
    <div
      style={{
        borderRadius: 14,
        border: '1px solid var(--border)',
        background: 'var(--surface-1)',
        overflow: 'hidden',
      }}
    >
      <EventsList
        rows={page.rows}
        when={filters.when}
        // Saves, then reloads before the dialog closes, so the row's tag and
        // the Hidden count agree and the ⋯ never offers Hide twice.
        onHide={async (row) => {
          await api.hide(row.id);
          await load();
        }}
        // A refusal throws to the dialog, which says why; a delete reloads.
        onDelete={async (row) => {
          await api.remove(row.id);
          await load();
        }}
        // A merge deleted one of the two rows: reload so it is gone.
        onMerged={load}
      />
      {footer(page)}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {header}
      {!past && <ApproveReports />}
      {filterRow}
      {isPhone ? (
        <div
          id={WHEN_PANEL_ID}
          role="tabpanel"
          aria-labelledby={`events-when-${filters.when}`}
        >
          {content}
        </div>
      ) : (
        content
      )}
      {addShow}
    </div>
  );
};
