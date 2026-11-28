// Ported from The 99 (`the-99` origin/main, 2026-11-28; Hugh ruling: match The 99). Q1, K5, READINESS and the frame names
// are The 99's handoff: Q1 is sign-up (`/sign-up/new` here) and K5 choosing a new password (the reset step of
// `/sign-in/forgot` here). "Player" is The 99's word for the person signing up.
//
// The checks that hold the third guide (*Not a common word, name or date*) open even when the estimator raises no warning
// (live password strength R1c). Pure, and reached only through `strength-estimator.ts`, which is loaded lazily.
//
// The date and recent-year checks mirror @zxcvbn-ts/core 4.3.0's own matchers (`matcher/date/matching`, `REGEXEN.recentYear`)
// rather than reading its TypeScript-private `getMatches`, so nothing here depends on an internal and nothing runs the
// matcher a second time per keystroke.

/** zxcvbn's `REGEXEN.recentYear`. */
export const hasRecentYear = (pw: string): boolean => /19\d\d|20\d\d/.test(pw);

const DATE_MIN_YEAR = 1000;
const DATE_MAX_YEAR = 2099;
/** zxcvbn's `DATE_SPLITS`: where a run of 4 to 8 digits may split into day, month and year. */
const DATE_SPLITS: Record<number, ReadonlyArray<readonly [number, number]>> = {
  4: [
    [1, 2],
    [2, 3],
  ],
  5: [
    [1, 3],
    [2, 3],
    [2, 4],
  ],
  6: [
    [1, 2],
    [2, 4],
    [4, 5],
  ],
  7: [
    [1, 3],
    [2, 3],
    [4, 5],
    [4, 6],
  ],
  8: [
    [2, 4],
    [4, 6],
  ],
};

const dayMonth = ([day, month]: readonly [number, number]): boolean =>
  (day >= 1 && day <= 31 && month >= 1 && month <= 12) ||
  (month >= 1 && month <= 31 && day >= 1 && day <= 12);

/** zxcvbn's `mapIntegersToDayMonthYear`, reduced to whether a day, month and year exist. */
function isDayMonthYear(ints: readonly [number, number, number]): boolean {
  if (ints[1] > 31 || ints[1] <= 0) return false;
  let over12 = 0;
  let over31 = 0;
  let under1 = 0;
  for (const int of ints) {
    if ((int > 99 && int < DATE_MIN_YEAR) || int > DATE_MAX_YEAR) return false;
    if (int > 31) over31++;
    if (int > 12) over12++;
    if (int <= 0) under1++;
  }
  if (over31 >= 2 || over12 === 3 || under1 >= 2) return false;
  const splits: Array<readonly [number, readonly [number, number]]> = [
    [ints[2], [ints[0], ints[1]]],
    [ints[0], [ints[1], ints[2]]],
  ];
  for (const [y, rest] of splits) {
    if (y >= DATE_MIN_YEAR && y <= DATE_MAX_YEAR) return dayMonth(rest); // a four-digit year decides it
  }
  return splits.some(([, rest]) => dayMonth(rest));
}

/** zxcvbn's date matcher: a day, month and year with no separator (`1205`, `120594`) or with one repeated (`12/05/1994`). */
export function hasDate(pw: string): boolean {
  for (let i = 0; i < pw.length; i++) {
    for (let j = i + 3; j <= i + 7 && j < pw.length; j++) {
      const token = pw.slice(i, j + 1);
      if (!/^\d{4,8}$/.test(token)) continue;
      for (const [k, end] of DATE_SPLITS[token.length] ?? []) {
        if (
          isDayMonthYear([
            +token.slice(0, k),
            +token.slice(k, end),
            +token.slice(end),
          ])
        )
          return true;
      }
    }
    for (let j = i + 5; j <= i + 9 && j < pw.length; j++) {
      const match = /^(\d{1,4})([\s/\\_.-])(\d{1,2})\2(\d{1,4})$/.exec(
        pw.slice(i, j + 1),
      );
      if (
        match &&
        isDayMonthYear([Number(match[1]), Number(match[3]), Number(match[4])])
      )
        return true;
    }
  }
  return false;
}

/** The player's own words (3 or more characters) anywhere in the password, ignoring case. */
export const hasPlayerWord = (
  pw: string,
  words: readonly string[],
): boolean => {
  const lower = pw.toLowerCase();
  return words.some(
    (word) => word.length >= 3 && lower.includes(word.toLowerCase()),
  );
};

// Built from pairs: a bare `$` key trips id-length once prettier unquotes it.
const LEET: Record<string, string> = Object.fromEntries([
  ['4', 'a'],
  ['@', 'a'],
  ['3', 'e'],
  ['0', 'o'],
  ['5', 's'],
  ['$', 's'],
  ['7', 't'],
  ['!', 'i'],
]);
const unleet = (text: string, one: string) =>
  text.replace(/[4@305$7!1]/g, (ch) => (ch === '1' ? one : (LEET[ch] ?? ch)));

/** Common-password tokens shorter than this never count: the list holds `abc`, `123` and the like. */
export const COMMON_TOKEN_MIN = 4;

/**
 * Whether one common password (from zxcvbn's `passwords` list, lowercased, with l33t undone) makes up at least half the
 * password (orchestrator ruling, 2026-11-15). The list holds nearly every English word (`copper` ranks above `strawberry`),
 * so any match at all would hold the guide open on every passphrase; half is where `Strawberry!123` is a common password
 * with a suffix and `copper fox casts ninety` is a phrase that contains one.
 */
export function isMostlyCommonPassword(
  pw: string,
  common: ReadonlySet<string>,
  longest: number,
): boolean {
  const lower = pw.toLowerCase();
  const need = Math.max(COMMON_TOKEN_MIN, Math.ceil(lower.length / 2));
  for (const variant of new Set([
    lower,
    unleet(lower, 'i'),
    unleet(lower, 'l'),
  ])) {
    for (let len = Math.min(longest, variant.length); len >= need; len--) {
      for (let i = 0; i + len <= variant.length; i++) {
        if (common.has(variant.slice(i, i + len))) return true;
      }
    }
  }
  return false;
}
