'use client';

/** The Details tab's building blocks: a labelled field, a two-up row, and the Look card. */

import type { CSSProperties, ReactNode } from 'react';
import { MapPin, Sparkles } from 'lucide-react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { AdminButton, AdminCard as Card } from '@/components/admin/primitives';
import { SafeExternalLink } from '@/components/admin/SafeExternalLink';
import type { HeroSetting } from '@concert-crawl/types';
import {
  VenueTile,
  hasVenueSign,
  venueHeroSetting,
} from '@/components/consumer/venue-glyph';
import { errorStyle, fieldLabel, hintStyle } from '../source/source-parts';
import { capacityTypeLabel, type MapPinState } from './details-rules';

const COPY = ADMIN_COPY.venueDetails;
const PIN_COPY = COPY.fields.mapPin;

/** The id of a field's error or hint line, for its input's `aria-describedby`. */
export const fieldErrorId = (id: string) => `${id}-error`;
export const fieldHintId = (id: string) => `${id}-hint`;

/** A label over its input, then the input's error, else its hint. */
export const Field = ({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
  children: ReactNode;
}) => (
  <div style={{ minWidth: 0 }}>
    <label htmlFor={id} style={fieldLabel}>
      {label}
    </label>
    {children}
    {error !== undefined ? (
      <div id={fieldErrorId(id)} role="alert" style={errorStyle}>
        {error}
      </div>
    ) : (
      hint !== undefined && (
        <div id={fieldHintId(id)} style={hintStyle}>
          {hint}
        </div>
      )
    )}
  </div>
);

/**
 * The line under the map pin (addendum 5 `07/map-pin-states`, `06/details-*`):
 * "Entered by hand." or "Not set: …", then **Open the address in Maps ↗** in
 * the signal colour at 600, opening the address in a new tab. No link while
 * the pin can't be read (its error takes the line) or there is no address.
 */
export const MapPinHint = ({
  state,
  mapsUrl,
}: {
  state: MapPinState;
  mapsUrl: string | null;
}) => (
  <>
    {state === 'notSet' ? PIN_COPY.notSet : PIN_COPY.set}
    {state !== 'invalid' && mapsUrl !== null && (
      <>
        {' '}
        <SafeExternalLink
          href={mapsUrl}
          style={{
            color: 'var(--signal)',
            fontWeight: 600,
            textDecoration: 'none',
          }}
        >
          {PIN_COPY.openInMaps}
          {/* The board writes the arrow as text, not an icon. */}
          <span aria-hidden>{PIN_COPY.externalArrow}</span>
        </SafeExternalLink>
      </>
    )}
  </>
);

/** Two fields side by side on desktop (`details-d`), stacked on phone (`details-m`). */
export const Pair = ({
  phone,
  children,
}: {
  phone: boolean;
  children: ReactNode;
}) =>
  phone ? (
    <>{children}</>
  ) : (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
        gap: 10,
        alignItems: 'start',
      }}
    >
      {children}
    </div>
  );

/** The board's small secondary button (`details-d`'s About draft button). */
export const smallButton: CSSProperties = {
  height: 30,
  borderRadius: 9,
  fontSize: 12.5,
  fontWeight: 600,
  background: 'var(--surface-2)',
};

/**
 * A Look row's thumb, per board: `details-d` draws 56px thumbs, the icon at
 * radius 15 and the hero at 12; `details-m` draws both at 48px, radius 12.
 */
const thumbSize = (phone: boolean) => (phone ? 48 : 56);
const iconRadius = (phone: boolean) => (phone ? 12 : 15);
const HERO_RADIUS = 12;

const thumbBox = (phone: boolean, radius: number): CSSProperties => ({
  width: thumbSize(phone),
  height: thumbSize(phone),
  flex: 'none',
  borderRadius: radius,
});
/** A thumb with nothing to show yet: a dashed outline. */
const emptyThumb = (phone: boolean, radius: number): CSSProperties => ({
  ...thumbBox(phone, radius),
  border: '1px dashed var(--border-strong)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
});

/** One Look row: a thumb, then a title over a line (14px title on phone). */
const LookRow = ({
  thumb,
  title,
  line,
  action,
  phone,
  testId,
}: {
  thumb: ReactNode;
  title: string;
  line: string | null;
  action: ReactNode;
  phone: boolean;
  testId: string;
}) => (
  <div
    data-testid={testId}
    style={{ display: 'flex', gap: 14, alignItems: 'center' }}
  >
    {thumb}
    <div style={{ flex: 1, minWidth: 0 }}>
      <div
        data-testid={`${testId}-title`}
        style={{ fontSize: phone ? 14 : 13.5, fontWeight: 600 }}
      >
        {title}
      </div>
      {line !== null && (
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 2 }}>
          {line}
        </div>
      )}
    </div>
    {action}
  </div>
);

/** The part of the look being changed. */
export type LookPart = 'icon' | 'hero';

/** A Look row's button; Draw one is tinted, with a sparkle (`details-no-icon`). */
const LookButton = ({
  phone,
  label,
  row,
  draws = false,
  onClick,
}: {
  phone: boolean;
  label: string;
  row: string;
  draws?: boolean;
  onClick: () => void;
}) => (
  <AdminButton
    variant="outline"
    size="sm"
    aria-label={COPY.look.actionName(label, row)}
    onClick={onClick}
    {...(draws ? { icon: Sparkles } : {})}
    style={{
      ...smallButton,
      flex: 'none',
      height: phone ? 32 : 30,
      ...(draws && {
        color: 'var(--signal)',
        background: 'color-mix(in srgb, var(--signal) 18%, transparent)',
        border: '1px solid color-mix(in srgb, var(--signal) 45%, transparent)',
      }),
    }}
  >
    {label}
  </AdminButton>
);

const rule = (
  <div
    data-testid="details-look-rule"
    style={{ height: 1, background: 'var(--border)' }}
  />
);

/**
 * The Look card (`details-d`, `details-no-icon`): the venue's icon and hero
 * setting as the site draws them: the venue's own when set, else those built
 * for its slug. Each row's button opens its step (`LookEditor`).
 * `details-m` draws it at 16/18 on phone too, so it never takes phone padding;
 * on phone it draws smaller thumbs, no rule between the rows, and the hero
 * thumb without its stage bar.
 */
export const LookCard = ({
  slug,
  name,
  glyphSvg,
  heroSetting,
  phone,
  onEdit,
  children,
}: {
  slug: string;
  name: string;
  glyphSvg: string | null | undefined;
  heroSetting: HeroSetting | null | undefined;
  phone: boolean;
  onEdit: (part: LookPart) => void;
  /** The card's last row: the Short name field. */
  children?: ReactNode;
}) => {
  const hasIcon = hasVenueSign({ slug, glyphSvg });
  const hero = venueHeroSetting({ slug, glyphSvg, heroSetting });
  return (
    <Card title={COPY.cards.look} phone={false} testId="details-look">
      <LookRow
        testId="details-look-icon"
        phone={phone}
        thumb={
          !hasIcon ? (
            <div
              data-testid="details-look-icon-thumb"
              style={emptyThumb(phone, iconRadius(phone))}
            >
              <MapPin
                size={22}
                strokeWidth={1.6}
                color="var(--fg-subtle)"
                aria-hidden
              />
            </div>
          ) : (
            <VenueTile
              slug={slug}
              name={name}
              glyphSvg={glyphSvg}
              size={thumbSize(phone)}
              cornerRadius={iconRadius(phone)}
            />
          )
        }
        title={COPY.look.icon}
        line={hasIcon ? null : COPY.look.iconNone}
        action={
          <LookButton
            phone={phone}
            label={hasIcon ? COPY.look.change : COPY.look.drawOne}
            row={COPY.look.icon}
            draws={!hasIcon}
            onClick={() => onEdit('icon')}
          />
        }
      />
      {!phone && rule}
      <LookRow
        testId="details-look-hero"
        phone={phone}
        thumb={
          hero === null ? (
            <div
              data-testid="details-look-hero-thumb"
              style={emptyThumb(phone, HERO_RADIUS)}
            />
          ) : (
            <div
              aria-hidden
              data-testid="details-look-hero-thumb"
              style={{
                ...thumbBox(phone, HERO_RADIUS),
                border: '1px solid var(--border)',
                background: 'linear-gradient(180deg, var(--border), var(--bg))',
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'flex-end',
                overflow: 'hidden',
              }}
            >
              {!phone && (
                <div
                  data-testid="details-look-hero-bar"
                  style={{
                    width: 40,
                    height: 16,
                    borderRadius: '4px 4px 0 0',
                    background:
                      'color-mix(in srgb, var(--signal) 35%, transparent)',
                  }}
                />
              )}
            </div>
          )
        }
        title={COPY.look.hero}
        line={hero === null ? COPY.look.heroNone : capacityTypeLabel(hero)}
        action={
          <LookButton
            phone={phone}
            label={hero === null ? COPY.look.pickOne : COPY.look.change}
            row={COPY.look.hero}
            onClick={() => onEdit('hero')}
          />
        }
      />
      {children !== undefined && (
        <>
          {/* `details-m` draws no rules between the Look rows. */}
          {!phone && rule}
          {children}
        </>
      )}
    </Card>
  );
};
