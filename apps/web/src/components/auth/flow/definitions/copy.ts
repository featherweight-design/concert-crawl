/**
 * The strings the custom sign-in and sign-up pieces share, from
 * `design/design_handoff_custom_auth/COPY.md`. Per-screen strings join the
 * route that draws them. All DRAFT until `copy-review`.
 */
import { MIN_PASSWORD } from '@/lib/auth/password';

export const AUTH_FLOW_COPY = {
  back: 'Back',
  logoLabel: 'Concert Crawl',
  foot: {
    navLabel: 'Legal',
    terms: 'Terms',
    privacy: 'Privacy',
    // The count comes from the landing's venue source, so the "21" is a
    // number the page passes in (README gap 12), never typed here. Worded as
    // the landing and the invite word it (Hugh, 2026-11-22), so one claim
    // about the crawl reads the same on every surface.
    proof: (count: number) =>
      `${count} ${count === 1 ? 'venue' : 'venues'} · checked every night`,
  },
  google: {
    label: 'Continue with Google',
    busy: 'Opening Google…',
  },
  or: 'or',
  password: {
    show: 'Show',
    hide: 'Hide',
    // The button's accessible name: the visible word, in context.
    showLabel: 'Show password',
    hideLabel: 'Hide password',
  },
  // Live password strength (custom-auth addendum 1), copied from The 99
  // (Hugh, 2026-11-28: match The 99). The panel under a new password on
  // sign-up and the reset step.
  strength: {
    /** The three guides, shown from the empty field. Ticks are guidance only: the meter and Clerk still judge. */
    guides: {
      length: `${MIN_PASSWORD} or more characters`,
      mix: 'A number or symbol',
      common: 'Not a common word, name or date',
    },
    /** The meter's word, once there are 8 characters. */
    word: { weak: 'Weak', good: 'Good', strong: 'Strong' },
    /** Under the guides only when all three are ticked and it is still weak. */
    stillWeak:
      'Still easy to guess. Try a longer one, or a few words together.',
    /** The met mark's glyph; drawn, never read. */
    tick: '✓',
    /** Screen readers: read after each guide, since the round mark is drawn and not read. */
    guideDone: ', done',
    guideNotYet: ', not yet',
    /** Screen readers: one polite line when the word or the count changes, once typing pauses. */
    announce: (word: string, met: number) => `${word}. ${met} of 3 done.`,
    /** The same line under 8 characters, where the meter has no word. */
    announceShort: (met: number) => `${met} of 3 done.`,
  },
  code: {
    label: '6-digit code',
  },
  consent: {
    // "I agree to the {terms}, the {privacy} and the {beta}." The pieces are
    // here so each route can join the links it shows.
    lead: 'I agree to the ',
    and: ' and the ',
    comma: ', the ',
    end: '.',
    terms: 'Terms',
    privacy: 'Privacy Policy',
    beta: 'Private Beta Agreement',
    error: 'Tick the box to agree before we make your account.',
  },
  legal: {
    eyebrow: 'Terms',
    done: 'Back to the form',
  },
  offline:
    'You’re offline. What you typed is still here. Try again when you’re back online.',
  applied: 'Applied',
  // Labels for the development-only parts page; never shown to a visitor.
  parts: {
    continue: 'Continue',
    youreIn: 'You’re in',
    useCode: 'Use an invite code',
    forgot: 'Forgot password?',
    legalBody: 'The live page renders here.',
    termsTitle: 'Terms of Service',
    privacyTitle: 'Privacy Policy',
  },
  steps: {
    label: (step: number, total: number) => `Step ${step} of ${total}`,
    done: 'Account made',
  },
  // Arriving with intent (COPY.md "Arriving with intent"). DRAFT until
  // copy-review. The card says what the visitor pressed and where they land.
  intent: {
    watch: (show: string) => `Sign in to watch ${show}`,
    watchSub: 'We’ll bring you back to the show and add it to Watching.',
    follow: (artist: string) => `Sign in to follow ${artist}`,
    followSub: 'We’ll bring you back and follow them for you.',
    // The eyebrow over an artist: how many Denver dates are coming.
    artistEyebrow: (dates: number) =>
      `Artist · ${dates} Denver ${dates === 1 ? 'date' : 'dates'}`,
    artistEyebrowNone: 'Artist',
    missingShow: 'Sign in to tell us about a show',
    missingShowSub: (venue: string) =>
      `We’ll bring you back with ${venue} picked.`,
    page: (page: string) => `Sign in to see ${page}`,
    pageSub: 'It’s only for your account.',
  },
} as const;
