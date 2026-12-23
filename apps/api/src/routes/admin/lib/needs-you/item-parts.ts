// The two builders every Needs you adapter uses for a card's answers and its
// evidence lines.

import type {
  NeedsYouAnswerOption,
  NeedsYouEvidenceLine,
} from '@concert-crawl/types';

export const answer = (
  slug: string,
  label: string,
  flags: Partial<Omit<NeedsYouAnswerOption, 'slug' | 'label'>> = {},
): NeedsYouAnswerOption => ({
  slug,
  label,
  notifiesFans: false,
  undoable: false,
  suggested: false,
  ...flags,
});

export const line = (
  label: string,
  value: string | number | null | undefined,
): NeedsYouEvidenceLine[] =>
  value === null || value === undefined || value === ''
    ? []
    : [{ label, value: String(value) }];
