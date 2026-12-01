'use client';

import { useState, type CSSProperties } from 'react';
import { Search } from 'lucide-react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { AdminButton, StatusBadge } from '@/components/admin/primitives';
import type {
  AdminArtistRow,
  ArtistCandidate,
  ArtistsApi,
  ArtistWrite,
} from './artists-api';
import { ReportList } from './ReportList';
import {
  KIND_TONE,
  candidateCards,
  defaultSelection,
  isSuggestedSeries,
  primaryWrite,
  showLine,
  weekdayName,
  toCheckKind,
  type CandidateCard,
  type ToCheckKind,
} from './artist-rules';
import {
  ELLIPSIS,
  PENDING,
  PHONE_BUTTON,
  ROW_BUTTON,
  SECONDARY_BUTTON,
  TINT_BUTTON,
  gradientBorder,
} from './artist-styles';
import { ArtistPhoto } from './ArtistPhoto';

const COPY = ADMIN_COPY.artists;

/** The chip and the line beside it. Name-shape hints are held, so Unsure and
 * No match draw the chip alone. */
const KindLine = ({
  row,
  kind,
  suggested,
}: {
  row: AdminArtistRow;
  kind: ToCheckKind;
  suggested: boolean;
}) => {
  if (suggested) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <StatusBadge kind="signal" dot>
          {COPY.series.looksLike}
        </StatusBadge>
      </div>
    );
  }
  const reason =
    kind === 'reported'
      ? COPY.reports(row.openReportCount)
      : kind === 'check'
        ? COPY.matchedAutomatically
        : null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <StatusBadge kind={KIND_TONE[kind]} dot>
        {COPY.kind[kind]}
      </StatusBadge>
      {reason && (
        <span style={{ fontSize: 12, color: 'var(--fg-muted)', ...ELLIPSIS }}>
          {reason}
        </span>
      )}
    </div>
  );
};

const CARD = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '8px 10px',
  borderRadius: 10,
  minWidth: 0,
  textAlign: 'left',
  color: 'var(--fg)',
  fontFamily: 'inherit',
} as const;

const PLAIN_CARD = {
  border: '1px solid var(--border)',
  background: 'var(--surface-2)',
} as const;

const CardText = ({ title, line }: { title: string; line: string | null }) => (
  <span style={{ flex: 1, minWidth: 0 }}>
    <span
      style={{ display: 'block', fontSize: 13, fontWeight: 700, ...ELLIPSIS }}
    >
      {title}
    </span>
    {line && (
      <span
        style={{
          display: 'block',
          fontSize: 11.5,
          color: 'var(--fg-muted)',
          ...ELLIPSIS,
        }}
      >
        {line}
      </span>
    )}
  </span>
);

const Card = ({
  card,
  selected,
  disabled,
  onSelect,
  onSearch,
}: {
  card: CandidateCard;
  selected: boolean;
  disabled: boolean;
  onSelect: (candidate: ArtistCandidate) => void;
  onSearch: () => void;
}) => {
  if (card.type === 'search') {
    // Opens the artist search panel (`06/artists-search-opens-the-side-panel`).
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={onSearch}
        style={{ ...CARD, ...PLAIN_CARD, cursor: 'pointer' }}
      >
        <ArtistPhoto url={null} size={34} />
        <CardText title={COPY.searchCard.title} line={COPY.searchCard.line} />
      </button>
    );
  }
  const { candidate } = card;
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={() => onSelect(candidate)}
      style={{
        ...CARD,
        cursor: disabled ? 'default' : 'pointer',
        ...(selected ? gradientBorder('var(--surface-2)') : PLAIN_CARD),
      }}
    >
      <ArtistPhoto url={candidate.imageUrl} size={34} />
      {/* Genre only: place and listeners are held (4c rows 1, 2). */}
      <CardText title={candidate.name} line={candidate.genres?.[0] ?? null} />
    </button>
  );
};

/**
 * One To check row (`06/artists-to-check`, `06/artists-mobile`). Desktop draws
 * the candidates inline to pick from, with the Search card opening the
 * artist search. On the phone, Pick and Search open the search full screen
 * (ruling 12).
 */
export const ToCheckRow = ({
  row,
  api,
  isPhone,
  busy,
  onWrite,
  onNotAnArtist,
  onSearch,
}: {
  row: AdminArtistRow;
  api: ArtistsApi;
  isPhone: boolean;
  busy: boolean;
  onWrite: (write: ArtistWrite) => void;
  onNotAnArtist: () => void;
  /** Opens the artist search for this row. */
  onSearch: () => void;
}) => {
  const kind = toCheckKind(row);
  const cards = candidateCards(row, kind);
  const [selectedId, setSelectedId] = useState(() => defaultSelection(cards));
  const selected =
    cards
      .flatMap((card) => (card.type === 'artist' ? [card.candidate] : []))
      .find((candidate) => candidate.id === selectedId) ?? null;
  // A suggested series replaces the artist pick with one tap that writes the
  // verdict; nothing is written until then.
  const suggested = isSuggestedSeries(row, kind);
  const write: ArtistWrite | null = suggested
    ? { kind: 'series' }
    : primaryWrite(row, selected);
  const keeps = write !== null && write.kind !== 'use';
  const primaryLabel = suggested
    ? COPY.series.primary
    : keeps
      ? COPY.looksRight
      : COPY.useSelected;
  const named = (action: string) => COPY.actionFor(action, row.name);
  const weekday = weekdayName(row.series?.weekday ?? null);
  const show =
    suggested && row.series && weekday
      ? COPY.series.suggestionLine(
          row.series.nights,
          weekday,
          row.series.venueName,
        )
      : showLine(row);

  const grid = (
    <div
      role="group"
      aria-label={COPY.candidates(row.name)}
      style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gap: 8,
        minWidth: 0,
      }}
    >
      {cards.map((card) => (
        <Card
          key={card.type === 'artist' ? card.candidate.id : 'search'}
          card={card}
          selected={card.type === 'artist' && card.candidate.id === selectedId}
          disabled={busy}
          onSelect={(candidate) => setSelectedId(candidate.id)}
          onSearch={onSearch}
        />
      ))}
    </div>
  );

  const primary = (size: CSSProperties) => (
    <AdminButton
      type="button"
      disabled={busy || write === null}
      onClick={() => write && onWrite(write)}
      aria-label={named(primaryLabel)}
      style={{
        ...TINT_BUTTON,
        ...size,
        ...(write === null ? PENDING : {}),
      }}
    >
      {primaryLabel}
    </AdminButton>
  );

  const notAnArtist = (size: CSSProperties) => (
    <AdminButton
      type="button"
      variant="ghost"
      disabled={busy}
      onClick={onNotAnArtist}
      aria-label={named(COPY.notAnArtist)}
      style={size}
    >
      {COPY.notAnArtist}
    </AdminButton>
  );

  const reports = kind === 'reported' && (
    <ReportList api={api} artistId={row.id} name={row.name} />
  );

  if (isPhone) {
    const isCheck = kind === 'check';
    return (
      <li
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 7,
          padding: '12px 0',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <KindLine row={row} kind={kind} suggested={suggested} />
        <span style={{ fontSize: 15, fontWeight: 700 }}>{row.name}</span>
        {show && (
          <span style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>
            {show}
          </span>
        )}
        {reports}
        <span style={{ display: 'flex', gap: 8 }}>
          {(isCheck || suggested) && write ? (
            primary(PHONE_BUTTON)
          ) : (
            // Pick opens the artist search full screen (ruling 12).
            <AdminButton
              type="button"
              disabled={busy}
              onClick={onSearch}
              aria-label={named(COPY.pick)}
              style={{ ...TINT_BUTTON, ...PHONE_BUTTON }}
            >
              {COPY.pick}
            </AdminButton>
          )}
          <AdminButton
            type="button"
            icon={Search}
            disabled={busy}
            onClick={onSearch}
            aria-label={named(COPY.searchButton)}
            style={{ ...SECONDARY_BUTTON, ...PHONE_BUTTON }}
          >
            {COPY.searchButton}
          </AdminButton>
        </span>
      </li>
    );
  }

  return (
    <li
      style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1.5fr auto',
        gap: 16,
        alignItems: 'center',
        padding: '14px 18px',
        borderTop: '1px solid var(--border)',
      }}
    >
      <div style={{ minWidth: 0 }}>
        <KindLine row={row} kind={kind} suggested={suggested} />
        <div
          style={{ fontSize: 15, fontWeight: 700, marginTop: 6, ...ELLIPSIS }}
        >
          {row.name}
        </div>
        {show && (
          <div
            style={{ fontSize: 12.5, color: 'var(--fg-muted)', marginTop: 2 }}
          >
            {show}
          </div>
        )}
        {reports && <div style={{ marginTop: 6 }}>{reports}</div>}
      </div>
      {grid}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
          alignItems: 'flex-end',
        }}
      >
        {primary(ROW_BUTTON)}
        {notAnArtist(ROW_BUTTON)}
      </div>
    </li>
  );
};
