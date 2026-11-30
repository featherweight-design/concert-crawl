import type { ReactNode } from 'react';
import Link from 'next/link';
import { Inbox } from 'lucide-react';
import type { AdminEmailDelivery, AdminSettings } from '@concert-crawl/types';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { SectionHead, StatusBadge } from '@/components/admin/primitives';
import type { StatusKind } from '@/components/admin/primitives/utils';
import { ArtistRows } from './ArtistSync';
import { LlmBudgetControl } from './LlmBudgetControl';
import { EmailRows } from './SiteCard';
import { TileSheet } from './TileSheet';
import {
  crawlTileState,
  formatMonth,
  formatMtDate,
  formatMtTime,
  formatUsd,
  type CostTileState,
  type ArtistCounts,
  type CrawlSummary,
} from './health-model';

const copy = ADMIN_COPY.health;
const count = (value: number) => value.toLocaleString('en-US');

/** Copy that the phone board shortens: both render, the breakpoint picks one. */
export const Dual = ({ desk, phone }: { desk: string; phone: string }) => (
  <>
    <span className="health-desk">{desk}</span>
    <span className="health-phone">{phone}</span>
  </>
);

/** Summary and button read the one Needs you count (G11), so they agree. */
export const HealthHeader = ({
  needsYou,
  href,
}: {
  needsYou: number | null;
  href: string;
}) => (
  // `.health-head` pulls the phone summary up under the shell's title. With no
  // summary there is nothing to pull up, and the tiles would meet the title.
  <div className={needsYou === null ? undefined : 'health-head'}>
    <SectionHead
      title={copy.title}
      // The phone shows the title once, in the shell's top bar.
      titleClassName="health-desk"
      subtitle={
        needsYou === null ? undefined : (
          <Dual
            desk={copy.summary(needsYou)}
            phone={copy.summaryPhone(needsYou)}
          />
        )
      }
      actions={
        // The phone board has no button (gap G12).
        <span className="health-desk">
          <Link
            href={href}
            data-testid="health-open-needs-you"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              height: 34,
              padding: '0 12px',
              borderRadius: 9,
              fontSize: 13,
              fontWeight: 600,
              textDecoration: 'none',
              color: 'var(--fg)',
              background: 'var(--surface-2)',
              border: '1px solid var(--border-strong)',
            }}
          >
            <Inbox size={14} aria-hidden="true" />
            {copy.openNeedsYou(needsYou)}
          </Link>
        </span>
      }
    />
  </div>
);

const Tile = ({
  testId,
  label,
  value,
  detail,
  pill,
}: {
  testId: string;
  label: ReactNode;
  value: string;
  detail: ReactNode;
  pill?: ReactNode;
}) => (
  <div
    data-testid={testId}
    style={{
      minWidth: 0,
      borderRadius: 14,
      border: '1px solid var(--border)',
      background: 'var(--surface-1)',
      padding: '16px 18px',
      display: 'grid',
      gridTemplateRows: '14px 36px 36px 22px',
      rowGap: 10,
      alignContent: 'start',
    }}
  >
    <div
      style={{
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 10,
        lineHeight: '14px',
        letterSpacing: '0.14em',
        fontWeight: 600,
        textTransform: 'uppercase',
        color: 'var(--fg-subtle)',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      }}
    >
      {label}
    </div>
    <div
      style={{
        fontSize: 28,
        lineHeight: '36px',
        fontWeight: 800,
        letterSpacing: '-0.02em',
        fontVariantNumeric: 'tabular-nums',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      }}
    >
      {value}
    </div>
    <div
      style={{
        fontSize: 12.5,
        lineHeight: '18px',
        color: 'var(--fg-muted)',
        overflow: 'hidden',
        display: '-webkit-box',
        WebkitLineClamp: 2,
        WebkitBoxOrient: 'vertical',
      }}
    >
      {detail}
    </div>
    <div>{pill}</div>
  </div>
);

const COST_PILLS: Record<
  Exclude<CostTileState, 'noBudget'>,
  { kind: 'success' | 'warning' | 'danger'; desk: string; phone: string }
> = {
  under: {
    kind: 'success',
    desk: copy.tiles.cost.under,
    phone: copy.tiles.cost.underPhone,
  },
  willGoOver: {
    kind: 'warning',
    desk: copy.tiles.cost.willGoOver,
    phone: copy.tiles.cost.willGoOver,
  },
  over: {
    // `01/budget-tiles`: Over budget is a warning, not a fault; Haiku never stops.
    kind: 'warning',
    desk: copy.tiles.cost.overPill,
    phone: copy.tiles.cost.overPill,
  },
};

export interface HealthTilesProps {
  crawl: CrawlSummary;
  artists: { matched: number; noMatch: number; soon: number | null };
  /** The Artists panel's rows, opened as a sheet from the phone's Artists tile. */
  artistCounts: ArtistCounts;
  cost: {
    month: number;
    mtdUsd: number;
    budgetUsd: number | null;
    paceUsd: number;
    state: CostTileState;
  };
  /** The settings the cost tile's budget panel edits, and last month's spend. */
  settings: AdminSettings;
  lastMonthUsd: number | null;
  delivery: AdminEmailDelivery;
  /** When last night's nightly was due, if it never started (`missedCrawlAt`). */
  missedAt?: string | null;
  /** Last night's failures with an open Needs you item; 0 or unknown drops the line. */
  newInNeedsYou?: number;
}

/**
 * The EMAIL tile (`03/g4-email-tile`): state word, pill and detail line per
 * state. Bouncing reads suppressed plus other sends (see the API's
 * `email-health.ts`); the board's reason under a failure is not stored.
 */
const emailTile = (
  delivery: AdminEmailDelivery,
): { value: string; pill: string; kind: StatusKind; detail: string } => {
  const tile = copy.tiles.email;
  switch (delivery.state) {
    case 'sending':
      return {
        value: tile.sending,
        pill: tile.pillUp,
        kind: 'success',
        detail: tile.sendingDetail(
          delivery.lastSentAt ? formatMtTime(delivery.lastSentAt) : '',
          delivery.bouncedToday,
        ),
      };
    case 'bouncing':
      return {
        value: tile.bouncing,
        pill: tile.pillCheck,
        kind: 'warning',
        detail: tile.bouncingDetail(
          delivery.recentBounced,
          delivery.recentTotal,
        ),
      };
    case 'failing':
      return {
        value: tile.failing,
        pill: tile.pillDown,
        kind: 'danger',
        detail: tile.failingDetail(
          delivery.lastFailedAt ? formatMtTime(delivery.lastFailedAt) : null,
        ),
      };
    case 'quiet':
      return {
        value: tile.quiet,
        pill: tile.pillIdle,
        kind: 'neutral',
        detail: tile.quietDetail(
          delivery.lastSentAt ? formatMtDate(delivery.lastSentAt) : null,
        ),
      };
  }
};

export const HealthTiles = ({
  crawl,
  artists,
  artistCounts,
  cost,
  settings,
  lastMonthUsd,
  delivery,
  missedAt = null,
  newInNeedsYou = 0,
}: HealthTilesProps) => {
  const crawlState = crawlTileState(crawl, missedAt);
  const time = crawl.finishedAt ? formatMtTime(crawl.finishedAt) : '';
  const month = formatMonth(cost.month);
  const pace = formatUsd(cost.paceUsd);
  const budget = cost.budgetUsd === null ? '' : formatUsd(cost.budgetUsd);
  const costPill = cost.state === 'noBudget' ? null : COST_PILLS[cost.state];
  const email = emailTile(delivery);

  return (
    <div className="health-tiles" data-testid="health-tiles">
      <Tile
        testId={`health-tile-crawl-${crawlState}`}
        label={
          <Dual
            desk={copy.tiles.crawl.label}
            phone={copy.tiles.crawl.labelPhone}
          />
        }
        value={
          crawlState === 'missed'
            ? copy.tiles.crawl.missedValue
            : copy.tiles.crawl.value(crawl.ok, crawl.total)
        }
        detail={
          crawlState === 'missed' && missedAt !== null ? (
            copy.tiles.crawl.missed(formatMtTime(missedAt))
          ) : crawlState === 'noRuns' ? (
            copy.tiles.crawl.noRuns
          ) : crawlState === 'failed' ? (
            // "New" is last night's failures with an open venue-failing item.
            [
              copy.tiles.crawl.failed(crawl.failed),
              newInNeedsYou > 0
                ? copy.tiles.crawl.newInNeedsYou(newInNeedsYou)
                : null,
            ]
              .filter(Boolean)
              .join(' ')
          ) : (
            <Dual
              desk={copy.tiles.crawl.finished(
                time,
                count(crawl.shows),
                count(crawl.added),
              )}
              phone={copy.tiles.crawl.finishedPhone(time, count(crawl.added))}
            />
          )
        }
        pill={
          crawlState === 'onTime' ? (
            <StatusBadge kind="success" dot size="tile">
              {copy.tiles.crawl.onTime}
            </StatusBadge>
          ) : crawlState === 'failed' ? (
            <StatusBadge kind="warning" dot size="tile">
              {copy.tiles.crawl.failedPill(crawl.failed)}
            </StatusBadge>
          ) : crawlState === 'missed' ? (
            <StatusBadge kind="danger" dot size="tile">
              {copy.tiles.crawl.missedPill}
            </StatusBadge>
          ) : null
        }
      />
      <TileSheet
        testId="health-tile-artists-trigger"
        panel="artists"
        title={ADMIN_COPY.health.artistSync.title}
        sheet={<ArtistRows counts={artistCounts} />}
      >
        <Tile
          testId="health-tile-artists"
          label={copy.tiles.artists.label}
          value={count(artists.matched)}
          detail={
            <>
              <Dual
                desk={copy.tiles.artists.matched(count(artists.noMatch))}
                phone={copy.tiles.artists.matchedPhone(count(artists.noMatch))}
              />
              {artists.soon !== null && (
                <Dual
                  desk={copy.tiles.artists.soon(count(artists.soon))}
                  phone={copy.tiles.artists.soonPhone(count(artists.soon))}
                />
              )}
            </>
          }
          // `03/g3-artists`: counts only, no pill (there is no sync state).
        />
      </TileSheet>
      <LlmBudgetControl
        settings={settings}
        spentUsd={cost.mtdUsd}
        paceUsd={cost.paceUsd}
        lastMonthUsd={lastMonthUsd}
      >
        <Tile
          testId={`health-tile-cost-${cost.state}`}
          label={
            <Dual
              desk={copy.tiles.cost.label(month)}
              phone={copy.tiles.cost.labelPhone(month)}
            />
          }
          value={formatUsd(cost.mtdUsd)}
          detail={
            cost.state === 'over' ? (
              copy.tiles.cost.over(
                formatUsd(cost.mtdUsd - (cost.budgetUsd ?? 0)),
                budget,
              )
            ) : cost.state === 'noBudget' ? (
              <Dual
                desk={copy.tiles.cost.noBudget(pace)}
                phone={copy.tiles.cost.noBudgetPhone(pace)}
              />
            ) : (
              <Dual
                desk={copy.tiles.cost.ofBudget(budget, pace)}
                phone={copy.tiles.cost.ofBudgetPhone(budget, pace)}
              />
            )
          }
          pill={
            costPill ? (
              <StatusBadge kind={costPill.kind} dot size="tile">
                <Dual desk={costPill.desk} phone={costPill.phone} />
              </StatusBadge>
            ) : (
              // `03/g5-no-budget`: no pill, a link into the panel. The tile is
              // already the panel's trigger, so this is the same click.
              <span
                style={{
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: 'var(--signal)',
                }}
              >
                {copy.tiles.cost.setBudget}
              </span>
            )
          }
        />
      </LlmBudgetControl>
      <TileSheet
        testId="health-tile-email-trigger"
        panel="email"
        title={ADMIN_COPY.health.email.title}
        sheet={<EmailRows delivery={delivery} />}
      >
        <Tile
          testId={`health-tile-email-${delivery.state}`}
          label={copy.tiles.email.label}
          value={email.value}
          detail={email.detail}
          pill={
            <StatusBadge kind={email.kind} dot size="tile">
              {email.pill}
            </StatusBadge>
          }
        />
      </TileSheet>
    </div>
  );
};
