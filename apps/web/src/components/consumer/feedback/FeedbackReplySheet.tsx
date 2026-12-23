'use client';

import { useId, type CSSProperties } from 'react';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { ModalShell } from '@/components/consumer/modal-shell';
import { NOTIFICATIONS_COPY } from '@/components/consumer/notifications/definitions/copy';
import { dayKey } from '@/components/consumer/notifications/lib/format-time';
import type { FeedbackReply } from '@/lib/feedback-reply-sheet';
import { formatISODate } from '@/lib/time';

const COPY = CONSUMER_COPY.feedback.reply;
const MT = 'America/Denver';

const dayOf = (iso: string): string =>
  formatISODate(iso, MT, { month: 'short', day: 'numeric' });

/** "Replied today", "Replied yesterday", then "Replied Nov 8", Mountain Time. */
const repliedLabel = (iso: string, now: Date): string => {
  const day = dayKey(iso, now);
  if (day === NOTIFICATIONS_COPY.today) return COPY.repliedToday;
  if (day === NOTIFICATIONS_COPY.yesterday) return COPY.repliedYesterday;
  return COPY.repliedOn(dayOf(iso));
};

const eyebrow: CSSProperties = {
  fontFamily: 'var(--font-mono)',
  fontSize: 11,
  letterSpacing: '0.14em',
  textTransform: 'uppercase',
  color: 'var(--fg-subtle)',
};

const typed: CSSProperties = {
  margin: 0,
  whiteSpace: 'pre-line',
  overflowWrap: 'anywhere',
};

const action: CSSProperties = {
  // Sized from its words, so both stay on one line at 320.
  flex: '1 1 auto',
  minHeight: 46,
  padding: '0 12px',
  whiteSpace: 'nowrap',
  borderRadius: 10,
  fontFamily: 'var(--font-ui)',
  fontSize: 14.5,
  fontWeight: 700,
  cursor: 'pointer',
};

interface FeedbackReplySheetProps {
  reply: FeedbackReply | null;
  onClose: () => void;
  /** Send more feedback: a new, blank note. */
  onSendMore: () => void;
  /** Injectable clock; tests freeze it. */
  now?: Date;
}

/**
 * `07/fan-the-reply`: one reply from us, with what the fan wrote under it. It
 * can't be answered here, so the way on is a new note. The words are private,
 * so the whole sheet is kept out of analytics autocapture.
 */
export const FeedbackReplySheet = ({
  reply,
  onClose,
  onSendMore,
  now = new Date(),
}: FeedbackReplySheetProps) => {
  const titleId = useId();
  if (!reply) return null;
  const from = reply.senderName;
  return (
    <ModalShell
      open
      onClose={onClose}
      ariaLabel={COPY.title(from)}
      ariaLabelledBy={titleId}
      sheetHeight="fit"
      desktopWidth={460}
    >
      <div
        className="ph-no-capture"
        data-testid="feedback-reply-sheet"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
          padding: '10px 0 4px',
          fontFamily: 'var(--font-ui)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span
            aria-hidden="true"
            style={{
              display: 'grid',
              placeItems: 'center',
              flex: 'none',
              width: 40,
              height: 40,
              boxSizing: 'border-box',
              borderRadius: 999,
              border: '2px solid transparent',
              background:
                'linear-gradient(var(--surface-2), var(--surface-2)) padding-box, linear-gradient(135deg, var(--signal), var(--cta-end)) border-box',
              fontSize: 16,
              fontWeight: 800,
              color: 'var(--fg)',
            }}
          >
            {Array.from(from ?? COPY.us)[0]?.toUpperCase()}
          </span>
          <div style={{ minWidth: 0 }}>
            <h2
              id={titleId}
              style={{
                margin: 0,
                fontSize: 16,
                fontWeight: 800,
                color: 'var(--fg)',
                overflowWrap: 'anywhere',
              }}
            >
              {COPY.title(from)}
            </h2>
            <div style={{ ...eyebrow, marginTop: 3 }}>
              {repliedLabel(reply.repliedAt, now)}
            </div>
          </div>
        </div>

        <p
          style={{
            ...typed,
            fontSize: 15.5,
            lineHeight: 1.5,
            color: 'var(--fg)',
          }}
        >
          {reply.body}
        </p>

        {reply.wrote && (
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 12,
              background: 'var(--surface-2)',
            }}
          >
            <div style={{ ...eyebrow, marginBottom: 6 }}>
              {COPY.youWrote(dayOf(reply.wrote.sentAt))}
            </div>
            <p
              style={{
                ...typed,
                fontSize: 13.5,
                lineHeight: 1.45,
                color: 'var(--fg-muted)',
              }}
            >
              {COPY.quote(reply.wrote.message.trim())}
            </p>
          </div>
        )}

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            onClick={onSendMore}
            style={{
              ...action,
              border: '1px solid var(--border-strong)',
              background: 'var(--surface-2)',
              color: 'var(--fg)',
            }}
          >
            {COPY.sendMore}
          </button>
          <button
            type="button"
            onClick={onClose}
            style={{
              ...action,
              border: 'none',
              background:
                'linear-gradient(135deg, var(--signal), var(--cta-end))',
              color: 'var(--fg-on-accent)',
            }}
          >
            {COPY.done}
          </button>
        </div>
        <p
          style={{
            margin: 0,
            textAlign: 'center',
            fontSize: 12.5,
            lineHeight: 1.45,
            color: 'var(--fg-subtle)',
          }}
        >
          {COPY.footnote}
        </p>
      </div>
    </ModalShell>
  );
};
