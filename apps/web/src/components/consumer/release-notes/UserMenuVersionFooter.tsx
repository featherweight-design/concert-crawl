interface UserMenuVersionFooterProps {
  build: string;
  /**
   * Extra room at the right edge, px. The Settings page sets it so its last
   * row clears the fixed "Tell us" tab that sits on that edge.
   */
  endInset?: number;
}

/**
 * The build, as a status line (B+ addendum 16, 03-footer). It is not a way
 * into About any more: the account menu's About row is the one way in, so
 * nothing here is focusable or pressable, and it renders the same with the
 * release-notes flag on or off (flag-off-m).
 */
export function UserMenuVersionFooter({
  build,
  endInset = 0,
}: UserMenuVersionFooterProps) {
  return (
    <div
      data-testid="version-footer"
      style={{
        width: '100%',
        padding: `10px ${14 + endInset}px 10px 14px`,
        borderTop: '1px solid var(--border)',
        background: 'var(--surface-1)',
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        boxSizing: 'border-box',
      }}
    >
      <span
        aria-hidden
        style={{
          width: 5,
          height: 5,
          borderRadius: 5,
          flexShrink: 0,
          // The version's dot is grey and still (bp-m-account_m).
          background: 'var(--fg-subtle)',
        }}
      />
      <span
        style={{
          fontFamily: 'var(--font-mono)',
          fontSize: 10,
          fontWeight: 700,
          color: 'var(--fg-muted)',
          letterSpacing: '0.10em',
          textTransform: 'uppercase',
          whiteSpace: 'nowrap',
        }}
      >
        {build}
      </span>
    </div>
  );
}
