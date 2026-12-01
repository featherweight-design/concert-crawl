import { Fragment } from 'react';
import type { EventSeries, RelatedEvent } from '@concert-crawl/types';
import { EventRow, fromEventWithVenue } from '@/components/consumer/event-row';
import { SectionHeader } from '@/components/consumer/section-header';
import { WatchShowButton } from '@/components/consumer/watch-show-button';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';

const copy = CONSUMER_COPY.eventDetail;

interface MoreNightsBlockProps {
  series: EventSeries | null;
  nights: RelatedEvent[];
  /** The public mirror draws no watch button, as its More at block does not. */
  signedIn: boolean;
}

/**
 * The other upcoming nights of this show's recurring series at its venue.
 * SSR props only: no loading or error state, and it draws nothing at zero.
 */
// The endpoint answers at most this many nights, so a full list says nothing
// about how many more there are: the count is stated only below it.
const NIGHTS_CAP = 3;

export const MoreNightsBlock = ({
  series,
  nights,
  signedIn,
}: MoreNightsBlockProps) => {
  if (series === null || nights.length === 0) return null;
  return (
    <div className="mt-6" data-testid="more-nights">
      <SectionHeader
        large
        title={copy.moreNightsHeading(series.name)}
        {...(nights.length >= NIGHTS_CAP
          ? {}
          : {
              count: `${nights.length} ${nights.length === 1 ? copy.nightSingular : copy.nightPlural}`,
            })}
      />
      {nights.map((rel, idx) => (
        <Fragment key={rel.id}>
          {idx > 0 && (
            <div className="h-px bg-border" style={{ marginLeft: 60 }} />
          )}
          <EventRow
            show={fromEventWithVenue(rel, { isWatching: rel.isWatching })}
            surface="related"
            {...(signedIn
              ? {
                  action: (
                    <WatchShowButton
                      eventId={rel.id}
                      initialWatching={rel.isWatching}
                      artist={rel.artist}
                    />
                  ),
                }
              : {})}
          />
        </Fragment>
      ))}
      <p className="mt-2 text-[13px] text-fg-muted">{copy.seriesExplainer}</p>
    </div>
  );
};
