/**
 * The word check on the names other people read: handles and crew names.
 *
 * `moderate-note.ts` checks notes with the `bad-words` default list, which is
 * too wide for a name: it refuses Wang, Cox, Willy and Hui, and "God", "sex"
 * and "damn", which are half the bands in town. These lists hold slurs and
 * hard swearing only.
 */

/** Refused anywhere inside a word: no ordinary name contains them. */
const ANYWHERE = [
  'asshole',
  'cocksuck',
  'faggot',
  'fuck',
  'motherfuk',
  'nigga',
  'nigger',
  'rapist',
  'shithead',
  'wetback',
  'whore',
] as const;

/** Ordinary words that hold one of the above. */
const EXCEPTIONS = /therapist|snigger/g;

/** Refused only as a whole word: Scunthorpe, Dickson and Ashkenazi are fine. */
const WHOLE_WORDS: ReadonlySet<string> = new Set([
  'bitch',
  'bitches',
  'chink',
  'chinks',
  'cock',
  'cocks',
  'coon',
  'coons',
  'cum',
  'cunt',
  'cunts',
  'dildo',
  'fag',
  'fags',
  'fuk',
  'gook',
  'gooks',
  'hitler',
  'kike',
  'kikes',
  'nazi',
  'nazis',
  'penis',
  'porn',
  'pussy',
  'rape',
  'shit',
  'shits',
  'shitty',
  'slut',
  'sluts',
  'spic',
  'spics',
  'tranny',
  'trannies',
  'twat',
  'vagina',
]);

const LOOKALIKES: ReadonlyMap<string, string> = new Map([
  ['0', 'o'],
  ['1', 'i'],
  ['3', 'e'],
  ['4', 'a'],
  ['5', 's'],
  ['7', 't'],
  ['@', 'a'],
  ['$', 's'],
  ['!', 'i'],
]);

const wordsOf = (text: string): string[] => {
  const words = text.split(/[^a-z]+/).filter((word) => word !== '');
  // Letters spaced out one by one ("f_u_c_k") read as one word.
  return words.length > 1 && words.every((word) => word.length === 1)
    ? [words.join('')]
    : words;
};

const isRefused = (word: string): boolean => {
  if (WHOLE_WORDS.has(word)) return true;
  const rest = word.replace(EXCEPTIONS, '');
  return ANYWHERE.some((term) => rest.includes(term));
};

/** True when a handle or crew name can be shown to other people. */
export const isNameAllowed = (name: string): boolean => {
  const plain = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  // Read twice: as typed, where a digit ends a word ("shit69"), and with the
  // digits and signs that stand in for letters swapped back ("sh1t").
  const swapped = plain.replace(
    /[013457@$!]/g,
    (sign) => LOOKALIKES.get(sign) ?? '',
  );
  return ![...wordsOf(plain), ...wordsOf(swapped)].some(isRefused);
};
