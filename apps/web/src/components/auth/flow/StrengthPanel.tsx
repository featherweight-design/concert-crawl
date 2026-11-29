// Ported from The 99 (`the-99` origin/main, 2026-11-28; Hugh ruling: match The 99): its `strength-panel.tsx`. Drawn in
// `design/design_handoff_custom_auth/addendum-1/`; where the two differ, The 99 wins.
//
// The panel under a new password, on `/sign-up/new` and the reset step of `/sign-in/forgot`. A three-segment meter with
// its word, the slot for the field's error line, three guides shown from the empty field, and the one polite line screen
// readers hear. The guides are guidance; only the estimator moves the meter (`use-password-strength.ts`), and Clerk's
// answer on the press still wins: an error line takes the slot under the meter, which empties, and the guides stay
// under it.

import type { Strength, StrengthReading } from '@/lib/auth/password';
import { AuthErrorLine } from './AuthField';
import { AUTH_FLOW_COPY } from './definitions/copy';

const COPY = AUTH_FLOW_COPY.strength;

/** The guides list's id: the password field's `aria-describedby` names it. */
export const STRENGTH_ID = 'password-strength';
/** The error line's id, named by the field's `aria-describedby` while it shows. */
export const STRENGTH_LINE_ID = 'password-strength-line';

/** The field's `aria-describedby`: the error line first while it shows, then the guides. */
export const strengthDescribedBy = (line: string | undefined): string =>
  line ? `${STRENGTH_LINE_ID} ${STRENGTH_ID}` : STRENGTH_ID;

const LIT: Record<Strength, number> = { short: 0, weak: 1, good: 2, strong: 3 };
/** The 4px segment over `--border-strong`; Weak is quiet ink, Good and Strong the accent. */
const SEGMENT = 'block h-[4px] flex-1 rounded-[2px]';
const INK: Record<Strength, string> = {
  short: 'bg-[color:var(--border-strong)]',
  weak: 'bg-[color:var(--fg-muted)]',
  good: 'bg-[color:var(--accent)]',
  strong: 'bg-[color:var(--accent)]',
};
const KEYS = ['length', 'numberOrSymbol', 'common'] as const;
const WORDS = {
  length: COPY.guides.length,
  numberOrSymbol: COPY.guides.mix,
  common: COPY.guides.common,
};

/** A 14px round mark: a ring in `--fg-subtle` until met, then `--accent` with a ✓ in `--bg`. Round, so it never reads as a box to press. */
function Mark({ met }: { met: boolean }) {
  return (
    <span
      aria-hidden
      data-mark={met ? 'met' : 'open'}
      className={`flex h-[14px] w-[14px] flex-none items-center justify-center rounded-full text-[9px] leading-none font-bold text-[color:var(--bg)] ${met ? 'bg-[color:var(--accent)]' : '[border:1.5px_solid_var(--fg-subtle)]'}`}
    >
      {/* The mark is drawn, never read; the row's sr-only word says it. */}
      {met ? COPY.tick : ''}
    </span>
  );
}

export function StrengthPanel({
  reading,
  line,
  live,
  ids = true,
}: {
  reading: StrengthReading;
  /** The field's error line (too short, too weak or breached). Any line is a verdict on the password. */
  line: string | undefined;
  /** The polite screen-reader line (`usePasswordStrength`). */
  live: string;
  /** False drops the ids the field's `aria-describedby` names, for a gallery that draws several panels on one page. */
  ids?: boolean;
}) {
  // A verdict on the password empties the meter, so it never sits at Good next to a refusal.
  const strength: Strength = line ? 'short' : reading.strength;
  const lit = LIT[strength];
  const word = strength === 'short' ? '' : COPY.word[strength];
  const allMet = KEYS.every((key) => reading.guides[key]);
  return (
    <div data-strength-panel="">
      <div className="mt-[8px] flex items-center gap-[10px]">
        <div
          aria-hidden
          data-strength={strength}
          className="flex flex-1 gap-[4px]"
        >
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              data-on={i < lit || undefined}
              className={`${SEGMENT} ${i < lit ? INK[strength] : INK.short}`}
            />
          ))}
        </div>
        <span
          aria-hidden
          className={`min-w-[44px] text-right text-[12.5px] leading-none font-semibold whitespace-nowrap ${strength === 'weak' ? 'text-[color:var(--fg-muted)]' : 'text-[color:var(--accent-text)]'}`}
        >
          {word}
        </span>
      </div>
      {/* The refusal mounts as an alert, as The 99's does (row 17); the polite line below holds its tongue meanwhile. */}
      {line ? (
        <div className="mt-[8px]">
          <AuthErrorLine id={ids ? STRENGTH_LINE_ID : undefined} role="alert">
            {line}
          </AuthErrorLine>
        </div>
      ) : null}
      {/* `role="list"`: Safari drops a list's semantics once its bullets are styled away. */}
      <ul
        id={ids ? STRENGTH_ID : undefined}
        role="list"
        className="m-0 mt-[8px] flex list-none flex-col gap-[6px] p-0"
      >
        {KEYS.map((key) => (
          <li
            key={key}
            data-guide={key}
            data-met={reading.guides[key] || undefined}
            className={`flex items-center gap-[8px] text-left text-[12.5px] leading-[1.45] ${reading.guides[key] ? 'text-fg' : 'text-fg-muted'}`}
          >
            <Mark met={reading.guides[key]} />
            {WORDS[key]}
            <span className="sr-only">
              {reading.guides[key] ? COPY.guideDone : COPY.guideNotYet}
            </span>
          </li>
        ))}
      </ul>
      {/* All ticked and still weak: the one case the guides cannot explain. */}
      {!line && allMet && reading.strength === 'weak' ? (
        <p className="mt-[8px] mb-0 text-[12.5px] leading-[1.45] text-fg-muted">
          {COPY.stillWeak}
        </p>
      ) : null}
      <p className="sr-only" aria-live="polite" data-strength-live="">
        {live}
      </p>
    </div>
  );
}
