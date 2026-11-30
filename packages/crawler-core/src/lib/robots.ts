// robots.txt evaluation, following RFC 9309.
//
// What a fetch of robots.txt tells us, cached per origin + user-agent so a run
// fetches each file once and re-evaluates it per path:
//   - `text`: a 2xx body, parsed on demand
//   - `none`: a 4xx ("unavailable" in RFC 9309 §2.3.1.3) — no rules apply
//   - `unreachable`: a 5xx, a 429, a timeout or a network error — RFC 9309
//     §2.3.1.4 says to assume complete disallow, so we do not crawl
import { MIN_CRAWL_DELAY_MS } from '@concert-crawl/types';

type RobotsFetch =
  | { kind: 'text'; text: string }
  | { kind: 'none'; status: number }
  | { kind: 'unreachable'; reason: string };

type CacheEntry = { result: RobotsFetch; fetchedAt: number; ttlMs: number };

const robotsCache = new Map<string, CacheEntry>();

// A guarded read is cached per guard, apart from the unguarded cache: an
// unguarded entry may have followed a redirect the guard would refuse, and a
// guarded refusal is not a verdict the unguarded callers should inherit. Keyed
// on the guard function itself, so a caller shares entries only by passing
// the same function (a module-level one, not an arrow made per call).
const guardedRobotsCaches = new WeakMap<
  RedirectGuard,
  Map<string, CacheEntry>
>();

function robotsCacheFor(onRedirect?: RedirectGuard): Map<string, CacheEntry> {
  if (!onRedirect) return robotsCache;
  let cache = guardedRobotsCaches.get(onRedirect);
  if (!cache) {
    cache = new Map();
    guardedRobotsCaches.set(onRedirect, cache);
  }
  return cache;
}

// The crawler runs as short-lived cron processes, where every pass starts with
// an empty cache. The API process is long-lived and also evaluates robots.txt
// (admin probes, price checks), so entries expire rather than living for the
// life of the process: an edit a site makes is in force within the hour.
const ROBOTS_CACHE_TTL_MS = 60 * 60 * 1000;

// How long a guarded read keeps an unreachable answer. A guarded read runs in
// the long-lived API on a URL an admin is working with now, so a timeout or a
// refused redirect is not replayed for an hour. It is still kept for a minute,
// so the pages one probe or guide read tries next reuse it rather than asking
// the site again with no gap between the requests.
const GUARDED_UNREACHABLE_TTL_MS = 60 * 1000;

// robots.txt is a small static file on the same host we're about to crawl, so a
// slow one signals a sick origin rather than a big payload. Bounded because this
// runs before every platform fetch and outside their deadline budgets (#1199).
const ROBOTS_TIMEOUT_MS = 10_000;

// A site can otherwise stall a nightly pass past its deadline budget: a handful
// of venues asking for `Crawl-delay: 300` would blow the run (the #1199 class of
// problem). We never pace faster than a site asks, so a site asking for more
// than this is skipped for the run instead (see `resolveCrawlDelayMs`).
export const CRAWL_DELAY_CAP_MS = 30_000;

// The crawl rules' 3 s floor, declared once in @concert-crawl/types and
// re-exported here so existing crawler-core imports keep working.
export { MIN_CRAWL_DELAY_MS };

/**
 * The product tokens Anthropic documents for its crawlers. Page text that a
 * site has closed to these goes nowhere near the LLM extractor: we send it to
 * Claude, so a rule written for Claude is a rule about our use (#1295 made
 * this call for one venue; `isAiUseAllowed` makes it for every venue).
 */
export const AI_USER_AGENTS = [
  'ClaudeBot',
  'Claude-User',
  'Claude-SearchBot',
  'Claude-Web',
  'anthropic-ai',
] as const;

function getDomain(url: string): string {
  return new URL(url).origin;
}

type Rule = { allow: boolean; path: string };

type Group = {
  agents: string[];
  rules: Rule[];
  delaySec: number | null;
  // Cloudflare's `Content-Signal:` directive, e.g. `ai-input=no`.
  contentSignals: Map<string, string>;
};

// Seconds, possibly fractional. Anything unparseable or negative is treated as
// absent rather than as zero — a malformed directive must never make us faster.
function parseDelaySeconds(raw: string): number | null {
  if (raw === '') return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return null;
  return value;
}

// RFC 9309 product tokens carry no version, but sites do write `User-agent:
// ConcertCrawl/1.0`. Compare both sides stripped so such a group still matches.
function productToken(agent: string): string {
  return agent.trim().split('/')[0]?.trim().toLowerCase() ?? '';
}

// RFC 9309 ends a line at the first `#`, wherever it falls, so
// `Crawl-delay: 10 # seconds` states 10 seconds rather than nothing.
function stripInlineComment(line: string): string {
  return line.split('#')[0]?.trim() ?? '';
}

function parseContentSignals(raw: string): Map<string, string> {
  const signals = new Map<string, string>();
  for (const pair of raw.split(',')) {
    const [key, value] = pair
      .split('=')
      .map((part) => part.trim().toLowerCase());
    if (key && value) signals.set(key, value);
  }
  return signals;
}

/**
 * Splits robots.txt into its groups.
 *
 * Group semantics follow RFC 9309: consecutive `User-agent:` lines accumulate
 * into one group, the group's directives start at the first non-`User-agent:`
 * line, and a `User-agent:` line after directives opens the next group. Blank
 * lines and comment lines end nothing: a Disallow separated from its
 * `User-agent:` by a blank line still applies.
 */
function parseGroups(text: string): Group[] {
  const groups: Group[] = [];
  let current: Group | null = null;
  let sawDirective = false;

  for (const raw of text.split('\n').map((line) => line.trim())) {
    // Checked before the comment strip: a comment-only line must not look like
    // the blank line that ends a group.
    if (raw.startsWith('#')) continue;
    const line = stripInlineComment(raw);

    if (line === '') continue;

    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.substring(0, colon).trim().toLowerCase();
    const value = line.substring(colon + 1).trim();

    if (key === 'user-agent') {
      // A `User-agent:` after this group's directives opens a new group.
      if (current === null || sawDirective) {
        current = {
          agents: [],
          rules: [],
          delaySec: null,
          contentSignals: new Map(),
        };
        groups.push(current);
        sawDirective = false;
      }
      current.agents.push(productToken(value));
      continue;
    }

    if (current === null) continue;
    // RFC 9309 §2.2.4: records we don't know (Sitemap, Host, ...) must not
    // affect grouping, so only a group member ends the run of User-agents.
    if (!GROUP_MEMBER_KEYS.has(key)) continue;
    sawDirective = true;

    if (key === 'allow' || key === 'disallow') {
      // An empty path matches nothing (`Disallow:` with no value allows all).
      if (value !== '')
        current.rules.push({ allow: key === 'allow', path: value });
    } else if (key === 'crawl-delay') {
      // First valid value per group wins, so a later malformed or duplicate
      // directive can't override a delay we already agreed to.
      current.delaySec ??= parseDelaySeconds(value);
    } else if (key === 'content-signal') {
      for (const [signal, setting] of parseContentSignals(value)) {
        current.contentSignals.set(signal, setting);
      }
    }
  }

  return groups;
}

/**
 * The groups that apply to an agent: every group naming its product token,
 * combined (RFC 9309 §2.2.1), or failing that every `*` group, combined. A
 * group written for us replaces the wildcard groups outright, so one that
 * grants us `Allow: /` alongside a wildcard `Disallow: /` is an exemption.
 */
function groupsFor(groups: Group[], userAgent: string): Group[] {
  const token = productToken(userAgent);
  const specific = groups.filter((group) => group.agents.includes(token));
  if (specific.length > 0) return specific;
  return groups.filter((group) => group.agents.includes('*'));
}

// RFC 9309 §2.2.2 compares paths after percent-decoding: an escaped
// unreserved character (`%62` for `b`) is the same path as the literal one,
// so it is decoded, while an escaped reserved character (`%2F`) keeps its
// meaning and stays escaped, upper-cased so `%2f` and `%2F` compare equal.
// Non-ASCII in a rule is encoded the way `URL` encodes it in a target.
function normalizePath(path: string): string {
  // `u` so a character outside the BMP is one match, not two surrogate
  // halves that encodeURIComponent would throw on. A lone surrogate (invalid
  // UTF-16) still can't be encoded and becomes U+FFFD, which matches nothing
  // a URL produces.
  const encoded = path.replace(/[^\x21-\x7e]/gu, (char) => {
    try {
      return encodeURIComponent(char);
    } catch {
      return '%EF%BF%BD';
    }
  });
  return encoded.replace(/%([0-9a-fA-F]{2})/g, (_match, hex: string) => {
    const char = String.fromCharCode(parseInt(hex, 16));
    return /[A-Za-z0-9\-._~]/.test(char) ? char : `%${hex.toUpperCase()}`;
  });
}

// Directives that belong to a group. Anything else is ignored for grouping.
const GROUP_MEMBER_KEYS = new Set([
  'allow',
  'disallow',
  'crawl-delay',
  'content-signal',
]);

// Matches `target` against a rule body split on `*`, in linear time. A regex
// built from `.*` runs can backtrack exponentially on a hostile rule, and
// this runs synchronously. Each literal piece is matched at its leftmost
// possible position, which is always safe for `*`-only patterns.
function wildcardMatches(
  pieces: string[],
  target: string,
  anchored: boolean,
): boolean {
  const first = pieces[0] ?? '';
  if (!target.startsWith(first)) return false;
  if (pieces.length === 1) return !anchored || target === first;
  const last = pieces[pieces.length - 1] ?? '';
  const end = anchored ? target.length - last.length : target.length;
  if (end < first.length) return false;
  let pos = first.length;
  for (const piece of pieces.slice(1, -1)) {
    const found = target.indexOf(piece, pos);
    if (found === -1 || found + piece.length > end) return false;
    pos = found + piece.length;
  }
  if (anchored) return target.endsWith(last) && end >= pos;
  return target.indexOf(last, pos) !== -1;
}

// The length a rule's path counts for in longest-match precedence, and whether
// it matches. `*` matches any run of characters and a trailing `$` anchors the
// end, per RFC 9309 §2.2.3.
function ruleMatches(rulePath: string, target: string): boolean {
  const anchored = rulePath.endsWith('$');
  const body = normalizePath(anchored ? rulePath.slice(0, -1) : rulePath);
  return wildcardMatches(body.split('*'), normalizePath(target), anchored);
}

// A rule's length for precedence, ignoring trailing wildcards that match
// nothing extra: `/events*` and `/events*$` cover exactly the URLs `/events`
// does, so they must not outrank an equivalent Allow (RFC 9309 §2.2.2).
function precedenceLength(rulePath: string): number {
  let path = normalizePath(rulePath);
  if (path.endsWith('*$')) path = path.slice(0, -1);
  while (path.endsWith('*')) path = path.slice(0, -1);
  return path.length;
}

/**
 * RFC 9309 §2.2.2: the most specific (longest) matching rule wins, and on a
 * tie between an Allow and a Disallow, Allow wins. No matching rule = allowed.
 * `/robots.txt` itself is always allowed.
 */
function isPathAllowed(rules: Rule[], target: string): boolean {
  if (target === '/robots.txt') return true;
  // Precedence compares normalized lengths, so percent-encoding a character
  // can't lengthen a rule past one it should lose to.
  let best: { allow: boolean; length: number } | null = null;
  for (const rule of rules) {
    if (!ruleMatches(rule.path, target)) continue;
    const length = precedenceLength(rule.path);
    if (
      best === null ||
      length > best.length ||
      (length === best.length && rule.allow)
    ) {
      best = { allow: rule.allow, length };
    }
  }
  return best?.allow ?? true;
}

function pathOf(url: string): string {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
}

// The guarded path (`onRedirect`) follows redirects itself, so it counts
// hops itself. Twenty is fetch's own limit, which the plain path uses, so a
// guarded check and the crawl give up on the same chain.
const ROBOTS_MAX_REDIRECTS = 20;

// RFC 9309 §2.5: a crawler must parse at least the first 500 KiB of a
// robots.txt and may ignore the rest. The cap keeps an oversized response
// from being buffered whole.
export const ROBOTS_MAX_BYTES = 500 * 1024;

/** The body as text, cut at `ROBOTS_MAX_BYTES`; the rest is never read. */
async function readCapped(response: Response): Promise<string> {
  // A stand-in Response with no stream (tests) is read whole.
  if (!response.body) return response.text();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const room = ROBOTS_MAX_BYTES - total;
    if (value.byteLength >= room) {
      chunks.push(value.subarray(0, room));
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  const decoder = new TextDecoder();
  return (
    chunks.map((chunk) => decoder.decode(chunk, { stream: true })).join('') +
    decoder.decode()
  );
}

/**
 * GET `robotsUrl`, passing each redirect target through `onRedirect` before
 * it is requested. A throw from `onRedirect` refuses the hop, and the caller
 * reads it as an unreachable robots.txt.
 */
async function fetchGuarded(
  robotsUrl: string,
  userAgent: string,
  onRedirect: RedirectGuard,
): Promise<Response> {
  const signal = AbortSignal.timeout(ROBOTS_TIMEOUT_MS);
  let currentUrl = robotsUrl;
  for (let hop = 0; ; hop++) {
    const response = await fetch(currentUrl, {
      headers: { 'User-Agent': userAgent },
      redirect: 'manual',
      signal,
    });
    const location = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !location) {
      return response;
    }
    await response.body?.cancel().catch(() => undefined);
    if (hop >= ROBOTS_MAX_REDIRECTS) {
      throw new Error(`Too many redirects fetching ${robotsUrl}`);
    }
    const next = new URL(location, currentUrl).toString();
    await onRedirect(next);
    currentUrl = next;
  }
}

/** Checks a redirect target before it is requested; throw to refuse it. */
export type RedirectGuard = (url: string) => Promise<void> | void;

async function fetchRobotsTxt(
  domain: string,
  userAgent: string,
  onRedirect?: RedirectGuard,
): Promise<RobotsFetch> {
  const cache = robotsCacheFor(onRedirect);
  const cacheKey = `${domain}::${userAgent}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < cached.ttlMs) {
    return cached.result;
  }

  const robotsUrl = `${domain}/robots.txt`;
  let result: RobotsFetch;
  try {
    const response = onRedirect
      ? await fetchGuarded(robotsUrl, userAgent, onRedirect)
      : await fetch(robotsUrl, {
          headers: { 'User-Agent': userAgent },
          signal: AbortSignal.timeout(ROBOTS_TIMEOUT_MS),
        });
    if (response.ok) {
      result = { kind: 'text', text: await readCapped(response) };
    } else if (
      response.status >= 400 &&
      response.status < 500 &&
      response.status !== 429
    ) {
      // A 429 is the server telling us to back off, not that the file doesn't
      // exist, so it joins the 5xx family below rather than this one.
      result = { kind: 'none', status: response.status };
    } else {
      result = { kind: 'unreachable', reason: `HTTP ${response.status}` };
    }
    if (!response.ok) await response.body?.cancel().catch(() => undefined);
  } catch (err) {
    result = { kind: 'unreachable', reason: String(err) };
  }

  if (result.kind !== 'text') {
    console.log(
      JSON.stringify({
        event:
          result.kind === 'none' ? 'robots.unavailable' : 'robots.unreachable',
        url: robotsUrl,
        ...(result.kind === 'none'
          ? { status: result.status }
          : { reason: result.reason }),
      }),
    );
  }

  cache.set(cacheKey, {
    result,
    fetchedAt: Date.now(),
    ttlMs:
      onRedirect && result.kind === 'unreachable'
        ? GUARDED_UNREACHABLE_TTL_MS
        : ROBOTS_CACHE_TTL_MS,
  });
  return result;
}

/**
 * A run that should not happen today, through no fault of the venue: its
 * robots.txt could not be reached, or it asks for a longer gap between
 * requests than one run can keep. Thrown by adapters so `crawlVenue` records
 * a skipped run instead of a failure that counts toward pausing the venue.
 */
export class CrawlSkipError extends Error {
  constructor(
    message: string,
    /** Which of the two skips this is, for the run's recorded reason. */
    public readonly reason: 'robots_unreachable' | 'robots_crawl_delay',
  ) {
    super(message);
    this.name = 'CrawlSkipError';
  }
}

/**
 * Throws `CrawlSkipError` when robots.txt for `url` is unreachable, and
 * returns whether the URL is allowed otherwise. For adapters, which turn a
 * `false` into their own disallowed error.
 */
export async function isAllowedOrSkip(
  url: string,
  userAgent: string,
  options: { onRedirect?: RedirectGuard | undefined } = {},
): Promise<boolean> {
  const verdict = await checkRobots(url, userAgent, options);
  if (verdict.status === 'unreachable') {
    throw new CrawlSkipError(
      `robots.txt unreachable for ${url} (${verdict.reason}); not crawled`,
      'robots_unreachable',
    );
  }
  return verdict.status === 'allowed';
}

export type RobotsVerdict =
  | { status: 'allowed' }
  | { status: 'disallowed' }
  | { status: 'unreachable'; reason: string };

/**
 * Whether `userAgent` may fetch `url`, with the reason when it may not. A
 * robots.txt we could not reach is a `unreachable` verdict, never an allow.
 *
 * `onRedirect` is for a caller fetching a URL it was handed rather than one
 * it trusts: each redirect target passes through it before it is requested,
 * and a refused hop reads as `unreachable`. Each guard has its own cache, so a
 * guarded check never reads an entry an unguarded fetch wrote, or the reverse.
 */
export async function checkRobots(
  url: string,
  userAgent: string,
  options: { onRedirect?: RedirectGuard | undefined } = {},
): Promise<RobotsVerdict> {
  const domain = getDomain(url);
  const robots = await fetchRobotsTxt(domain, userAgent, options.onRedirect);

  if (robots.kind === 'unreachable') {
    return { status: 'unreachable', reason: robots.reason };
  }
  if (robots.kind === 'none') return { status: 'allowed' };

  const rules = groupsFor(parseGroups(robots.text), userAgent).flatMap(
    (group) => group.rules,
  );
  const allowed = isPathAllowed(rules, pathOf(url));
  console.log(
    JSON.stringify({
      event: allowed ? 'robots.allowed' : 'robots.denied',
      url,
      domain,
    }),
  );
  return allowed ? { status: 'allowed' } : { status: 'disallowed' };
}

/** `checkRobots` as a yes/no: anything but an explicit allow is a no. */
export async function isAllowed(
  url: string,
  userAgent: string,
  options: { onRedirect?: RedirectGuard | undefined } = {},
): Promise<boolean> {
  return (await checkRobots(url, userAgent, options)).status === 'allowed';
}

/**
 * Whether a page's text may be sent to an AI model, judged by the site's own
 * robots.txt: no group that applies to an Anthropic crawler (its own, or `*`
 * when it has none) disallows the path,
 * and no group that applies to us states `Content-Signal: ai-input=no`.
 *
 * Fetched as `userAgent` (ourselves) and read on the same cache as the
 * `isAllowed` gate, so this costs no extra request.
 */
export async function isAiUseAllowed(
  url: string,
  userAgent: string,
): Promise<boolean> {
  const robots = await fetchRobotsTxt(getDomain(url), userAgent);
  if (robots.kind === 'unreachable') return false;
  if (robots.kind === 'none') return true;

  const groups = parseGroups(robots.text);
  const target = pathOf(url);

  // Each agent gets the same precedence the crawl gate uses: its own groups,
  // or the wildcard groups when it has none. A site that disallows `*` and
  // exempts only ConcertCrawl has not exempted Claude.
  for (const agent of AI_USER_AGENTS) {
    const rules = groupsFor(groups, agent).flatMap((group) => group.rules);
    if (!isPathAllowed(rules, target)) return false;
  }

  const signalled = groupsFor(groups, userAgent).some(
    (group) => group.contentSignals.get('ai-input') === 'no',
  );
  return !signalled;
}

/**
 * The site's own requested spacing between requests, in milliseconds, or null
 * when it doesn't state one.
 *
 * Reuses the robots.txt cache, so calling this after the `isAllowed` gate that
 * already ran for the same host and user-agent costs no extra network request.
 * The cache is keyed on both, so a differing user-agent refetches.
 * `onRedirect` guards each robots.txt redirect as in `checkRobots`, on that
 * guard's own cache.
 */
export async function getCrawlDelayMs(
  url: string,
  userAgent: string,
  options: { onRedirect?: RedirectGuard | undefined } = {},
): Promise<number | null> {
  const robots = await fetchRobotsTxt(
    getDomain(url),
    userAgent,
    options.onRedirect,
  );
  if (robots.kind !== 'text') return null;

  const groups = parseGroups(robots.text);
  const token = productToken(userAgent);
  const firstDelay = (matching: Group[]): number | null =>
    matching.find((group) => group.delaySec !== null)?.delaySec ?? null;
  // Deliberately looser than `groupsFor`'s precedence: a wildcard delay still
  // applies when our own group states none. Over-honouring a pacing request
  // only ever makes us slower, so the strict RFC reading buys nothing here and
  // would make us faster than a site plainly asked for.
  const seconds =
    firstDelay(groups.filter((group) => group.agents.includes(token))) ??
    firstDelay(groups.filter((group) => group.agents.includes('*')));
  if (seconds === null) return null;

  // Ceil, not round: rounding a fractional value down would leave us fractionally
  // faster than the site asked for, which is the one direction we never go.
  return Math.ceil(seconds * 1000);
}

/**
 * Reconciles our own per-venue pacing with what the site asked for, or null
 * when the site asked for more than one run can honour.
 *
 * `max` because we never speed up on the strength of a site permitting it. A
 * site `Crawl-delay` above the cap returns null and the caller skips the venue
 * for the run: pacing it at the cap would be faster than it asked. Our own
 * per-venue delay above the cap is our choice, so that one is simply capped.
 */
export function resolveCrawlDelayMs(
  venueDelayMs: number,
  robotsDelayMs: number | null,
  context: { venueId?: string; url?: string } = {},
): number | null {
  if (robotsDelayMs !== null && robotsDelayMs > CRAWL_DELAY_CAP_MS) {
    console.log(
      JSON.stringify({
        event: 'robots.crawl_delay_exceeds_cap',
        ...context,
        requestedMs: robotsDelayMs,
        capMs: CRAWL_DELAY_CAP_MS,
      }),
    );
    return null;
  }

  return Math.min(
    Math.max(venueDelayMs, robotsDelayMs ?? 0, MIN_CRAWL_DELAY_MS),
    CRAWL_DELAY_CAP_MS,
  );
}
