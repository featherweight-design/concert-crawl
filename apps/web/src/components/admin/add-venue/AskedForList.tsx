'use client';

/**
 * "Venues people asked for" on Start (`05/add-a-venue-start`,
 * `gap-3/start-mobile`): one row per venue fans suggested, most asked first.
 * Only what we store is drawn: a suggestion is a name and maybe a website, so
 * the board's neighborhood, kind and IN FEEDBACK rows have no source yet.
 */

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Check, Flag, MapPin } from 'lucide-react';
import type { AdminAskedForVenue } from '@concert-crawl/types';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { shortDay } from '@/components/admin/feedback/feedback-list-rules';
import { AdminButton, KindLabel } from '@/components/admin/primitives';
import { slugify } from '@/components/admin/venues/details/details-rules';
import { createDraftVenue } from '@/lib/actions/venues';
import { AskVenueSheet } from './AskVenueSheet';
import { useRobotsVerdict } from './BasicsStep';
import {
  basicsColumnsOf,
  basicsFormData,
  changedBasics,
  EMPTY_BASICS,
  hostAndPath,
  normalizeWebsite,
} from './add-venue-rules';

const COPY = ADMIN_COPY.addVenue.start;

const card: CSSProperties = {
  borderRadius: 14,
  border: '1px solid var(--border)',
  background: 'var(--surface-1)',
};

const setUpStyle: CSSProperties = {
  background: 'color-mix(in srgb, var(--signal) 12%, transparent)',
  color: 'var(--signal)',
  border: '1px solid color-mix(in srgb, var(--signal) 30%, transparent)',
};

const RobotsLine = ({
  verdict,
  website,
}: {
  verdict: ReturnType<typeof useRobotsVerdict>;
  website: string;
}) => {
  if (verdict === 'idle') return null;
  const blocked = verdict === 'disallowed';
  return (
    <span
      data-testid="asked-for-robots"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        minWidth: 0,
        fontSize: 12.5,
        overflowWrap: 'anywhere',
        color: blocked ? 'var(--warning)' : 'var(--fg-muted)',
      }}
    >
      {verdict === 'allowed' && (
        <Check
          size={13}
          strokeWidth={2}
          color="var(--success)"
          aria-hidden
          style={{ flex: 'none' }}
        />
      )}
      {blocked && (
        <Flag
          size={13}
          strokeWidth={1.9}
          aria-hidden
          style={{ flex: 'none' }}
        />
      )}
      {blocked
        ? COPY.robots.disallowed(hostAndPath(website).path)
        : COPY.robots[verdict]}
    </span>
  );
};

/**
 * The draft an ask is recorded on. Its link comes from the name, with a second
 * try when another venue has it (a removed one keeps its link); the admin can
 * change it in Basics. Null when it could not be made.
 */
const makeDraft = async (
  name: string,
  website: string,
): Promise<string | null> => {
  const base = slugify(name) || 'venue';
  for (const slug of [base, `${base}-2`]) {
    const columns = basicsColumnsOf({ ...EMPTY_BASICS, name, slug, website });
    const outcome = await createDraftVenue(
      basicsFormData(columns, changedBasics(columns, null)),
    );
    if (outcome.id !== undefined) return outcome.id;
    if (outcome.conflict !== true) return null;
  }
  return null;
};

/** Focus follows an answer to the row that replaced the one just pressed. */
const useAnsweredFocus = (answered: boolean) => {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (answered) ref.current?.focus();
    // Only as the row appears: later answers are other rows' business.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount only
  }, []);
  return ref;
};

interface RowProps {
  /** The answer just saved brought this row back. */
  answered: boolean;
  phone: boolean;
  venue: AdminAskedForVenue;
  busy: boolean;
  onSetUp: () => void;
  onNotForUs: () => void;
  /** The venue was asked, so it is a draft now and leaves the list. */
  onAsked: () => void;
}

const AskedForRow = ({
  answered,
  phone,
  venue,
  busy,
  onSetUp,
  onNotForUs,
  onAsked,
}: RowProps) => {
  const ref = useAnsweredFocus(answered);
  const website = normalizeWebsite(venue.websiteUrl ?? '');
  const verdict = useRobotsVerdict(website ?? '');
  const [asking, setAsking] = useState(false);
  // Asking is recorded on a venue, so it makes the draft, once per opening
  // however often the note is opened or copied. A failed one can be retried.
  const draft = useRef<Promise<string | null> | null>(null);
  const draftId = (): Promise<string | null> => {
    draft.current ??= makeDraft(venue.name, website ?? '')
      .catch((err: unknown) => {
        console.warn('Add a venue: draft not created', err);
        return null;
      })
      .then((id) => {
        if (id === null) draft.current = null;
        return id;
      });
    return draft.current;
  };

  const height = phone ? 40 : 32;
  const box: CSSProperties = { height, fontSize: phone ? 13.5 : 12.5 };
  const actions = (
    <div style={{ display: 'flex', gap: phone ? 8 : 6, flex: 'none' }}>
      {verdict === 'disallowed' ? (
        <AdminButton
          disabled={busy}
          onClick={() => setAsking(true)}
          style={{ ...box, ...(phone && { flex: 1 }) }}
        >
          {COPY.ask}
        </AdminButton>
      ) : (
        <AdminButton
          // Until robots.txt is read, this may turn out to be Ask the venue.
          disabled={busy || verdict === 'checking'}
          onClick={onSetUp}
          style={{ ...box, ...setUpStyle, ...(phone && { flex: 1 }) }}
        >
          {COPY.setUp}
        </AdminButton>
      )}
      <AdminButton
        variant="ghost"
        disabled={busy}
        onClick={onNotForUs}
        style={box}
      >
        {COPY.notForUs}
      </AdminButton>
    </div>
  );
  const robots = <RobotsLine verdict={verdict} website={website ?? ''} />;
  const pin = (
    <span
      aria-hidden
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 40,
        height: 40,
        flex: 'none',
        boxSizing: 'border-box',
        borderRadius: phone ? 10 : 11,
        border: '1px dashed var(--border-strong)',
      }}
    >
      <MapPin
        size={phone ? 16 : 18}
        strokeWidth={1.6}
        color="var(--fg-muted)"
      />
    </span>
  );
  const words = (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <span
          style={{ fontSize: 15, fontWeight: 700, overflowWrap: 'anywhere' }}
        >
          {venue.name}
        </span>
        <KindLabel kind="suggested" />
      </div>
      <div
        style={{
          marginTop: phone ? 4 : 3,
          fontSize: 12.5,
          lineHeight: 1.4,
          color: 'var(--fg-muted)',
        }}
      >
        {COPY.suggestedBy(venue.fans, shortDay(venue.latestAt))}
      </div>
    </div>
  );

  return (
    <li
      ref={ref}
      tabIndex={-1}
      data-testid="asked-for-row"
      style={
        phone
          ? {
              ...card,
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }
          : {
              display: 'flex',
              alignItems: 'center',
              gap: 16,
              padding: '14px 18px',
              borderTop: '1px solid var(--border)',
            }
      }
    >
      {phone ? (
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          {pin}
          {words}
        </div>
      ) : (
        <>
          {pin}
          {words}
        </>
      )}
      {robots}
      {actions}
      {asking && (
        <AskVenueSheet
          phone={phone}
          venueId={draftId}
          venueName={venue.name}
          onClose={() => {
            setAsking(false);
            // Once the draft exists, so the list no longer names the venue.
            void draft.current?.then((id) => {
              if (id !== null) onAsked();
            });
          }}
        />
      )}
    </li>
  );
};

/**
 * `gap-3/start-not-for-us`: the answered row, in place. Undo is drawn for the
 * phone only; desktop's is the toast StartScreen shows (Hugh, 2026-11-29).
 */
const AsideRow = ({
  answered,
  phone,
  name,
  busy,
  onUndo,
}: {
  answered: boolean;
  phone: boolean;
  name: string;
  busy: boolean;
  onUndo: () => void;
}) => {
  const ref = useAnsweredFocus(answered);
  return (
    <li
      ref={ref}
      tabIndex={-1}
      data-testid="asked-for-aside"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        fontSize: 13,
        color: 'var(--fg-muted)',
        ...(phone
          ? {
              padding: '12px 14px',
              borderRadius: 14,
              border: '1px dashed var(--border-strong)',
            }
          : { padding: '14px 18px', borderTop: '1px solid var(--border)' }),
      }}
    >
      <Check
        size={14}
        strokeWidth={2.2}
        color="var(--success)"
        aria-hidden
        style={{ flex: 'none' }}
      />
      <span
        style={{
          flex: 1,
          minWidth: 0,
          lineHeight: 1.4,
          overflowWrap: 'anywhere',
        }}
      >
        <b style={{ color: 'var(--fg)' }}>{name}</b>
        {COPY.setAside}
      </span>
      {phone && (
        <AdminButton
          disabled={busy}
          onClick={onUndo}
          style={{ height: 30, fontSize: 12.5 }}
        >
          {COPY.undo}
        </AdminButton>
      )}
    </li>
  );
};

interface AskedForListProps {
  phone: boolean;
  venues: AdminAskedForVenue[];
  /** Names answered Not for us since the list loaded, kept in place. */
  aside: ReadonlySet<string>;
  /** Names whose answer is being saved. */
  busy: ReadonlySet<string>;
  /** The name answered last, whose new row takes focus. */
  answered: string | null;
  onSetUp: (venue: AdminAskedForVenue) => void;
  onNotForUs: (name: string) => void;
  onUndo: (name: string) => void;
  onAsked: () => void;
}

export const AskedForList = ({
  phone,
  venues,
  aside,
  busy,
  answered,
  onSetUp,
  onNotForUs,
  onUndo,
  onAsked,
}: AskedForListProps) => (
  <ul
    aria-label={COPY.askedForLabel}
    style={{
      listStyle: 'none',
      margin: 0,
      padding: 0,
      ...(phone && { display: 'flex', flexDirection: 'column', gap: 10 }),
    }}
  >
    {venues.map((venue) =>
      aside.has(venue.name) ? (
        <AsideRow
          key={venue.feedbackId}
          phone={phone}
          name={venue.name}
          answered={answered === venue.name}
          busy={busy.has(venue.name)}
          onUndo={() => onUndo(venue.name)}
        />
      ) : (
        <AskedForRow
          key={venue.feedbackId}
          phone={phone}
          venue={venue}
          answered={answered === venue.name}
          busy={busy.has(venue.name)}
          onSetUp={() => onSetUp(venue)}
          onNotForUs={() => onNotForUs(venue.name)}
          onAsked={onAsked}
        />
      ),
    )}
  </ul>
);
