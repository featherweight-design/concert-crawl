'use client';

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { CSSProperties } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import type {
  AdminTestEmailResult,
  AllClearFacts,
  NeedsYouCount,
} from '@concert-crawl/types';
import { apiClient } from '@/lib/api';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import {
  AdminButton,
  ConfirmDialog,
  CouldntLoad,
  CouldntLoadPage,
  DOCKED_PANEL_WIDTH,
  SaveFailedToast,
  useIsNarrowDesktop,
  useIsPhone,
} from '@/components/admin/primitives';
import { CONTENT_GUTTER_X } from '@/components/admin/shell/content-pane';
import { NEEDS_YOU_FAILED_ATTR } from '@/components/admin/shell/nav';
import { AllClear } from './AllClear';
import { AnsweredRow } from './AnsweredRow';
import { NeedsYouSkeleton } from './NeedsYouSkeleton';
import { EvidenceSlot } from './EvidenceSlot';
import { PausePanel } from '../venues/PausePanel';
import { refusedStatus } from '../invite-codes/codes-api';
import { PostponedDialog } from './PostponedDialog';
import { PriceBatchPanel } from './PriceBatchPanel';
import { PriceBatchSheet } from './PriceBatchSheet';
import { QueueItem } from './QueueItem';
import {
  needsYouApi,
  type AnswerParams,
  type NeedsYouAnswer,
  type QueueRow,
} from './needs-you-api';
import {
  FILTERS,
  LOOK_AT_EACH_SLUG,
  NAVIGATION_SLUGS,
  PAUSE_SLUGS,
  answeredName,
  countAfterRemoval,
  defaultParams,
  eightAmMountain,
  filterCount,
  inFilter,
  mountainDayAhead,
  mountainToday,
  snoozeDayLabel,
  type FilterKey,
} from './needs-you-rules';

const COPY = ADMIN_COPY.needsYou;

const pillStyle = (on: boolean): CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 7,
  height: 32,
  padding: '0 12px',
  flex: 'none',
  borderRadius: 999,
  fontSize: 13,
  fontWeight: 600,
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  color: on ? 'var(--fg)' : 'var(--fg-muted)',
  border: on ? '1px solid transparent' : '1px solid var(--border)',
  background: on
    ? 'linear-gradient(var(--surface-2), var(--surface-2)) padding-box, linear-gradient(135deg, var(--signal), var(--accent) 50%, var(--border)) border-box'
    : 'color-mix(in srgb, var(--bg-elevated) 60%, transparent)',
});

interface Answered {
  line: string;
  /** The audit row an Undo points at. Null: nothing to take back. */
  auditId: string | null;
  /** A timed snooze's item key: Undo clears the snooze instead. */
  unsnoozeKey?: string;
  /** Where the card sat in the visible list, so the line takes its place. */
  at: number;
}

interface Pending {
  row: QueueRow;
  answer: NeedsYouAnswer;
  params: AnswerParams | undefined;
}

/**
 * 2b Needs you: the queue. The list and the count load in the browser with the
 * admin's token. An answer takes its card off the list and leaves a dashed
 * line with Undo in its place; a snooze does the same without the Undo.
 * `?item=<key>` selects a card and opens its panel.
 */
export const NeedsYouClient = ({ item }: { item: string | null }) => {
  const { getToken } = useAuth();
  const router = useRouter();
  const api = useMemo(() => needsYouApi(getToken), [getToken]);
  const isPhone = useIsPhone();
  // Too narrow to dock the panel beside the list: it overlays, so the list
  // keeps its full width (SidePanel makes the same call).
  const narrowDesktop = useIsNarrowDesktop();

  const [rows, setRows] = useState<QueueRow[] | null>(null);
  const [count, setCount] = useState<NeedsYouCount | null>(null);
  const [failedLoad, setFailedLoad] = useState(false);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [selected, setSelected] = useState<string | null>(item);
  const [answered, setAnswered] = useState<Answered | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  // The venue answer whose Pause panel is open (Keep paused..., Pause crawling...).
  const [pausing, setPausing] = useState<{
    row: QueueRow;
    answer: NeedsYouAnswer;
  } | null>(null);
  // The show whose Postponed dialog is open (New date or none).
  const [postponing, setPostponing] = useState<{
    row: QueueRow;
    answer: NeedsYouAnswer;
  } | null>(null);
  // The price batch whose sheet is open (phone only: `a-batch-of-prices`).
  const [batchKey, setBatchKey] = useState<string | null>(null);
  const [failure, setFailure] = useState<{
    title: string;
    /** What is still true, as the toast says it. */
    saved: string;
    retry: () => void;
    /** The item whose answer failed: its open panel shows the block itself. */
    rowKey?: string;
  } | null>(null);

  const load = useCallback(async () => {
    setFailedLoad(false);
    try {
      const [list, total] = await Promise.all([api.list(), api.count()]);
      setRows(list);
      setCount(total);
    } catch {
      setFailedLoad(true);
    }
  }, [api]);

  /**
   * Read the queue again without a loading state: after a partial approval the
   * rest comes back as its own item. A failed read leaves the list as it is (the
   * approval itself succeeded), rather than turning the page into Couldn't load.
   */
  const refresh = useCallback(async () => {
    try {
      const [list, total] = await Promise.all([api.list(), api.count()]);
      setRows(list);
      setCount(total);
    } catch {
      // Keep what is on screen.
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  // Addendum-3 item 21 (`01/couldnt-load-m`): while the queue couldn't load,
  // the phone tab bar's badge hides, since its count can't be trusted. The
  // tab bar lives in the shell, so the flag rides on the root element and
  // admin.css hides `.admin-tab-bar-badge` under it.
  // Cleanup removes the flag only if this instance set it, so it never clears
  // one another mounted instance still holds.
  const setFailedFlag = useRef(false);
  useEffect(() => {
    if (!failedLoad) return;
    const root = document.documentElement;
    if (!root.hasAttribute(NEEDS_YOU_FAILED_ATTR)) {
      root.setAttribute(NEEDS_YOU_FAILED_ATTR, '');
      setFailedFlag.current = true;
    }
    return () => {
      if (!setFailedFlag.current) return;
      root.removeAttribute(NEEDS_YOU_FAILED_ATTR);
      setFailedFlag.current = false;
    };
  }, [failedLoad]);

  // The All clear card's facts, read once the queue is empty. A failed read
  // leaves the card without them: they are context, not a decision.
  const [facts, setFacts] = useState<AllClearFacts | null>(null);
  const queueEmpty =
    rows !== null &&
    count !== null &&
    rows.length === 0 &&
    count.decisions === 0;
  useEffect(() => {
    if (!queueEmpty) return;
    let live = true;
    api
      .facts()
      .then((next) => live && setFacts(next))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [queueEmpty, api]);

  // Rule 4: on desktop the first item opens as soon as the queue arrives, once.
  // Closing it, or answering it, leaves the panel shut. The phone keeps the list.
  const autoOpened = useRef(false);
  useEffect(() => {
    if (rows === null || autoOpened.current) return;
    autoOpened.current = true;
    const first = rows[0];
    // A `?item=` that is still in the queue wins; a dead key falls through.
    if (!isPhone && first && !rows.some((row) => row.key === item)) {
      setSelected(first.key);
      router.replace(`/admin/needs-you?item=${encodeURIComponent(first.key)}`, {
        scroll: false,
      });
    }
  }, [rows, isPhone, item, router]);

  const select = (key: string | null) => {
    // A failed answer's block belongs to its item: leaving it, the block goes,
    // so its Try again can never act on an item that is no longer in view.
    if (failure?.rowKey !== undefined && failure.rowKey !== key)
      setFailure(null);
    setSelected(key);
    router.replace(
      key
        ? `/admin/needs-you?item=${encodeURIComponent(key)}`
        : '/admin/needs-you',
      { scroll: false },
    );
  };

  const settle = (
    row: QueueRow,
    next: Omit<Answered, 'at'>,
    handled: boolean,
  ) => {
    const at = Math.max(
      0,
      (rows ?? [])
        .filter((candidate) => inFilter(candidate, filter))
        .findIndex((candidate) => candidate.key === row.key),
    );
    setRows(
      (was) => was?.filter((candidate) => candidate.key !== row.key) ?? was,
    );
    setCount((was) => (was ? countAfterRemoval(was, row.kind, handled) : was));
    setAnswered({ ...next, at });
    if (selected === row.key) select(null);
  };

  const runAnswer = async (
    row: QueueRow,
    answer: NeedsYouAnswer,
    params?: AnswerParams,
  ) => {
    setBusyKey(row.key);
    setFailure(null);
    try {
      const result = await api.answer(row.key, answer.slug, {
        ...defaultParams(answer.slug),
        ...params,
      });
      const split = answer.slug === LOOK_AT_EACH_SLUG;
      settle(
        row,
        {
          line: split
            ? COPY.splitLine(row.noticeFacts?.shows.length ?? 0)
            : answer.slug === 'turn_down_report'
              ? COPY.reportTurnedDown(answeredName(row.title))
              : COPY.answered(
                  answeredName(row.title),
                  // A report's button reads "Mark postponed"; the line already
                  // says marked.
                  answer.label.replace(/^Mark /, ''),
                  result.watchersNotified,
                ),
          auditId: result.undoable ? result.auditId : null,
        },
        !split,
      );
      // The notice's shows are cards of their own now. A failed read says so:
      // keeping the old list would leave those shows out of sight.
      if (split) await load();
    } catch {
      setFailure({
        // Names the answer that failed, as `panel-answer-failed` draws it.
        title: COPY.answerFailed.titles[answer.slug] ?? COPY.answerFailed.title,
        saved: COPY.answerFailed.saved,
        retry: () => void runAnswer(row, answer, params),
        rowKey: row.key,
      });
    } finally {
      setBusyKey(null);
    }
  };

  /**
   * Email failing's "Send me a test": the same call as Operations' Emails tab.
   * A send that goes out is logged, so the card clears on the next read.
   */
  const sendTest = async (row: QueueRow, answer: NeedsYouAnswer) => {
    setBusyKey(row.key);
    try {
      const token = await getToken();
      if (!token) throw new Error('Not signed in');
      const result = await apiClient.post<AdminTestEmailResult>(
        '/v1/admin/notifications/test-email',
        token,
        { emailKey: 'admin_alert' },
      );
      if (!result.sent) throw new Error(result.reason);
      await refresh();
    } catch {
      setFailure({
        title: COPY.answerFailed.titles[answer.slug] ?? COPY.answerFailed.title,
        saved: COPY.answerFailed.saved,
        retry: () => void sendTest(row, answer),
        rowKey: row.key,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const onAnswer = (
    row: QueueRow,
    answer: NeedsYouAnswer,
    params?: AnswerParams,
  ) => {
    // Review on a price batch opens its sheet on the phone; the desktop keeps
    // the board's own answer (the sheet is drawn for the phone only).
    if (answer.slug === 'review' && row.kind === 'price-batch' && isPhone)
      return setBatchKey(row.key);
    // Email failing's answers act in the browser (the API refuses both).
    if (answer.slug === 'email_on_health')
      return router.push('/admin?panel=email');
    if (answer.slug === 'send_test') return void sendTest(row, answer);
    // Off-season is a snooze until the season opens.
    if (answer.slug === 'off_season') {
      const day = row.quiet?.offSeasonUntil;
      if (!day) return select(row.key);
      return void runSnooze(
        row,
        () => api.snooze(row.key, eightAmMountain(day)),
        day,
      );
    }
    // An answer that only navigates opens the item (the API refuses it).
    if (NAVIGATION_SLUGS.has(answer.slug)) return select(row.key);
    // Pausing a crawl asks why and for how long first (A3 2c #16, #22).
    if (PAUSE_SLUGS.has(answer.slug) && row.venueId)
      return setPausing({ row, answer });
    // An answer that tells fans asks first and cannot be taken back.
    // Postponed asks for a new date, or none, in its own dialog.
    if (answer.slug === 'postponed') return setPostponing({ row, answer });
    if (answer.notifiesFans) return setPending({ row, answer, params });
    void runAnswer(row, answer, params);
  };

  /**
   * Approve the ticked prices of a batch. A failure rejects, so the sheet stays
   * open with its own "nothing changed" line; a success settles the card.
   */
  const approveBatch = async (row: QueueRow, submissionIds: string[]) => {
    const answer = row.answers.find((one) => one.slug === 'approve_all');
    if (!answer) throw new Error('approve_all is not offered');
    const result = await api.answer(row.key, answer.slug, { submissionIds });
    setBatchKey(null);
    settle(
      row,
      {
        line: COPY.answered(answeredName(row.title), answer.label),
        auditId: result.undoable ? result.auditId : null,
      },
      true,
    );
    // A partial approval leaves the rest waiting: they come back as their own
    // item, so read the queue again rather than treat the batch as done.
    if (submissionIds.length < row.submissionIds.length) void refresh();
  };

  const runSnooze = async (
    row: QueueRow,
    action: () => Promise<void>,
    /** The day a timed snooze returns (`YYYY-MM-DD`); absent for Not useful. */
    until?: string,
  ) => {
    setBusyKey(row.key);
    setFailure(null);
    try {
      await action();
      settle(
        row,
        until
          ? {
              line: COPY.snoozedUntilLine(
                answeredName(row.title),
                `${snoozeDayLabel(until)} at 8 AM`,
              ),
              auditId: null,
              unsnoozeKey: row.key,
            }
          : { line: COPY.snoozedLine(answeredName(row.title)), auditId: null },
        false,
      );
      // With notices off for this venue, its shows come as their own cards.
      if (row.kind === 'venue-notice' && !until) await load();
    } catch {
      setFailure({
        title: COPY.snooze.failed,
        saved: COPY.answerFailed.saved,
        retry: () => void runSnooze(row, action, until),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const turnOff = (row: QueueRow, reason: string) =>
    runSnooze(row, () => api.notUseful(row.key, reason));

  const onUndo = async () => {
    if (!answered?.auditId && !answered?.unsnoozeKey) return;
    setUndoing(true);
    try {
      if (answered.unsnoozeKey) await api.unsnooze(answered.unsnoozeKey);
      else if (answered.auditId) await api.undo(answered.auditId);
      setAnswered(null);
      await load();
    } catch {
      setFailure({
        title: COPY.undo.failed,
        saved: COPY.undo.failedSaved,
        retry: () => void onUndo(),
      });
    } finally {
      setUndoing(false);
    }
  };

  const visibleCount = (rows ?? []).filter((row) =>
    inFilter(row, filter),
  ).length;
  /** The dashed line, drawn where the answered card sat (clamped to the end). */
  const answeredRow = (index: number) =>
    answered && Math.min(answered.at, visibleCount) === index ? (
      <AnsweredRow
        line={answered.line}
        undoing={undoing}
        onUndo={
          answered.auditId || answered.unsnoozeKey
            ? () => void onUndo()
            : undefined
        }
      />
    ) : null;

  // The phone shell already prints the page's title in its top bar. Every
  // desktop board draws it 28/800 (`02/needs-you-desktop`, `02/couldnt-load`).
  // `02/couldnt-load` draws that title without the loaded page's -0.02em.
  const pageTitle = !isPhone && (
    <h1
      style={{
        margin: 0,
        fontSize: 28,
        fontWeight: 800,
        letterSpacing: failedLoad ? undefined : '-0.02em',
        color: 'var(--fg)',
      }}
    >
      {COPY.title}
    </h1>
  );

  // `02/couldnt-load`: the title stays, only the content under it changes.
  if (failedLoad)
    return (
      <CouldntLoadPage title={pageTitle}>
        <CouldntLoad fill page={COPY.title} onRetry={() => void load()} />
      </CouldntLoadPage>
    );
  // The queue loads in the browser, so the skeleton the route's `loading.tsx`
  // drew stays up through the real wait (`07/loading-needs-you`).
  if (rows === null || count === null) return <NeedsYouSkeleton />;

  const today = mountainToday(new Date());
  const visible = rows.filter((row) => inFilter(row, filter));
  const selectedRow = rows.find((row) => row.key === selected) ?? null;
  const batchRow = rows.find((row) => row.key === batchKey) ?? null;
  // An answer just given still owns the list: answering the last card must
  // leave its Undo line up, not flip straight to All clear.
  const allClear = rows.length === 0 && count.decisions === 0 && !answered;
  // A batch opens its own panel on desktop; the phone has the sheet.
  const batchPanel = selectedRow?.kind === 'price-batch' && !isPhone;
  // A failed answer on the open item shows its block in the docked panel; the
  // phone's floats above the page, and anything else rides above the list (a
  // batch's panel draws no such block, so its failures ride above the list).
  const failureInPanel =
    failure !== null &&
    failure.rowKey !== undefined &&
    selectedRow?.key === failure.rowKey &&
    !isPhone &&
    !batchPanel;
  const failureToast = failure && (
    <SaveFailedToast
      title={failure.title}
      saved={failure.saved}
      onRetry={failure.retry}
      onDismiss={() => setFailure(null)}
    />
  );

  return (
    // The inline panel is docked flush to the right edge, so you can work down
    // the queue with an item open. The list keeps `right: 440` from the board:
    // the panel's width less the content area's own right gutter.
    <div style={{ display: 'flex', alignItems: 'flex-start' }}>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
          marginRight:
            selectedRow && !isPhone && !narrowDesktop
              ? DOCKED_PANEL_WIDTH - CONTENT_GUTTER_X
              : undefined,
        }}
      >
        <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {pageTitle}
          {/* All clear draws the title alone: the card says the rest. */}
          {!allClear && (
            // 13.5 on desktop, 12.5 on the phone (`needs-you-desktop`,
            // `needs-you-mobile`).
            <p
              style={{
                margin: 0,
                fontSize: isPhone ? 12.5 : 13.5,
                color: 'var(--fg-muted)',
              }}
            >
              {COPY.summary(count.decisions, count.handledToday)}
            </p>
          )}
        </header>

        {allClear ? (
          <AllClear
            handledToday={count.handledToday}
            facts={facts}
            now={new Date()}
          />
        ) : (
          <>
            <div
              role="tablist"
              aria-label={COPY.filtersLabel}
              style={{ display: 'flex', gap: 8, overflowX: 'auto' }}
            >
              {FILTERS.map((key) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={filter === key}
                  onClick={() => setFilter(key)}
                  style={pillStyle(filter === key)}
                >
                  {COPY.filters[key]}
                  <span
                    style={{
                      fontSize: 11.5,
                      // The selected pill's count reads #9AA8C7, the rest #5A6788.
                      color:
                        filter === key ? 'var(--fg-muted)' : 'var(--fg-subtle)',
                    }}
                  >
                    {filterCount(count, key)}
                  </span>
                </button>
              ))}
            </div>

            {failure && !failureInPanel && (
              // The phone's item page covers the list, so the toast of a
              // failed answer rides above it instead of sitting underneath.
              <div
                style={
                  isPhone && selectedRow
                    ? {
                        position: 'fixed',
                        left: 16,
                        right: 16,
                        bottom: 'calc(120px + env(safe-area-inset-bottom))',
                        zIndex: 100,
                      }
                    : undefined
                }
              >
                {failureToast}
              </div>
            )}
            <div
              data-testid="needs-you-queue"
              aria-label={COPY.list}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              {visible.map((row, index) => (
                <Fragment key={row.key}>
                  {answeredRow(index)}
                  <QueueItem
                    row={row}
                    today={today}
                    selected={row.key === selected}
                    busy={busyKey === row.key}
                    onSelect={() => select(row.key)}
                    onAnswer={(answer) => onAnswer(row, answer)}
                    onSnooze={(until) =>
                      void runSnooze(
                        row,
                        () => api.snooze(row.key, until),
                        until.slice(0, 10),
                      )
                    }
                    onNotUseful={(reason) => void turnOff(row, reason)}
                  />
                </Fragment>
              ))}
              {answeredRow(visible.length)}
              {visible.length === 0 && !answered && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    color: 'var(--fg-muted)',
                    fontSize: 14,
                  }}
                >
                  <span>
                    {COPY.emptyFilter(
                      COPY.filters[filter],
                      Math.max(0, count.decisions - filterCount(count, filter)),
                    )}
                  </span>
                  <AdminButton
                    size="sm"
                    variant="outline"
                    onClick={() => setFilter('all')}
                  >
                    {COPY.showAll}
                  </AdminButton>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {selectedRow && batchPanel && (
        // Review on a batch opens its own panel on desktop
        // (`10-needs-you-panels/price-batch-d`); the phone has the sheet.
        <PriceBatchPanel
          key={selectedRow.key}
          row={{
            key: selectedRow.key,
            submissionIds: selectedRow.submissionIds,
          }}
          onApprove={(ids) => approveBatch(selectedRow, ids)}
          onClose={() => select(null)}
        />
      )}
      {selectedRow && !batchPanel && (
        <EvidenceSlot
          row={selectedRow}
          answerFailed={failureInPanel ? failureToast : undefined}
          today={today}
          ranksFirst={rows[0]?.key === selectedRow.key}
          busy={busyKey === selectedRow.key}
          onClose={() => select(null)}
          onAnswer={(answer, params) => onAnswer(selectedRow, answer, params)}
          onSnooze={(until) =>
            void runSnooze(
              selectedRow,
              () => api.snooze(selectedRow.key, until),
              until.slice(0, 10),
            )
          }
          onNotUseful={(reason) => void turnOff(selectedRow, reason)}
        />
      )}

      {batchRow && (
        <PriceBatchSheet
          row={{ key: batchRow.key, submissionIds: batchRow.submissionIds }}
          onApprove={(ids) => approveBatch(batchRow, ids)}
          onClose={() => setBatchKey(null)}
        />
      )}

      {pausing && pausing.row.venueId && (
        <PausePanel
          venues={[
            {
              id: pausing.row.venueId,
              name: pausing.row.venueName ?? pausing.row.title,
              eventCount: pausing.row.showCount ?? 0,
            },
          ]}
          onClose={() => setPausing(null)}
          onSubmit={async (body) => {
            const { row, answer } = pausing;
            setFailure(null);
            try {
              const result = await api.pause(row.key, answer.slug, body);
              setPausing(null);
              settle(
                row,
                {
                  // The label's "..." only says a panel opens first.
                  line: COPY.answered(
                    answeredName(row.title),
                    answer.label.replace(/\.\.\.$/, ''),
                  ),
                  auditId: result.undoable ? result.auditId : null,
                },
                true,
              );
              return null;
            } catch (err) {
              // A 422 on a picked resume date is a date the API won't take, as
              // the panel words it; any other refusal is the answer failing.
              if (refusedStatus(err) === 422 && body.resume?.mode === 'on')
                return ADMIN_COPY.pausePanel.dateError('');
              return `${COPY.answerFailed.title}. ${COPY.answerFailed.saved}`;
            }
          }}
        />
      )}

      {postponing && (
        <PostponedDialog
          name={answeredName(postponing.row.title)}
          watching={postponing.row.watchers}
          fanDate={postponing.row.fanDate}
          today={mountainToday(new Date())}
          tomorrow={mountainDayAhead(new Date(), 1)}
          phone={isPhone}
          onCancel={() => setPostponing(null)}
          onConfirm={async (newDate) => {
            const { row, answer } = postponing;
            const result = await api.answer(
              row.key,
              answer.slug,
              newDate
                ? {
                    date: newDate.date,
                    ...(newDate.showTime ? { showTime: newDate.showTime } : {}),
                  }
                : undefined,
            );
            setPostponing(null);
            settle(
              row,
              {
                line: COPY.answered(
                  answeredName(row.title),
                  answer.label,
                  result.watchersNotified,
                ),
                auditId: result.undoable ? result.auditId : null,
              },
              true,
            );
          }}
        />
      )}

      {pending && (
        <ConfirmDialog
          tone="danger"
          title={COPY.confirmNotify.title(pending.answer.label)}
          body={COPY.confirmNotify.body}
          confirmLabel={pending.answer.label}
          onConfirm={() => {
            const { row, answer, params } = pending;
            setPending(null);
            void runAnswer(row, answer, params);
          }}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
};
