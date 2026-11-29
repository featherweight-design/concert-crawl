import { auth, requireAdminUser } from '@/lib/auth';
import { apiClient } from '@/lib/api';
import type {
  AdminDailyCosts,
  AdminEmailDelivery,
  AdminSettings,
  AuditLogItem,
  Venue,
} from '@concert-crawl/types';
import { fetchNeedsYouDecisions } from '@/components/admin/shell/needs-you-count';
import { navItem } from '@/components/admin/shell/nav';
import {
  HealthHeader,
  HealthTiles,
} from '@/components/admin/health/HealthTiles';
import { VenueGrid } from '@/components/admin/health/VenueGrid';
import { CostByDay } from '@/components/admin/health/CostByDay';
import { DoneForYou } from '@/components/admin/health/DoneForYou';
import { ArtistSync } from '@/components/admin/health/ArtistSync';
import { SiteCard } from '@/components/admin/health/SiteCard';
import {
  DONE_AUDIT_LIMIT,
  doneForYouRows,
} from '@/components/admin/health/done-for-you';
import {
  artistsTile,
  costTile,
  gridVenuesInNeedsYou,
  groupVenues,
  lastNightWindow,
  missedCrawlAt,
  monthSeries,
  monthTotal,
  monthToDate,
  newFailuresInNeedsYou,
  previousMonth,
  summarizeCrawl,
  type ArtistCounts,
  type HealthStatusRow,
} from '@/components/admin/health/health-model';
import {
  fetchNeedsYouVenueIds,
  fetchNewestNightly,
} from '@/components/admin/health/health-reads';

/**
 * Health (admin 1c-2): `03/health-desktop` and `03/health-mobile`. The tiles'
 * data is the page: when any of it fails, the page throws to `error.tsx`'s
 * Couldn't load. The Needs you count only degrades its own part. The old
 * "Needs attention" triage block is not drawn by either board, so it is not
 * rendered here: Needs you and the venue grid carry that information.
 * 1c-3 adds the budget panel, Done for you, Artists and Email panels.
 */
export default async function AdminHealthPage() {
  await requireAdminUser();
  const { getToken } = await auth();
  const token = await getToken();
  if (!token) return null;

  const now = new Date();
  const month = monthToDate(now);
  const lastMonth = previousMonth(month);
  const costWindowDays = month.dayOfMonth + lastMonth.daysInMonth;
  // Names the endpoint, so error.tsx and Sentry say which load broke the page.
  const load = <T,>(path: string) =>
    apiClient.get<T>(path, token).catch((err: unknown) => {
      console.error(`[admin] Health failed to load ${path}:`, err);
      throw new Error(`Failed to load ${path}`, { cause: err });
    });

  const lastNight = lastNightWindow(now);
  const [
    status,
    venues,
    costs,
    settings,
    artists,
    delivery,
    needsYou,
    done,
    newestNightly,
    venuesInNeedsYou,
  ] = await Promise.all([
    load<HealthStatusRow[]>('/v1/admin/crawl/status'),
    load<Venue[]>('/v1/admin/venues'),
    // The window ends today (MT), so this many days reaches back to the 1st
    // of last month: this month to date, and last month whole for the panel.
    load<AdminDailyCosts>(`/v1/admin/costs/daily?days=${costWindowDays}`),
    load<AdminSettings>('/v1/admin/settings'),
    load<ArtistCounts>('/v1/admin/artists/counts'),
    load<AdminEmailDelivery>('/v1/admin/notifications/delivery'),
    // One count for the summary and the button (G11), so they never disagree.
    fetchNeedsYouDecisions(token).catch((err: unknown) => {
      console.error('[admin] failed to load the Needs you count:', err);
      return null;
    }),
    // Done for you degrades its own panel: a night's log failing to load must
    // not take the tiles down with it.
    apiClient
      .get<AuditLogItem[]>(
        `/v1/admin/audit-log?actor=system&since=${encodeURIComponent(new Date(lastNight.start).toISOString())}&limit=${DONE_AUDIT_LIMIT}`,
        token,
      )
      .catch((err: unknown) => {
        console.error('[admin] failed to load Done for you:', err);
        return null;
      }),
    // The crawl tile's Missed, and the Needs you lines: each degrades alone.
    fetchNewestNightly(token),
    // One unfiltered read: the API loads the whole queue for any ?kind=.
    fetchNeedsYouVenueIds(token),
  ]);

  const groups = groupVenues(status, venues, lastNight);
  // Failing or blocked: the tile and the footer read the same set, so they
  // can never disagree about who is in Needs you.
  const inNeedsYou = venuesInNeedsYou ?? new Set<string>();

  const budgetUsd = settings.llmMonthlyBudgetUsd;
  // Summed from this month's own days, not `costs.totalUsd`: if the API's
  // "today" has crossed midnight into the next month, its window drops the
  // 1st and adds a day of next month, and the total would carry both.
  const series = monthSeries(costs.days, month);
  const mtdUsd = series.reduce((sum, day) => sum + (day.costUsd ?? 0), 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <HealthHeader needsYou={needsYou} href={navItem('needs-you').href} />
      <HealthTiles
        crawl={summarizeCrawl(status, lastNight, venues)}
        artists={artistsTile(artists)}
        cost={{
          month: month.month,
          mtdUsd,
          budgetUsd,
          ...costTile(mtdUsd, budgetUsd, month),
        }}
        settings={settings}
        lastMonthUsd={monthTotal(costs.days, lastMonth)}
        delivery={delivery}
        missedAt={missedCrawlAt(newestNightly, lastNight)}
        newInNeedsYou={newFailuresInNeedsYou(groups.failed, inNeedsYou)}
      />
      <div className="health-columns">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <VenueGrid
            groups={groups}
            crawlRunsHref={navItem('crawl-runs').href}
            inNeedsYou={gridVenuesInNeedsYou(groups, inNeedsYou)}
          />
          <CostByDay
            series={series}
            month={month.month}
            budgetUsd={budgetUsd}
          />
          <DoneForYou
            rows={
              done === null
                ? null
                : doneForYouRows(done, done.length >= DONE_AUDIT_LIMIT)
            }
          />
        </div>
        {/* Artists and Email panels: desktop only (gap G12). */}
        <div
          className="health-desk"
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <ArtistSync counts={artists} artistsHref={navItem('artists').href} />
          <SiteCard delivery={delivery} />
        </div>
      </div>
    </div>
  );
}
