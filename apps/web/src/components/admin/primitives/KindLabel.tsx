import { ADMIN_COPY } from '@/components/admin/definitions/copy';

export type Kind =
  | 'show'
  | 'venue'
  | 'artist'
  | 'event'
  | 'prices'
  | 'bug'
  | 'email'
  | 'flag'
  | 'priceCheck'
  | 'inviteCode'
  | 'guide'
  | 'idea'
  | 'errorReport'
  | 'venueSuggestion'
  // `04/admin-missing-show-d`: the warning tone.
  | 'missingShow'
  // `05/add-a-venue-start`: the info tone.
  | 'suggested'
  // `06/merge-duplicates`: the panel's kind label, cyan.
  | 'merge'
  // `07/reply-in-flow`: the info tone.
  | 'reply';

/** Accent per kind, from the Needs you boards. */
const TONE: Record<Kind, string> = {
  show: 'var(--accent)',
  venue: 'var(--warning)',
  artist: 'var(--signal)',
  event: 'var(--warning)',
  prices: 'var(--success)',
  bug: 'var(--danger)',
  email: 'var(--danger)',
  // Info tone, like VENUE and SHOW (#178 item 29).
  flag: 'var(--signal)',
  priceCheck: 'var(--danger)',
  // `07/a-code-in-flow`: the info tone.
  inviteCode: 'var(--signal)',
  // `04/guide-edit-a-section`: the info tone.
  guide: 'var(--signal)',
  // `07/feedback`: IDEA cyan, ERROR REPORT red like BUG, SUGGEST A VENUE pink.
  idea: 'var(--signal)',
  errorReport: 'var(--danger)',
  venueSuggestion: 'var(--accent)',
  missingShow: 'var(--warning)',
  suggested: 'var(--signal)',
  merge: 'var(--signal)',
  reply: 'var(--signal)',
};

/**
 * The small-caps kind label (rule 8), vertically centred on its row. `urgent`
 * turns it red, as a blocked or auto-paused venue is drawn.
 */
export const KindLabel = ({
  kind,
  urgent = false,
}: {
  kind: Kind;
  urgent?: boolean;
}) => {
  const tone = urgent ? 'var(--danger)' : TONE[kind];
  return (
    <span
      data-testid="kind-label"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        alignSelf: 'center',
        height: 18,
        padding: '0 7px',
        borderRadius: 5,
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 9.5,
        fontWeight: 600,
        letterSpacing: '0.12em',
        lineHeight: 1,
        whiteSpace: 'nowrap',
        color: tone,
        border: `1px solid color-mix(in srgb, ${tone} 35%, transparent)`,
      }}
    >
      {ADMIN_COPY.kind[kind]}
    </span>
  );
};
