/** Which drawn art an About card carries (B+ `07-more-screens`). */
export type FeatureCardArt =
  'venues' | 'watching' | 'crews' | 'passport' | 'prices';

/** A card on the About page (B+ B21): one big capability, told once. */
export interface FeatureCard {
  /**
   * Its place on the page, lowest first. Explicit because the page is a
   * story of what you can do, not a timeline: the board puts Crews before
   * Passport and Prices last.
   */
  rank: number;
  eyebrow: string;
  title: string;
  body: string;
  /** Absent when there is nowhere better to send the reader than the card. */
  cta?: { label: string; href: string };
  art: FeatureCardArt;
}

/** The About page's cards, in page order. */
export const FEATURE_CARDS: FeatureCard[] = [
  {
    eyebrow: 'The beginning',
    title: 'Every Denver show, in one place.',
    // The board's "21 venue calendars … 21 tabs" is a live count, which a
    // static card can't keep true, so the line names no number.
    body: "We read the venue calendars every night so you don't have to open a tab for each.",
    cta: { label: 'Browse shows', href: '/' },
    art: 'venues',
    rank: 1,
  },
  {
    eyebrow: 'Watching',
    title: 'Keep an eye on a show.',
    body: "Tap the eye on any show. If the price drops, the night moves or it's called off, you hear from us.",
    cta: { label: 'Try it on Browse', href: '/' },
    art: 'watching',
    rank: 2,
  },
  {
    eyebrow: 'Crews',
    title: 'Plan nights with your people.',
    body: "A small invite-only group. One yes puts a show on everyone's list.",
    cta: { label: 'Start a crew', href: '/crews' },
    art: 'crews',
    rank: 3,
  },
  {
    eyebrow: 'Passport',
    title: 'A stamp for every night out.',
    body: "Mark yourself going and the night lands in your Passport once it's passed.",
    cta: { label: 'Open your Passport', href: '/passport' },
    art: 'passport',
    rank: 4,
  },
  {
    eyebrow: 'Prices',
    title: 'Prices from fans, checked by fans.',
    body: 'Saw a price at the box office? Drop it in. Two fans confirm it and it goes live.',
    art: 'prices',
    rank: 5,
    // The prices step of the How Concert Crawl works tour (Hugh, 2026-11-14).
    cta: { label: 'How prices work', href: '/onboarding?entry=menu' },
  },
];
