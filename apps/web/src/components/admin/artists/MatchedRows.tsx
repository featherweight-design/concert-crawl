'use client';

import { Pencil, Repeat, Search, X } from 'lucide-react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { AdminButton, RowMenu } from '@/components/admin/primitives';
import type { AdminArtistRow } from './artists-api';
import { seriesLine, showLine } from './artist-rules';
import { ArtistPhoto } from './ArtistPhoto';
import { NameLockedMark } from './ChangeNameDialog';
import {
  ELLIPSIS,
  PHONE_BUTTON,
  ROW_BUTTON,
  SECONDARY_BUTTON,
  TINT_BUTTON,
} from './artist-styles';

const COPY = ADMIN_COPY.artists;

const DESKTOP_ROW = {
  display: 'flex',
  alignItems: 'center',
  gap: 14,
  padding: '12px 18px',
  borderTop: '1px solid var(--border)',
} as const;

const PHONE_ROW = {
  display: 'flex',
  flexDirection: 'column',
  gap: 7,
  padding: '12px 0',
  borderBottom: '1px solid var(--border)',
} as const;

/**
 * The Matched row's ⋯ (`11/artist-row-menu`) on the shared row menu. No photo
 * is held, so it draws Change match… (opens the artist search), Change name…,
 * Series… and Not an artist….
 */
const ArtistRowMenu = ({
  row,
  busy,
  onNotAnArtist,
  onSeries,
  onChangeMatch,
  onChangeName,
}: {
  row: AdminArtistRow;
  busy: boolean;
  onNotAnArtist: () => void;
  onSeries: () => void;
  onChangeMatch: () => void;
  onChangeName: () => void;
}) => (
  <RowMenu
    label={COPY.menu.label(row.name)}
    width={300}
    items={[
      {
        key: 'change',
        icon: Search,
        label: COPY.menu.changeMatch,
        hint: COPY.menu.changeMatchLine,
        disabled: busy,
        onSelect: onChangeMatch,
      },
      {
        key: 'name',
        icon: Pencil,
        label: COPY.menu.changeName,
        hint: COPY.menu.changeNameLine,
        disabled: busy,
        onSelect: onChangeName,
      },
      {
        key: 'series',
        icon: Repeat,
        label: COPY.menu.series,
        hint: COPY.menu.seriesLine,
        muted: true,
        divided: true,
        disabled: busy,
        onSelect: onSeries,
      },
      {
        key: 'not-an-artist',
        icon: X,
        label: COPY.menu.notAnArtist,
        hint: COPY.menu.notAnArtistLine,
        muted: true,
        disabled: busy,
        onSelect: onNotAnArtist,
      },
    ]}
  />
);

/** One Matched row (`06/artists-matched`; the phone reuses the To check row). */
export const MatchedRow = ({
  row,
  isPhone,
  busy,
  onNotAnArtist,
  onSeries,
  onChangeMatch,
  onChangeName,
}: {
  row: AdminArtistRow;
  isPhone: boolean;
  busy: boolean;
  onNotAnArtist: () => void;
  onSeries: () => void;
  /** Opens the artist search for this row. */
  onChangeMatch: () => void;
  /** Opens the name dialog for this row. */
  onChangeName: () => void;
}) => {
  // The wire field is `watchingCount`, but it counts the artist's followers.
  const followerCount = row.watchingCount;
  const meta = COPY.matchedMeta(row.upcomingCount, followerCount);
  const locked = row.nameLockedAt !== null;
  if (isPhone) {
    return (
      <li style={PHONE_ROW}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            style={{
              fontSize: 15,
              fontWeight: 700,
              minWidth: 0,
              overflowWrap: 'anywhere',
            }}
          >
            {row.name}
          </span>
          {locked && <NameLockedMark />}
        </span>
        <span style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>{meta}</span>
        <span
          style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}
        >
          <AdminButton
            type="button"
            disabled={busy}
            onClick={onChangeMatch}
            aria-label={COPY.actionFor(COPY.changeMatch, row.name)}
            style={{ ...TINT_BUTTON, ...PHONE_BUTTON }}
          >
            {COPY.changeMatch}
          </AdminButton>
          <AdminButton
            type="button"
            disabled={busy}
            onClick={onChangeName}
            aria-label={COPY.actionFor(COPY.changeName.button, row.name)}
            style={{ ...SECONDARY_BUTTON, ...PHONE_BUTTON }}
          >
            {COPY.changeName.button}
          </AdminButton>
          <AdminButton
            type="button"
            disabled={busy}
            onClick={onNotAnArtist}
            aria-label={COPY.actionFor(COPY.notAnArtist, row.name)}
            style={{ ...SECONDARY_BUTTON, ...PHONE_BUTTON }}
          >
            {COPY.notAnArtist}
          </AdminButton>
          <AdminButton
            type="button"
            disabled={busy}
            onClick={onSeries}
            aria-label={COPY.actionFor(COPY.series.primary, row.name)}
            style={{ ...SECONDARY_BUTTON, ...PHONE_BUTTON }}
          >
            {COPY.series.primary}
          </AdminButton>
        </span>
      </li>
    );
  }
  return (
    <li style={DESKTOP_ROW}>
      <ArtistPhoto url={row.photoUrl} size={44} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span
          style={{
            display: 'block',
            fontSize: 14,
            fontWeight: 700,
            ...ELLIPSIS,
          }}
        >
          {row.name}
        </span>
        {locked && <NameLockedMark />}
      </span>
      <span style={{ fontSize: 12.5, color: 'var(--fg-muted)', width: 170 }}>
        {meta}
      </span>
      <ArtistRowMenu
        row={row}
        busy={busy}
        onNotAnArtist={onNotAnArtist}
        onSeries={onSeries}
        onChangeMatch={onChangeMatch}
        onChangeName={onChangeName}
      />
    </li>
  );
};

/** One Not artists row (`06/artists-not-artists`). */
export const NotArtistRow = ({
  row,
  isPhone,
  busy,
  onItsAnArtist,
}: {
  row: AdminArtistRow;
  isPhone: boolean;
  busy: boolean;
  onItsAnArtist: () => void;
}) => {
  const show = showLine(row);
  const button = (
    <AdminButton
      type="button"
      disabled={busy}
      onClick={onItsAnArtist}
      aria-label={COPY.actionFor(COPY.itsAnArtist, row.name)}
      style={{
        ...SECONDARY_BUTTON,
        ...(isPhone ? PHONE_BUTTON : ROW_BUTTON),
      }}
    >
      {COPY.itsAnArtist}
    </AdminButton>
  );
  if (isPhone) {
    return (
      <li style={PHONE_ROW}>
        <span style={{ fontSize: 15, fontWeight: 700 }}>{row.name}</span>
        {show && (
          <span style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>
            {show}
          </span>
        )}
        <span style={{ display: 'flex' }}>{button}</span>
      </li>
    );
  }
  return (
    <li style={DESKTOP_ROW}>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span
          style={{
            display: 'block',
            fontSize: 14,
            fontWeight: 700,
            ...ELLIPSIS,
          }}
        >
          {row.name}
        </span>
        {show && (
          <span
            style={{
              display: 'block',
              fontSize: 12.5,
              color: 'var(--fg-muted)',
              marginTop: 2,
            }}
          >
            {show}
          </span>
        )}
      </span>
      {button}
    </li>
  );
};

/**
 * One Series row (`06/artists-series`): the venue, weekday, nights and next
 * night, with It's an artist (back to To check) and Not an artist.
 */
export const SeriesRow = ({
  row,
  isPhone,
  busy,
  onItsAnArtist,
  onNotAnArtist,
}: {
  row: AdminArtistRow;
  isPhone: boolean;
  busy: boolean;
  onItsAnArtist: () => void;
  onNotAnArtist: () => void;
}) => {
  const line = row.series ? seriesLine(row.series) : COPY.series.noNights;
  const size = isPhone ? PHONE_BUTTON : ROW_BUTTON;
  const buttons = (
    <>
      <AdminButton
        type="button"
        disabled={busy}
        onClick={onNotAnArtist}
        aria-label={COPY.actionFor(COPY.notAnArtist, row.name)}
        style={{ ...SECONDARY_BUTTON, ...size }}
      >
        {COPY.notAnArtist}
      </AdminButton>
      <AdminButton
        type="button"
        disabled={busy}
        onClick={onItsAnArtist}
        aria-label={COPY.actionFor(COPY.itsAnArtist, row.name)}
        style={{ ...SECONDARY_BUTTON, ...size }}
      >
        {COPY.itsAnArtist}
      </AdminButton>
    </>
  );
  if (isPhone) {
    return (
      <li style={PHONE_ROW}>
        <span style={{ fontSize: 15, fontWeight: 700 }}>{row.name}</span>
        <span style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>{line}</span>
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {buttons}
        </span>
      </li>
    );
  }
  return (
    <li style={DESKTOP_ROW}>
      <span aria-hidden style={{ color: 'var(--fg-muted)', display: 'flex' }}>
        <Repeat size={18} />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span
          style={{
            display: 'block',
            fontSize: 14,
            fontWeight: 700,
            ...ELLIPSIS,
          }}
        >
          {row.name}
        </span>
        <span
          style={{
            display: 'block',
            fontSize: 12.5,
            color: 'var(--fg-muted)',
            marginTop: 2,
          }}
        >
          {line}
        </span>
      </span>
      {buttons}
    </li>
  );
};
