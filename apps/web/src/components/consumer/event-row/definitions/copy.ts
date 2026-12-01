import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { SEPARATORS } from '@/components/consumer/event-title-block/lib/supportingLine';

/**
 * Every customer-facing string the row renders. Provenance labels match the
 * ones admin already uses, so a price is described the same way wherever it
 * is read.
 */
// Monday first: the API sends the ISO weekday (1 to 7).
const SERIES_WEEKDAYS = [
  'Mondays',
  'Tuesdays',
  'Wednesdays',
  'Thursdays',
  'Fridays',
  'Saturdays',
  'Sundays',
] as const;

export const EVENT_ROW_COPY = {
  // Rendered glyphs, kept here rather than inline in JSX. Each is decorative:
  // every one of them sits behind aria-hidden with an sr-only sentence beside
  // it, so a screen reader hears the meaning rather than the symbol.
  glyphs: {
    separator: SEPARATORS.middot,
    pair: SEPARATORS.slash,
  },
  price: {
    fromPrefix: 'from',
    tba: 'tba',
    soldOut: 'Sold out',
    // A sold-out row's price slot (B+ rows board): the chip moved to the
    // title line, so the slot holds a lone placeholder dash.
    soldOutPlaceholder: '—',
    // A move of a dollar or two is noise, not news. Saying so beats rendering
    // an arrow that implies the price moved somewhere worth reading.
    flat: 'flat',
    // The same word event detail uses for this state. A row calling it
    // "unconfirmed" while the page it links to calls it "Pending" would read
    // as two different things.
    pending: 'pending',
  },
  // Borrowed from the shared consumer copy rather than restated, so the row and
  // the `StatusPill` on event detail can never end up calling the same state
  // two different things.
  status: {
    cancelled: CONSUMER_COPY.cancelledLabel,
    postponed: CONSUMER_COPY.postponedLabel,
    removed: CONSUMER_COPY.noLongerListedLabel,
  },
  // Line 3 of a postponed row names the missing date (`more-st-rows_board`).
  dateTba: 'Date TBA',
  // Line 4 of a No longer listed row, in place of the chips.
  removedLine: CONSUMER_COPY.noLongerListedLine,
  // The source line that replaces it when the sweep's date is known, the same
  // words the event page's card prints (addendum-3 `nll-row-browse-d`).
  removedSince: CONSUMER_COPY.noLongerListedSince,
  provenance: {
    boxoffice: 'Box office',
    standard: 'Community',
    resale: 'Resale',
  },
  meta: {
    // A recurring night's chip: the weekday it shares, else the plain word. The
    // weekday is plural because the chip says what repeats, not which night this is.
    series: 'Series',
    // The event page's chip names the series first, then the weekday.
    seriesStage: (weekdayLabel: string) =>
      `Series ${SEPARATORS.middot} ${weekdayLabel}`,
    seriesWeekday: (weekday: number) =>
      SERIES_WEEKDAYS[weekday - 1] ?? 'Series',
    // The visible chip is a count only. Naming people on a list row is event
    // detail's job, so the names ride along in the sr-only label instead.
    crewGoing: (count: number) => `${count} going`,
  },
  a11y: {
    watchingTick: (artist: string) => `You are watching ${artist}`,
    // Appended to the row's link name, so it reads "…, you follow J.I.D".
    // The disc is decorative; this is the only place the follow is spoken.
    youFollow: (names: readonly string[]) =>
      `, you follow ${names.join(' and ')}`,
    // Replaces the "N going" chip, so it has to restate the count as well as
    // name who. Members without a handle are counted and never named, so the
    // remainder is reported as "and N more" rather than silently dropped.
    crewGoing: (names: string[], count: number) => {
      if (names.length === 0) return `${count} from your crews going`;
      const others = Math.max(count - names.length, 0);
      // The remainder is a list item like any other, so it takes the "and"
      // slot and the names before it are plain commas.
      const items = others > 0 ? [...names, `${others} more`] : names;
      const named =
        items.length === 1
          ? items[0]
          : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
      return `From your crews: ${named} going`;
    },
    // Both replace the chip's visible label rather than adding to it, so each
    // one has to carry the status word itself.
    cancelled: 'This show has been cancelled',
    postponed: 'Postponed, new date not announced yet',
    // The visible line beside it already says why, so this only names the
    // state; it must not say cancelled.
    removed: 'No longer listed by the venue',
    // Appended to the genre chip rather than replacing it, for the one case
    // where a unit degrades instead of dropping: the second genre stops being
    // drawn under width pressure, and this is where it survives.
    droppedGenre: (genre: string) => ` and ${genre}`,
    // Replaces the series chip's visible label. The repeat glyph is decorative,
    // so the sentence carries the meaning, weekday included when there is one.
    series: (weekdayLabel: string | null) =>
      weekdayLabel === null ? 'Series' : `Series, ${weekdayLabel}`,
    priceProvenance: (label: string) => `Price source: ${label}`,
    // Replaces the sold-out price slot's placeholder dash.
    soldOutPrice: 'No price, sold out',
    cancelledPrice: 'No price, cancelled',
    removedPrice: 'No price, no longer listed',
    // Replaces the visible "pending" marker, so it has to say what pending
    // means rather than repeat the word.
    pendingPrice: 'Submitted price, not confirmed yet',
    savedDelta: (amount: string) => `Down ${amount} since you started watching`,
    savedDeltaUp: (amount: string) => `Up ${amount} since you started watching`,
    savedDeltaFlat: 'Unchanged since you started watching',
  },
} as const;
