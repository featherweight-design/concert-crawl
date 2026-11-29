import type { AdminEmailDelivery } from '@concert-crawl/types';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { Panel } from '@/components/admin/primitives';
import { formatMtDateTime, formatMtTime } from './health-model';

const copy = ADMIN_COPY.health.email;

const rowStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 10,
  padding: '10px 0',
} as const;

/**
 * The Email panel (`03/g4-email-tile`): four rows with a rule between. The
 * board's reason under Last failure is not stored, so that row is the time
 * alone. Desktop only, as the board draws it; the phone has the tile.
 */
export const SiteCard = ({ delivery }: { delivery: AdminEmailDelivery }) => {
  const rows = [
    {
      key: 'last-sent',
      label: copy.lastSent,
      value:
        delivery.lastSentAt === null
          ? copy.never
          : formatMtTime(delivery.lastSentAt),
    },
    {
      key: 'sent-today',
      label: copy.sentToday,
      value: `${delivery.sentToday}`,
    },
    {
      key: 'bounced-today',
      label: copy.bouncedToday,
      value: `${delivery.bouncedToday}`,
    },
    {
      key: 'last-failure',
      label: copy.lastFailure,
      value:
        delivery.lastFailedAt === null
          ? copy.none
          : formatMtDateTime(delivery.lastFailedAt),
    },
  ];
  return (
    <div data-testid="email-card" className="health-desk">
      <Panel title={copy.title} padding="6px 18px 8px">
        {rows.map((row, index) => (
          <div
            key={row.key}
            data-testid={`email-card-${row.key}`}
            style={{
              ...rowStyle,
              borderTop: index === 0 ? undefined : '1px solid var(--border)',
            }}
          >
            <span style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
              {row.label}
            </span>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--fg)' }}>
              {row.value}
            </span>
          </div>
        ))}
      </Panel>
    </div>
  );
};
