import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { Panel } from '@/components/admin/primitives';
import { artistSyncRows, type ArtistCounts } from './health-model';

const copy = ADMIN_COPY.health.artistSync;

/** The rows, shared by the desktop panel and the phone sheet. */
export const ArtistRows = ({ counts }: { counts: ArtistCounts }) => {
  const rows = artistSyncRows(counts);
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {rows.map((row) => (
        <li
          key={row.key}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '12px 0',
            borderTop: '1px solid var(--border)',
          }}
        >
          <span style={{ flex: 1, minWidth: 0 }}>
            <span
              style={{
                display: 'block',
                fontSize: 14,
                fontWeight: 600,
                color: 'var(--fg)',
              }}
            >
              {row.label}
            </span>
            <span
              style={{
                display: 'block',
                fontSize: 12.5,
                color: 'var(--fg-muted)',
              }}
            >
              {row.hint}
            </span>
          </span>
          <span
            style={{
              fontSize: 14,
              color: 'var(--fg)',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {row.count.toLocaleString('en-US')}
          </span>
        </li>
      ))}
    </ul>
  );
};

/**
 * The Artists panel (`03/g3-artists`): counts only, each row with its
 * definition under it. Desktop only (gap G12); the phone board folds it into
 * the Artists tile.
 */
export const ArtistSync = ({
  counts,
  artistsHref,
}: {
  counts: ArtistCounts;
  artistsHref: string;
}) => {
  return (
    <div data-testid="artist-sync" className="health-desk">
      <Panel
        title={copy.title}
        padding="10px 18px 16px"
        action={
          <Link
            href={artistsHref}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12.5,
              fontWeight: 600,
              color: 'var(--fg-muted)',
              textDecoration: 'none',
            }}
          >
            <ChevronRight
              size={12}
              aria-hidden="true"
              style={{ flex: 'none' }}
            />
            {copy.artists}
          </Link>
        }
      >
        <ArtistRows counts={counts} />
      </Panel>
    </div>
  );
};
