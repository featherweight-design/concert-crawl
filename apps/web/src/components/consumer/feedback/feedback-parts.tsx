import { CircleAlert } from 'lucide-react';

// The pieces the feedback sheet's kinds share: the dim a sending form takes,
// the field and label styles, and the inline error.

// fb-sending-m: while a send is in flight the kinds, the field, the attach
// row and What we send lock and dim to 55%.
export const DIMMED = 0.55;

export const fieldLabelStyle: React.CSSProperties = {
  display: 'block',
  fontFamily: 'var(--font-ui)',
  fontSize: 12.5,
  fontWeight: 600,
  color: 'var(--fg-muted)',
  marginBottom: 6,
};

// `02/fan-suggest-a-venue-m`: 44px fields on --bg, a 12px radius, 14px text
// (16 on the phone, as the box, so iOS does not zoom).
export const fieldStyle = (
  isMobile: boolean,
  disabled: boolean,
  invalid = false,
): React.CSSProperties => ({
  display: 'block',
  width: '100%',
  boxSizing: 'border-box',
  background: 'var(--bg)',
  color: 'var(--fg)',
  border: `1px solid ${invalid ? 'var(--danger)' : 'var(--border-strong)'}`,
  borderRadius: 12,
  fontFamily: 'var(--font-ui)',
  fontSize: isMobile ? 16 : 14,
  outline: 'none',
  opacity: disabled ? DIMMED : 1,
  transition: 'border-color var(--motion-fast) var(--motion-ease)',
});

export function FieldError({
  id,
  children,
}: {
  id: string;
  children: React.ReactNode;
}) {
  return (
    <div
      id={id}
      style={{
        display: 'flex',
        gap: 6,
        alignItems: 'flex-start',
        marginTop: 6,
        fontFamily: 'var(--font-ui)',
        fontSize: 12.5,
        lineHeight: 1.4,
        color: 'var(--danger)',
      }}
    >
      <span aria-hidden="true" style={{ flex: 'none', marginTop: 1 }}>
        <CircleAlert size={14} strokeWidth={2} />
      </span>
      {children}
    </div>
  );
}
