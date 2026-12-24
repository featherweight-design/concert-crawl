/**
 * "Check now" on a price check's ticket page (admin addendum 12):
 * `GET` and `POST /v1/admin/ticket-checks/:eventId`, and the same shape as it
 * comes with a price check in Needs you and on Prices.
 */
import type { TicketPageCheck } from '@concert-crawl/types';
import {
  call,
  isRecord,
  isText,
  isTextOrNull,
  type GetToken,
} from '../invite-codes/codes-api';

const STATES: Record<TicketPageCheck['state'], true> = {
  not_checked: true,
  checking: true,
  price: true,
  no_price: true,
  not_allowed: true,
  refused: true,
  failed: true,
};

const isState = (value: unknown): value is TicketPageCheck['state'] =>
  typeof value === 'string' && Object.hasOwn(STATES, value);

/**
 * The check, or null: there is nothing to check, or the answer isn't one this
 * build can draw. Either way the row is left out and the price check still
 * reads.
 */
export const ticketCheckFrom = (value: unknown): TicketPageCheck | null => {
  if (!isRecord(value) || !isState(value['state'])) return null;
  const { checkedAt, priceMin, priceMax, priceLabel, fees, httpStatus } = value;
  if (
    !isTextOrNull(checkedAt) ||
    !isTextOrNull(priceMin) ||
    !isTextOrNull(priceMax) ||
    !isTextOrNull(priceLabel) ||
    (value['state'] === 'price' && !isText(priceMin))
  ) {
    return null;
  }
  return {
    state: value['state'],
    checkedAt,
    priceMin,
    priceMax,
    priceLabel,
    fees: fees === 'extra' || fees === 'included' ? fees : null,
    httpStatus: typeof httpStatus === 'number' ? httpStatus : null,
  };
};

const checkOf = (data: unknown): TicketPageCheck | null =>
  isRecord(data) ? ticketCheckFrom(data['check']) : null;

export const ticketCheckApi = (getToken: GetToken) => ({
  read: async (eventId: string): Promise<TicketPageCheck | null> =>
    checkOf(await call(getToken, `/v1/admin/ticket-checks/${eventId}`)),

  /** Starts a check and answers at once with the state to draw. */
  start: async (eventId: string): Promise<TicketPageCheck | null> =>
    checkOf(
      await call(getToken, `/v1/admin/ticket-checks/${eventId}`, {
        method: 'POST',
      }),
    ),
});
