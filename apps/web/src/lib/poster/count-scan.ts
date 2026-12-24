import { serviceKeyHeaders } from '@/lib/api';

/**
 * Counts one opening of a poster's link (`/I/<CODE>`). Sent with the server's
 * own key, which the API requires, so nobody else can write a count. A count is
 * a nicety: a failure is logged and never reaches the person who scanned.
 */
export const countPosterScan = async (code: string): Promise<void> => {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
  try {
    const res = await fetch(`${apiUrl}/v1/auth/scan-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...serviceKeyHeaders() },
      body: JSON.stringify({ code }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      console.warn('[poster] scan not counted', { status: res.status });
    }
  } catch (err) {
    console.warn('[poster] scan not counted', { err });
  }
};
