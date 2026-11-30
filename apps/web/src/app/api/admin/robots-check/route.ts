import { auth } from '@/lib/auth';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { isRole } from '@concert-crawl/types';

const API_URL = process.env['NEXT_PUBLIC_API_URL'] ?? 'http://localhost:3001';

/** The API's own robots.txt fetch is bounded at 10s; this leaves it room. */
const UPSTREAM_TIMEOUT_MS = 20_000;

/**
 * The Add Venue chip's robots.txt check. It forwards to the API's
 * `/v1/admin/venues/robots-check`, which refuses anything but a public
 * http(s) website before fetching, rather than fetching the typed URL from
 * this server itself: one guarded fetch, and only an admin can ask for it.
 */
export async function GET(request: NextRequest) {
  const { getToken, sessionClaims } = await auth();
  const token = await getToken();
  if (!token) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const role = isRole(sessionClaims?.metadata?.role)
    ? sessionClaims.metadata.role
    : null;
  if (role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const rawUrl = request.nextUrl.searchParams.get('url') ?? '';
  try {
    const upstream = await fetch(
      `${API_URL}/v1/admin/venues/robots-check?url=${encodeURIComponent(rawUrl)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      },
    );
    const body: unknown = await upstream.json().catch(() => null);
    return NextResponse.json(body, { status: upstream.status });
  } catch (err) {
    console.error('robots-check: the API did not answer', err);
    return NextResponse.json(
      { error: 'Could not reach the API' },
      { status: 502 },
    );
  }
}
