'use client';

/**
 * Start (`05/add-a-venue-start`, `05/start-nobody-asked-yet`, phone `gap-3`):
 * where a new venue begins, from one people asked for or from scratch. Start
 * from scratch works whatever the list is doing.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@clerk/nextjs';
import { MapPin, Plus, RefreshCw, X } from 'lucide-react';
import type { AdminAskedForVenue } from '@concert-crawl/types';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import {
  AdminButton,
  SaveFailedToast,
  Toast,
  ToastDock,
} from '@/components/admin/primitives';
import { COULDNT_LOAD_BUTTON_BOX } from '@/components/admin/primitives/CouldntLoad';
import {
  COULDNT_LOAD_X_STROKE,
  StateMessage,
} from '@/components/admin/primitives/StateMessage';
import { adminFetch } from '@/lib/api';
import { AskedForList } from './AskedForList';
import { parseAskedFor } from './asked-for-rules';

const COPY = ADMIN_COPY.addVenue;
const API_BASE = process.env['NEXT_PUBLIC_API_URL'] ?? 'http://localhost:3001';
const LIST_PATH = '/v1/admin/venues/suggestions';

const cardStyle = {
  borderRadius: 14,
  border: '1px solid var(--border)',
  background: 'var(--surface-1)',
} as const;

const primaryStyle = (phone: boolean) => ({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  height: phone ? 44 : 36,
  width: phone ? '100%' : undefined,
  padding: '0 12px',
  borderRadius: 9,
  border: '1px solid transparent',
  background:
    'linear-gradient(135deg, var(--signal), var(--cta-end, var(--accent)))',
  color: 'var(--fg-on-accent)',
  fontFamily: 'inherit',
  fontSize: phone ? 14 : 13,
  fontWeight: 700,
  whiteSpace: 'nowrap' as const,
  cursor: 'pointer',
});

/** `start-nobody-asked-yet`: the empty state carries Start from scratch itself. */
const NobodyAsked = ({
  phone,
  onStart,
}: {
  phone: boolean;
  onStart: () => void;
}) => (
  <section
    data-testid="add-venue-nobody-asked"
    aria-labelledby="add-venue-nobody-asked-title"
    style={{
      maxWidth: phone ? undefined : 560,
      boxSizing: 'border-box',
      borderRadius: 14,
      border: '1px solid var(--border)',
      background: 'var(--surface-1)',
      padding: phone ? '20px 16px' : '22px 24px',
      display: 'flex',
      flexDirection: 'column',
      alignItems: phone ? 'center' : 'flex-start',
      textAlign: phone ? 'center' : 'left',
      gap: 14,
    }}
  >
    {phone && (
      <div
        aria-hidden
        style={{
          width: 52,
          height: 52,
          borderRadius: 14,
          border: '1px solid var(--border)',
          background: 'var(--surface-2)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <MapPin size={22} strokeWidth={1.6} color="var(--fg-muted)" />
      </div>
    )}
    <div>
      <h2
        id="add-venue-nobody-asked-title"
        style={{
          margin: 0,
          fontSize: phone ? 16 : 18,
          fontWeight: 800,
          letterSpacing: '-0.01em',
        }}
      >
        {COPY.start.emptyTitle}
      </h2>
      <p
        style={{
          margin: '4px 0 0',
          fontSize: 13,
          color: 'var(--fg-muted)',
          lineHeight: 1.45,
        }}
      >
        {COPY.start.emptyBody}
      </p>
    </div>
    <button
      type="button"
      onClick={onStart}
      data-testid="add-venue-from-scratch"
      style={primaryStyle(phone)}
    >
      {COPY.start.fromScratch}
    </button>
  </section>
);

const bar = (width: number | string, height: number, radius = 6) => (
  <div
    className="admin-skeleton"
    style={{
      width,
      height,
      borderRadius: radius,
      flex: 'none',
      background: 'var(--surface-2)',
    }}
  />
);

/** `gap-3/start-loading-mobile`: three cards fading out; desktop's as rows. */
const ListSkeleton = ({ phone }: { phone: boolean }) => (
  <div
    role="status"
    aria-label={COPY.start.loading}
    data-testid="asked-for-loading"
    style={{ display: 'flex', flexDirection: 'column', gap: phone ? 10 : 0 }}
  >
    {[1, 0.75, 0.5].map((opacity) => (
      <div
        key={opacity}
        style={{
          opacity,
          display: 'flex',
          gap: 12,
          ...(phone
            ? { ...cardStyle, padding: 14, flexDirection: 'column' }
            : {
                alignItems: 'center',
                padding: '14px 18px',
                borderTop: '1px solid var(--border)',
              }),
        }}
      >
        <div style={{ display: 'flex', gap: 12, flex: 1 }}>
          {bar(40, 40, 10)}
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {bar(phone ? '50%' : 140, 14)}
            {bar(phone ? '85%' : 220, 10)}
          </div>
        </div>
        {phone && bar('40%', 10)}
        <div style={{ display: 'flex', gap: 8 }}>
          {phone ? (
            <div style={{ flex: 1 }}>{bar('100%', 40, 9)}</div>
          ) : (
            bar(80, 32, 9)
          )}
          {bar(90, phone ? 40 : 32, 9)}
        </div>
      </div>
    ))}
  </div>
);

type ListState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; venues: AdminAskedForVenue[] };

type Answer = 'dismiss' | 'undo';

/** How long desktop's Undo stays, as the role change's toast does. */
const UNDO_MS = 6_000;

interface StartScreenProps {
  phone: boolean;
  onStart: () => void;
  /** Set it up: Basics, with the fan's words above the fields. */
  onSetUp: (venue: AdminAskedForVenue) => void;
}

export const StartScreen = ({ phone, onStart, onSetUp }: StartScreenProps) => {
  const { getToken } = useAuth();
  const [list, setList] = useState<ListState>({ kind: 'loading' });
  const [aside, setAside] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [answered, setAnswered] = useState<string | null>(null);
  // Desktop's Undo for the last Not for us, a brief toast (Hugh, 2026-11-29).
  const [undoable, setUndoable] = useState<string | null>(null);
  const [failure, setFailure] = useState<{
    name: string;
    answer: Answer;
  } | null>(null);

  const call = useCallback(
    async (path: string, body?: unknown): Promise<unknown> => {
      const token = await getToken();
      if (!token) throw new Error('no token');
      const res = await adminFetch(`${API_BASE}${path}`, {
        ...(body !== undefined && {
          method: 'POST',
          body: JSON.stringify(body),
        }),
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      return res.json();
    },
    [getToken],
  );

  // Only the newest read lands, and none after Start closes.
  const latestLoad = useRef(0);
  const load = useCallback(async () => {
    latestLoad.current += 1;
    const mine = latestLoad.current;
    let next: ListState;
    try {
      const venues = parseAskedFor(await call(LIST_PATH));
      if (!venues) throw new Error('suggestions shape');
      next = { kind: 'ready', venues };
    } catch (err) {
      console.warn('Add a venue: suggestions not loaded', err);
      next = { kind: 'failed' };
    }
    if (mine !== latestLoad.current) return;
    // Names set aside stay so: a read that began before one was saved still
    // lists it.
    setList(next);
  }, [call]);
  useEffect(() => {
    void load();
    return () => {
      latestLoad.current += 1;
    };
  }, [load]);

  // Not for us and its Undo. The row changes once the answer is saved.
  const answer = async (name: string, kind: Answer) => {
    setBusy((prev) => new Set(prev).add(name));
    setFailure(null);
    // Only its own: another venue's answer may land while this one saves.
    setUndoable((prev) => (prev === name ? null : prev));
    try {
      await call(`${LIST_PATH}/${kind}`, { name });
      if (kind === 'dismiss') setUndoable(name);
      // The list was re-read since and left it out, so read it again.
      else if (
        list.kind === 'ready' &&
        !list.venues.some((venue) => venue.name === name)
      )
        void load();
      setAnswered(name);
      setAside((prev) => {
        const next = new Set(prev);
        if (kind === 'dismiss') next.add(name);
        else next.delete(name);
        return next;
      });
    } catch (err) {
      console.warn(`Add a venue: ${kind} not saved`, err);
      setFailure({ name, answer: kind });
    }
    setBusy((prev) => {
      const next = new Set(prev);
      next.delete(name);
      return next;
    });
  };

  useEffect(() => {
    if (undoable === null) return;
    const timer = setTimeout(() => setUndoable(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undoable]);

  const empty = list.kind === 'ready' && list.venues.length === 0;
  const header = (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1
          style={{
            margin: 0,
            fontSize: phone ? 22 : 28,
            fontWeight: 800,
            letterSpacing: '-0.02em',
          }}
        >
          {COPY.title}
        </h1>
        <p
          style={{
            margin: '4px 0 0',
            fontSize: phone ? 12.5 : 13.5,
            color: 'var(--fg-muted)',
          }}
        >
          {COPY.start.subtitle}
        </p>
      </div>
      {!phone && !empty && (
        <AdminButton
          onClick={onStart}
          data-testid="add-venue-from-scratch"
          style={{ height: 36 }}
        >
          {COPY.start.fromScratch}
        </AdminButton>
      )}
    </div>
  );

  const content =
    list.kind === 'loading' ? (
      <ListSkeleton phone={phone} />
    ) : list.kind === 'failed' ? (
      <StateMessage
        testId="asked-for-failed"
        className="admin-couldnt-load"
        role="alert"
        icon={X}
        tone="var(--danger)"
        tinted
        iconStrokeWidth={COULDNT_LOAD_X_STROKE}
        title={COPY.start.loadFailed}
        body={COPY.start.loadFailedBody}
        actions={
          <div className="admin-couldnt-load-actions">
            <AdminButton
              variant="gradient"
              icon={RefreshCw}
              onClick={() => {
                setList({ kind: 'loading' });
                void load();
              }}
              style={COULDNT_LOAD_BUTTON_BOX}
            >
              {ADMIN_COPY.states.couldntLoad.tryAgain}
            </AdminButton>
          </div>
        }
      />
    ) : (
      <AskedForList
        phone={phone}
        venues={list.venues}
        aside={aside}
        busy={busy}
        answered={answered}
        onSetUp={onSetUp}
        onNotForUs={(name) => void answer(name, 'dismiss')}
        onUndo={(name) => void answer(name, 'undo')}
        onAsked={() => void load()}
      />
    );

  return (
    <div
      data-testid="add-venue-start"
      style={{ display: 'flex', flexDirection: 'column', gap: phone ? 14 : 18 }}
    >
      {header}
      {phone && !empty && (
        <AdminButton
          icon={Plus}
          onClick={onStart}
          data-testid="add-venue-from-scratch"
          style={{ height: 44, fontSize: 14 }}
        >
          {COPY.start.fromScratch}
        </AdminButton>
      )}
      {phone && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            color: 'var(--fg-subtle)',
          }}
        >
          <h2
            style={{
              margin: 0,
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 10.5,
              letterSpacing: '0.14em',
              fontWeight: 500,
              textTransform: 'uppercase',
            }}
          >
            {COPY.start.askedForLabel}
          </h2>
          {list.kind === 'ready' && !empty && (
            <span style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
              {COPY.start.mostAskedFirst}
            </span>
          )}
        </div>
      )}
      {empty ? (
        <NobodyAsked phone={phone} onStart={onStart} />
      ) : phone ? (
        content
      ) : (
        <section
          aria-labelledby="add-venue-asked-for"
          style={{ ...cardStyle, overflow: 'hidden' }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '14px 18px',
            }}
          >
            <h2
              id="add-venue-asked-for"
              style={{ margin: 0, fontSize: 15, fontWeight: 700 }}
            >
              {COPY.start.askedForLabel}
            </h2>
            <span style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>
              {COPY.start.askedForSub}
            </span>
          </div>
          {content}
        </section>
      )}
      {list.kind === 'ready' &&
        !empty &&
        (phone ? (
          <p
            style={{
              margin: 0,
              padding: '4px 2px 20px',
              fontSize: 12,
              lineHeight: 1.5,
              color: 'var(--fg-subtle)',
            }}
          >
            <b style={{ color: 'var(--fg-muted)' }}>
              {COPY.start.suggestedTitle}
            </b>
            {COPY.start.suggestedPhone}
          </p>
        ) : (
          <div style={{ ...cardStyle, padding: '14px 16px' }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>
              {COPY.start.suggestedTitle}
            </div>
            <div
              style={{
                marginTop: 4,
                fontSize: 12.5,
                lineHeight: 1.45,
                color: 'var(--fg-muted)',
              }}
            >
              {COPY.start.suggestedBody}
            </div>
          </div>
        ))}
      {/* The phone's Undo is in the row (`gap-3/start-not-for-us`). */}
      {!phone && undoable !== null && (
        <Toast
          testId="asked-for-undo"
          title={COPY.start.asideDone(undoable)}
          body={null}
          action={
            <AdminButton
              type="button"
              variant="outline"
              onClick={() => void answer(undoable, 'undo')}
              style={{
                height: 30,
                borderRadius: 9,
                fontSize: 12.5,
                fontWeight: 600,
                background: 'var(--surface-2)',
              }}
            >
              {COPY.start.undo}
            </AdminButton>
          }
        />
      )}
      {/* One toast at a time: a failure keeps, so it waits out a brief Undo. */}
      {failure && (phone || undoable === null) && (
        <ToastDock>
          <SaveFailedToast
            title={
              failure.answer === 'dismiss'
                ? COPY.start.asideFailed(failure.name)
                : COPY.start.undoFailed(failure.name)
            }
            body={
              failure.answer === 'dismiss'
                ? COPY.start.asideFailedBody
                : COPY.start.undoFailedBody
            }
            onRetry={() => void answer(failure.name, failure.answer)}
          />
        </ToastDock>
      )}
    </div>
  );
};
