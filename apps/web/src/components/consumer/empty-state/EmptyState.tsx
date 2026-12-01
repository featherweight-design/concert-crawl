import React from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';

interface EmptyStateCta {
  label: string;
  href: string;
  onClick?: () => void;
}

interface EmptyStateCommonProps {
  /**
   * Omit on a surface whose location is already stated above the empty state,
   * such as a sub-tab bar: the rail's dot and rule still render.
   */
  eyebrow?: string;
  title: string;
  body: string;
  primaryCta?: EmptyStateCta;
  secondaryCta?: EmptyStateCta;
  /**
   * A secondary action that is more than a link (it opens something), drawn
   * in the secondary's place. Wins over `secondaryCta`.
   */
  secondarySlot?: React.ReactNode;
  className?: string;
}

/** The older status-rail layout, kept until every surface moves. */
export interface EmptyStateRailProps extends EmptyStateCommonProps {
  layout?: 'rail';
  state?: 'no-data' | 'filtered' | 'error';
  density?: 'default' | 'dense';
  /**
   * Overrides the status rail's right-hand label. The default reads "0 / 0",
   * which is a count of events and says nothing on a surface that isn't
   * counting events.
   */
  railLabel?: string;
  glyph?: never;
}

/**
 * The B+ empty pattern (`06-states/empty_*`): a dashed card with a dashed
 * medallion, a centered eyebrow and a gradient action. It has no rail, so the
 * rail's props can't be passed to it.
 */
export interface EmptyStateCardProps extends EmptyStateCommonProps {
  layout: 'card';
  /** The medallion's glyph. */
  glyph?: EmptyStateGlyph;
  state?: never;
  density?: never;
  railLabel?: never;
}

export type EmptyStateProps = EmptyStateRailProps | EmptyStateCardProps;

export type EmptyStateGlyph = 'dots' | 'calendar' | 'tickets';

/** Scattered dots: a sky with nothing in it (B+ `empty_filtered_m`). */
const DOTS: readonly { cx: number; cy: number }[] = [
  { cx: 22, cy: 34 },
  { cx: 76, cy: 25 },
  { cx: 49, cy: 48 },
  { cx: 31, cy: 72 },
  { cx: 62, cy: 68 },
];

function MedallionGlyph({ glyph }: { glyph: EmptyStateGlyph }) {
  if (glyph === 'calendar') {
    return (
      <svg width={40} height={40} viewBox="0 0 24 24" fill="none" aria-hidden>
        <rect
          x={3.5}
          y={5}
          width={17}
          height={15}
          rx={2.5}
          stroke="var(--fg-muted)"
          strokeWidth={1.6}
        />
        <path
          d="M3.5 10h17M8 3v4M16 3v4"
          stroke="var(--fg-muted)"
          strokeWidth={1.6}
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (glyph === 'tickets') {
    // Three tickets fanned over one another: a night out with a crew (B14
    // crew_been_m). Each is a notched ticket outline.
    const ticket =
      'M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5V9a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 15.5V13a2 2 0 0 0 0-4V6.5Z';
    // crew_been_m draws them side by side and coloured (teal, gold, teal), each
    // with a perforation and a mark, tilted a few degrees either way.
    const stubs = [
      { x: 0, angle: -6, color: 'var(--signal)', mark: 'star' },
      { x: 30, angle: 4, color: 'var(--warning)', mark: 'arrow' },
      { x: 60, angle: -5, color: 'var(--signal)', mark: 'star' },
    ] as const;
    return (
      <svg width={96} height={34} viewBox="0 0 88 28" fill="none" aria-hidden>
        {stubs.map((stub) => (
          <g
            key={stub.x}
            transform={`translate(${stub.x} 0) rotate(${stub.angle} 14 14)`}
            opacity={0.6}
          >
            <path
              d={ticket}
              stroke={stub.color}
              strokeWidth={1.3}
              strokeLinejoin="round"
            />
            <path
              d="M12 6v14"
              stroke={stub.color}
              strokeWidth={1}
              strokeDasharray="1.2 1.6"
            />
            {stub.mark === 'star' ? (
              <path
                d="M17 8.4l.9 1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z"
                fill={stub.color}
              />
            ) : (
              <path d="M17 14.2l-1.9-3.9h3.8z" fill={stub.color} />
            )}
          </g>
        ))}
      </svg>
    );
  }
  return (
    <svg width={96} height={96} viewBox="0 0 96 96" aria-hidden>
      {DOTS.map((dot) => (
        <circle
          key={`${dot.cx}-${dot.cy}`}
          cx={dot.cx}
          cy={dot.cy}
          r={2.6}
          fill="var(--fg-subtle)"
        />
      ))}
    </svg>
  );
}

function CardPrimary({ cta }: { cta: EmptyStateCta }) {
  return (
    <Link
      href={cta.href}
      {...(cta.onClick ? { onClick: cta.onClick } : {})}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        background: 'linear-gradient(135deg, var(--signal), var(--cta-end))',
        color: 'var(--fg-on-accent)',
        borderRadius: 14,
        padding: '12px 22px',
        fontFamily: 'var(--font-ui)',
        fontSize: 15,
        fontWeight: 800,
        letterSpacing: '-0.01em',
        textDecoration: 'none',
        boxShadow:
          '0 8px 28px color-mix(in oklch, var(--signal) 28%, transparent)',
      }}
    >
      {cta.label}
    </Link>
  );
}

function EmptyStateCard({
  glyph = 'dots',
  eyebrow,
  title,
  body,
  primaryCta,
  secondaryCta,
  secondarySlot,
  className,
}: EmptyStateCardProps) {
  // Crew home's Been there draws loose stubs under a pink, dotted eyebrow
  // rather than a medallion (crew_been_m).
  const stubs = glyph === 'tickets';
  return (
    <div
      data-testid="empty-state-card"
      className={cn('flex w-full flex-col items-center text-center', className)}
      style={{
        gap: 12,
        padding: '32px 22px 34px',
        border: '1.5px dashed var(--border-strong)',
        borderRadius: 20,
        fontFamily: 'var(--font-ui)',
        color: 'var(--fg)',
      }}
    >
      {stubs ? (
        <div data-testid="empty-state-stubs" style={{ marginBottom: 4 }}>
          <MedallionGlyph glyph={glyph} />
        </div>
      ) : (
        <div
          data-testid="empty-state-medallion"
          className="flex items-center justify-center rounded-full"
          style={{
            width: 96,
            height: 96,
            border: '1.5px dashed var(--border-strong)',
            background:
              'radial-gradient(circle, var(--surface-1), transparent 72%)',
            marginBottom: 8,
          }}
        >
          <MedallionGlyph glyph={glyph} />
        </div>
      )}
      {eyebrow !== undefined && (
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 9,
            fontFamily: 'var(--font-mono)',
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: '0.2em',
            textTransform: 'uppercase',
            color: stubs ? 'var(--accent)' : 'var(--fg-muted)',
          }}
        >
          {stubs && (
            <span
              aria-hidden="true"
              style={{
                width: 6,
                height: 6,
                borderRadius: 6,
                background: 'var(--accent)',
              }}
            />
          )}
          {eyebrow}
        </div>
      )}
      <div
        style={{
          fontSize: 30,
          fontWeight: 900,
          letterSpacing: '-0.035em',
          lineHeight: 1.05,
        }}
      >
        {title}
      </div>
      <div
        style={{
          fontSize: 15,
          lineHeight: 1.5,
          color: 'var(--fg-muted)',
          maxWidth: 340,
        }}
      >
        {body}
      </div>
      {(primaryCta ?? secondaryCta ?? secondarySlot) && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-4">
          {primaryCta && <CardPrimary cta={primaryCta} />}
          {secondarySlot ??
            (secondaryCta && (
              <EmptyStateSecondary cta={secondaryCta} dense={false} />
            ))}
        </div>
      )}
    </div>
  );
}

function EmptyStatePrimary({
  cta,
  dense,
}: {
  cta: EmptyStateCta;
  dense: boolean;
}) {
  return (
    <Link
      href={cta.href}
      {...(cta.onClick ? { onClick: cta.onClick } : {})}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        background: 'var(--signal)',
        color: 'var(--fg-on-accent)',
        borderRadius: 999,
        padding: dense ? '9px 16px' : '11px 20px',
        fontFamily: 'var(--font-ui)',
        fontSize: dense ? 12.5 : 13.5,
        fontWeight: 700,
        letterSpacing: '-0.005em',
        textDecoration: 'none',
      }}
    >
      {cta.label}
    </Link>
  );
}

function EmptyStateSecondary({
  cta,
  dense,
}: {
  cta: EmptyStateCta;
  dense: boolean;
}) {
  return (
    <Link
      href={cta.href}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        background: 'transparent',
        color: 'var(--fg-muted)',
        padding: dense ? '8px 0' : '10px 0',
        fontFamily: 'var(--font-ui)',
        fontSize: dense ? 12 : 13,
        fontWeight: 600,
        letterSpacing: '-0.005em',
        textDecoration: 'none',
        borderBottom: '1px dashed var(--border-strong)',
        borderRadius: 0,
      }}
    >
      {cta.label}
    </Link>
  );
}

export function EmptyState(props: EmptyStateProps) {
  if (props.layout === 'card') return <EmptyStateCard {...props} />;
  const {
    state = 'no-data',
    density = 'default',
    eyebrow,
    title,
    body,
    railLabel,
    primaryCta,
    secondaryCta,
    secondarySlot,
    className,
  } = props;
  const dense = density === 'dense';
  const accent =
    state === 'error'
      ? 'var(--warning)'
      : state === 'filtered'
        ? 'var(--signal)'
        : 'var(--accent)';
  const railRight =
    railLabel ??
    (state === 'error' ? 'err' : state === 'filtered' ? '0 hits' : '0 / 0');

  return (
    <div
      className={cn(className)}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'stretch',
        justifyContent: 'center',
        gap: dense ? 10 : 14,
        padding: dense ? '28px 24px' : '52px 28px',
        fontFamily: 'var(--font-ui)',
        color: 'var(--fg)',
        maxWidth: dense ? 380 : 460,
        marginInline: 'auto',
        width: '100%',
      }}
    >
      {/* Status rail */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          width: '100%',
        }}
      >
        <span
          aria-hidden
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: accent,
            flexShrink: 0,
          }}
        />
        {eyebrow !== undefined && (
          <div
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: dense ? 9 : 10,
              color: accent,
              letterSpacing: '0.16em',
              textTransform: 'uppercase',
              fontWeight: 700,
              whiteSpace: 'nowrap',
            }}
          >
            {eyebrow}
          </div>
        )}
        <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
        <div
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: dense ? 9 : 10,
            color: 'var(--fg-subtle)',
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
          }}
        >
          {railRight}
        </div>
      </div>

      {/* Headline */}
      <div
        style={{
          fontSize: dense ? 26 : 38,
          fontWeight: 900,
          letterSpacing: dense ? '-0.03em' : '-0.035em',
          lineHeight: 1.0,
          color: 'var(--fg)',
        }}
      >
        {title}
      </div>

      {/* Body */}
      <div
        style={{
          fontSize: dense ? 12.5 : 14,
          color: 'var(--fg-muted)',
          lineHeight: 1.55,
          letterSpacing: '-0.005em',
          maxWidth: 380,
        }}
      >
        {body}
      </div>

      {/* CTAs */}
      {(primaryCta ?? secondaryCta ?? secondarySlot) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            marginTop: dense ? 4 : 8,
            flexWrap: 'wrap',
          }}
        >
          {primaryCta && <EmptyStatePrimary cta={primaryCta} dense={dense} />}
          {secondarySlot ??
            (secondaryCta && (
              <EmptyStateSecondary cta={secondaryCta} dense={dense} />
            ))}
        </div>
      )}
    </div>
  );
}
