interface MonoLabelProps {
  children: React.ReactNode;
  color?: string;
  /** Overrides the 10px default. */
  size?: number;
}

export const MonoLabel = ({ children, color, size = 10 }: MonoLabelProps) => (
  <span
    style={{
      fontFamily: "'JetBrains Mono', monospace",
      fontSize: size,
      fontWeight: 700,
      textTransform: 'uppercase',
      letterSpacing: '0.1em',
      color: color ?? 'var(--fg-subtle)',
    }}
  >
    {children}
  </span>
);
