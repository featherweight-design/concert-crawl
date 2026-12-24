import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';

const COPY = CONSUMER_COPY.eventDetail;

// "All Ages", but not "fans of all ages", "music for all ages" or "not an all
// ages show".
const ALL_AGES = /(?<!\b(?:of|for|not|not an|no) )\ball[\s-]ages\b/i;

// "18+", "21 and up", "Ages 16 & over". Only the limits venues use, never a
// price ("$21+", "$15-18+ fees"), and a bare "21+" only where nothing it could
// be counting follows ("21+ million records").
const MINIMUM_AGE =
  /(?<![$\d.,-]|\$ |\bunder )(16|18|21)\s*(?:(?:and|&|or)\s+(?:up|over|older)\b|\+(?=[ \t]*(?:$|[^\w\s$]|\n|(?:only|show|event|with|unless|to|doors)\b)))/gi;

/**
 * The age limit a show's own listing states, or null when it states none. We
 * hold no age data, so null means "we don't know" and draws nothing: a show we
 * wrongly called All Ages turns someone away at the door.
 *
 * A listing that says both ("All ages, 21+ to drink", "21+, loved by all ages")
 * is left for its own words to explain. With two limits, the lowest is the one
 * that gets you in ("18+, 21+ balcony").
 */
export const statedAges = (
  title: string | null | undefined,
  description: string | null | undefined,
): string | null => {
  const text = `${title ?? ''}\n${description ?? ''}`;
  const limits = [...text.matchAll(MINIMUM_AGE)].map((match) =>
    Number(match[1]),
  );
  if (ALL_AGES.test(text)) return limits.length > 0 ? null : COPY.allAges;
  return limits.length > 0 ? COPY.minimumAge(Math.min(...limits)) : null;
};
