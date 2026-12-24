'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { useAuth } from '@clerk/nextjs';
import { RefreshCw } from 'lucide-react';
import type { TicketPageCheck } from '@concert-crawl/types';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { AdminButton, Spinner } from '@/components/admin/primitives';
import { adminDollars, adminPriceRange } from '@/lib/admin/price-format';
import { mountainToday, todayStamp } from '../needs-you/needs-you-rules';
import { ticketCheckApi } from './ticket-check-api';

const COPY = ADMIN_COPY.ticketPageCheck;

/** How often a running check is asked after. */
export const POLL_MS = 3000;

/** "GA from $45.50, fees extra": what the page says, never an answer. */
export const priceLine = (check: TicketPageCheck): string => {
  const low = adminDollars(check.priceMin) ?? '';
  const price =
    check.priceLabel !== null
      ? COPY.labelFrom(check.priceLabel, low)
      : check.priceMax !== null
        ? (adminPriceRange(check.priceMin, check.priceMax) ?? low)
        : COPY.from(low);
  return check.fees === null ? price : `${price}, ${COPY.fees[check.fees]}`;
};

/** The state's words: its value, then the smaller line under or after it. */
export const linesOf = (
  check: TicketPageCheck,
  today: string,
): { value: string; sub: string | null } => {
  const stamp =
    todayStamp(check.checkedAt, today)?.replace(/^Today,/, COPY.today) ?? null;
  const read = stamp === null ? null : COPY.read(stamp);
  switch (check.state) {
    case 'not_checked':
      return { value: COPY.notChecked, sub: null };
    case 'checking':
      return { value: COPY.checking, sub: COPY.checkingSub };
    case 'price':
      return { value: priceLine(check), sub: read };
    case 'no_price':
      return { value: COPY.noPrice, sub: read };
    case 'not_allowed':
      return { value: COPY.notAllowed, sub: COPY.notAllowedSub };
    case 'refused':
      return {
        value: COPY.refused,
        sub: COPY.refusedSub(check.httpStatus ?? 403),
      };
    case 'failed':
      return {
        value: COPY.failed,
        sub: stamp === null ? null : COPY.tried(stamp),
      };
  }
};

/** A seller's no leaves nothing to press until the next day. */
const canCheck = (check: TicketPageCheck): boolean =>
  !['checking', 'not_allowed', 'refused'].includes(check.state);

interface Shown {
  value: string;
  sub: string | null;
  bold: boolean;
  checking: boolean;
  action: ReactNode;
  /** Takes the focus when the pressed button goes. */
  box: RefObject<HTMLDivElement | null>;
}

const NOT_CHECKED: TicketPageCheck = {
  state: 'not_checked',
  checkedAt: null,
  priceMin: null,
  priceMax: null,
  priceLabel: null,
  fees: null,
  httpStatus: null,
};

const useTicketPageCheck = (
  eventId: string,
  initial: TicketPageCheck,
  // The list this came with can be older than a check started since.
  readOnOpen: boolean,
): Shown => {
  const { getToken } = useAuth();
  const api = useMemo(() => ticketCheckApi(getToken), [getToken]);
  const [latest, setLatest] = useState<TicketPageCheck | null>(null);
  const [startFailed, setStartFailed] = useState(false);
  const [starting, setStarting] = useState(false);
  // The page stopped being ours to check while this was open.
  const [gone, setGone] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // Answers can cross: only the newest request may set the state.
  const generation = useRef(0);
  const reading = useRef(false);
  const check = gone ? NOT_CHECKED : (latest ?? initial);
  const checking = check.state === 'checking';

  const read = useCallback(async () => {
    // One at a time, or a slow answer would always be the stale one.
    if (reading.current) return;
    reading.current = true;
    const mine = ++generation.current;
    try {
      const next = await api.read(eventId);
      if (mine !== generation.current) return;
      setGone(next === null);
      if (next) setLatest(next);
    } catch {
      // The next read, or the next visit, picks it up.
    } finally {
      reading.current = false;
    }
  }, [api, eventId]);

  useEffect(() => {
    if (readOnOpen) void read();
  }, [read, readOnOpen]);

  useEffect(() => {
    // Not before the press is answered: a read could get there first.
    if (!checking || starting) return;
    const timer = setInterval(() => void read(), POLL_MS);
    return () => clearInterval(timer);
  }, [checking, starting, read]);

  const start = async () => {
    const before = check;
    const mine = ++generation.current;
    setStartFailed(false);
    setStarting(true);
    setLatest({ ...before, state: 'checking' });
    box.current?.focus();
    try {
      const next = await api.start(eventId);
      if (mine === generation.current && next) setLatest(next);
    } catch {
      // Not started, or only its answer was lost: one read tells which.
      const now = await api.read(eventId).catch(() => before);
      if (mine !== generation.current) return;
      setGone(now === null);
      setLatest(now ?? before);
      setStartFailed(
        now !== null &&
          now.state !== 'checking' &&
          now.checkedAt === before.checkedAt,
      );
    } finally {
      setStarting(false);
    }
  };

  const words = startFailed
    ? { value: COPY.startFailed, sub: null }
    : linesOf(check, mountainToday(new Date()));
  return {
    ...words,
    bold: !startFailed && check.state === 'price',
    checking,
    box,
    action:
      canCheck(check) && !gone ? (
        <AdminButton
          type="button"
          variant="outline"
          size="sm"
          icon={RefreshCw}
          onClick={() => void start()}
          style={{ flex: 'none', height: 30, whiteSpace: 'nowrap' }}
        >
          {check.state === 'not_checked' ? COPY.check : COPY.checkAgain}
        </AdminButton>
      ) : null,
  };
};

/** The row in CHECKED FOR YOU (Needs you). */
export const TicketCheckRow = ({
  eventId,
  initial,
  divided,
}: {
  eventId: string;
  initial: TicketPageCheck;
  /** Another row follows. */
  divided: boolean;
}) => {
  const { value, sub, bold, checking, action, box } = useTicketPageCheck(
    eventId,
    initial,
    true,
  );
  return (
    <div
      ref={box}
      tabIndex={-1}
      data-testid="ticket-page-check"
      aria-live="polite"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '10px 0',
        borderBottom: divided ? '1px solid var(--border)' : 'none',
        outline: 'none',
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          {COPY.label}
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            fontSize: 13.5,
            fontWeight: bold ? 700 : 400,
            marginTop: 3,
          }}
        >
          {checking && <Spinner size={14} tone="var(--signal)" />}
          {value}
        </div>
        {sub && (
          <div
            style={{
              fontSize: 12,
              color: 'var(--fg-muted)',
              marginTop: 2,
              lineHeight: 1.45,
            }}
          >
            {sub}
          </div>
        )}
      </div>
      {action}
    </div>
  );
};

/** The line under the two prices (Prices, Price checks). */
export const TicketCheckLine = ({
  eventId,
  initial,
  phone,
}: {
  eventId: string;
  initial: TicketPageCheck;
  phone: boolean;
}) => {
  const { value, sub, bold, checking, action, box } = useTicketPageCheck(
    eventId,
    initial,
    false,
  );
  return (
    <div
      ref={box}
      tabIndex={-1}
      data-testid="ticket-page-check"
      aria-live="polite"
      style={{
        gridColumn: '1 / -1',
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        minHeight: 30,
        fontSize: 12.5,
        outline: 'none',
      }}
    >
      <div style={{ flex: 1, minWidth: 0, lineHeight: 1.45 }}>
        <span style={{ color: 'var(--fg-muted)' }}>{`${COPY.label}: `}</span>
        <span
          style={{
            fontWeight: bold ? 700 : 400,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          {checking && <Spinner size={13} tone="var(--signal)" />}
          {value}
        </span>
        {sub && (
          <span
            style={{
              color: 'var(--fg-muted)',
              ...(phone ? { display: 'block' } : {}),
            }}
          >
            {phone ? sub : ` · ${sub}`}
          </span>
        )}
      </div>
      {action}
    </div>
  );
};
