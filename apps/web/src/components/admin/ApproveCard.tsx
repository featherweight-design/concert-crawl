import type { CSSProperties } from 'react';

const switchStyle = (on: boolean): CSSProperties => ({
  position: 'relative',
  flex: 'none',
  width: 40,
  height: 24,
  borderRadius: 999,
  border: 'none',
  padding: 0,
  cursor: 'pointer',
  background: on
    ? 'linear-gradient(90deg, var(--signal), var(--accent))'
    : 'var(--border-strong)',
});

/** The "approve it myself" switch at the top of Prices and Events. */
export const ApproveCard = ({
  label,
  helper,
  badge,
  on,
  onToggle,
}: {
  label: string;
  helper: string;
  /** The count at the card's end, if it has one. */
  badge?: string;
  on: boolean;
  onToggle: () => void;
}) => (
  <div
    style={{
      display: 'flex',
      alignItems: 'center',
      gap: 14,
      padding: '14px 18px',
      borderRadius: 14,
      border: '1px solid transparent',
      background:
        'linear-gradient(var(--surface-1), var(--surface-1)) padding-box, linear-gradient(135deg, var(--signal), var(--accent) 50%, var(--border)) border-box',
    }}
  >
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onToggle}
      style={switchStyle(on)}
    >
      <span
        style={{
          position: 'absolute',
          top: 3,
          left: on ? 19 : 3,
          width: 18,
          height: 18,
          borderRadius: 999,
          background: 'var(--fg)',
        }}
      />
    </button>
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 14.5, fontWeight: 700 }}>{label}</div>
      <div style={{ fontSize: 12.5, color: 'var(--fg-muted)', marginTop: 3 }}>
        {helper}
      </div>
    </div>
    {badge !== undefined && (
      <span
        style={{
          flex: 'none',
          display: 'inline-flex',
          alignItems: 'center',
          height: 22,
          padding: '0 10px',
          borderRadius: 999,
          fontSize: 11.5,
          fontWeight: 600,
          color: 'var(--fg-muted)',
          background: 'color-mix(in srgb, var(--fg-subtle) 14%, transparent)',
          border:
            '1px solid color-mix(in srgb, var(--fg-subtle) 32%, transparent)',
        }}
      >
        {badge}
      </span>
    )}
  </div>
);
