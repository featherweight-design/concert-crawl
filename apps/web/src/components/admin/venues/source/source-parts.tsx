'use client';

/** The Source tab's building blocks: shared field styles, Card, Row, and its radio controls. */

import type { CSSProperties, ReactNode, Ref } from 'react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import {
  FEED_SELLERS,
  sellerName,
  type FeedSeller,
  type ReadMode,
} from './source-rules';

const COPY = ADMIN_COPY.venueSource;

export const fieldLabel: CSSProperties = {
  fontSize: 12.5,
  fontWeight: 600,
  color: 'var(--fg-muted)',
  marginBottom: 6,
  display: 'block',
};
/** An Advanced row's own label (`G4/source-advanced-open`). */
export const advancedLabel: CSSProperties = {
  fontSize: 13.5,
  fontWeight: 600,
  color: 'var(--fg)',
  display: 'block',
};
/** Each Advanced row is its own section under a rule. */
export const advancedRow = (last: boolean): CSSProperties => ({
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  padding: last ? '12px 0 0' : '12px 0',
  borderTop: '1px solid var(--border)',
});
export const hintStyle: CSSProperties = {
  fontSize: 12,
  color: 'var(--fg-subtle)',
  marginTop: 5,
};
/** An Advanced row's hint: the row's 8px gap spaces it, not a margin. */
export const advancedHint: CSSProperties = {
  ...hintStyle,
  marginTop: 0,
  lineHeight: 1.4,
};
/**
 * A setting forced by hand, as an amber chip (`18/source-forced-d`): 24 tall,
 * radius 7, 12px semibold in `--warning` on a 10% tint with a 35% border.
 */
export const forcedChip: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  height: 24,
  boxSizing: 'border-box',
  padding: '0 9px',
  borderRadius: 7,
  background: 'color-mix(in srgb, var(--warning) 10%, transparent)',
  border: '1px solid color-mix(in srgb, var(--warning) 35%, transparent)',
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--warning)',
  whiteSpace: 'nowrap',
  lineHeight: 1,
};
/**
 * A reader the tab shows but never sets (a feed's, a stored `manual`): the
 * forced chip's shape in the neutral tokens, since nobody set it by hand.
 * 🔸 undrawn.
 */
export const lockedChip: CSSProperties = {
  ...forcedChip,
  background: 'var(--surface-2)',
  border: '1px solid var(--border)',
  color: 'var(--fg-muted)',
};
/** A text-only action, such as Back to Automatic (12.5 semibold signal). */
export const linkButton: CSSProperties = {
  padding: 0,
  background: 'none',
  border: 'none',
  fontFamily: 'inherit',
  fontSize: 12.5,
  fontWeight: 600,
  color: 'var(--signal)',
  whiteSpace: 'nowrap',
  cursor: 'pointer',
};
export const errorStyle: CSSProperties = {
  fontSize: 12,
  color: 'var(--danger)',
  marginTop: 5,
};
export const inputStyle = (invalid: boolean, mono = false): CSSProperties => ({
  width: '100%',
  height: 38,
  boxSizing: 'border-box',
  borderRadius: 10,
  border: `1px solid ${invalid ? 'var(--danger)' : 'var(--border-strong)'}`,
  background: 'var(--bg)',
  color: 'var(--fg)',
  padding: '0 12px',
  fontSize: mono ? 12.5 : 13.5,
  fontFamily: mono ? "'JetBrains Mono', monospace" : 'inherit',
  minWidth: 0,
});

/** A card: title, then its body (`04/venue-source`). */
export const Card = ({
  title,
  phone,
  testId,
  warning = false,
  danger = false,
  headingRef,
  actions,
  id,
  children,
}: {
  title: string;
  phone: boolean;
  testId: string;
  warning?: boolean;
  /** A feed test that found no shows: the card goes danger. */
  danger?: boolean;
  /** Makes the title a focus target (tabIndex -1), for focus after a save. */
  headingRef?: Ref<HTMLHeadingElement>;
  /** Links at the header's right end (`18/source-advanced-d`). */
  actions?: ReactNode;
  id?: string;
  children: ReactNode;
}) => {
  const heading = (
    <h2
      ref={headingRef}
      {...(headingRef === undefined ? {} : { tabIndex: -1 })}
      style={{ margin: 0, fontSize: 15, fontWeight: 700, outline: 'none' }}
    >
      {title}
    </h2>
  );
  return (
    <section
      id={id}
      data-testid={testId}
      aria-label={title}
      style={{
        borderRadius: 14,
        border: `1px solid ${
          danger
            ? 'color-mix(in srgb, var(--danger) 45%, transparent)'
            : warning
              ? 'color-mix(in srgb, var(--warning) 45%, transparent)'
              : 'var(--border)'
        }`,
        background: danger
          ? 'color-mix(in srgb, var(--danger) 5%, var(--bg-elevated))'
          : warning
            ? 'color-mix(in srgb, var(--warning) 5%, var(--bg-elevated))'
            : 'var(--bg-elevated)',
        padding: phone ? 14 : '16px 18px',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        minWidth: 0,
      }}
    >
      {actions === undefined ? (
        heading
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {heading}
          <span style={{ flex: 1 }} />
          {actions}
        </div>
      )}
      {children}
    </section>
  );
};

/** A read-only row: label left, value right, a rule above. */
export const Row = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => (
  <div
    style={{
      display: 'flex',
      justifyContent: 'space-between',
      gap: 12,
      fontSize: 13,
      padding: '8px 0',
      borderTop: '1px solid var(--border)',
    }}
  >
    <span style={{ color: 'var(--fg-muted)' }}>{label}</span>
    <span style={{ textAlign: 'right', overflowWrap: 'anywhere' }}>
      {children}
    </span>
  </div>
);

/** Native radios, drawn as a segmented control (`G4/source-advanced-open`). */
export function Segments<T extends string>({
  name,
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  name: string;
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T | null;
  disabled: boolean;
  onChange: (next: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      style={{
        display: 'flex',
        padding: 3,
        gap: 3,
        borderRadius: 10,
        background: 'var(--surface-2)',
        border: '1px solid var(--border)',
        flexWrap: 'wrap',
      }}
    >
      {options.map((option) => {
        const on = option.value === value;
        return (
          <label
            key={option.value}
            style={{
              position: 'relative',
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: 32,
              boxSizing: 'border-box',
              padding: '0 10px',
              borderRadius: 8,
              fontSize: 12.5,
              fontWeight: 600,
              whiteSpace: 'nowrap',
              cursor: disabled ? 'not-allowed' : 'pointer',
              background: on ? 'var(--bg-elevated)' : 'transparent',
              color: on ? 'var(--fg)' : 'var(--fg-muted)',
            }}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={on}
              disabled={disabled}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        );
      })}
    </div>
  );
}

/** Native radios, drawn as pill chips that wrap (`G4/source-feed-edited`). */
export function Chips<T extends string>({
  name,
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  name: string;
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T | null;
  disabled: boolean;
  onChange: (next: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}
    >
      {options.map((option) => {
        const on = option.value === value;
        return (
          <label
            key={option.value}
            style={{
              position: 'relative',
              display: 'inline-flex',
              alignItems: 'center',
              height: 32,
              padding: '0 12px',
              borderRadius: 999,
              fontSize: 13,
              fontWeight: 600,
              whiteSpace: 'nowrap',
              cursor: disabled ? 'not-allowed' : 'pointer',
              ...(on
                ? {
                    border: '1px solid transparent',
                    background:
                      'linear-gradient(var(--surface-2), var(--surface-2)) padding-box, linear-gradient(135deg, var(--signal), var(--accent) 50%, var(--border)) border-box',
                    color: 'var(--fg)',
                  }
                : {
                    border: '1px solid var(--border)',
                    color: 'var(--fg-muted)',
                  }),
            }}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={on}
              disabled={disabled}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        );
      })}
    </div>
  );
}

/** One of How we read it's radios. */
export const ModeRadio = ({
  name,
  mode,
  checked,
  sub,
  disabled,
  onPick,
}: {
  name: string;
  mode: ReadMode;
  checked: boolean;
  sub: string;
  disabled: boolean;
  onPick: (mode: ReadMode) => void;
}) => (
  <label
    style={{
      position: 'relative',
      display: 'flex',
      gap: 12,
      padding: '12px 14px',
      borderRadius: 12,
      cursor: disabled ? 'not-allowed' : 'pointer',
      ...(checked
        ? {
            border: '1px solid transparent',
            background:
              'linear-gradient(var(--surface-2), var(--surface-2)) padding-box, linear-gradient(135deg, var(--signal), var(--accent) 50%, var(--border)) border-box',
          }
        : { border: '1px solid var(--border)' }),
    }}
  >
    <input
      type="radio"
      name={name}
      value={mode}
      checked={checked}
      disabled={disabled}
      onChange={() => onPick(mode)}
      aria-labelledby={`${name}-${mode}-label`}
      aria-describedby={`${name}-${mode}-sub`}
      className="sr-only"
    />
    <span
      aria-hidden
      style={{
        width: 16,
        height: 16,
        marginTop: 2,
        flex: 'none',
        borderRadius: '50%',
        border: `1.5px solid ${checked ? 'var(--signal)' : 'var(--border-strong)'}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {checked && (
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            background: 'var(--signal)',
          }}
        />
      )}
    </span>
    <span>
      <span
        id={`${name}-${mode}-label`}
        style={{ display: 'block', fontSize: 14, fontWeight: 600 }}
      >
        {COPY.read.modes[mode].label}
      </span>
      <span
        id={`${name}-${mode}-sub`}
        style={{
          display: 'block',
          fontSize: 12.5,
          color: 'var(--fg-muted)',
          marginTop: 2,
          lineHeight: 1.4,
        }}
      >
        {sub}
      </span>
    </span>
  </label>
);

/**
 * The ticketing feed's two fields (`04/source-feed-spec`): the Seller chips,
 * then "<Venue>'s venue ID on <seller>" with its built hint. One component for
 * the Source tab and Add a venue, so the seller list and hints never drift.
 */
export const FeedFields = ({
  ids,
  venueName,
  seller,
  feedId,
  error,
  disabled,
  onSeller,
  onFeedId,
}: {
  ids: string;
  venueName: string;
  seller: FeedSeller | null;
  feedId: string;
  error: string | undefined;
  disabled: boolean;
  onSeller: (next: FeedSeller) => void;
  onFeedId: (next: string) => void;
}) => (
  <>
    <div>
      <span style={{ ...fieldLabel, marginBottom: 8 }}>
        {COPY.read.seller.label}
      </span>
      <Chips
        name={`${ids}-seller`}
        label={COPY.read.seller.label}
        options={FEED_SELLERS.map((value) => ({
          value,
          label: sellerName(value),
        }))}
        value={seller}
        disabled={disabled}
        onChange={onSeller}
      />
    </div>
    {seller !== null && (
      <div>
        <label htmlFor={`${ids}-feed-id`} style={fieldLabel}>
          {COPY.read.feedId.label(venueName, sellerName(seller))}
        </label>
        <input
          id={`${ids}-feed-id`}
          value={feedId}
          disabled={disabled}
          aria-invalid={error !== undefined}
          onChange={(evt) => onFeedId(evt.target.value)}
          style={inputStyle(error !== undefined)}
        />
        {error === undefined ? (
          <div style={hintStyle}>{COPY.read.feedId.hints[seller]}</div>
        ) : (
          <div role="alert" style={errorStyle}>
            {error}
          </div>
        )}
      </div>
    )}
  </>
);
