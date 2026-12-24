/**
 * The Events list's call (`GET /v1/admin/events/list`), from the browser with
 * the Clerk token, through the invite codes admin's `call`. The payload is
 * narrowed with type guards, so a shape drift fails into Couldn't load rather
 * than into a blank row.
 */
import {
  call,
  isCount,
  isRecord,
  isText,
  isTextOrNull,
  type GetToken,
} from '../../invite-codes/codes-api';
import { resolveVenueCheckUrl } from '@/lib/admin/missing';
import { deleteEvent } from '../event-delete';
import {
  apiParams,
  isEventListStatus,
  type EventFilters,
  type EventListStatus,
} from './events-rules';

export type HiddenReason = 'unsure' | 'admin';

export interface EventListRow {
  id: string;
  title: string;
  /** `YYYY-MM-DD`, Mountain Time. */
  date: string;
  venueName: string | null;
  /** Picks the venue's icon tile. */
  venueSlug: string | null;
  /**
   * "View on the venue's site": the show's own page, else the calendar page it
   * was crawled from, each scheme-checked (`resolveVenueCheckUrl`); `null`
   * when neither is a safe http(s) URL.
   */
  venueUrl: string | null;
  status: EventListStatus;
  hidden: boolean;
  /** An admin-added show, the only kind the API lets an admin delete. */
  manual: boolean;
  hiddenReason: HiddenReason | null;
  priceMin: string | null;
  priceMax: string | null;
  watchingCount: number;
  /** The Concerts count; Past only. */
  wentCount: number | null;
}

export interface VenueCount {
  venueId: string;
  name: string;
  slug: string;
  total: number;
}

/**
 * Faceted counts over this side (Upcoming or Past) and the search. `all` is
 * that scope alone. Each other count applies every filter but its own, so a
 * picker's ticked counts add up to exactly the rows Apply shows: `byVenue`
 * leaves out the venue filter (a venue with a show in the scope is listed,
 * at 0 when the other filters empty it), `byStatus` the status filter (the
 * API sends every key), and No price and Hidden their own toggle.
 */
export interface EventListCounts {
  all: number;
  noPrice: number;
  hidden: number;
  byStatus: Partial<Record<EventListStatus, number>>;
  byVenue: VenueCount[];
}

export interface EventListPage {
  rows: EventListRow[];
  total: number;
  counts: EventListCounts;
}

/** The API serves price columns as numeric text; a number is taken too. */
const priceOf = (value: unknown): string | null | undefined =>
  value === null || isText(value)
    ? value
    : isCount(value)
      ? String(value)
      : undefined;

const hiddenReasonOf = (value: unknown): HiddenReason | null | undefined =>
  value === null || value === 'unsure' || value === 'admin' ? value : undefined;

export const rowFrom = (value: unknown): EventListRow | null => {
  if (
    !isRecord(value) ||
    !isText(value['id']) ||
    !isText(value['title']) ||
    !isText(value['date']) ||
    !isTextOrNull(value['venueName']) ||
    !isTextOrNull(value['venueSlug']) ||
    !isEventListStatus(value['status']) ||
    typeof value['hidden'] !== 'boolean'
  ) {
    return null;
  }
  // Absent on an API older than this web build (they deploy apart): no link.
  const eventUrl = value['eventUrl'] ?? null;
  const sourceUrl = value['sourceUrl'] ?? null;
  if (!isTextOrNull(eventUrl) || !isTextOrNull(sourceUrl)) return null;
  const hiddenReason = hiddenReasonOf(value['hiddenReason']);
  const priceMin = priceOf(value['priceMin']);
  const priceMax = priceOf(value['priceMax']);
  if (
    hiddenReason === undefined ||
    priceMin === undefined ||
    priceMax === undefined
  ) {
    return null;
  }
  return {
    id: value['id'],
    title: value['title'],
    date: value['date'],
    venueName: value['venueName'],
    venueSlug: value['venueSlug'],
    venueUrl: resolveVenueCheckUrl(eventUrl, sourceUrl),
    status: value['status'],
    hidden: value['hidden'],
    // Absent on an API older than this web build: not deletable.
    manual: value['manual'] === true,
    hiddenReason,
    priceMin,
    priceMax,
    watchingCount: isCount(value['watchingCount']) ? value['watchingCount'] : 0,
    wentCount: isCount(value['wentCount']) ? value['wentCount'] : null,
  };
};

const venueCountFrom = (value: unknown): VenueCount | null =>
  isRecord(value) &&
  isText(value['venueId']) &&
  isText(value['name']) &&
  isText(value['slug']) &&
  isCount(value['total'])
    ? {
        venueId: value['venueId'],
        name: value['name'],
        slug: value['slug'],
        total: value['total'],
      }
    : null;

export const countsFrom = (value: unknown): EventListCounts | null => {
  if (
    !isRecord(value) ||
    !isCount(value['all']) ||
    !isCount(value['noPrice']) ||
    !isCount(value['hidden']) ||
    !isRecord(value['byStatus']) ||
    !Array.isArray(value['byVenue'])
  ) {
    return null;
  }
  const byStatus: Partial<Record<EventListStatus, number>> = {};
  for (const [key, total] of Object.entries(value['byStatus'])) {
    if (isEventListStatus(key) && isCount(total)) byStatus[key] = total;
  }
  const byVenue = value['byVenue'].map(venueCountFrom);
  if (byVenue.some((row) => row === null)) return null;
  return {
    all: value['all'],
    noPrice: value['noPrice'],
    hidden: value['hidden'],
    byStatus,
    byVenue: byVenue.flatMap((row) => (row === null ? [] : [row])),
  };
};

export const eventsListApi = (getToken: GetToken) => ({
  list: async (
    filters: EventFilters,
    offset: number,
    limit: number,
  ): Promise<EventListPage> => {
    const data = await call(
      getToken,
      `/v1/admin/events/list?${apiParams(filters, offset, limit).toString()}`,
    );
    if (
      !isRecord(data) ||
      !Array.isArray(data['rows']) ||
      !isCount(data['total'])
    ) {
      throw new Error('events');
    }
    const rows = data['rows'].map(rowFrom);
    const counts = countsFrom(data['counts']);
    if (rows.some((row) => row === null) || counts === null) {
      throw new Error('events');
    }
    return {
      rows: rows.flatMap((row) => (row === null ? [] : [row])),
      total: data['total'],
      counts,
    };
  },
  /** Hide from site, from the row's ⋯ (the same PATCH as Event edit). */
  hide: async (id: string): Promise<void> => {
    await call(getToken, `/v1/admin/events/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { hiddenFromConsumer: true },
    });
  },
  /**
   * Delete…, from a manual row's ⋯. Through `apiClient`, so a 409 refusal
   * reaches the dialog with its body (the counts).
   */
  remove: (id: string): Promise<void> => deleteEvent(getToken, id),

  /** "Approve every show report myself", as saved. */
  approveReports: async (): Promise<boolean> => {
    const data = await call(getToken, '/v1/admin/settings');
    if (!isRecord(data) || typeof data['approveReportsMyself'] !== 'boolean') {
      throw new Error('settings');
    }
    return data['approveReportsMyself'];
  },

  setApproveReports: async (on: boolean): Promise<void> => {
    await call(getToken, '/v1/admin/settings', {
      method: 'PATCH',
      body: { approveReportsMyself: on },
    });
  },
});

export type EventsListApi = ReturnType<typeof eventsListApi>;
