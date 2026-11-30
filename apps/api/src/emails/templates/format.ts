// Shared formatting helpers for template modules.

// User-supplied labels (e.g. gifter names) can carry newlines/control chars
// that spoof extra lines in the plain-text rendering — collapse them once so
// both HTML and text use the same clean value.
export const sanitizeInlineText = (value: string): string =>
  value
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// ── show date and time labels ────────────────────────────────
// events.date is a Denver-local calendar date (YYYY-MM-DD) and
// events.show_time a Denver-local wall clock ('HH:MM:SS'), so neither is
// zone-converted: the date is read as a plain calendar date in UTC.
const parseYmd = (ymd: string): Date | null => {
  const parsed = Date.parse(`${ymd}T00:00:00Z`);
  return Number.isNaN(parsed) ? null : new Date(parsed);
};

const dateParts = (date: Date, options: Intl.DateTimeFormatOptions) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    ...options,
  }).formatToParts(date);
  return (type: string): string =>
    parts.find((entry) => entry.type === type)?.value ?? '';
};

/** '2026-11-17' -> 'Tue, Nov 17'. */
export const formatShowDate = (ymd: string): string => {
  const date = parseYmd(ymd);
  if (date === null) return ymd;
  const part = dateParts(date, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  return `${part('weekday')}, ${part('month')} ${part('day')}`;
};

/** '20:00:00' -> '8 PM', '19:30:00' -> '7:30 PM'; null when absent or unreadable. */
export const formatShowTime = (hms: string | null): string | null => {
  if (hms === null) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(hms);
  if (match === null) return null;
  const hour = Number(match[1]);
  const minute = match[2];
  if (hour > 23 || Number(minute) > 59) return null;
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return minute === '00'
    ? `${hour12} ${suffix}`
    : `${hour12}:${minute} ${suffix}`;
};

/** ('2026-11-16', '2026-11-22') -> 'Nov 16–22'; across months 'Nov 28–Dec 4'. */
export const formatWeekRange = (startYmd: string, endYmd: string): string => {
  const start = parseYmd(startYmd);
  const end = parseYmd(endYmd);
  if (start === null || end === null) return `${startYmd}–${endYmd}`;
  const from = dateParts(start, { month: 'short', day: 'numeric' });
  const to = dateParts(end, { month: 'short', day: 'numeric' });
  return from('month') === to('month')
    ? `${from('month')} ${from('day')}–${to('day')}`
    : `${from('month')} ${from('day')}–${to('month')} ${to('day')}`;
};
