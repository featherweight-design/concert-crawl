'use client';

import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { VenueStatus } from '@/components/admin/primitives/VenueStatus';
import { venueTabHref } from '@/lib/admin/venue-tabs';
import {
  answeredName,
  metaDate,
  noticeWhat,
  whenOf,
  whoSeesNotice,
} from '../needs-you-rules';
import type { NoticeFacts } from '../needs-you-api';
import type { PanelProps } from './panel-props';
import {
  AnswerButtons,
  Chip,
  ChipRow,
  LinkButton,
  Prose,
  Section,
} from './panel-parts';

const COPY = ADMIN_COPY.needsYou;
const PANEL = COPY.panel;

/** The board draws four shows, then "6 more". */
const SHOWS_FIRST = 4;

const ShowRows = ({ shows }: Pick<NoticeFacts, 'shows'>) => {
  const [all, setAll] = useState(false);
  const rest = shows.length - SHOWS_FIRST;
  return (
    <Section label={PANEL.venueNotice.shows(shows.length)}>
      <ul
        data-testid="notice-shows"
        style={{ margin: 0, padding: 0, listStyle: 'none' }}
      >
        {(all ? shows : shows.slice(0, SHOWS_FIRST)).map((show) => (
          <li
            key={show.eventId}
            style={{
              display: 'grid',
              gridTemplateColumns: '78px minmax(0, 1fr) auto',
              gap: 12,
              padding: '7px 0',
              fontSize: 13,
              borderBottom: '1px solid var(--border)',
            }}
          >
            <span
              style={{
                color: 'var(--fg-muted)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {metaDate(show.date)}
            </span>
            <span
              style={{
                fontWeight: 600,
                color: 'var(--fg)',
                overflowWrap: 'anywhere',
              }}
            >
              {answeredName(show.title)}
            </span>
            {show.watchers > 0 && (
              <span style={{ color: 'var(--fg-subtle)' }}>
                {COPY.watching(show.watchers)}
              </span>
            )}
          </li>
        ))}
      </ul>
      {!all && rest > 0 && (
        <button
          type="button"
          data-testid="notice-shows-more"
          onClick={() => setAll(true)}
          style={{
            minHeight: 32,
            padding: 0,
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            fontFamily: 'inherit',
            fontSize: 13,
            color: 'var(--signal)',
          }}
        >
          {PANEL.venueNotice.more(rest)}
        </button>
      )}
    </Section>
  );
};

/** `addendum-3/06-venue-notice/venue-notice-d` and `-m`. */
export const VenueNoticePanel = ({
  row,
  today,
  busy,
  onAnswer,
}: PanelProps) => {
  const when = whenOf(row.fanDate, today);
  return (
    <>
      <ChipRow>
        {row.venueLive !== null && (
          <VenueStatus
            venue={{
              active: row.venueLive,
              crawlPausedAt: row.pausedAt,
              crawlPauseReason: row.pauseReason,
              blockedAt: row.blockedAt,
              consecutiveFailures: row.consecutiveFailures,
              // Unchecked reads as allowed: only a stored refusal shows it.
              robotsTxtAllowed: row.robotsTxtAllowed ?? true,
            }}
          />
        )}
        {when && (
          <Chip kind={when.soon ? 'accent' : 'neutral'} dot>
            {when.word}
          </Chip>
        )}
      </ChipRow>
      <Section label={PANEL.whatHappened}>
        <Prose>{noticeWhat(row)}</Prose>
      </Section>
      {row.noticeFacts && <ShowRows shows={row.noticeFacts.shows} />}
      <Section label={PANEL.whoSeesIt}>
        <Prose>{whoSeesNotice(row, today)}</Prose>
      </Section>
      <AnswerButtons
        row={row}
        busy={busy}
        note={PANEL.venueNotice.note}
        extraLast
        extra={
          row.venueId && (
            <LinkButton
              href={venueTabHref(row.venueId, 'source')}
              testId="check-source"
              icon={<ExternalLink size={14} aria-hidden />}
            >
              {PANEL.venue.checkSource}
            </LinkButton>
          )
        }
        onAnswer={onAnswer}
      />
    </>
  );
};
