import { startApiTimer, type ApiTimer } from './perf/timing';
import { parseRetryAfterSeconds } from './retry-after';

const API_URL = process.env['NEXT_PUBLIC_API_URL'] ?? 'http://localhost:3001';
/**
 * The shared-secret header the API trusts from this server: `x-service-key`
 * set to INTERNAL_API_SECRET, or nothing when the secret is unset. Server-side
 * only — the secret is undefined in the browser bundle (not NEXT_PUBLIC_). Lets
 * the API allow Next.js SSR calls without a user token, and vouches for a
 * forwarded visitor IP. Read per call, never logged.
 */
export function serviceKeyHeaders(): Record<string, string> {
  const serviceKey = process.env['INTERNAL_API_SECRET'];
  return serviceKey ? { 'x-service-key': serviceKey } : {};
}

/**
 * The header an anonymous catalog read carries instead of `x-service-key`:
 * the same secret, read by nothing on the API but the public-read rate
 * limiter. Every visitor's cached catalog read leaves from this server's
 * addresses, so without it they would all share one per-IP budget. It never
 * changes what a route answers, which is what keeps the cache anonymous.
 * Server-side only, like `serviceKeyHeaders`.
 */
export function catalogReadKeyHeaders(): Record<string, string> {
  const serviceKey = process.env['INTERNAL_API_SECRET'];
  return serviceKey ? { 'x-catalog-read-key': serviceKey } : {};
}

export interface ZodIssue {
  path: (string | number)[];
  message: string;
}

export class ApiError extends Error {
  // `code` carries the API's optional discriminator (e.g.
  // 'precondition_failed' on 409s from the admin contests resolve/defer
  // routes). Callers that want to brand-narrow the failure use this
  // instead of substring-matching `message`. Optional so legacy throw
  // sites that don't pass it stay valid.
  //
  // `zodIssues` carries the flattened issue list when a 400 comes from
  // Hono's zValidator (body shape: { success: false, error: { issues: [...] } }).
  // Callers that need field-level errors (e.g. mapping a cross-field
  // refine to a specific form input) read this instead of the message.
  //
  // `reason` carries the crew-invite dead-link discriminator on a 404
  // ('unknown' | 'expired' | 'revoked'). That body has no `error` field at
  // all, so without this the landing could not tell an expired link from a
  // retired one. Kept a plain string here; call sites narrow it themselves.
  //
  // `field` carries the input a hand-rolled 400 names (e.g. the admin venue
  // route's browser-mode guard sends `field: 'crawlWaitForSelector'`), so a
  // form can mark that input instead of showing a generic error (#1344).
  // Last in the parameter list so no existing throw site changes.
  //
  // `body` is the whole error body, for a refusal that carries data beside its
  // message (the venue delete guard's 409 sends `{pastShows, watchers}`).
  // Unknown on purpose: the caller narrows it itself.
  //
  // `retryAfterSeconds` is the 429's `Retry-After`, read on a 429 so a
  // rate-limited caller can name the wait (missing or unusable: the full hour).
  // Undefined on any other status.
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    public readonly zodIssues?: ZodIssue[],
    public readonly reason?: string,
    public readonly field?: string,
    public readonly body?: unknown,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

// Narrow the zValidator 400 body's `error` field to a Zod issue list.
// zValidator serializes a ZodError as { issues: [{ path, message, ... }] };
// anything else (a plain string error from an app route) yields undefined.
// Pure runtime type-guards (Record<string, unknown> index access) — no casts.
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isZodIssue(value: unknown): value is ZodIssue {
  if (!isRecord(value)) return false;
  const { path, message } = value;
  return (
    Array.isArray(path) &&
    path.every(
      (segment) => typeof segment === 'string' || typeof segment === 'number',
    ) &&
    typeof message === 'string'
  );
}

function parseZodIssues(error: unknown): ZodIssue[] | undefined {
  if (!isRecord(error)) return undefined;
  const { issues } = error;
  if (!Array.isArray(issues)) return undefined;
  const parsed = issues.filter(isZodIssue);
  return parsed.length > 0 ? parsed : undefined;
}

async function request<T>(
  path: string,
  token: string | null,
  options: RequestInit = {},
): Promise<T> {
  const authHeaders: Record<string, string> = token
    ? { Authorization: `Bearer ${token}` }
    : {};
  const serviceHeaders = serviceKeyHeaders();

  const timer = startApiTimer(options.method ?? 'GET', path, token !== null);
  try {
    return await readResponse<T>(
      await fetch(`${API_URL}${path}`, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
          ...serviceHeaders,
          ...options.headers,
        },
      }),
      timer,
    );
  } finally {
    timer.done();
  }
}

/**
 * A read with NO identity: no `Authorization`, and no `x-service-key` either
 * (the key vouches for this server, so an answer fetched with it could differ
 * from an anonymous visitor's). It does carry `catalogReadKeyHeaders`, which
 * only exempts it from the API's per-IP limits. It is the only way into the
 * shared catalog cache (lib/catalog-cache.ts), which is why it lives beside `request()` and not
 * behind an option on it: a flag could be passed true by mistake, a separate
 * function cannot.
 */
export async function anonymousRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const timer = startApiTimer('GET', path, false);
  try {
    return await readResponse<T>(
      await fetch(`${API_URL}${path}`, {
        ...options,
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...catalogReadKeyHeaders(),
          ...options.headers,
        },
      }),
      timer,
    );
  } finally {
    timer.done();
  }
}

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

/**
 * Tells `listener` whenever an API call answers 401, from `request()` and from
 * `adminFetch()`. Only the admin shell listens (its signed-out overlay), so a
 * 401 on a consumer page, or on the server where nothing listens, does
 * nothing. Returns the unsubscribe.
 */
export function onApiUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function reportUnauthorized(res: Response): void {
  if (res.status !== 401) return;
  for (const listener of unauthorizedListeners) {
    // One listener's failure must not stop the others, or the caller's own
    // handling of the response.
    try {
      listener();
    } catch {
      // Nothing to do: a listener is a notification, not part of the request.
    }
  }
}

/**
 * `fetch` for the admin calls that do not go through `apiClient` (the same-origin
 * admin routes, the multipart uploads): identical to `fetch`, but a 401 reaches
 * the same listeners, so no admin surface misses a session that ended.
 */
export async function adminFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const res = await fetch(input, init);
  reportUnauthorized(res);
  return res;
}

const retryAfterFor = (res: Response): number | undefined =>
  res.status === 429
    ? parseRetryAfterSeconds(res.headers.get('Retry-After'))
    : undefined;

async function readResponse<T>(res: Response, timer: ApiTimer): Promise<T> {
  timer.headers(res.status);
  reportUnauthorized(res);

  // 204 No Content — no body to parse; return undefined as T. The admin
  // mark-available endpoint uses this status; callers that care receive
  // `undefined`, callers that don't (the common case) ignore it.
  if (res.status === 204) {
    return undefined as T;
  }

  // Guard against non-JSON responses (e.g. plain-text 500 from the server)
  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new ApiError(
      res.status,
      `Request failed with status ${res.status}`,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      retryAfterFor(res),
    );
  }

  // Parse as `unknown` and narrow with the runtime guard rather than casting
  // to a shape TypeScript can't verify. `error` is a string from app routes or
  // a serialized ZodError ({ issues: [...] }) from Hono's zValidator on 400;
  // `code` is an optional discriminator some routes send so clients can brand-
  // narrow failure modes (e.g. contests resolve/defer 'precondition_failed').
  const body: unknown = await res.json();
  const record = isRecord(body) ? body : {};
  const success = record['success'] === true;
  const errorField = record['error'];
  const codeField =
    typeof record['code'] === 'string' ? record['code'] : undefined;
  const reasonField =
    typeof record['reason'] === 'string' ? record['reason'] : undefined;
  const fieldName =
    typeof record['field'] === 'string' ? record['field'] : undefined;

  if (!res.ok || !success) {
    const zodIssues = parseZodIssues(errorField);
    // When `error` is a zValidator ZodError object rather than a string, fall
    // back to the first issue's message so callers that surface `message`
    // directly still see the real validation reason instead of a generic code.
    const message =
      typeof errorField === 'string'
        ? errorField
        : (zodIssues?.[0]?.message ??
          `Request failed with status ${res.status}`);
    throw new ApiError(
      res.status,
      message,
      codeField,
      zodIssues,
      reasonField,
      fieldName,
      body,
      retryAfterFor(res),
    );
  }

  // The success payload's shape is the caller's generic T; the API client
  // can't statically verify it, so this is the one unavoidable boundary cast.
  return record['data'] as T;
}

export const apiClient = {
  // `options` carries an AbortSignal for a read a newer one supersedes.
  get: <T>(path: string, token: string, options?: RequestInit) =>
    request<T>(path, token, options),

  // `options` carries e.g. `keepalive` for a write that must outlive the page.
  post: <T>(
    path: string,
    token: string,
    data: unknown,
    options?: RequestInit,
  ) =>
    request<T>(path, token, {
      ...options,
      method: 'POST',
      body: JSON.stringify(data),
    }),

  patch: <T>(path: string, token: string, data: unknown) =>
    request<T>(path, token, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  put: <T>(path: string, token: string, data?: unknown) =>
    request<T>(
      path,
      token,
      data !== undefined
        ? { method: 'PUT', body: JSON.stringify(data) }
        : { method: 'PUT' },
    ),

  delete: <T>(path: string, token: string) =>
    request<T>(path, token, { method: 'DELETE' }),
};

// publicApiClient — for unauthenticated public endpoints (events, venues)
export const publicApiClient = {
  // `options` exists for server components, where Next.js applies its own
  // caching to bare `fetch` calls. A caller whose data must not be frozen for
  // the life of the build passes `next` or `cache` through to say so.
  get: <T>(path: string, options?: RequestInit) =>
    request<T>(path, null, options),
};
