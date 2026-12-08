import React from 'react';
import Link from 'next/link';
import type { EventHeadliner, EventStatus } from '@concert-crawl/types';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { StatusPill } from '@/components/consumer/StatusPill';
import { NoLongerListedChip } from '@/components/consumer/event-detail/NoLongerListedCard';
import { isDelisted } from '@/components/consumer/event-row/lib/row-status';
import { CoBilledHeading } from './CoBilledHeading';
import { SupportingLine } from './SupportingLine';

/**
 * The two title surfaces that still share this component: the event-detail
 * page and the `HeroEventCard`. The row used to be a third (`card`), and the
 * needs diverged — the row carries no status pill above its title and no
 * legacy fallback paragraph below it. It renders `RowTitleLine` instead.
 */
type Surface = 'hero' | 'detail';

const RAMP: Record<Surface, { head: number; tour: number; gap: number }> = {
  hero: { head: 22, tour: 10, gap: 3 },
  detail: { head: 34, tour: 12, gap: 5 },
};

interface EventTitleBlockProps {
  /** Acts on this bill the viewer follows, as printed: each takes --signal. */
  followedNames?: readonly string[];
  headliner: string;
  supportingArtists: string[] | null;
  tourName: string | null;
  fallbackTitle?: string | null;
  surface: Surface;
  status?: EventStatus;
  /**
   * The stale sweep's marker (B+ A5). With `status: 'cancelled'` the pill reads
   * No longer listed rather than Cancelled.
   */
  delistedAt?: string | null | undefined;
  /**
   * The page draws the No longer listed card under the hero, so the hero carries
   * no chip of its own (event-nll-m). Left off where no such card renders, so a
   * delisted show still says so.
   */
  delistedCardBelow?: boolean | undefined;
  maxInline?: number | null;
  headlinerAs?: 'h1' | 'div';
  /**
   * #1115 PR-G — the headliner's artist-page slug, or null when the projection
   * has no row for that name. Ignored unless `linkArtists` is set.
   */
  artistSlug?: string | null;
  /**
   * Every act headlining the bill. From two, the heading becomes the co-billed
   * one: each name its own link (with `linkArtists`), "+N more" past the
   * breakpoint's limit. Null or one act keeps the single-name heading.
   */
  headliners?: EventHeadliner[] | null;
  /** Positionally aligned with `supportingArtists`. See SupportingLine. */
  supportingArtistSlugs?: Array<string | null> | null;
  /**
   * Opt-in artist-page links. Off everywhere but the event-detail surface, so
   * cards and heroes keep their whole-card tap target intact — a nested link
   * inside a card link is both invalid markup and a bad tap target.
   */
  linkArtists?: boolean;
  /**
   * The headline's size as a CSS value, overriding the surface's ramp. The
   * event stage passes a custom property that steps at its breakpoint (B8).
   */
  headSize?: string;
  /**
   * Centers the block on mobile and returns it to the start edge from `sm`
   * up, for the event stage, whose title sits under the card on a phone and
   * beside it on desktop.
   */
  centered?: boolean;
  /**
   * Classes for a wrapper around the supporting line, for a surface that shows
   * it only at some widths. The B+ mobile spotlight drops the "with ..." line
   * below `sm` and keeps it on desktop. Omitted, the line renders unwrapped.
   */
  supportClassName?: string;
  /**
   * Rendered between the supporting line and the detail status pill. The board
   * stacks title, genre chip, status pill, date, so the chips come from the
   * page and sit above the pill.
   */
  beforePill?: React.ReactNode;
}

export const EventTitleBlock = ({
  headliner,
  supportingArtists,
  tourName,
  fallbackTitle,
  surface,
  status = 'upcoming',
  delistedAt = null,
  delistedCardBelow = false,
  maxInline = null,
  headlinerAs = 'div',
  artistSlug = null,
  headliners = null,
  supportingArtistSlugs = null,
  linkArtists = false,
  headSize,
  centered = false,
  supportClassName,
  beforePill,
  followedNames = [],
}: EventTitleBlockProps): React.JSX.Element => {
  const ramp = RAMP[surface];
  // `detail` is the surface that renders on the event stage's wash (B8), the
  // blurred photo tinted in the theme's two colors. `--fg-subtle` measures
  // 3.49:1 on flat ground and less over the wash, so the dimmed variants step
  // up there. See SupportingLine, which makes the
  // same call for the line below these.
  const dimQuiet = surface === 'detail' ? 'text-fg-muted' : 'text-fg-subtle';
  // Only a cancelled show is dimmed. Postponed and No longer listed keep the
  // name at full strength: nothing says they are off (more-st-ev_post_m,
  // event-nll-m).
  const dim = status === 'cancelled' && !isDelisted(status, delistedAt);
  const openers = supportingArtists ?? [];
  const hasOpeners = openers.length > 0;
  // `null` marks a legacy/pre-recrawl row (the crawler never wrote this field);
  // `[]` means the crawler ran and found no openers. Only legacy rows get the
  // run-on `fallbackTitle` — a freshly extracted solo show (`[]`) shows the
  // headliner alone, never the legacy title. Strict `=== null`: `null` is the
  // sole legacy marker, and the prop is required so `undefined` cannot reach here.
  const isLegacyRow = supportingArtists === null;
  // The pill itself decides whether to render; this only drives whether the
  // row that would contain it exists at all.
  //
  // The detail hero of a No longer listed show draws no chip: the dashed card
  // below carries it (event-nll-m).
  const hasPill =
    status !== 'upcoming' &&
    !(
      surface === 'detail' &&
      delistedCardBelow &&
      isDelisted(status, delistedAt)
    );
  const heroDelistedChip =
    surface === 'detail' && delistedCardBelow && isDelisted(status, delistedAt);
  // B+ (`08-prices-and-status/more-st-ev_canc_m`): on the detail page the
  // status chip sits under the title, not in the tour row above it.
  const pillBelow = surface === 'detail';
  const Headliner = headlinerAs;
  const showLegacyFallback =
    isLegacyRow && !!fallbackTitle && fallbackTitle !== headliner;

  const headingClassName = `m-0 min-w-0 ${dim ? 'text-fg-muted' : followedNames.includes(headliner) ? 'text-signal' : 'text-fg transition-colors group-hover/eventtitle:text-signal'} ${surface === 'detail' ? 'whitespace-normal' : 'truncate'}`;
  const headingStyle: React.CSSProperties = {
    textDecoration:
      surface === 'detail' &&
      status === 'cancelled' &&
      !isDelisted(status, delistedAt)
        ? 'line-through'
        : undefined,
    // A heavier strike on the 64px headline, as drawn.
    textDecorationThickness:
      surface === 'detail' &&
      status === 'cancelled' &&
      !isDelisted(status, delistedAt)
        ? '3px'
        : undefined,
    // Wraps at spaces, never inside a word (addendum 3 rule 2).
    overflowWrap: 'normal',
    wordBreak: 'normal',
    fontSize: headSize ?? ramp.head,
    fontWeight: surface === 'detail' ? 900 : 800,
    // The detail hero is drawn at -0.04em and 1.05 (`hero-320-wrap`,
    // `hero-320-long-word`); the list surfaces keep their own.
    letterSpacing: surface === 'detail' ? '-0.04em' : '-0.02em',
    lineHeight: surface === 'detail' ? 1.05 : 1.12,
  };

  const supportingLine = (
    <SupportingLine
      artists={openers}
      surface={surface}
      maxInline={maxInline}
      dim={dim}
      slugs={supportingArtistSlugs}
      linkArtists={linkArtists}
      followedNames={followedNames}
    />
  );

  return (
    <div
      className={`flex min-w-0 flex-col ${centered ? 'items-center text-center lg:items-start lg:text-left' : ''}`}
      style={{ gap: ramp.gap }}
    >
      {heroDelistedChip && (
        // event-nll-d draws the chip above the title from `sm` up, 14px clear
        // of it; event-nll-m draws none, the card below carries it there.
        // Hidden from assistive tech: the card's status region announces No
        // longer listed, and two announcements would only repeat it.
        <div
          aria-hidden="true"
          data-testid="title-nll-chip"
          className="hidden lg:flex"
          style={{ marginBottom: 14 - ramp.gap }}
        >
          <NoLongerListedChip overArt />
        </div>
      )}

      {((hasPill && !pillBelow) || tourName) && (
        <div
          // The detail stage centres this row on a phone, so it is held to the
          // column's width: unbounded, a long tour line outgrew the viewport
          // and clipped at both edges. There it wraps rather than truncates.
          className={`flex min-w-0 max-w-full items-center gap-2 ${surface === 'detail' ? 'justify-center lg:justify-start' : ''}`}
          style={{ marginBottom: 1 }}
        >
          {pillBelow ? null : (
            <StatusPill
              status={status}
              fontSize={ramp.tour}
              delisted={isDelisted(status, delistedAt)}
            />
          )}
          {tourName && (
            <div
              aria-label={CONSUMER_COPY.eventTitle.tourAriaLabel(tourName)}
              className={`min-w-0 font-mono uppercase tracking-[0.14em] ${surface === 'detail' ? 'whitespace-normal text-balance' : 'truncate'} ${dim ? dimQuiet : 'text-fg-muted'}`}
              style={{ fontSize: ramp.tour }}
            >
              {tourName}
            </div>
          )}
        </div>
      )}

      {headliners !== null && headliners.length > 1 ? (
        <CoBilledHeading
          headliners={headliners}
          linkArtists={linkArtists}
          as={headlinerAs}
          className={headingClassName}
          style={headingStyle}
        />
      ) : (
        <Headliner className={headingClassName} style={headingStyle}>
          {/* The link lives INSIDE the heading so the h1 keeps its text and its
              place in the document outline; wrapping the heading would move the
              landmark. Sizing is inherited, so the RAMP is untouched. */}
          {linkArtists && artistSlug !== null ? (
            <Link
              href={`/artists/${artistSlug}`}
              className="underline-offset-4 hover:underline focus-visible:underline"
            >
              {headliner}
            </Link>
          ) : (
            headliner
          )}
        </Headliner>
      )}

      {hasOpeners &&
        (supportClassName === undefined ? (
          supportingLine
        ) : (
          <div data-testid="title-support" className={supportClassName}>
            {supportingLine}
          </div>
        ))}

      {beforePill}

      {pillBelow && hasPill && (
        <div className="flex" style={{ marginTop: 2 }}>
          <StatusPill
            status={status}
            fontSize={ramp.tour}
            delisted={isDelisted(status, delistedAt)}
          />
        </div>
      )}

      {showLegacyFallback && (
        <p
          // The detail stage centres its column, so a flex child is as wide as
          // its text: `truncate` never got a width to cut at and the line ran
          // past both edges at 320 and 390. There it wraps, held to the column.
          className={`min-w-0 max-w-full font-medium ${surface === 'detail' ? 'whitespace-normal text-balance' : 'truncate'} ${dim ? dimQuiet : 'text-fg-muted'}`}
          style={{ fontSize: RAMP[surface].tour + 3 }}
        >
          {fallbackTitle}
        </p>
      )}
    </div>
  );
};
