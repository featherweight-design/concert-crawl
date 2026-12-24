import type { AuditArea, AuditLogItem } from '@concert-crawl/types';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { adminPriceRange } from '@/lib/admin/price-format';
import { DENVER_TIME_ZONE } from '@/lib/time';

const COPY = ADMIN_COPY.operations.log;
const NAV = ADMIN_COPY.shell.nav;

type Sentences = typeof COPY.sentences;
export type KnownAction = keyof Sentences;

const isKnown = (action: string): action is KnownAction =>
  Object.hasOwn(COPY.sentences, action);

/** Every action key the log has a sentence for. */
export const KNOWN_ACTIONS: KnownAction[] = Object.keys(COPY.sentences).filter(
  isKnown,
);

/** A row's sentence: the lead, then the bold target name, then the tail. */
export interface Sentence {
  lead: string;
  /** Null: the action names no target. */
  name: string | null;
  tail: string;
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null;

/** An audited price: a number or numeric string, else nothing. */
const amount = (value: unknown): string | number | null =>
  typeof value === 'number' || typeof value === 'string' ? value : null;

/** `2026-04-01` (or an instant) as "Apr 1", read in Mountain Time. */
const shortDay = (value: unknown): string | null => {
  const raw = text(value);
  if (raw === null) return null;
  const at = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? Date.parse(`${raw}T12:00:00Z`)
    : Date.parse(raw);
  if (Number.isNaN(at)) return null;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: /^\d{4}-\d{2}-\d{2}$/.test(raw) ? 'UTC' : DENVER_TIME_ZONE,
    month: 'short',
    day: 'numeric',
  }).format(new Date(at));
};

const priceRange = (meta: Record<string, unknown> | null): string | null => {
  const after = meta?.['after'];
  if (typeof after !== 'object' || after === null) return null;
  return adminPriceRange(
    amount(Reflect.get(after, 'priceMin')),
    amount(Reflect.get(after, 'priceMax')),
  );
};

const flagOf = (meta: Record<string, unknown> | null): boolean | null => {
  for (const key of ['enabled', 'hidden', 'isTest']) {
    const value = meta?.[key];
    if (typeof value === 'boolean') return value;
  }
  return null;
};

/** The settings the LLM budget panel on Health saves. */
const BUDGET_SETTINGS = new Set([
  'llmMonthlyBudgetUsd',
  'llmBudgetWarnAtPercent',
  'llmBudgetFallbackToStructured',
]);

/**
 * What a `settings.update` changed, from the before and after it keeps: the
 * budget panel's fields, or the Prices page's one toggle. Anything else (a
 * mix, a save that changed nothing, a row without the two) is null.
 */
const settingsChange = (
  meta: Record<string, unknown> | null,
): 'budget' | 'approveOn' | 'approveOff' | null => {
  const before = meta?.['before'];
  const after = meta?.['after'];
  if (typeof before !== 'object' || before === null) return null;
  if (typeof after !== 'object' || after === null) return null;
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed = [...keys].filter(
    (key) => !Object.is(Reflect.get(before, key), Reflect.get(after, key)),
  );
  if (changed.length === 0) return null;
  if (changed.every((key) => BUDGET_SETTINGS.has(key))) return 'budget';
  if (changed.length === 1 && changed[0] === 'approvePricesMyself') {
    const on: unknown = Reflect.get(after, 'approvePricesMyself');
    if (typeof on === 'boolean') return on ? 'approveOn' : 'approveOff';
  }
  return null;
};

/**
 * Where a `price.settings.update` left the Prices page's toggle, or an
 * `event.settings.update` the Events page's. The API
 * writes that action when a save sends only the toggle, so the row says what
 * it was set to even when the value did not change (a repeat tap).
 */
const approveAfter = (
  meta: Record<string, unknown> | null,
  setting: 'approvePricesMyself' | 'approveReportsMyself',
): boolean | null => {
  const after = meta?.['after'];
  if (typeof after !== 'object' || after === null) return null;
  const on: unknown = Reflect.get(after, setting);
  return typeof on === 'boolean' ? on : null;
};

/**
 * A row in plain words, from its action key, its target's name and the
 * metadata the writer kept. An action this build has no sentence for reads as
 * its key made readable ("venue.thing_done" → "Venue thing done").
 */
export const sentenceFor = (item: AuditLogItem): Sentence => {
  const meta = item.metadata;
  const entry = isKnown(item.action) ? COPY.sentences[item.action] : null;
  const [lead, tail] =
    entry === null
      ? COPY.unknown(item.action.replace(/[._]+/g, ' '))
      : typeof entry === 'function'
        ? entry({
            on: flagOf(meta),
            until: shortDay(meta?.['resumeOn']),
            range: priceRange(meta),
            role: text(meta?.['role']),
            settings: settingsChange(meta),
            approve: approveAfter(meta, 'approvePricesMyself'),
            approveReports: approveAfter(meta, 'approveReportsMyself'),
          })
        : entry;
  if (item.target === null) {
    // A known sentence with a slot for a name (its lead ends in a space)
    // whose row names a target the API could not resolve: it was deleted, or
    // the lookup failed. The slot still gets a name, so it reads whole.
    const wantsName = entry !== null && /\s$/.test(lead);
    if (wantsName && item.targetId !== null && item.targetId !== '')
      return { lead, name: COPY.gone, tail };
    return { lead: lead.trimEnd(), name: null, tail };
  }
  return { lead, name: item.target.name ?? COPY.gone, tail };
};

/** The WHERE column: the admin page an action belongs to. */
export const AREA_LABELS: Record<AuditArea, string> = {
  'needs-you': NAV.needsYou,
  health: NAV.health,
  venues: NAV.venues,
  events: NAV.events,
  artists: NAV.artists,
  prices: NAV.prices,
  people: NAV.people,
  'feature-flags': NAV.featureFlags,
  'crawl-runs': NAV.crawlRuns,
  operations: NAV.operations,
};

/** "@hugh", or "System" for the crawler and the crons. */
export const actorLabel = (item: AuditLogItem): string =>
  item.actorKind === 'system'
    ? COPY.system
    : // The API's fallback for a profile with no handle is words, not a handle.
      item.actor.includes(' ')
      ? item.actor
      : `@${item.actor}`;

/** "9:41 PM", Mountain Time. */
export const logTime = (iso: string): string =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: DENVER_TIME_ZONE,
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
