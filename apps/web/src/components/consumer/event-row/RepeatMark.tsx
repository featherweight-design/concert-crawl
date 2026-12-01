/**
 * The series chip's glyph, where a genre chip has its dot: two arrows chasing
 * each other, the usual "repeats" mark. Decoration only (aria-hidden): the
 * chip's label, or its sr-only sentence, carries the meaning. Drawn in
 * `currentColor`, so it follows the chip's tone under every theme.
 */
export const RepeatMark = ({ size = 9 }: { size?: number }) => (
  <svg
    aria-hidden
    data-testid="repeat-mark"
    width={size}
    height={size}
    viewBox="0 0 12 12"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="shrink-0"
  >
    <path d="M2 6a4 4 0 0 1 7-2.6M10 6a4 4 0 0 1-7 2.6" />
    <path d="M9.5 1v2.6H7M2.5 11V8.4H5" />
  </svg>
);
