import type {
  EventsQueryKey,
  Crew,
  CrewDetail,
  CrewInvite,
  CrewShow,
  CrewSummary,
  PublicCrewInvite,
} from '@concert-crawl/types';
import { ApiError, apiClient } from './api';
import { buildEventsApiParams, type BrowseParams } from './events-api-params';

/**
 * The 409 code on join when the crew filled up between the landing render and
 * the tap. Re-exported from the wire contract so the landing reads the same
 * spelling the API sends.
 */
export { CREW_FULL_CODE } from '@concert-crawl/types';

/** True when the API refused a crew name over the words in it. */
export const isNameRefusal = (err: unknown): boolean =>
  err instanceof ApiError && err.code === 'name_not_allowed';

/** The three dead-link outcomes the invite endpoints answer 404 with. */
export type CrewInviteDeadReason = 'unknown' | 'expired' | 'revoked';

/** Narrows `ApiError.reason`, which is a plain string on the wire. */
export const isCrewInviteDeadReason = (
  value: unknown,
): value is CrewInviteDeadReason =>
  value === 'unknown' || value === 'expired' || value === 'revoked';

export interface CrewJoinResult {
  crewId: string;
  joined: boolean;
  alreadyMember: boolean;
}

interface CrewsListResponse {
  crews: CrewSummary[];
}

interface CrewCreateResponse {
  crew: CrewSummary;
}

interface CrewShowsResponse {
  shows: CrewShow[];
}

export async function fetchCrews(token: string): Promise<CrewSummary[]> {
  const data = await apiClient.get<CrewsListResponse>('/v1/crews', token);
  return data.crews;
}

/**
 * The client mints the crew id so the create sheet can draw the real patch
 * before the row exists: the artwork is seeded from `(id, patchSalt)`, so a
 * server-assigned id would mean previewing one crew and creating a different
 * looking one.
 */
export async function createCrew(
  token: string,
  crew: { id: string; name: string },
): Promise<CrewSummary> {
  const data = await apiClient.post<CrewCreateResponse>(
    '/v1/crews',
    token,
    crew,
  );
  return data.crew;
}

/** The crew home payload. Throws `ApiError` 403 for a non-member. */
export async function fetchCrew(
  token: string,
  crewId: string,
): Promise<CrewDetail> {
  return apiClient.get<CrewDetail>(`/v1/crews/${crewId}`, token);
}

/**
 * The Browse lens feed. Deliberately the crew home's own upcoming query rather
 * than a filtered `/v1/events`: "shows one of them is going to" is attendance,
 * and attendance is not an attribute of an event the events endpoint could
 * narrow by. Throws `ApiError` 403 for a non-member.
 */
export async function fetchCrewShows(
  token: string,
  crewId: string,
  /** The lens's filter query, from `crewLensFilterQuery`. Empty means none. */
  filterQuery = '',
): Promise<CrewShow[]> {
  const data = await apiClient.get<CrewShowsResponse>(
    `/v1/crews/${crewId}/shows${filterQuery ? `?${filterQuery}` : ''}`,
    token,
  );
  return data.shows;
}

// The four Browse filters a crew lens honours (When, Where, Price, Vibe), as
// the events endpoint's own keys. Search and the scope flags stay Browse's.
const LENS_FILTER_KEYS: readonly EventsQueryKey[] = [
  'from',
  'to',
  'venueSlug',
  'filterPrice',
  'filterVibe',
];

/**
 * The lens feed's filter query, translated from Browse's page URL by the same
 * mapper the events list uses, so the lens and the list read one filter the
 * same way. Empty when no filter is set.
 */
export const crewLensFilterQuery = (params: BrowseParams): string => {
  const full = buildEventsApiParams(params, { limit: 1 });
  const lens = new URLSearchParams();
  for (const key of LENS_FILTER_KEYS) {
    for (const value of full.getAll(key)) lens.append(key, value);
  }
  return lens.toString();
};

/**
 * The invite sheet needs the token in hand before the copy button is tapped:
 * `writeText` after an `await` has already lost the user-activation grant
 * (the #72 lesson), so the link is fetched on open and copied synchronously.
 */
export async function fetchCurrentInvite(
  token: string,
  crewId: string,
): Promise<CrewInvite | null> {
  const data = await apiClient.get<{ invite: CrewInvite | null }>(
    `/v1/crews/${crewId}/invites/current`,
    token,
  );
  return data.invite;
}

export async function mintInvite(
  token: string,
  crewId: string,
): Promise<CrewInvite> {
  const data = await apiClient.post<{ invite: CrewInvite }>(
    `/v1/crews/${crewId}/invites`,
    token,
    {},
  );
  return data.invite;
}

export async function revokeInvite(
  token: string,
  crewId: string,
  inviteId: string,
): Promise<void> {
  await apiClient.post(
    `/v1/crews/${crewId}/invites/${inviteId}/revoke`,
    token,
    {},
  );
}

/**
 * The invite landing's payload. Identity-lite by contract: a name, a patch and
 * a count, and no attendance or member list. Throws `ApiError` 404 carrying
 * `reason` for a dead link — at capacity is NOT dead, it comes back 200 with
 * `isFull` set and the CTA swaps.
 */
export async function resolveInvite(
  token: string,
  inviteToken: string,
): Promise<PublicCrewInvite> {
  const data = await apiClient.get<{ invite: PublicCrewInvite }>(
    `/v1/crew-invites/${encodeURIComponent(inviteToken)}`,
    token,
  );
  return data.invite;
}

/**
 * Joining. `alreadyMember` is a success, not a failure: a forwarded link
 * tapped twice must land on the crew rather than error. Membership holds
 * whenever `joined || alreadyMember`.
 */
export async function joinCrew(
  token: string,
  inviteToken: string,
): Promise<CrewJoinResult> {
  return apiClient.post<CrewJoinResult>(
    `/v1/crew-invites/${encodeURIComponent(inviteToken)}/join`,
    token,
    {},
  );
}

/**
 * Renaming. Keeper-only, and deliberately does NOT touch `patchSalt`: the
 * artwork is the crew's identity and must survive a rename, which is the whole
 * reason the create sheet can promise the name is changeable.
 */
export async function renameCrew(
  token: string,
  crewId: string,
  name: string,
): Promise<Pick<Crew, 'id' | 'name' | 'patchSalt'>> {
  const data = await apiClient.patch<{
    crew: Pick<Crew, 'id' | 'name' | 'patchSalt'>;
  }>(`/v1/crews/${crewId}`, token, { name });
  return data.crew;
}

/**
 * The salt is server-side (`patchSalt + 1`) — the client asks for the next
 * one and never proposes a value, so a candidate it previews is only honest
 * if it is drawn at exactly `patchSalt + 1`.
 */
export async function rerollPatch(
  token: string,
  crewId: string,
): Promise<Pick<Crew, 'id' | 'name' | 'patchSalt'>> {
  const data = await apiClient.post<{
    crew: Pick<Crew, 'id' | 'name' | 'patchSalt'>;
  }>(`/v1/crews/${crewId}/patch/reroll`, token, {});
  return data.crew;
}

/**
 * Leaving is the one call that can come back 409. The code it carries is what
 * selects the confirm's kind — the client never re-derives keeper-ness, so the
 * two sides cannot disagree about whether a handoff is required.
 */
export async function leaveCrew(token: string, crewId: string): Promise<void> {
  await apiClient.post(`/v1/crews/${crewId}/leave`, token, {});
}

export async function handoffCrew(
  token: string,
  crewId: string,
  newKeeperId: string,
): Promise<void> {
  await apiClient.post(`/v1/crews/${crewId}/handoff`, token, { newKeeperId });
}

export async function removeMember(
  token: string,
  crewId: string,
  memberId: string,
): Promise<void> {
  await apiClient.delete(`/v1/crews/${crewId}/members/${memberId}`, token);
}

/**
 * Muting a crew (#1226 PR-7). A mute is the PRESENCE of a row, so the verb
 * carries the state: PUT to mute, DELETE to unmute. It suppresses at write
 * time — a muted crew stops producing bell rows for this user rather than
 * hiding rows already written.
 *
 * Per crew, and independent of push: crew activity is bell-only, so this stays
 * reachable with push switched fully off.
 */
export async function setCrewMuted(
  token: string,
  crewId: string,
  muted: boolean,
): Promise<void> {
  if (muted) {
    await apiClient.put(`/v1/crews/${crewId}/mute`, token, {});
    return;
  }
  await apiClient.delete(`/v1/crews/${crewId}/mute`, token);
}

export async function deleteCrew(token: string, crewId: string): Promise<void> {
  await apiClient.delete(`/v1/crews/${crewId}`, token);
}
