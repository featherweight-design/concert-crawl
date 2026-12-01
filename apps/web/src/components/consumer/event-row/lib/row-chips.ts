import { EVENT_ROW_COPY as copy } from '../definitions/copy';
import { SURFACES, type RowSurface } from '../definitions/surfaces';
import type { ChipTone } from '../RowMetaChip';
import type { EventRowShow } from './row-model';
import { orderGenres } from './order-genres';

export interface ChipSpec {
  key: string;
  label: string;
  tone: ChipTone;
  srLabel?: string;
  /** The raw genre whose color the chip's dot carries (B+ rule 2). */
  genreDot?: string;
  /** The repeat glyph a series chip carries where a genre chip has its dot. */
  seriesMark?: true;
  /**
   * The second half of a paired chip, rendered after a separator. `MetaRow` may
   * drop it under width pressure, which is the one place the system degrades
   * within a unit instead of dropping the unit whole.
   */
  secondaryLabel?: string;
}

const PROVENANCE_TONE: Record<
  keyof typeof copy.provenance,
  { tone: ChipTone }
> = {
  // B+ colors only the community source; box office and resale are neutral
  // (`04-genre-and-vibe/bp-chips-all`).
  boxoffice: { tone: 'neutral' },
  standard: { tone: 'signal' },
  resale: { tone: 'neutral' },
};

/**
 * The chips this row has a claim to, in the surface's priority order. This is
 * the whole candidate set — the measure pass decides how many survive, and the
 * budget caps it before that.
 *
 * A feature cannot buy space on the row by arriving with its own pill: to get
 * a chip it has to win a slot in a surface's `chipPriority`.
 */
export function rowChips(
  show: EventRowShow,
  surface: RowSurface,
  bucketMembers: readonly string[] | null = null,
): ChipSpec[] {
  const chips: ChipSpec[] = [];

  for (const kind of SURFACES[surface].chipPriority) {
    // First in the crew surfaces' order, which is the whole displacement rule:
    // a row with crew presence spends the first chip slot here and `genre`,
    // last in the priority, falls off the two-chip budget on its own. No
    // removal logic exists, so a row without crew presence gets `genre` back
    // for free.
    if (
      kind === 'crew' &&
      show.crewGoing !== null &&
      show.crewGoing.count > 0
    ) {
      chips.push({
        key: 'crew',
        label: copy.meta.crewGoing(show.crewGoing.count),
        tone: 'signal',
        // The visible chip is a count; the accessible one names who, because a
        // screen reader has no cluster of faces beside it to read.
        srLabel: copy.a11y.crewGoing(
          show.crewGoing.names,
          show.crewGoing.count,
        ),
      });
    }

    if (kind === 'series' && show.series !== null) {
      // Informational, never interactive. The shared weekday when every
      // upcoming night falls on one, else the plain word.
      const weekdayLabel =
        show.series.weekday === null
          ? null
          : copy.meta.seriesWeekday(show.series.weekday);
      chips.push({
        key: 'series',
        label: weekdayLabel ?? copy.meta.series,
        tone: 'neutral',
        srLabel: copy.a11y.series(weekdayLabel),
        seriesMark: true,
      });
    }

    if (kind === 'genre') {
      // One chip carrying up to two genres, never two chips: a second neutral
      // chip would spend the whole Rule 2 budget on one fact, and two adjacent
      // neutral pills is the tag soup Rule 2 exists to stop.
      const [lead, second] = orderGenres(show.genres, bucketMembers);
      if (lead)
        chips.push({
          key: `genre-${lead}`,
          label: lead,
          tone: 'neutral',
          genreDot: lead,
          ...(second ? { secondaryLabel: second } : {}),
        });
    }

    if (kind === 'provenance' && show.price?.source) {
      const label = copy.provenance[show.price.source];
      chips.push({
        key: 'provenance',
        label,
        tone: PROVENANCE_TONE[show.price.source].tone,
        srLabel: copy.a11y.priceProvenance(label),
      });
    }
  }

  return chips;
}

/**
 * Rule 2's budget. Two chips, dropping to one when a support-billing line is
 * already using the row's spare vertical space.
 */
export function chipBudget(hasSupportLine: boolean): number {
  return hasSupportLine ? 1 : 2;
}
