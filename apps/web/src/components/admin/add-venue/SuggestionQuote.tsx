'use client';

/**
 * The fan's words above Basics (`addendum-9/02-start-adding-it`): "From
 * @handle's suggestion, Nov 4." and the message, with "Back to it" to the
 * feedback item. A message that fits keeps Back to it inline; one past four
 * lines (the attribution counts in the four) clamps, with Show all on the
 * left and Back to it on the right so neither is ever cut off. Open or
 * closed is not saved.
 */

import { useId, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { shortDay } from '@/components/admin/feedback/feedback-list-rules';
import type { VenueSuggestion } from './add-venue-rules';

const COPY = ADMIN_COPY.addVenue.basics.suggestion;
const LINES = 4;

const linkStyle = {
  color: 'var(--signal)',
  fontWeight: 600,
  background: 'none',
  border: 0,
  padding: 0,
  font: 'inherit',
  cursor: 'pointer',
  textDecoration: 'none',
} as const;

export const SuggestionQuote = ({
  suggestion,
}: {
  suggestion: VenueSuggestion;
}) => {
  const [open, setOpen] = useState(false);
  // Latched once the text is seen to run past four lines, so dropping the
  // inline link to make room does not flip it back; a resize measures again.
  const [long, setLong] = useState(false);
  const [width, setWidth] = useState(0);
  const lastWidth = useRef(0);
  const text = useRef<HTMLDivElement>(null);
  const textId = useId();
  const href = `/admin/operations?tab=feedback&item=${encodeURIComponent(suggestion.id)}`;

  useLayoutEffect(() => {
    const node = text.current;
    if (node === null || open) return;
    const sync = () => {
      const wide = node.clientWidth;
      if (lastWidth.current !== wide) {
        lastWidth.current = wide;
        setLong(false);
        setWidth(wide);
      }
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open]);

  useLayoutEffect(() => {
    const node = text.current;
    if (node === null || open || long) return;
    if (node.scrollHeight > node.clientHeight + 1) setLong(true);
  }, [open, long, width, suggestion.message]);

  const back = (
    <Link href={href} data-testid="suggestion-back" style={linkStyle}>
      {COPY.backToIt}
    </Link>
  );

  return (
    <div
      data-testid="suggestion-quote"
      style={{
        borderRadius: 12,
        padding: '10px 12px',
        background: 'color-mix(in oklab, var(--signal) 8%, transparent)',
        border: '1px solid color-mix(in oklab, var(--signal) 30%, transparent)',
        fontSize: 12.5,
        lineHeight: 1.45,
        color: 'var(--fg-muted)',
      }}
    >
      <div
        ref={text}
        id={textId}
        style={
          open
            ? undefined
            : {
                display: '-webkit-box',
                WebkitLineClamp: LINES,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }
        }
      >
        <b style={{ color: 'var(--fg)' }}>
          {COPY.from(suggestion.handle, shortDay(suggestion.createdAt))}
        </b>{' '}
        {`“${suggestion.message}”`}
        {!long && !open && <> {back}</>}
      </div>
      {(long || open) && (
        <div style={{ display: 'flex', gap: 16, marginTop: 8 }}>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={textId}
            onClick={() => setOpen((prev) => !prev)}
            style={linkStyle}
          >
            {open ? COPY.showLess : COPY.showAll}
          </button>
          <span style={{ flex: 1 }} />
          {back}
        </div>
      )}
    </div>
  );
};
