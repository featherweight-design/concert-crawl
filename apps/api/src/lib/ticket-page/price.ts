// Reads a ticket price out of a seller's page: its structured data first,
// then its visible words. The answer is shown to an admin beside two fans'
// prices and never saved as the show's price, so it says nothing rather than
// guess: an amount with no sign that it is a ticket's is left out.

import { denverDate } from '../../routes/admin/lib/needs-you/keys.js';
import { isRecord } from '../is-record.js';

export interface TicketPagePrice {
  min: number;
  max: number | null;
  /** The ticket the lowest price is for, when the page names it ("GA"). */
  label: string | null;
}

export type TicketPageFees = 'extra' | 'included';

/** Above this an amount is a typo, a table or a season pass, not a ticket. */
const MAX_PRICE = 10_000;
const MAX_LABEL = 24;

/** A positive amount in dollars, or null. A 0 is a placeholder, not a price. */
const amount = (value: unknown): number | null => {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const text = String(value).trim().replace(/^\$/, '').replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const parsed = Number(text);
  return parsed > 0 && parsed <= MAX_PRICE ? parsed : null;
};

const asList = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value == null ? [] : [value];

/** "General Admission" reads as the app's own GA; a long name is dropped. */
const labelOf = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const text = decode(value).replace(/\s+/g, ' ').trim();
  if (/^(general admission|ga|gen(eral)? adm\.?)$/i.test(text)) return 'GA';
  return text !== '' && text.length <= MAX_LABEL && !/\d/.test(text)
    ? text
    : null;
};

/** An offer in another currency: a price, but not one to show in dollars. */
const FOREIGN = 'foreign';

interface PricedOffer {
  min: number;
  max: number | null;
  label: string | null;
}

const offersOf = (value: unknown): (PricedOffer | typeof FOREIGN)[] =>
  asList(value).flatMap((offer): (PricedOffer | typeof FOREIGN)[] => {
    if (!isRecord(offer)) return [];
    const currency = offer['priceCurrency'];
    if (typeof currency === 'string' && currency.toUpperCase() !== 'USD') {
      return [FOREIGN];
    }
    const low = amount(offer['lowPrice']) ?? amount(offer['price']);
    if (low === null) {
      // An aggregate can carry its tickets one level down.
      const spec = offersOf(offer['priceSpecification']);
      return spec.length > 0 ? spec : offersOf(offer['offers']);
    }
    const high = amount(offer['highPrice']);
    return [
      {
        min: low,
        max: high !== null && high > low ? high : null,
        label: labelOf(offer['name'] ?? offer['category']),
      },
    ];
  });

const priceFrom = (
  every: (PricedOffer | typeof FOREIGN)[],
): TicketPagePrice | 'not_ours' => {
  const offers = every.filter((offer) => offer !== FOREIGN);
  const [first, ...rest] = offers;
  if (!first) return 'not_ours';
  const lowest = rest.reduce(
    (best, offer) => (offer.min < best.min ? offer : best),
    first,
  );
  const top = offers.reduce(
    (most, offer) => Math.max(most, offer.max ?? offer.min),
    0,
  );
  return {
    min: lowest.min,
    max: top > lowest.min ? top : null,
    label: lowest.label,
  };
};

interface PricedNode {
  /** The night it is for, in Denver; null when it gives none. */
  night: string | null;
  offers: (PricedOffer | typeof FOREIGN)[];
}

/**
 * A `startDate` as a Denver night. One with a zone is an instant ("...Z" in
 * the small hours is the evening before here); one without is local already.
 */
const nightOf = (value: unknown): string | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d/.test(value)) {
    return null;
  }
  const instant = /T.*(Z|[+-]\d\d:?\d\d)$/i.test(value)
    ? new Date(value)
    : null;
  return instant && !Number.isNaN(instant.getTime())
    ? denverDate(instant)
    : value.slice(0, 10);
};

/** Every node with priced offers, down through `@graph` and lists. */
const pricedNodes = (value: unknown, depth = 0): PricedNode[] => {
  if (depth > 6) return [];
  if (Array.isArray(value)) {
    return value.flatMap((each) => pricedNodes(each, depth + 1));
  }
  if (!isRecord(value)) return [];
  const offers = offersOf(value['offers']);
  return [
    ...(offers.length > 0
      ? [
          {
            night: nightOf(value['startDate']),
            offers,
          },
        ]
      : []),
    ...pricedNodes(value['@graph'], depth + 1),
    ...pricedNodes(value['mainEntity'], depth + 1),
    ...pricedNodes(value['itemListElement'], depth + 1),
    ...pricedNodes(value['item'], depth + 1),
  ];
};

const structuredPrice = (
  blocks: string[],
  eventDate: string,
): TicketPagePrice | 'not_ours' | null => {
  const nodes: PricedNode[] = [];
  for (const block of blocks) {
    try {
      nodes.push(...pricedNodes(JSON.parse(block)));
    } catch {
      // One malformed block says nothing about the others.
    }
  }
  if (nodes.length === 0) return null;
  // A seller's page often lists other nights too. The show's own night is the
  // answer; failing that, only a page about one undated thing can be read.
  const node =
    nodes.find(({ night }) => night === eventDate) ??
    (nodes.length === 1 && nodes[0]?.night === null ? nodes[0] : undefined);
  return node ? priceFrom(node.offers) : 'not_ours';
};

const ENTITIES = new Map([
  ['nbsp', ' '],
  ['amp', '&'],
  ['dollar', '$'],
  ['ndash', '-'],
  ['mdash', '-'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
]);

const decode = (text: string): string =>
  text.replace(
    /&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi,
    (whole, name: string) => {
      if (!name.startsWith('#')) {
        return ENTITIES.get(name.toLowerCase()) ?? whole;
      }
      const code = /^#x/i.test(name)
        ? Number.parseInt(name.slice(2), 16)
        : Number.parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    },
  );

/** Elements whose content is never the page's words. */
const HIDDEN = /^<(script|style|noscript|template|svg)\b/i;
/** Tags that end a line. */
const BREAK =
  /^<\/?(br|p|div|li|tr|h[1-6]|section|article|ul|ol|table|dt|dd)\b/i;
const LD_JSON = /\btype\s*=\s*["']?application\/ld\+json\b/i;

/**
 * The page's structured data blocks, and its visible words, one block element
 * to a line. One forward pass, so a page built to be slow to read isn't.
 */
const scan = (html: string): { blocks: string[]; lines: string[] } => {
  const blocks: string[] = [];
  let text = '';
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf('<', at);
    text += html.slice(at, open === -1 ? html.length : open);
    if (open === -1) break;
    const comment = html.startsWith('<!--', open);
    const end = html.indexOf(comment ? '-->' : '>', open);
    // An unclosed tag or comment hides the rest of the page.
    if (end === -1) break;
    at = end + (comment ? 3 : 1);
    if (comment) continue;
    const head = html.slice(open, Math.min(at, open + 32));
    text += BREAK.test(head) ? '\n' : ' ';
    const hidden = HIDDEN.exec(head)?.[1]?.toLowerCase();
    if (hidden === undefined || html[end - 1] === '/') continue;
    // Searched in the page itself: a lowercased copy can differ in length.
    const closing = new RegExp(`</${hidden}`, 'gi');
    closing.lastIndex = at;
    const close = closing.exec(html)?.index;
    if (close === undefined) break;
    if (hidden === 'script' && LD_JSON.test(html.slice(open, end))) {
      blocks.push(html.slice(at, close));
    }
    at = close;
  }
  const lines = decode(text)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '');
  return { blocks, lines };
};

const DOLLARS =
  /\$\s?(\d{1,3}(?:,\d{3})+(?:\.\d\d)?|\d{1,5}(?:\.\d\d)?)(?![\d.]*\d)/g;
/** Words that make an amount a ticket's. */
const TICKET =
  /\b(tickets?|ga|general admission|admission|advance|adv|day of show|dos|doors?|reserved|standing|seated|balcony|floor|entry|cover)\b/i;
/** Words that make it something else. */
const NOT_TICKET =
  /\b(parking|donat\w*|merch\w*|shipping|gift|drinks?|food|locker|insurance|deposit|raised|subtotal|total|minimum|save|off)\b/i;

/** A line without its fee amounts, so "$20 + $5 fee" reads as $20. */
const withoutFees = (line: string): string =>
  line
    // The fee named first ("Service fee $6"), before the amount named first:
    // "GA $20 Service fee $6" is a $20 ticket.
    .replace(/\bfees?(?: of)?\s?:?\s?\$[\d.,]*\d/gi, ' ')
    .replace(/\+\s?\$[\d.,]*\d/g, ' ')
    .replace(
      /\$[\d.,]*\d (?:(?:service|ticket|ticketing|booking|processing|convenience|facility) )?fees?\b/gi,
      ' ',
    );

const wordsPrice = (lines: string[]): TicketPagePrice | null => {
  let price: TicketPagePrice | null = null;
  for (const line of lines) {
    // A paragraph is prose about prices, not a price.
    if (line.length > 160 || !TICKET.test(line) || NOT_TICKET.test(line)) {
      continue;
    }
    const amounts = [...withoutFees(line).matchAll(DOLLARS)].flatMap(
      (match) => amount(match[1]) ?? [],
    );
    if (amounts.length === 0) continue;
    const low = Math.min(...amounts);
    const high = Math.max(price?.max ?? price?.min ?? 0, ...amounts);
    // Two amounts on a line may be two tickets, so neither is called GA.
    const label =
      low === Math.max(...amounts) && /\b(ga|general admission)\b/i.test(line)
        ? 'GA'
        : null;
    const min: number = Math.min(price?.min ?? low, low);
    price = {
      min,
      max: high > min ? high : null,
      label:
        price === null || low < price.min
          ? label
          : low === price.min
            ? (price.label ?? label)
            : price.label,
    };
  }
  return price;
};

/** What the page says about fees; null when it says nothing, or both. */
const feesFrom = (lines: string[]): TicketPageFees | null => {
  const text = lines.join('\n');
  const extra =
    /(\+|\bplus|\bexclud\w+|\bbefore|\bnot includ\w+|n['’]t includ\w+)\s+(?:[a-z]+\s+){0,3}fees?\b/i.test(
      text,
    ) || /\bfees?\s+(extra|not included)\b/i.test(text);
  const included =
    /(?<!not |n['’]t )\b(includ(e|es|ing)|with)\s+(?:[a-z]+\s+){0,2}fees?\b/i.test(
      text,
    ) ||
    /\bfees?\s+included\b/i.test(text) ||
    /\ball[- ]in pric/i.test(text);
  if (extra === included) return null;
  return extra ? 'extra' : 'included';
};

/** The ticket price on a seller's page for the show on `eventDate`. */
export const readTicketPagePrice = (
  html: string,
  eventDate: string,
): (TicketPagePrice & { fees: TicketPageFees | null }) | null => {
  const { blocks, lines } = scan(html);
  const structured = structuredPrice(blocks, eventDate);
  // Structured data about another night, several shows or another currency:
  // the same page's words are no more about this show.
  if (structured === 'not_ours') return null;
  const price = structured ?? wordsPrice(lines);
  return price ? { ...price, fees: feesFrom(lines) } : null;
};
