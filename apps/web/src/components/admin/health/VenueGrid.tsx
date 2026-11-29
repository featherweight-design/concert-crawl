import type { CSSProperties } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { venueTabHref } from '@/lib/admin/venue-tabs';
import { Panel } from '@/components/admin/primitives';
import {
  GRID_GROUPS,
  formatMtDate,
  type GridCell,
  type GridGroup,
} from './health-model';
import { HiddenRow } from './HiddenRow';

const copy = ADMIN_COPY.health.grid;

const TONES: Record<GridGroup, string> = {
  failed: 'var(--danger)',
  blocked: 'var(--danger)',
  paused: 'var(--warning)',
  robots: 'var(--warning)',
  quiet: 'var(--fg-subtle)',
  ok: 'var(--success)',
  hidden: 'var(--fg-subtle)',
};

const Dot = ({ group }: { group: GridGroup }) => (
  <span
    aria-hidden="true"
    style={{
      width: group === 'ok' ? 6 : 7,
      height: group === 'ok' ? 6 : 7,
      borderRadius: '50%',
      flex: 'none',
      background: TONES[group],
    }}
  />
);

const ellipsis: CSSProperties = {
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

/** A paused venue's stored reason, with the resume date when one is set. */
const pausedLine = (cell: GridCell): string => {
  const reason =
    cell.pauseReason === 'other'
      ? cell.pauseNote
      : cell.pauseReason === null
        ? null
        : copy.pauseReasons[cell.pauseReason];
  if (!reason) return copy.pausedNoReason;
  // The resume date is a Mountain Time calendar date; noon UTC is that day.
  if (cell.resumeOn) {
    return copy.pausedLine(
      reason,
      formatMtDate(`${cell.resumeOn}T12:00:00Z`),
      true,
    );
  }
  return cell.pausedAt
    ? copy.pausedLine(reason, formatMtDate(cell.pausedAt), false)
    : reason;
};

const cellLine = (group: GridGroup, cell: GridCell): string => {
  switch (group) {
    case 'failed':
      return copy.failure(cell.failures, cell.autoPaused);
    case 'blocked':
      return copy.blockedLine(
        cell.blockStatus,
        cell.blockedAt ? formatMtDate(cell.blockedAt) : null,
      );
    case 'paused':
      return pausedLine(cell);
    case 'robots':
      return copy.robotsLine(
        cell.robotsCheckedAt ? formatMtDate(cell.robotsCheckedAt) : null,
      );
    default:
      return copy.pageUnchanged;
  }
};

/** Every cell opens its venue's page on the Runs tab (`03/health-desktop`). */
const Cell = ({ group, cell }: { group: GridGroup; cell: GridCell }) =>
  group === 'ok' || group === 'hidden' ? (
    <Link
      href={venueTabHref(cell.id, 'runs')}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '5px 10px',
        minWidth: 0,
        fontSize: 12.5,
        color: 'var(--fg-muted)',
        textDecoration: 'none',
      }}
    >
      <Dot group={group} />
      <span style={ellipsis}>{cell.name}</span>
    </Link>
  ) : (
    <Link
      href={venueTabHref(cell.id, 'runs')}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '8px 10px',
        borderRadius: 9,
        background: 'var(--surface-1)',
        minWidth: 0,
        color: 'var(--fg)',
        textDecoration: 'none',
      }}
    >
      <Dot group={group} />
      <span style={{ ...ellipsis, fontSize: 13, fontWeight: 600 }}>
        {cell.name}
      </span>
      <span
        style={{ ...ellipsis, flex: 1, fontSize: 12, color: 'var(--fg-muted)' }}
      >
        {cellLine(group, cell)}
      </span>
      <ChevronRight
        size={12}
        aria-hidden="true"
        style={{ flex: 'none', color: 'var(--fg-subtle)' }}
      />
    </Link>
  );

export const VenueGrid = ({
  groups,
  crawlRunsHref,
  inNeedsYou = [],
}: {
  groups: Record<GridGroup, GridCell[]>;
  crawlRunsHref: string;
  /** Failed and Paused venues in Needs you (`gridVenuesInNeedsYou`). */
  inNeedsYou?: string[];
}) => {
  const shown = GRID_GROUPS.filter((key) => groups[key].length > 0);
  const hidden = groups.hidden;
  return (
    <div data-testid="venue-grid">
      <Panel
        title={copy.title}
        // The board's 14px gap under the title and 16px bottom pad; the phone
        // board draws the compact panel.
        padding="14px 18px 16px"
        phoneCompact
        action={
          // The phone board has no Crawl runs link or footer (gap G12).
          <span className="health-desk">
            <Link
              href={crawlRunsHref}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12.5,
                fontWeight: 600,
                color: 'var(--fg-muted)',
                textDecoration: 'none',
              }}
            >
              <ChevronRight
                size={12}
                aria-hidden="true"
                style={{ flex: 'none' }}
              />
              {copy.crawlRuns}
            </Link>
          </span>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {shown.length === 0 && hidden.length === 0 && (
            <p style={{ margin: 0, fontSize: 13, color: 'var(--fg-muted)' }}>
              {copy.empty}
            </p>
          )}
          {shown.map((key) => (
            <section
              key={key}
              data-testid={`venue-grid-${key}`}
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
            >
              <h3
                style={{
                  margin: 0,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontWeight: 600,
                }}
              >
                <span
                  style={{
                    fontFamily: "'JetBrains Mono', monospace",
                    fontSize: 9.5,
                    letterSpacing: '0.14em',
                    textTransform: 'uppercase',
                    color: TONES[key],
                  }}
                >
                  {copy.groups[key]}
                </span>
                <span style={{ fontSize: 11.5, color: 'var(--fg-subtle)' }}>
                  {groups[key].length}
                </span>
              </h3>
              <div className="health-cells" data-group={key}>
                {groups[key].map((cell) => (
                  <Cell key={cell.id} group={key} cell={cell} />
                ))}
              </div>
            </section>
          ))}
          {hidden.length > 0 && (
            <HiddenRow count={hidden.length}>
              {hidden.map((cell) => (
                <Cell key={cell.id} group="hidden" cell={cell} />
              ))}
            </HiddenRow>
          )}
          {shown.length > 0 && (
            <p
              className="health-desk"
              data-testid="venue-grid-footer"
              style={{ margin: 0, fontSize: 12.5, color: 'var(--fg-muted)' }}
            >
              {inNeedsYou.length > 0
                ? `${copy.footer} ${copy.inNeedsYou(inNeedsYou)}`
                : copy.footer}
            </p>
          )}
        </div>
      </Panel>
    </div>
  );
};
