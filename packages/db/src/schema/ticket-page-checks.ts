import {
  check,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { events } from './events.js';

/**
 * The last admin "Check now" of a show's ticket page (migration 0141). One
 * row per show, replaced by each new check. A row whose `ticketUrl` is no
 * longer the show's is about an older link and is ignored on read.
 */
export const ticketPageChecks = pgTable(
  'ticket_page_checks',
  {
    eventId: uuid('event_id')
      .primaryKey()
      .references(() => events.id, { onDelete: 'cascade' }),
    ticketUrl: text('ticket_url').notNull(),
    // The seller's host: a refusal on one show holds for its others that day.
    host: text('host').notNull(),
    state: text('state', {
      enum: [
        'checking',
        'price',
        'no_price',
        'not_allowed',
        'refused',
        'failed',
      ],
    }).notNull(),
    priceMin: numeric('price_min', { precision: 10, scale: 2 }),
    priceMax: numeric('price_max', { precision: 10, scale: 2 }),
    // The ticket the lowest price is for, in the page's words ("GA").
    priceLabel: text('price_label'),
    // Whether the page says fees come on top; null when it doesn't say.
    fees: text('fees', { enum: ['extra', 'included'] }),
    httpStatus: integer('http_status'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => ({
    hostStateIdx: index('ticket_page_checks_host_state_idx').on(
      table.host,
      table.state,
    ),
    stateCheck: check(
      'ticket_page_checks_state_check',
      sql`${table.state} IN ('checking', 'price', 'no_price', 'not_allowed', 'refused', 'failed')`,
    ),
    feesCheck: check(
      'ticket_page_checks_fees_check',
      sql`${table.fees} IS NULL OR ${table.fees} IN ('extra', 'included')`,
    ),
  }),
);
