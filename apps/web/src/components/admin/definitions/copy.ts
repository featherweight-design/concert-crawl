// Single source of truth for all admin UI copy

import {
  TRIAGE_NO_SWEEP as NO_SWEEP,
  type AddShowErrorCode,
} from '@concert-crawl/types';

// The crawler's `classifyCrawlError` identifiers, written out for the triage
// panel. Anything unrecognised falls back to the raw identifier rather than
// being swallowed — a new classifier value should read oddly, not vanish.
const TRIAGE_ERROR_CLASS_LABELS: Record<string, string> = {
  bot_detection: 'Bot detection',
  server_error: 'Server error',
  timeout: 'Timed out',
  robots_disallowed: 'Disallowed by robots.txt',
  network_error: 'Network error',
  parse_failure: 'Could not parse the page',
  crawl_error: 'Crawl error',
  llm_quota: 'LLM usage limit',
  llm_rate_limit: 'LLM rate limit or overload',
  unknown: 'Unclassified error',
};

/** 1 → "1st", 12 → "12th", 23 → "23rd". */
const ordinal = (count: number): string => {
  const tens = count % 100;
  const ones = count % 10;
  const suffix =
    tens >= 11 && tens <= 13
      ? 'th'
      : ones === 1
        ? 'st'
        : ones === 2
          ? 'nd'
          : ones === 3
            ? 'rd'
            : 'th';
  return `${count}${suffix}`;
};

const venueCount = (count: number): string =>
  `${count.toLocaleString('en-US')} ${count === 1 ? 'venue' : 'venues'}`;

const showCount = (count: number): string =>
  `${count.toLocaleString('en-US')} ${count === 1 ? 'show' : 'shows'}`;

/**
 * "Ball Arena and its 235 upcoming shows come off the site", "…and its
 * upcoming shows come…" when the count is unknown, and "Ball Arena comes off
 * the site" when it has none.
 */
const offTheSite = (venue: string, upcoming: number | null): string =>
  upcoming === 0
    ? `${venue} comes off the site`
    : upcoming === null
      ? `${venue} and its upcoming shows come off the site`
      : `${venue} and its ${upcoming.toLocaleString('en-US')} upcoming ${upcoming === 1 ? 'show' : 'shows'} come off the site`;

export const ADMIN_COPY = {
  // --- Health (plan row 1c; boards 03-health) ---
  health: {
    title: 'Health',
    summary: (count: number) =>
      count === 0
        ? 'Everything is running. Nothing needs you.'
        : `Everything is running. ${count} ${count === 1 ? 'thing needs' : 'things need'} you, and ${count === 1 ? "it's" : "they're"} already in Needs you.`,
    summaryPhone: (count: number) =>
      `Everything is running · ${count} in Needs you`,
    openNeedsYou: (count: number | null) =>
      count === null ? 'Open Needs you' : `Open Needs you · ${count}`,
    tiles: {
      crawl: {
        label: 'Crawl · last night',
        labelPhone: 'Crawl',
        value: (ok: number, total: number) => `${ok} of ${total}`,
        finished: (time: string, shows: string, added: string) =>
          `Finished ${time} · ${shows} shows, ${added} new`,
        finishedPhone: (time: string, added: string) =>
          `${time} · ${added} new`,
        failed: (count: number) => `${count} failed.`,
        // `03/tiles-in-each-state`: the failures that reached Needs you last
        // night. Only the plural is drawn; the singular is copy-review's.
        newInNeedsYou: (count: number) =>
          count === 1
            ? 'The new failure is in Needs you.'
            : `The ${count} new failures are in Needs you.`,
        noRuns: 'No runs last night.',
        // The nightly never started. The board's cause clause ("GitHub Actions
        // error") has no source, so it is dropped (1c Q3); the time is the
        // night's own scheduled minute.
        missedValue: 'Didn’t run',
        missed: (time: string) => `The ${time} job never started.`,
        missedPill: 'Missed',
        onTime: 'On time',
        failedPill: (count: number) => `${count} failed`,
      },
      // `03/g3-artists`: counts only, no pill. Desktop "Matched · 177 no match
      // · 9 unsure have shows soon."; phone "177 no match · 9 unsure".
      artists: {
        label: 'Artists',
        matched: (noMatch: string) => `Matched · ${noMatch} no match`,
        matchedPhone: (noMatch: string) => `${noMatch} no match`,
        soon: (count: string) => ` · ${count} unsure have shows soon`,
        soonPhone: (count: string) => ` · ${count} unsure`,
      },
      cost: {
        label: (month: string) => `LLM cost · ${month}`,
        labelPhone: (month: string) => `LLM · ${month}`,
        ofBudget: (budget: string, pace: string) =>
          `of ${budget} budget · on pace for ${pace}`,
        ofBudgetPhone: (budget: string, pace: string) =>
          `of ${budget} · pace ${pace}`,
        // `01/budget-tiles`: "$1.20 over the $15 budget · Haiku still on".
        over: (overBy: string, budget: string) =>
          `${overBy} over the ${budget} budget · Haiku still on`,
        // `03/g5-no-budget`: spend and pace, no pill, a link into the panel.
        noBudget: (pace: string) => `No budget set · on pace for ${pace}`,
        noBudgetPhone: (pace: string) => `No budget · pace ${pace}`,
        setBudget: 'Set a budget ›',
        under: 'Under budget',
        underPhone: 'Under',
        willGoOver: 'Will go over',
        overPill: 'Over budget',
      },
      // `03/g4-email-tile`: the value is the state word, the pill its status.
      email: {
        label: 'Email',
        sending: 'Sending',
        bouncing: 'Bouncing',
        failing: 'Failing',
        quiet: 'Quiet',
        pillUp: 'Up',
        pillCheck: 'Check',
        pillDown: 'Down',
        pillIdle: 'Idle',
        sendingDetail: (time: string, bouncedToday: number) =>
          `Last sent ${time} · ${bouncedToday === 0 ? 'none' : bouncedToday} bounced today`,
        bouncingDetail: (bounced: number, total: number) =>
          `${bounced} of the last ${total} bounced`,
        failingDetail: (time: string | null) =>
          time === null
            ? 'The last 3 sends failed'
            : `The last 3 sends failed · ${time}`,
        quietDetail: (since: string | null) =>
          since === null
            ? 'Nothing to send yet'
            : `Nothing to send since ${since}`,
      },
    },
    grid: {
      title: 'Last night, venue by venue',
      crawlRuns: 'Crawl runs',
      // `03/g12-health-m`: the phone's small form of the same link.
      crawlRunsPhone: 'Runs',
      groups: {
        failed: 'Failed',
        blocked: 'Blocked',
        paused: 'Paused',
        robots: 'Robots.txt says no',
        quiet: 'Quiet on purpose',
        ok: 'OK',
      },
      failure: (count: number, autoPaused: boolean) =>
        `${ordinal(count)} failure${autoPaused ? ' · auto-paused' : ''}`,
      // `03/g6-venue-groups`: a paused venue reads its stored reason.
      pausedNoReason: 'Paused · no reason given',
      pauseReasons: {
        waiting_on_permission: 'Asked the venue',
        site_broken_or_moved: 'Site broken or moved',
      },
      pausedLine: (reason: string, when: string, resumes: boolean) =>
        resumes ? `${reason} · back ${when}` : `${reason} · ${when}`,
      // Addendum 7, item 1: the line reads the block, not last night's run.
      // A code only when the blocking run kept one; else the date; else bare.
      blockedLine: (status: number | null, when: string | null) =>
        status === null
          ? when === null
            ? 'Blocked'
            : `Blocked since ${when}`
          : [`Answered ${status}`, when].filter(Boolean).join(' · '),
      robotsLine: (checked: string | null) =>
        checked === null ? 'Disallows us' : `Disallows us · checked ${checked}`,
      pageUnchanged: 'Page unchanged',
      hiddenLabel: 'Hidden',
      hiddenSummary: (count: number) =>
        count === 1 ? '1 venue you took down' : `${count} venues you took down`,
      hiddenShow: 'show',
      hiddenHide: 'hide',
      // Addendum 7, item 2: reason first so the date survives truncation.
      hiddenReasons: {
        venue_closed: 'Venue closed',
        not_music_venue: 'Not a music venue',
      },
      hiddenNoReason: 'Hidden',
      takenDownLine: 'Taken down',
      hiddenLine: (reason: string, when: string | null) =>
        [reason, when].filter(Boolean).join(' · '),
      hiddenNote:
        'Not crawled, so never counted as failing or in “N venues crawled”.',
      footer: 'Worst first. Every venue opens its own page on the Runs tab.',
      // The board draws one venue ("Only Junkyard is in Needs you."); two and
      // more are copy-review's. None drops the sentence.
      inNeedsYou: (names: string[]) =>
        names.length === 1
          ? `Only ${names[0]} is in Needs you.`
          : names.length === 2
            ? `${names[0]} and ${names[1]} are in Needs you.`
            : `${names.length} venues are in Needs you.`,
      empty: 'No venue ran last night.',
    },
    cost: {
      title: 'LLM cost by day',
      perDay: (amount: string) => `${amount} a day`,
      // `03/g12-health-m`: the phone label sits beside the daily budget.
      perDayBudgetPhone: (amount: string, budget: string) =>
        `${amount} a day · budget ${budget}`,
      dailyBudget: (amount: string) => `Daily budget ${amount}`,
      footnote: 'Haiku only runs when HTML and JSON-LD fail.',
      // `03/g5-no-budget`: replaces the footnote while no budget is set.
      noBudgetLine: 'No budget line until a budget is set.',
      chartLabel: (month: string, total: string) =>
        `LLM cost by day in ${month}: ${total} so far`,
      day: (date: string, amount: string) => `${date}: ${amount}`,
    },
    doneForYou: {
      title: 'Done for you overnight',
      allActivity: 'All activity',
      empty: 'Nothing to report overnight.',
      failed: 'Couldn’t load what was done overnight.',
      // `atLeast`: the audit read was a full page, so the true count may be
      // higher and the line says "N+" rather than a number it cannot back.
      published: (count: number, atLeast: boolean) =>
        `Published ${count}${atLeast ? '+' : ''} ${count === 1 && !atLeast ? 'price' : 'prices'} a second fan confirmed`,
      paused: (venue: string, failures: number) =>
        `Paused crawling ${venue} after its ${ordinal(failures)} failure`,
      blocked: (venue: string) => `Flagged ${venue} as blocking the crawler`,
      merged: (venue: string, count: number) =>
        `Merged ${count} duplicate ${count === 1 ? 'listing' : 'listings'} at ${venue}`,
      cancelled: (count: number, atLeast: boolean) =>
        `Marked ${count}${atLeast ? '+' : ''} ${count === 1 && !atLeast ? 'show' : 'shows'} cancelled after the venue stopped listing ${count === 1 && !atLeast ? 'it' : 'them'}`,
      matched: (count: number, atLeast: boolean) =>
        `Matched ${count}${atLeast ? '+' : ''} ${count === 1 && !atLeast ? 'artist' : 'artists'} to a photo and genre`,
    },
    // `03/g3-artists`: the panel is called Artists. Rows in the board's order,
    // each with the definition under it; no dots, no footnote.
    artistSync: {
      title: 'Artists',
      artists: 'Artists',
      matched: 'Matched',
      matchedHint: 'Photo and genre found, or you picked one',
      noMatch: 'No match',
      noMatchHint: 'Nothing found, or marked Not an artist',
      unsureSoon: 'Unsure, show in 60 days',
      unsureSoonHint: 'In Needs you',
      unsureLater: 'Unsure, later or no show',
      unsureLaterHint: 'Wait on Artists',
    },
    // `03/g4-email-tile`: the Email panel. Bounced is suppressed plus other
    // sends: bounces are recorded nowhere (no webhook, no column). The board
    // also draws a reason under Last failure ("Resend said 429, retried");
    // no reason is stored, so the row shows the time only.
    email: {
      title: 'Email',
      lastSent: 'Last sent',
      sentToday: 'Sent today',
      bouncedToday: 'Bounced today',
      lastFailure: 'Last failure',
      never: 'Never',
      none: 'None',
    },
    // The LLM budget panel (`03/llm-budget-panel`), opened from the cost tile.
    budget: {
      eyebrow: 'LLM budget',
      title: 'Monthly LLM budget',
      body: 'Haiku runs only when HTML and JSON-LD find nothing. This sets what Health compares against.',
      amountLabel: 'Budget per month',
      amountHint: 'Leave empty for no budget.',
      amountPlaceholder: 'No budget',
      // `03/g5-no-budget`: both stay as drawn, disabled, until a number is saved.
      warnWaiting: 'These wait for a budget.',
      warnWaitingValue: (percents: number[]) => `${percents.join(' · ')}%`,
      amountInvalid: (max: string) =>
        `Enter an amount above $0 and up to ${max}, or leave it empty.`,
      warnLabel: 'Warn me at',
      warnOption: (percent: number) => `${percent}%`,
      runsOutLabel: 'If it runs out',
      // On: stop Haiku at the budget. Off, the default: keep running and warn.
      runsOutOn:
        'Keep crawling with HTML and JSON-LD only, and tell me. Never stops a crawl.',
      // `01/budget-off-d`: what off does.
      runsOutOff:
        'Off: Haiku keeps running past the budget. You get a warning, nothing stops.',
      // `01/budget-off-d`, the warning row once on pace to pass the budget.
      paceWarning: (pace: string, overBy: string, budget: string) =>
        `At ${pace} on pace, this month runs ${overBy} past the ${budget} budget. Haiku keeps running.`,
      soFar: 'This month so far',
      soFarValue: (spent: string, pace: string) =>
        `${spent} · on pace for ${pace}`,
      lastMonth: 'Last month',
      save: 'Save',
      saving: 'Saving…',
      cancel: 'Cancel',
      // Rule 10, through `states.saveFailed`: "Couldn't change the LLM budget".
      failedWhat: 'the LLM budget',
      stillSaved: (budget: string | null) =>
        budget === null
          ? 'No budget is set.'
          : `The budget is still ${budget}.`,
    },
  },

  crawlPage: {
    sectionTitle: 'Crawl status',
  },

  crawl: {
    // `07/crawl-all-venues` (desktop) and addendum-3 `09/crawl-all-*-m`
    // (phone). The phone body supersedes the desktop one (addendum-3 row 16).
    crawlAll: {
      trigger: 'Crawl all venues…',
      queued: 'Queued ✓',
      // When the number queued differs from the one confirmed.
      queuedCount: (count: number) => `Queued ${count} ✓`,
      title: 'Crawl all venues now?',
      loading: 'Counting venues…',
      // "{eligible} of {total}", or "All {total}" when nothing is skipped.
      crawled: (eligible: number, total: number) =>
        total === 1
          ? 'The venue is queued now and crawled one at a time, 3 s between pages, with robots.txt checked first.'
          : eligible === total
            ? `All ${total} venues are queued now and crawled one at a time, 3 s between pages, with robots.txt checked first.`
            : `${eligible} of ${total} venues are queued now and crawled one at a time, 3 s between pages, with robots.txt checked first.`,
      skipped: (list: string) => `Skipped: ${list}.`,
      skippedVenue: (name: string, reason: string) => `${name} (${reason})`,
      skipReason: {
        paused: 'paused',
        blocked: 'blocked',
        hidden: 'hidden',
        unverified: 'not yet verified',
      },
      usual: (minutes: number, cost: string) =>
        `Recent crawls took about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} and cost about ${cost}.`,
      // `time` is the next daily crawl in Mountain Time, e.g. "2:07 AM".
      nightlyStillRuns: (time: string) => `Tonight’s ${time} crawl still runs.`,
      confirm: (eligible: number) => `Crawl all ${eligible}`,
      // Drawn but held while the count loads or after it failed.
      confirmLoading: 'Crawl all',
      starting: 'Starting…',
      cancel: 'Cancel',
      failedTitle: 'Couldn’t start the crawl',
      // The toast's Try again is states.saveFailed.tryAgain.
      failedBody: 'The request didn’t go through. Nothing was queued.',
      estimateFailedTitle: 'Couldn’t count the venues',
      estimateFailedBody: 'Nothing was queued.',
      noneTitle: 'Nothing to crawl right now',
      noneBody: (total: number) =>
        total === 0
          ? 'No venues yet. Add one from Venues.'
          : total === 1
            ? 'The venue is paused, blocked, hidden or not yet verified. Fix it from Venues to crawl it.'
            : `All ${total} venues are paused, blocked, hidden or not yet verified. Fix one from Venues to crawl it.`,
      openVenues: 'Open Venues',
      close: 'Close',
    },
  },

  crawlTriggerButton: {
    button: {
      idle: 'Run crawl now',
      triggering: 'Starting…',
      polling: 'Crawling…',
    },
    status: {
      initiating: 'Initiating crawl…',
      waiting: 'Waiting for result…',
    },
    result: {
      heading: 'Last run',
      strategy: 'Strategy',
      eventsFound: 'Events found',
      eventsInserted: 'Events inserted',
      duration: 'Duration',
      completed: 'Completed',
      timeSuffix: 'MT',
      noValue: '—',
    },
    errors: {
      notAuthenticated: 'Not authenticated',
      triggerFailed: 'Failed to trigger crawl',
      pollFailed: 'Polling failed',
      crawlFailed: 'Crawl failed before a run was recorded',
    },
  },

  // `04/venues-desktop`, `04/venues-mobile`, `A3/03/venues-select-d`.
  venuesList: {
    title: 'Venues',
    // The header's Add a venue link (the "+" on phone) opens the Add a venue flow.
    addVenue: 'Add a venue',
    subtitle: (venues: number, shows: number) =>
      `${venueCount(venues)} · ${shows.toLocaleString('en-US')} upcoming ${shows === 1 ? 'show' : 'shows'} · worst first`,
    subtitlePhone: (venues: number) => `${venueCount(venues)} · worst first`,
    // `A3/03/drafts-card-m`: with a draft in the list, the phone counts both.
    subtitlePhoneWithDrafts: (live: number, drafts: number) =>
      `${live.toLocaleString('en-US')} live · ${drafts.toLocaleString('en-US')} ${drafts === 1 ? 'draft' : 'drafts'}`,
    shows: (count: number) =>
      `${count.toLocaleString('en-US')} ${count === 1 ? 'show' : 'shows'}`,
    search: 'Search venues',
    filtersLabel: 'Filter venues',
    filters: {
      all: 'All',
      needsLook: 'Needs a look',
      paused: 'Paused',
      hidden: 'Hidden',
      drafts: 'Drafts',
      disallowed: 'Disallowed',
    },
    // The pink dot's name for screen readers; the dot itself is decoration.
    needsYouDot: 'In Needs you',
    columns: {
      venue: 'Venue',
      onSite: 'On the site',
      crawling: 'Crawling',
      upcoming: 'Upcoming',
      latestRun: 'Latest run',
      robots: 'robots.txt',
    },
    // The latest-run line: "OK · 3:04 AM · 2 new", "Failed: calendar block
    // not found" (`04/venues-desktop`). Outcome words follow the run-result
    // chips (`09/run-result-chips`, ruling 8: "Unchanged", not "Skipped").
    latestRun: {
      success: 'OK',
      failed: 'Failed',
      partial: 'Partial',
      skipped: 'Skipped',
      unchanged: 'Unchanged',
      blocked: 'Blocked',
      notRun: 'Not run',
      robots: 'robots.txt',
      // Not "Not crawled yet": a hidden venue's chip already says "Not crawled".
      never: 'No runs yet',
      newShows: (count: number) => `${count.toLocaleString('en-US')} new`,
      withReason: (outcome: string, reason: string) => `${outcome}: ${reason}`,
      pausedOn: (date: string) => `Paused · ${date}`,
      pausedBy: (name: string, date: string) => `Paused by ${name} · ${date}`,
      // `04/venues-desktop`: "Skipped: page unchanged since Nov 10", in the
      // Unchanged word `09/run-result-chips` gives the outcome.
      unchangedSince: (date: string) => `Unchanged since ${date}`,
      // `01/venues-list-status-columns`: an auto-paused row's failures, by
      // date ("Nov 9, 10, 11"), the count addendum-2 item 29 puts here.
      failedOn: (dates: string) => `Failed ${dates}`,
      // When failures share a day the dates alone undercount: "Failed 3 times
      // on Nov 12", "Failed 4 times on Nov 9, 10, 11". Always two or more.
      failedTimesOn: (count: number, dates: string) =>
        `Failed ${count.toLocaleString('en-US')} times on ${dates}`,
      // A month's later days drop the month: "Oct 31, Nov 1, 2".
      dateList: (dates: readonly string[]) => dates.join(', '),
      reasons: {
        calendar_not_found: 'calendar block not found',
        no_events_found: 'no shows found',
        timeout: 'timed out',
        crawl_paused: 'paused',
        robots_disallowed: 'disallowed',
        robots_unreachable: 'unreachable',
        robots_crawl_delay: 'Crawl-delay over the cap',
        llm_account: 'account-wide LLM refusal',
      },
    },
    robots: {
      allowed: 'Allowed',
      disallowed: 'Disallowed',
      notChecked: 'Not checked',
    },
    pausedWith: (reason: string) => `Paused: ${reason}`,
    // Chip forms, short enough for the drawn 196px Crawling column. The Pause
    // panel's radios keep the long names ("Waiting on permission").
    pauseReason: {
      waiting_on_permission: 'awaiting reply',
      site_broken_or_moved: 'site down or moved',
    },
    moreOk: (count: number) => `${count} more, all OK`,
    // Select mode and its bottom bar (`A3/03/venues-select-d`).
    select: 'Select',
    done: 'Done',
    selectAll: 'Select every venue shown',
    selectVenue: (name: string) => `Select ${name}`,
    bulk: {
      selected: (count: number) => `${count} selected`,
      clear: 'Clear',
      recrawl: (count: number) => `Re-crawl ${count}`,
      pause: (count: number) => `Pause crawling ${count}…`,
      // `A3/03/re-crawl-states`: the reason beside a disabled Re-crawl.
      recrawlPaused: 'Resume crawling to re-crawl',
      // Rule 10, through `states.saveFailed`: "Couldn't change {what}".
      pauseFailed: (names: string) => `crawling for ${names}`,
      recrawlFailed: (names: string) => `Couldn't re-crawl ${names}`,
      othersDone: (count: number, done: 'paused' | 'queued') =>
        count === 1
          ? `The other one is ${done}.`
          : `The other ${count} are ${done}.`,
      pauseNoneDone: 'Crawling is as it was.',
      // No hour: the daily crawl's cron is `7 9 * * *` UTC, which is 02:07
      // MST in winter and 03:07 MDT in summer.
      recrawlNoneDone: 'The nightly crawl still runs.',
      // A re-crawl that failed for a reason other than the API refusing it
      // (a 5xx, the network): the request itself didn't land. No full stop:
      // `withCause` adds it.
      recrawlErrored: 'The request didn’t go through',
      // Beside Re-crawl when the venues left out aren't all paused (blocked,
      // robots-disallowed, hidden or unverified ones among them).
      recrawlSkipped: (count: number) => `${count} can’t be re-crawled`,
      // Beside Pause: venues already paused, blocked or disallowed are left
      // out, so an auto-pause keeps its own label.
      pauseSkipped: (count: number) => `${count} not crawling`,
      // A Try again leaves out failed venues no longer on screen.
      notRetried: (names: string) => `Not tried again, out of view: ${names}.`,
      // The cause first, then what is still true: "Pick a date after today.
      // The other one is paused."
      withCause: (cause: string, rest: string) => `${cause}. ${rest}`,
      names: (names: readonly string[]) =>
        names.length > 3
          ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`
          : new Intl.ListFormat('en-US', { type: 'conjunction' }).format(names),
    },
    /** A row cell's column name, read before its value by screen readers. */
    cellName: (column: string) => `${column}: `,
    noMatch: 'No venues match the current filter.',
  },

  // The shared Pause panel and sheet (`A3/03/pause-panel-d`, rule 4), for one
  // venue or a Select of N.
  pausePanel: {
    title: (venue: string) => `Pause crawling ${venue}`,
    titleMany: (count: number) => `Pause crawling ${count} venues`,
    body: (shows: number) =>
      `Its ${showCount(shows)} stay listed. We stop visiting the site until you resume.`,
    bodyMany: (shows: number) =>
      `Their ${showCount(shows)} stay listed. We stop visiting their sites until you resume.`,
    why: 'Why',
    resume: 'Resume',
    reasons: {
      waiting_on_permission: 'Waiting on permission',
      site_broken_or_moved: 'Site is broken or moved',
      other: 'Other',
    },
    noteLabel: 'What’s going on',
    notePlaceholder: 'Ticketmaster migration this week; check back Monday.',
    resumeChoices: {
      manual: 'When I say',
      twoWeeks: 'In 2 weeks',
      date: 'Pick a date',
    },
    previousMonth: 'Previous month',
    nextMonth: 'Next month',
    weekdays: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
    // The auto-resume job runs at 08:40 UTC on the resume date, before the
    // daily crawl (Vercel cron `7 9 * * *`: 02:07 MST, 03:07 MDT), so that
    // date's own crawl is the first one. No hour: it moves with daylight time.
    resumesOn: (date: string) =>
      `Resumes ${date}, and is crawled early that morning.`,
    submit: 'Pause crawling',
    cancel: 'Cancel',
    // The API's 422s, shown inline (spec: Pause panel). Every refusal but
    // "too far out" means the date isn't after today.
    dateError: (apiError: string) =>
      apiError === 'Pick a date within a year'
        ? 'Pick a date within a year'
        : 'Pick a date after today',
  },

  // The venue page header (`A3/03/re-crawl-states`, phone
  // `A3/03/venue-overview-m`).
  venueHeader: {
    // "235 upcoming shows", as the board writes it.
    upcoming: (shows: number) =>
      `${shows.toLocaleString('en-US')} upcoming ${shows === 1 ? 'show' : 'shows'}`,
    recrawl: 'Re-crawl',
    queued: 'Queued',
    running: 'Crawling now',
    // Crawling now's line, "Page 2 of 4 · started 3:41 PM" on the board.
    pageProgress: (done: number, total: number, time: string) =>
      `Page ${done} of ${total} · started ${time}`,
    // Until the crawler knows how many pages, it is the start alone.
    startedAt: (time: string) => `Started ${time}`,
    // Queued's line behind another crawl, "Starts after the run in progress ·
    // about 2 min" on the board; the wait is left off when it is unknown.
    startsAfterRun: 'Starts after the run in progress',
    aboutMinutes: (minutes: number) => `about ${minutes} min`,
    // `08/venue-header-links`: the same pair as Event edit. The phone's second
    // link reads the venue's host instead ("ballarena.com").
    onConcertCrawl: 'On Concert Crawl',
    onVenueSite: 'On the venue’s site',
    // Why Re-crawl is off. The API refuses all four (paused 409, robots 409,
    // hidden or unverified 400). The board's "/events" has no source, so no
    // path is named.
    recrawlOff: {
      paused: 'Resume crawling to re-crawl',
      robots: 'robots.txt disallows the page we crawl. We never override it.',
      hidden: 'Show it on the site to re-crawl',
      // A taken-down venue: Show is refused too, so it can't point there.
      removed: 'Taken down at their request, so it isn’t crawled',
      unverified: 'Verify the venue to re-crawl',
    },
    // Rule 10 through `states.saveFailed`: "Couldn't change crawling for Ball
    // Arena. The re-crawl didn't start. Nothing changed." When the API says
    // why it refused, its message takes `recrawlSaved`'s place.
    failed: {
      recrawl: (venue: string) => `crawling for ${venue}`,
      recrawlSaved: 'The re-crawl didn’t start.',
      // The ⋯ menu's Try a re-crawl (undrawn): the toast's second line per
      // 409 code from `POST /v1/admin/crawl/:id` with `{ trial: true }`, and
      // `trialSaved` for any other failure.
      trialSaved: 'The test re-crawl didn’t start.',
      trialRefused: {
        trial_pending: 'A test re-crawl is already queued.',
        blocked:
          'It’s blocked, so a test re-crawl can’t run. Clear the block first.',
        not_paused: 'Its crawl isn’t paused any more. Use Re-crawl.',
        robots_disallowed:
          'robots.txt disallows the page we crawl. We never override it.',
        // The 400: hidden or unverified.
        not_crawlable: 'Only a verified venue on the site can be crawled.',
      },
      // The ⋯ menu's changes that run at once.
      flagship: 'the flagship',
      flagshipSaved: 'Venues is in the same order.',
      resume: (venue: string) => `crawling for ${venue}`,
      resumeSaved: 'Crawling is still paused.',
      show: (venue: string) => venue,
      showSaved: 'It is still hidden.',
    },
    menuLabel: (venue: string) => `More for ${venue}`,
    // The ⋯ menu per state (`A3/03/venue-menu-states`, `A3/03/delete-refused`).
    // The refused Delete row's hint is `venueConfirms.deleteRefused`.
    menu: {
      pause: 'Pause crawling…',
      pauseHint: 'Shows stay listed. Pick a reason.',
      // A hidden venue isn't crawled; the pause holds once it's shown
      // (`A6/22/hidden-venue-menu`).
      pauseHintHidden: 'Keeps crawling off once it’s shown. Pick a reason.',
      resume: 'Resume crawling',
      // A hidden, paused venue's Resume: its paused line, then this.
      resumeHintHidden: (pausedLine: string) =>
        `${pausedLine} Starts when it’s shown.`,
      // Undrawn: a paused, unblocked venue's test re-crawl. It runs once and
      // never moves the pause or the failure streak.
      tryRecrawl: 'Try a re-crawl',
      tryRecrawlHint: 'One test run. It stays paused.',
      makeFlagship: 'Make flagship',
      makeFlagshipHint: 'Shows it first on Venues.',
      removeFlagship: 'Remove flagship',
      removeFlagshipHint: 'It goes back to its place on Venues.',
      hide: 'Hide from site…',
      // The auto-paused board drops the count; the others carry it.
      hideHint: (shows: number | null) =>
        shows === null
          ? 'Removes the venue and its shows from the app.'
          : `Removes the venue and its ${showCount(shows)} from the app.`,
      takeDown: 'Take down…',
      takeDownHint: 'They asked us to remove their data.',
      show: 'Show on site',
      // Show on site's hint (`A6/22/hidden-venue-menu`): the hidden line,
      // then what showing it does to crawling. "Tonight" is the 3 AM MT
      // nightly crawl. Showing a paused venue keeps the pause.
      showHint: (hiddenLine: string, crawl: string) => `${hiddenLine} ${crawl}`,
      showCrawlResumes: 'Crawling starts again tonight.',
      showCrawlStaysPaused: (reason: string | null) =>
        reason ? `Crawling stays paused: ${reason}.` : 'Crawling stays paused.',
      delete: 'Delete venue…',
      deleteHint: 'Only for venues added by mistake.',
      deleteRefusedLabel: 'Delete venue',
    },
    // "Hidden by @hugh, Nov 2: venue closed.", as the paused line says it.
    hiddenBy: (name: string, date: string, reason: string | null) =>
      reason
        ? `Hidden by ${name}, ${date}: ${reason}.`
        : `Hidden by ${name}, ${date}.`,
    hiddenSince: (date: string, reason: string | null) =>
      reason ? `Hidden since ${date}: ${reason}.` : `Hidden since ${date}.`,
    hiddenNoRecord: 'Hidden from the site.',
    hiddenReasons: {
      venue_closed: 'venue closed',
      not_music_venue: 'not a music venue',
    },
    // A taken-down venue (`removedAt`): its menu is this line and Delete.
    takenDown: (date: string) =>
      `Taken down ${date} at their request. Its prices are gone.`,
    takenDownRestore: 'Restoring it needs a separate approval.',
    // Settled outcomes with nothing to retry: the crawl was queued, so
    // Try again would only queue a second one.
    notice: {
      ranFailed: 'The re-crawl ran and failed. See Crawl history.',
      unknown:
        'The re-crawl was queued, but we couldn’t read its progress. See Crawl history.',
      stalled: 'Still queued. See Crawl history.',
      // Try a re-crawl went through. Its run reads "Test re-crawl" in Runs.
      trialQueued: 'Test re-crawl queued. Its run shows in Runs.',
      dismiss: 'Dismiss',
    },
    // The crawl summary the old header card carried, kept under the new
    // header until part 5's Overview tab takes it.
    summary: {
      consecutiveFailures: (count: number) => `${count} consec. failures`,
      strategy: {
        structured_data: 'structured',
        llm: 'llm',
        manual: 'manual',
        auto: 'auto',
      },
    },
  },

  // The venue page's Overview tab (3b part 3: `04/venue-overview`, phone
  // `A3/03/venue-overview-m`, `A3/03/last-14-runs-legend`,
  // `A3/01/warnings-off-overview-d`). Run outcome words and reasons are
  // `venuesList.latestRun`'s, so the list and the page say a run the same way.
  venueOverview: {
    latestRun: {
      title: 'Latest run',
      // "Nov 11 · 3:02 AM", Mountain Time.
      when: (date: string, time: string) => `${date} · ${time}`,
      // 1d ruling 8 and the board's caption.
      unchanged: (date: string, shows: number) =>
        `The calendar page hasn’t changed since ${date}’s full run, so we kept its ${showCount(shows)} and didn’t re-read it. Nothing to do.`,
      // No full run on record to name.
      unchangedNoFullRun:
        'The calendar page hasn’t changed since the last run, so we didn’t re-read it. Nothing to do.',
      found: (shows: number, added: number) =>
        added > 0
          ? `Found ${showCount(shows)}, ${added.toLocaleString('en-US')} new.`
          : `Found ${showCount(shows)}.`,
      // A reason line ("Failed: timed out") as a sentence.
      sentence: (line: string) => `${line}.`,
      openRun: 'Open run',
      recrawlAnyway: 'Re-crawl anyway',
    },
    lastRuns: {
      title: 'Last 14 runs',
      allRuns: 'All runs',
      chart: 'Last 14 runs, oldest first',
      legend: 'What the bars mean',
      // Bar kinds in `A3/03/last-14-runs-legend` order. Low is HOLD.
      kinds: {
        found: 'Shows found',
        unchanged: 'Skipped, unchanged',
        partial: 'Partial',
        failed: 'Failed',
        paused: 'Paused or not crawled',
      },
      bar: (date: string, kind: string) => `${date}: ${kind}`,
      // A test re-crawl's bar, drawn faded (undrawn), and its legend entry.
      trialBar: (date: string, kind: string) =>
        `${date}: Test re-crawl, ${kind}`,
      trial: 'Test re-crawl',
    },
    shows: {
      title: 'Shows',
      openInEvents: 'Open in Events',
      events: 'Events',
      eventsAriaLabel: 'Events for this venue',
      upcoming: 'Upcoming shows on the site',
      lastFullRun: 'Found in the last full run',
      lastFullRunValue: (shows: number, date: string) =>
        `${shows.toLocaleString('en-US')} (${date})`,
      noneYet: 'None yet',
      hidden: 'Hidden, not counted',
    },
    needsYou: {
      title: 'In Needs you',
      empty: (venue: string) => `Nothing waiting for ${venue}.`,
      turnedOff: 'Warnings you turned off',
      // Couldn't load {this}, when only the turned-off list failed.
      turnedOffPage: 'the warnings you turned off',
      // "Off since Nov 3, by @hugh · “It’s normal for this venue”"
      offSince: (date: string, by: string, reason: string | null) =>
        reason
          ? `Off since ${date}, by ${by} · “${reason}”`
          : `Off since ${date}, by ${by}`,
      handle: (name: string) => `@${name}`,
      turnBackOn: 'Turn back on',
      // Its accessible name, so each row's button says which warning.
      turnBackOnLabel: (kind: string) => `Turn back on: ${kind}`,
      // Rule 10 through `states.saveFailed`: "Couldn't change Shows moving.
      // It is still off. Nothing changed."
      turnBackOnSaved: 'It is still off.',
      // What each kind of warning is called once turned off. Only the first
      // six can be turned off as Not useful; the rest are named anyway.
      kinds: {
        'show-dropped': 'Shows dropping off the calendar',
        'show-moved': 'Shows moving',
        'venue-failing': 'Failing crawls',
        'venue-blocked': 'Blocked crawls',
        'venue-no-reply': 'Venues that have not replied',
        'venue-notice': 'Many shows dropping at once',
        'event-low-confidence': 'Listings we’re unsure of',
        artist: 'Artist matches',
        'price-check': 'Price checks',
        'price-batch': 'Submitted prices',
        bug: 'Bug reports',
      },
    },
  },

  // The venue page's Source tab (3b part 6, `04/venue-source`, `G4/*`). The
  // crawl rules are shown here and never edited (ruling d).
  venueSource: {
    read: {
      title: 'How we read it',
      modes: {
        page: {
          label: 'Read the venue’s calendar page',
          sub: 'HTML first, then JSON-LD, then Haiku if needed. Works for most venues.',
        },
        feed: {
          label: 'Ticketing feed',
          // The real feeds only (A3 §3b row 1), not the board's sample list:
          // built from the sellers the tab offers, so the two never drift.
          sub: (sellers: readonly string[]) => {
            const last = sellers.at(-1) ?? '';
            const rest = sellers.slice(0, -1);
            const list =
              rest.length > 0 ? `${rest.join(', ')} or ${last}` : last;
            return `${list}. Fastest, no LLM cost.`;
          },
          // Desktop shows a venue's feed read-only, seller and ID, in place
          // of the held feed fields (#175).
          subNamed: (seller: string, id: string) =>
            id === ''
              ? `From ${seller}. Fastest, no LLM cost.`
              : `From ${seller}, venue ID ${id}. Fastest, no LLM cost.`,
        },
      },
      // A stored `manual` reads as the calendar page: the crawler doesn't
      // honour it yet, and Don't crawl is out of 6b.
      manualNote: 'Set to manual entry. The crawler doesn’t skip it yet.',
      calendarPage: {
        label: 'Calendar page',
        hint: 'We start here and follow its own “next page” links.',
        invalid: 'Use a link that starts with http:// or https://.',
      },
      seller: {
        label: 'Seller',
        names: {
          venuepilot: 'VenuePilot',
          aeg: 'AEG',
          livenation: 'Live Nation',
        },
        required: 'Pick a seller.',
      },
      feedId: {
        label: (venue: string, seller: string) =>
          `${venue}’s venue ID on ${seller}`,
        hints: {
          venuepilot:
            'From the VenuePilot calendar widget on the venue’s site.',
          aeg: 'The events.json shard number in the calendar page’s source.',
          livenation:
            'The discovery_id on any event in the venue’s calendar data.',
        },
        required: (seller: string) => `${seller} needs the venue ID.`,
      },
      // No board: kept under the feed ID until 3c's Test it now replaces it.
      probe: {
        button: 'Probe platform fetch',
        buttonPending: 'Probing…',
        ok: (events: number, ms: number, url: string) =>
          `Probe OK: ${events} events found in ${ms}ms, from ${url}`,
        // The reason, then the API's own error, so a wrong ID and a network
        // failure read differently.
        failed: (reason: string, error: string) =>
          `Probe failed: ${reason} (${error})`,
        reasons: {
          missingConfig: 'missing config (set a platform and venue ID first)',
          fetchError: 'fetch error',
          schemaError: 'platform response did not match expected schema',
        },
        requestFailed: 'Probe request failed',
      },
    },
    advanced: {
      label: 'Advanced',
      // Closed with nothing set by hand (`18/source-advanced-states`). Names
      // only the controls that are built. ⏸ add 'save debug HTML' when the
      // held toggle ships (board 04/venue-source).
      collapsedLine: 'All automatic. Page loading, wait-for selector, reader.',
      // Closed with something forced: the line, then a chip per setting.
      setByHand: 'Set by hand',
      forced: {
        pageLoading: (value: string) => `Page loading: ${value}`,
        reader: (value: string) => `Reader: ${value}`,
        // 🔸 undrawn: a Wait for selector is a hand pick too.
        waitFor: (selector: string) => `Wait for: ${selector}`,
      },
      backToAutomatic: 'Back to Automatic',
      // Under the closed row once Advanced holds an unsaved edit.
      unsaved: (count: number) =>
        count === 1 ? '1 unsaved change' : `${count} unsaved changes`,
      // Desktop opens Advanced as its own card under the columns.
      openBelow: 'Open below',
      hide: 'Hide',
      pageLoading: {
        label: 'Page loading',
        auto: 'Automatic',
        http: 'Plain fetch',
        browser: 'Full browser',
        // What the pick does; a forced pick says so first. Plain fetch and
        // Full browser show only when set by hand: the crawler's own pick
        // reads as Automatic.
        hints: {
          auto: 'Automatic lets the crawl pick: a plain fetch, or the full browser for a calendar that draws itself.',
          http: 'Set by hand. Plain fetch reads the page’s HTML without running its scripts.',
          browser:
            'Set by hand. Full browser runs the page’s scripts; slower, only for calendars that draw themselves.',
        },
      },
      waitUntil: {
        label: 'Wait until',
        networkidle: 'Network quiet',
        load: 'Loaded',
        domcontentloaded: 'HTML ready',
      },
      waitFor: {
        label: 'Wait for',
        hint: 'Optional. We read the page once this appears.',
        placeholder: '.event-list',
      },
      reader: {
        label: 'Reader',
        auto: 'Automatic',
        structured_data: 'JSON-LD only',
        llm: 'Haiku only',
        'detail-page': 'Detail pages',
        // A stored `manual`, shown read-only.
        manual: 'Manual entry',
        // What the pick does; a forced pick says so first.
        hints: {
          auto: 'Automatic tries JSON-LD, then Haiku.',
          structured_data:
            'Set by hand: reads only the page’s JSON-LD, never Haiku.',
          llm: 'Set by hand: skips JSON-LD and always uses Haiku.',
          'detail-page':
            'Reads each show’s own page, from the calendar’s links.',
        },
        // Under a read-only reader: an AEG or Live Nation feed, or manual.
        lockedHints: {
          feed: (seller: string) => `Set by the ${seller} feed.`,
          manual: 'Set to manual entry.',
        },
      },
    },
    robots: {
      title: 'robots.txt',
      calendarPage: 'Calendar page',
      allowed: 'Allowed',
      disallowed: 'Disallowed',
      unchecked: 'Not checked',
      lastChecked: 'Last checked',
      never: 'Never',
      userAgent: 'Our user agent',
      footnote:
        'Checked before every run. A disallow pauses crawling and lands in Needs you; we never override it.',
      disallowedFootnote:
        'Crawling paused before the run. We never override a disallow; shows already listed stay listed.',
    },
    rules: {
      title: 'Fixed by the crawl rules',
      pace: 'Pace',
      // The verified pace, as /bot says it (#465): every page or API call.
      paceValue: (seconds: string) =>
        `${seconds} s minimum before each page or API call, plus jitter`,
      schedule: 'Schedule',
      // The cron's real Mountain time ("2:07 AM"), from the API.
      scheduleValue: (time: string) => `Daily, ${time} MT`,
      autoPause: 'Auto-pause',
      autoPauseValue: 'After 3 failures in a row',
      footnote: 'Shown, not editable.',
    },
    saveBar: {
      unsaved: (card: string) => `Unsaved: ${card}`,
      discard: 'Discard',
      save: 'Save source',
      saving: 'Saving…',
    },
    failed: {
      title: 'Couldn’t save the source',
      saved: {
        page: 'Still reading the calendar page.',
        feed: (seller: string) => `Still reading the ${seller} feed.`,
      },
    },
  },

  // The venue page's Details tab (3b part 5, `A3/04/details-d`, `-m`,
  // `-no-icon`). Box office, the Look card's actions and the slug redirect
  // line are held (3c, 3e).
  venueDetails: {
    cards: {
      venue: 'Venue',
      about: 'About',
      tickets: 'Tickets',
      contact: 'Contact',
      look: 'Look',
    },
    fields: {
      name: 'Name',
      address: 'Address',
      neighborhood: 'Neighborhood',
      mapPin: {
        label: 'Map pin',
        // Ruling h: entered by hand, never "Set from the address" (no geocoder).
        // Addendum 5 `07/map-pin-states`: the line under the field, then the
        // link that opens the address in Maps to copy the pin from.
        set: 'Entered by hand.',
        notSet: 'Not set: fans get no Directions link.',
        openInMaps: 'Open the address in Maps',
        // Drawn as text after the link words (`07/map-pin-states`).
        externalArrow: ' ↗',
        invalid: 'Enter it as latitude, longitude, like 39.7487, -105.0077.',
      },
      link: {
        label: 'Link',
        prefix: '/v/',
        regenerate: 'Make the link from the name',
      },
      capacityType: {
        label: 'Capacity type',
        none: 'Not set',
        // A stored type outside the six, kept until it's changed (ruling f).
        current: (value: string) => `${value} (current)`,
      },
      capacity: {
        label: 'Capacity',
        invalid: 'Enter a whole number above 0.',
      },
      about: {
        draft: 'Write a draft',
        hint: 'Fans see this on the venue page.',
      },
      ticketSeller: {
        label: 'Main ticket seller',
        none: 'Not set',
      },
      pricePage: {
        label: 'Price page',
        hint: 'Where fans can check prices.',
        invalid: 'Enter a full link, starting with https://',
      },
      website: 'Website',
      contactEmail: {
        label: 'Contact email',
        invalid: 'Enter an email address, like booking@venue.com.',
      },
      city: 'City',
      // Addendum 5 `details-d` only: `details-m` draws City with no hint.
      cityHint: 'Fans see it under the name.',
    },
    capacityTypes: {
      street: 'Street',
      outdoor: 'Outdoor',
      arena: 'Arena',
      theater: 'Theater',
      club: 'Club',
      gallery: 'Gallery',
    },
    ticketSellers: {
      ticketmaster: 'Ticketmaster',
      axs: 'AXS',
      seatgeek: 'SeatGeek',
      dice: 'DICE',
      eventbrite: 'Eventbrite',
      venue_box_office: 'The venue’s box office',
      unknown: 'Unknown',
    },
    look: {
      icon: 'Icon',
      iconNone: 'Fans see a plain pin until you add one.',
      hero: 'Hero setting',
      heroNone: 'Not picked. The venue page uses the plain backdrop.',
      // `details-d` / `details-m`. The desktop board's "(addendum 4)" is a
      // design note, so both use the phone's wording.
      shortName: 'Short name',
      shortNameHint: 'Optional. Used under small tiles.',
    },
    errors: {
      nameRequired: 'Give the venue a name.',
      linkRequired: 'Give the venue a link.',
      draftFailed: 'Couldn’t draft it. Try again.',
      draftUnreachable: 'Couldn’t reach the server. Try again.',
      aboutTooLong: 'Keep it to 280 characters.',
      // #318's cap (VENUE_SHORT_NAME_MAX).
      shortNameTooLong: 'Keep it to 20 characters.',
    },
    saveBar: {
      unsaved: (count: number) =>
        count === 1 ? '1 unsaved change' : `${count} unsaved changes`,
      discard: 'Discard',
      save: 'Save',
      saving: 'Saving…',
    },
    failed: {
      title: 'Couldn’t save the details',
      saved: 'The details are as they were.',
    },
  },

  // The venue page's Runs tab (3b part 4, `04/venue-runs`, `04/venue-runs-
  // mobile`). Outcome words come from `venuesList.latestRun`.
  venueRuns: {
    title: 'Runs',
    filters: {
      label: 'Which runs',
      all: 'All',
      notOk: 'Not OK',
      // The count beside Not OK, read out after the name.
      notOkCount: (count: number) => `${count.toLocaleString('en-US')} not OK`,
    },
    // "106 shows · 2 new" (the row line for a run that read shows).
    shows: (shows: number, added: number) =>
      added > 0
        ? `${showCount(shows)} · ${added.toLocaleString('en-US')} new`
        : showCount(shows),
    // "106 shows · 2 new · via Haiku": the reader that found them. The board
    // draws only JSON-LD and Haiku; a platform feed is named by its seller, as
    // the Source tab's seller names are, and detail pages by what they are.
    via: (line: string, reader: string) => `${line} · via ${reader}`,
    // Keyed by the stored strategy (`crawl_runs.extraction_strategy_used`).
    readers: {
      structured_data: 'JSON-LD',
      llm: 'Haiku',
      'platform:venuepilot': 'VenuePilot',
      'platform:aeg': 'AEG',
      'platform:livenation': 'Live Nation',
      'platform:detail-page': 'detail pages',
      'platform:plot': 'Plot',
      'platform:ticketmaster': 'Ticketmaster',
    },
    unchangedSince: (date: string) => `Page unchanged since ${date}`,
    // A test re-crawl of a paused venue leads its line:
    // "Test re-crawl · 106 shows · 2 new".
    trial: (line: string) => `Test re-crawl · ${line}`,
    // "230 s"; a run with no recorded duration reads the dash.
    duration: (seconds: number) => `${seconds.toLocaleString('en-US')} s`,
    noDuration: '—',
    // "$0.15"; nothing spent reads "$0", under a cent "<$0.01".
    cost: (dollars: string) => `$${dollars}`,
    noCost: '$0',
    underACent: '<$0.01',
    // A row's accessible name: "Nov 10, 3:01 AM: OK, 106 shows · 2 new".
    rowLabel: (date: string, time: string, outcome: string, line: string) =>
      `${date}, ${time}: ${outcome}, ${line}`,
    // `A3/09/runs-filter-empty-d`.
    filterEmpty: (count: number) =>
      count === 1
        ? 'The one run here was OK.'
        : `All ${count.toLocaleString('en-US')} runs here were OK.`,
    showAll: 'Show all',
    // `A3/09/load-more`. The API sends no total, so the count is what's shown.
    showing: (count: number) => `Showing ${count.toLocaleString('en-US')}`,
    // A list whose API sends a total says it (`A3/09/load-more`).
    showingOf: (count: number, total: number) =>
      `Showing ${count.toLocaleString('en-US')} of ${total.toLocaleString('en-US')}`,
    showingAll: (count: number) =>
      `Showing all ${count.toLocaleString('en-US')}`,
    loadMore: (count: number) => `Load ${count.toLocaleString('en-US')} more`,
    loading: 'Loading',
    loadMoreFailed: 'Couldn’t load more runs.',
    tryAgain: 'Try again',
  },

  // 1d Crawl runs, the batch list (`07/crawl-runs-desktop`,
  // `A3/09/runs-filters-m`, `A3/09/runs-filter-empty-d`, `A3/09/load-more`).
  crawlRuns: {
    title: 'Crawl runs',
    subtitle:
      'Every crawl, nightly and by hand. Each venue’s own runs are on its Runs tab.',
    // Addendum-3 row 26: one string on both viewports. The time is the API's
    // next nightly in Mountain Time ("2:07 AM" in winter).
    nextNightly: (time: string) => `Next nightly crawl: tonight at ${time} MT`,
    filters: {
      label: 'Which crawls',
      all: 'All',
      nightly: 'Nightly',
      by_hand: 'By hand',
      not_ok: 'Not OK',
      // The count beside Not OK, read out after the name.
      notOkCount: (count: number) => `${count.toLocaleString('en-US')} not OK`,
    },
    columns: {
      when: 'When',
      what: 'What',
      result: 'Result',
      summary: 'Summary',
      time: 'Time',
      cost: 'Cost',
    },
    // WHAT: "Nightly", "Crawl all · by @hugh", "Re-crawl · Ball Arena".
    nightly: 'Nightly',
    crawlAll: 'Crawl all',
    recrawlVenue: (venue: string) => `Re-crawl · ${venue}`,
    recrawlVenues: (count: number) =>
      `Re-crawl · ${count.toLocaleString('en-US')} venues`,
    // A test re-crawl of a paused venue: "Test re-crawl · Ball Arena". The
    // same "Test re-crawl" its run line leads with.
    trialVenue: (venue: string) => `Test re-crawl · ${venue}`,
    trialVenues: (count: number) =>
      `Test re-crawl · ${count.toLocaleString('en-US')} venues`,
    by: (handle: string) => `by @${handle}`,
    status: {
      running: 'Running',
      done: 'Done',
      didntStart: 'Didn’t start',
      failed: 'Failed',
    },
    // SUMMARY: "21 venues · 14 OK · 4 unchanged · 1 failed".
    venues: (count: number) =>
      count === 1 ? '1 venue' : `${count.toLocaleString('en-US')} venues`,
    ok: (count: number) => `${count.toLocaleString('en-US')} OK`,
    unchanged: (count: number) => `${count.toLocaleString('en-US')} unchanged`,
    failed: (count: number) => `${count.toLocaleString('en-US')} failed`,
    blocked: (count: number) => `${count.toLocaleString('en-US')} blocked`,
    // Partial, robots.txt and Not run, which the batch counts don't split.
    otherNotOk: (count: number) => `${count.toLocaleString('en-US')} not OK`,
    shows: (count: number) => showCount(count),
    soFar: (done: number, of: number) =>
      `${done.toLocaleString('en-US')} of ${of.toLocaleString('en-US')} so far`,
    // Ruling 18: a night's retry folds into its one row.
    retriedAt: (time: string) => `retried at ${time}`,
    parts: (parts: readonly string[]) => parts.join(' · '),
    minutes: (count: number) => `${count.toLocaleString('en-US')} min`,
    noTime: '—',
    // A row's accessible name: "Nov 11, 3:00 AM: Nightly, Done, 21 venues · 14 OK".
    // A row's accessible name, every column but WHEN after it:
    // "Nov 11, 3:00 AM: Nightly, Done, 21 venues · 14 OK, 18 min, $0.71".
    rowLabel: (when: string, parts: readonly string[]) =>
      `${when}: ${parts.filter((part) => part !== '').join(', ')}`,
    whenLabel: (date: string, time: string) => `${date}, ${time}`,
    // `A3/09/runs-filter-empty-d`. The board's "in the last 30 days" is left
    // off: the list pages back past 30 days.
    // Under All, nothing has ever run: no empty board is drawn, so the line.
    filterEmpty: {
      all: 'No crawls yet.',
      nightly: 'No nightly crawls.',
      by_hand: 'No by-hand crawls.',
      not_ok: 'Every crawl here was OK.',
    },
    loadMoreFailed: 'Couldn’t load more crawls.',
  },

  // A run's detail: the desktop side panel and the phone sheet
  // (`07/a-runs-detail`, `G2/run-detail-sheet`). Shared with 1d.
  runDetail: {
    // "Nov 9 · 3:02 AM · 212 s · $0.14"
    meta: (parts: readonly string[]) => parts.join(' · '),
    // The phone sheet's accessible name: the title and the chip's word, since
    // the chip is drawn and not read. "Nov 9 · 3:02 AM, Partial"
    sheetLabel: (when: string, outcome: string) => `${when}, ${outcome}`,
    pages: 'Pages',
    // Couldn't load {this}.
    pagesPage: 'this run’s pages',
    loadingPages: 'Loading pages…',
    noPages: 'No pages were kept for this run.',
    // "200 · 1.9 MB"
    pageLine: (parts: readonly string[]) => parts.join(' · '),
    // A page stored without an HTTP status (a platform or API read): neutral,
    // not a failure.
    noStatus: '—',
    // After a page's URL when it redirected: "→ …/events/2026".
    redirectedTo: (url: string) => `→ ${url}`,
    firstFailure: 'First failure',
    bytes: (count: number) => `${count.toLocaleString('en-US')} B`,
    kilobytes: (count: number) => `${count.toLocaleString('en-US')} KB`,
    megabytes: (count: string) => `${count} MB`,
    inspect: 'Inspect page',
    // On each PAGES row, beside its URL: inspect that page.
    inspectRow: 'Inspect',
    inspectRowLabel: (url: string) => `Inspect ${url}`,
    compare: (date: string) => `Compare with ${date}`,
  },

  // Inspect a fetched page (3b part 5): `04/inspect-a-fetched-page`, `G2/*`.
  inspect: {
    // The breadcrumb: Venues / {Venue} / Runs / Inspect.
    runsCrumb: 'Runs',
    crumb: 'Inspect',
    // "Inspect · ballarena.com/events"
    title: (page: string) => `Inspect · ${page}`,
    // The phone's back link: "Ball Arena · Runs".
    back: (venue: string) => `${venue} · Runs`,
    // "Ball Arena · run of Nov 9, 3:02 AM · 200 · 1.9 MB"
    meta: (parts: readonly string[]) => parts.join(' · '),
    runOf: (date: string, time: string) => `run of ${date}, ${time}`,
    // The phone line leads with it: "Run of Nov 9, 3:02 AM · 200 · 1.9 MB".
    runOfLead: (date: string, time: string) => `Run of ${date}, ${time}`,
    openLive: 'Open the live page',
    openLiveHint: (page: string) => `${page}, in your browser`,
    compareHint: 'The last full run, in the same view',
    menuLabel: 'Inspect actions',
    fetched: 'What we fetched',
    tabsLabel: 'Show the page as',
    tabs: { page: 'Page', text: 'Text', html: 'HTML' },
    // The Page frame's title: "ballarena.com/events as fetched, scripts off".
    frameTitle: (page: string) => `${page} as fetched, scripts off`,
    stoppedHere: (page: number) => `Stopped here: page ${page} never loaded`,
    keptFor: 'Fetched pages are kept for 14 days.',
    loading: 'Loading the page we fetched…',
    noText: 'This page has no text.',
    // The Page tab when the defused copy can't be shown safely.
    pageUnsafe: 'This page can’t be shown safely. Use the HTML or Text tab.',
    gone: {
      title: 'This run’s pages are gone',
      notKeptTitle: 'This page wasn’t kept',
      expired:
        'We keep fetched pages for 14 days, and this run is older. Its counts and reason are still on the Runs tab.',
      tooLarge: 'This page was too large to keep.',
      notStored: 'We didn’t keep this page’s HTML.',
      latestRun: 'Inspect the latest run',
    },
    couldntLoad: {
      title: 'Couldn’t load this page',
      body: 'Our copy of the page didn’t open. The run itself is fine, and nothing was changed.',
      tryAgain: 'Try again',
    },
  },

  // 3b part 6: the venue page's Guide tab and its edit panel
  // (`04/venue-guide`, `04/guide-edit-a-section`). Labels are the board's.
  venueGuide: {
    title: 'First-timer guide',
    preview: 'Preview as a fan',
    count: (published: number, total: number) =>
      `${published} of ${total} published. Fans see published sections on the venue page; drafts stay here.`,
    // A live guide has no drafts: only Publish saves (ruling).
    countLive: (published: number, total: number) =>
      `${published} of ${total} published. Fans see published sections on the venue page.`,
    // The phone row is one button: what it does, its state, then its text.
    rowLabel: (action: string, state: string, text: string) =>
      `${action}, ${state}: ${text}`,
    section: {
      insider_tip: 'Insider tip',
      accessibility: 'Accessibility',
      parking: 'Parking',
      age_policy: 'Age policy',
      bag_check: 'Bag check',
      coat_check: 'Coat check',
      will_call: 'Will call',
      food_drink: 'Food and drink',
      transit: 'Transit',
    },
    notWritten: 'Not written yet',
    state: {
      missing: 'Missing',
      published: 'Published',
      draft: 'Draft',
      cantDocument: 'Can’t document yet',
    },
    edit: 'Edit',
    write: 'Write',
    editLabel: (section: string) => `Edit ${section}`,
    writeLabel: (section: string) => `Write ${section}`,
    counter: (length: number, max: number) => `${length} / ${max}`,
    cantDocument: 'Can’t document yet',
    // Publishing acts on the whole guide, so the button says so (item 16).
    publish: 'Publish guide',
    publishing: 'Publishing…',
    // The Guide tab's bar on an unpublished guide with something written
    // (`16/guide-tab-d`, `16/guide-m`). There is no draft model, so it counts
    // sections written rather than changes not published (ruling).
    unpublishedBar: {
      lead: (written: number) =>
        written === 1 ? '1 section written.' : `${written} sections written.`,
      body: 'Fans don’t see the guide until you publish it.',
    },
    // The panel's line above Publish guide, before the first publish
    // (`16/guide-panel-d`). Rendered as a bold lead, then the rest.
    publishNote: {
      lead: 'Publish guide',
      rest: 'puts the guide live, every section at once.',
    },
    saveDraft: 'Save draft',
    saving: 'Saving…',
    publishBlocked:
      'Accessibility is required to publish. Write it, or mark it Can’t document yet.',
    publishGate: 'Add Accessibility before publishing.',
    menu: 'More for this guide',
    // The old guide block's unpublish confirm, split into title and body.
    unpublishConfirm: {
      title: 'Take this guide off the venue page?',
      body: 'The draft is kept, so you can publish it again.',
      confirm: 'Unpublish',
    },
    unpublish: 'Unpublish',
    unpublishHint:
      'Takes the guide off the venue page. Sections go back to Draft.',
    failed: {
      saved: 'Your text is still in the box.',
      unpublish: 'Couldn’t unpublish the guide',
      unpublishSaved: 'It is still on the venue page.',
      // The Guide tab bar's Publish guide: nothing was edited, only published.
      publish: 'Couldn’t publish the guide',
      publishSaved: 'Fans still don’t see it. Every section is kept.',
    },
  },

  venueDetailsClient: {
    header: {
      eyebrow: 'Venues · edit',
      title: 'Venue detail',
      subtitle:
        'Identity, ticketing, crawl config, editorial fields. LLM-assisted fields are always admin-reviewed before they save.',
    },
    // 3b part 1: the venue page's tab strip, in strip order.
    tabs: {
      label: 'Venue sections',
      overview: 'Overview',
      runs: 'Runs',
      source: 'Source',
      details: 'Details',
      guide: 'Guide',
    },
    actions: {
      makeFlagship: 'Make flagship',
      flagship: 'Flagship',
    },
    summary: {
      lastCrawl: 'last crawl ·',
      never: 'never',
      eventsLive: 'events live',
      health: 'health',
    },
    dangerZone: {
      crawlPause: {
        title: 'Pause crawling',
        description:
          'Stops every crawl of this venue, manual runs included. Its shows stay published.',
        pausedSince: (date: string) => `Paused since ${date}.`,
        // Menu line pattern (`A3/03/venue-menu-states`): "Paused by @hugh,
        // Oct 28: waiting on permission." The auto-pause's line carries "Try
        // a re-crawl first." while the menu offers one (not blocked).
        pausedBy: (name: string, date: string, reason: string | null) =>
          reason
            ? `Paused by ${name}, ${date}: ${reason}.`
            : `Paused by ${name}, ${date}.`,
        // An admin kept an auto-pause: a reason, but the crawler paused it.
        pausedSinceBecause: (date: string, reason: string) =>
          `Paused since ${date}: ${reason}.`,
        autoPaused: 'Auto-paused after 3 failures.',
        autoPausedTryRecrawl:
          'Auto-paused after 3 failures. Try a re-crawl first.',
        reasons: {
          waiting_on_permission: 'waiting on permission',
          site_broken_or_moved: 'site is broken or moved',
        },
        // Rule 10, through `states.saveFailed`: "Couldn't change crawling for
        // Ball Arena. Crawling is as it was. Nothing changed."
        failedWhat: (venue: string) => `crawling for ${venue}`,
        failedSaved: 'Crawling is as it was.',
        reasonLabel: 'Reason (kept in the audit log)',
        reasonPlaceholder: 'e.g. venue asked us to stop',
        pauseButton: 'Pause crawling…',
        resumeButton: 'Resume crawling',
      },
      remove: {
        title: 'Remove venue data',
        description:
          "For a venue that asked us to take its data down. Takes its shows off the site, stops crawls and deletes every price for its shows, users' submitted prices included. Shows stay in users' lists.",
        trigger: 'Remove data',
        removedNote:
          'Removed at their request: off the site, not crawled, prices deleted. Restoring it needs a separate approval.',
        dialog: {
          eyebrow: 'Removal request',
          heading: (venueName: string) => `Remove ${venueName}'s data?`,
          body: "Its shows leave the site and crawling stops. Every price for its shows is deleted, including users' submitted prices, and cannot be restored. The shows stay in users' Watching and Concerts lists.",
          reasonLabel: 'Reason (kept in the audit log)',
          reasonPlaceholder: 'e.g. venue emailed 2026-10-28 asking for removal',
          typedPrompt: (venueName: string) => `Type ${venueName} to confirm`,
          typedInputAriaLabel: 'Venue name confirmation',
          cancel: 'Cancel',
          confirm: 'Remove data',
          removing: 'Removing…',
          failed:
            'Removal failed. Reload the page to check its status before trying again.',
        },
      },
      pause: {
        title: 'Pause venue',
        description:
          'Takes the venue and all of its shows off the site, and stops crawls.',
        pauseButton: 'Pause venue',
        activateButton: 'Activate venue',
      },
      delete: {
        title: 'Delete venue',
        description:
          'Removes config + breaks links to existing events. Cannot be undone.',
      },
    },
  },

  crawlPausedBadge: {
    // Never plain "Paused": the venue status already says "Paused" for a
    // venue taken off the site. A crawl pause keeps its shows published.
    label: 'Crawl paused',
  },
  // 3e: the full-page Add a venue (`05-add-a-venue`). Field labels reuse
  // `venueDetails.fields`, so the venue page and this flow never drift.
  addVenue: {
    title: 'Add a venue',
    crumb: 'Add a venue',
    start: {
      subtitle: 'Start from a venue people asked for, or from scratch.',
      // `start-mobile`'s section label, drawn in mono caps.
      askedForLabel: 'Venues people asked for',
      fromScratch: 'Start from scratch',
      // `start-nobody-asked-yet`.
      emptyTitle: 'No venues asked for right now',
      emptyBody:
        'When fans use “Suggest a venue”, or name a venue we don’t have in feedback, it shows up here with how many asked.',
    },
    steps: {
      basics: 'Basics',
      source: 'Source',
      icon: 'Icon',
      guide: 'First-timer guide',
      review: 'Review',
      optional: 'Optional',
    },
    rail: {
      // The rail's header before a name is typed.
      unnamed: 'New venue',
      status: 'New venue · draft',
      done: 'Done',
      notYet: 'Not open yet',
    },
    stepOf: (step: number, total: number) => `Step ${step} of ${total}`,
    footer: {
      back: 'Back',
      cancel: 'Cancel',
      savedAsYouGo: 'Saved as you go',
      continue: 'Continue',
      saving: 'Saving…',
      skip: 'Skip for now',
    },
    // Step 4 (`05/step-4-first-timer-guide-optional`, `05/guide-mobile`,
    // `05/guide-nothing-to-draft-from`). The drafting and failed states are not
    // drawn; their words follow the Icon step's.
    guide: {
      title: 'First-timer guide',
      sub: 'Optional, but fans rely on it. Edit anything now; it saves as a draft. Accessibility is the one section it can’t publish without.',
      cardTitle: 'Guide',
      drafted: (pages: string, cost: string | null) =>
        `Drafted from ${pages} (allowed by robots.txt)${cost === null ? '' : `, about ${cost}`}. Every field is editable here.`,
      redraft: 'Redraft',
      redrafting: 'Drafting…',
      redraftFailed: 'Couldn’t redraft. Your fields are as you left them.',
      required: 'Required',
      surfacedFirst: 'Surfaced first',
      tags: {
        drafted: 'Drafted',
        check: 'Check this',
        blank: 'Blank',
        yours: 'Yours',
      },
      insiderHint:
        'Yours to write: the thing you’d tell a friend who’s never been. We don’t draft this one.',
      insiderPlaceholder:
        'e.g. Sit at the bar for late sets: no cover after 10.',
      from: (path: string) => `From ${path}`,
      fromNote: (path: string, note: string) => `From ${path}. ${note}`,
      left: (count: number) => `${count} left`,
      drafting: 'Reading the venue’s pages…',
      draftingSub:
        'Only pages robots.txt allows, a few seconds apart. This can take a minute.',
      failedTitle: 'Couldn’t draft the guide',
      failedBadge: 'Failed',
      tapToWrite: 'Tap to write',
      done: 'Done',
      failedBody: 'The guide starts blank if you’d rather write it yourself.',
      // The pages were read and the model call is what failed, so a retry
      // spends one more call (the page read is free).
      failedReadBody:
        'The pages were read; the draft itself didn’t come back. Try again spends one more call.',
      tryAgain: 'Try again',
      nothingTitle: 'Nothing to draft from',
      nothingBadge: 'Blank',
      nothingBody:
        'We found no FAQ, policy or accessibility page that robots.txt lets us read. The guide starts blank; every field is still editable here.',
      writeMyself: 'Write it myself',
      pageReading: 'Reading…',
      pageNext: 'Next',
      pageStatus: {
        read: 'Read',
        notFound: 'Not found',
        disallowed: 'Disallowed by robots.txt',
        offSite: 'On another site',
        unreachable: 'Couldn’t reach it',
        skipped: 'Not tried',
      },
      saveFailed: 'Couldn’t save the guide. Try again.',
    },
    // Step 3 (`05/step-3-icon-optional`, `icon-drafting`,
    // `icon-drafts-failed-the-style-check`, `icon-mobile`). Drafts come from the
    // venue's name and any reference images; the boards' "about $0.03" is left
    // out because the route reports no cost to show.
    icon: {
      title: (name: string) => `Give ${name} its icon`,
      phoneTitle: (name: string) => `An icon for ${name}`,
      sub: 'Optional. Skip it and the venue shows a plain pin until you add one from Details.',
      references: {
        title: 'References',
        hint: 'Screenshots or photos of the sign, marquee or room, like the ones you used for The Ogden and the Oriental. Drafts trace what’s distinctive in them.',
        add: 'Add image',
        addPhone: 'Add reference images',
        added: (count: number) => `${count} added`,
        remove: (name: string) => `Remove ${name}`,
        steerLabel: 'Steer the drafts',
        steerPlaceholder:
          'Steer it (optional): “the cocktail glass on the neon sign”',
        tooLarge: (name: string) =>
          `${name} is over 750 KB. Use a smaller image.`,
        wrongType: (name: string) =>
          `${name} isn’t a JPEG, PNG, WebP or GIF image.`,
        unreadable: (name: string) => `${name} couldn’t be read.`,
        limit: 'Three images at most. Remove one to add another.',
      },
      drafts: {
        title: 'Drafts',
        draft: 'Draft icons',
        more: (count: number) => `Draft ${count} more`,
        upload: 'Upload an SVG',
        gridNote: 'Same 24-point grid and 1.6 stroke as the other 21.',
        fromName: 'From the name',
        fromReference: (name: string) => `From ${name}`,
        uploaded: 'Your SVG',
        uploadedFrom: (file: string) => `From ${file}`,
        pick: 'Choose this icon',
        requestFailed: 'The drafts didn’t come back. Try again.',
        drafting: (count: number) => `Drafting ${count} icons…`,
        draftingBadge: 'Drafting',
        draftingSub: (sources: string) => `From ${sources}. About 15 seconds.`,
        draftingSourceName: 'the name',
        failedTitle: 'These drafts didn’t pass the style check',
        hiddenBadge: (hidden: number, total: number) =>
          `Hidden ${hidden} of ${total}`,
        failedBody: (reasons: string) =>
          `${reasons}, so we hid them rather than show icons that won’t match the set.`,
        reasonFill: (count: number) =>
          `${count} used ${count === 1 ? 'a fill' : 'fills'}`,
        reasonOffGrid: (count: number) => `${count} ran off the 24-point grid`,
        reasonInvalid: (count: number) => `${count} weren’t usable SVG`,
        draftAgain: 'Draft again',
        uploadFill: 'That SVG paints a fill. The set is strokes only.',
        uploadOffGrid: 'That SVG runs off the 24-point grid.',
        uploadInvalid:
          'That file isn’t an SVG the style check can read (24 by 24, strokes only).',
        uploadTooLarge: 'That file is too large for an icon.',
      },
      hero: {
        title: 'Venue page hero',
        note: 'The real hero: the glyph in neon over the backdrop for its setting. The setting is guessed from the venue; change it here.',
        backdrop: 'Backdrop',
        setting: 'Hero setting',
        // Draft wording, copy-review: where the guess came from (addendum 6, item 2).
        fromBasics: 'Guessed from the capacity type in Basics.',
        fromDefault: 'Street until Basics has a capacity type.',
      },
      use: (label: string) => `Use ${label}`,
      saveFailed: 'The icon didn’t save. Try again.',
    },
    // Step 5 (`05/review-desktop`, `05/review-not-ready`, `phone-addendum` going
    // live and go live failed). Under decision 4 option A nothing is on the site
    // until the first crawl lands, so the boards' "N shows appear now" is worded
    // as that crawl, and "Who's told" waits for the fan notice to exist.
    // No clock time on the nightly crawl: it runs at 02:07 MST or 03:07 MDT.
    review: {
      title: 'Ready to go live',
      sub: 'Check it once. Skipped steps can be finished later.',
      notReadyTitle: 'Not ready to go live',
      notReadyBadge: '1 required',
      notReadySub: 'Source hasn’t passed a test yet. Everything else can wait.',
      rows: {
        basics: 'Basics',
        source: 'Source',
        icon: 'Icon',
        guide: 'First-timer guide',
        details: 'Tickets and About',
      },
      sourcePassed: (found: number) =>
        `Calendar page · test found ${found} ${found === 1 ? 'show' : 'shows'}`,
      sourceNotPassed: 'Hasn’t passed a test',
      skipped: 'Skipped',
      guideSaved: (count: number) => `${count} of 9 sections written`,
      iconChosen: (label: string, setting: string) =>
        `${label} · ${setting} hero`,
      detailsLine: 'Fill in from Details any time',
      done: 'Done',
      later: 'Later',
      required: 'Required',
      edit: 'Edit',
      when: {
        title: 'When you go live',
        shows: 'Shows on the site',
        showsValue: 'After the first crawl, which starts right away',
        nightly: 'First nightly crawl',
        nightlyValue: 'Tonight',
        note: 'Later steps wait as dots on the venue page.',
      },
      goLive: 'Go live',
      going: 'Going live…',
      goLiveSub:
        'The first crawl starts right away. First nightly crawl is tonight.',
      fixSource: 'Fix Source',
      saveDraft: 'Save as draft',
      failedTitle: (name: string) => `${name} isn’t live yet`,
      failedBody: 'Nothing was published. Your setup is saved as a draft.',
      failedRobots:
        'The calendar page’s robots.txt now disallows it, so nothing was published. Fix Source or ask the venue.',
      tryAgain: 'Try again',
    },
    // `05/gone-live` and `phone-addendum` gone-live.
    gone: {
      title: (name: string) => `${name} is live`,
      crawlQueued:
        'The first crawl is running, and its shows land on the site when it finishes. First nightly crawl is tonight.',
      crawlUnknown:
        'Its shows land on the site when the first crawl finishes. First nightly crawl is tonight.',
      crawlNotQueued:
        'The first crawl didn’t start. Its shows land at tonight’s nightly crawl.',
      guidePublished: 'The first-timer guide went live with it.',
      guideDraft:
        'The first-timer guide stayed a draft: Accessibility isn’t written. Add it on the venue page to publish.',
      guideFailed:
        'The first-timer guide didn’t publish. Publish it from the venue page.',
      // The link after a draft or failed guide line (`03/gone-guide-draft-d`).
      guideOpen: 'Open the guide ›',
      open: 'Open the venue page',
      fan: 'See it as a fan',
      another: 'Add another',
      // The Waiting on line agrees with the guide line: a published guide
      // leaves it, a draft names why, a failed publish says so.
      waiting: (guide: 'published' | 'draft' | 'failed' | null) =>
        `Waiting on the venue page: Icon, ${
          guide === 'published'
            ? ''
            : guide === 'draft'
              ? 'First-timer guide (Accessibility), '
              : guide === 'failed'
                ? 'First-timer guide (not published), '
                : 'First-timer guide, '
        }Tickets, About.`,
    },
    basics: {
      title: 'The basics',
      subtitle:
        'Who and where. Everything here can change later except the link.',
      linkHint: 'Made from the name. Change it before going live, not after.',
      websitePlaceholder: 'venue.com',
      // `addendum-9/02-start-adding-it`: the fan's words, quoted above the
      // fields. "From @ana.b's suggestion, Nov 7."
      suggestion: {
        from: (handle: string | null, day: string) =>
          handle === null
            ? `From a suggestion, ${day}.`
            : `From @${handle}'s suggestion, ${day}.`,
        backToIt: 'Back to it',
        showAll: 'Show all',
        showLess: 'Show less',
      },
      robots: {
        title: 'robots.txt',
        checking: 'Checking…',
        allowed: 'Allows us',
        disallowed: 'Asks us not to',
        unknown: 'Couldn’t check',
        checkedNow: 'Checked just now',
        // No website yet: nothing to check.
        waiting: 'Add the website to check it.',
      },
    },
    // Step 2, Source (`05/step-2-source` and its state boards).
    source: {
      title: (venue: string) => `How we read ${venue}`,
      sub: 'We test it now, with the real crawler and the real rules, so you see the shows before anything goes live.',
      where: 'Where are its shows?',
      calendarPage: 'Calendar page',
      testAgain: 'Test again',
      test: {
        title: 'Test crawl',
        idle: 'Enter the calendar page link, then test it.',
        idleFeed: 'Pick a seller and enter the venue ID, then test it.',
        running: 'Running',
        runningTitle: (venue: string) => `Testing ${venue}…`,
        runningSub: 'The real crawler, at the real pace. About 10 seconds.',
        passed: 'Test passed',
        // The phone board (`05/source-mobile`) puts the count in the badge and
        // the two crawl rules on one line, instead of the desktop found line.
        passedCount: (shows: number) =>
          `Test found ${shows} ${shows === 1 ? 'show' : 'shows'}`,
        rules: 'robots.txt allows · 3 s pace',
        // How long the test took, appended to a line when the result has it.
        withTook: (line: string, ms: number) =>
          `${line} · ${Math.max(1, Math.round(ms / 1000))} s`,
        found: (shows: number, via: string, cost: string) =>
          `${shows} ${shows === 1 ? 'show' : 'shows'} found by ${via} · ${cost}`,
        noCost: 'no LLM cost',
        more: (count: number) =>
          `…and ${count} more. Nothing is published until Review.`,
        noneBadge: 'Test failed',
        noneTitle: 'We couldn’t find any shows',
        noneBody:
          'The page loaded, but HTML, JSON-LD and Haiku found no dated events. It may be the wrong page, or the calendar loads later.',
        failedTitle: 'The test crawl didn’t finish',
        failedBody: 'Something went wrong reading the page. Test again.',
        timedOut: 'The test is taking longer than usual. Test again.',
      },
      via: { html: 'HTML', jsonLd: 'JSON-LD', haiku: 'Haiku' },
      // A feed test reads the seller's own data, so it names the seller.
      viaFeed: (seller: string) => `the ${seller} feed`,
      feedNone: {
        badge: 'Test found no shows',
        sub: (seller: string, ms: number | undefined) =>
          ms === undefined
            ? seller
            : `${seller} · ${Math.max(1, Math.round(ms / 1000))} s`,
        body: (seller: string, id: string) =>
          `${seller} has no calendar for venue ID ${id}. Check the ID in the widget, or read the calendar page instead.`,
      },
      robots: {
        badge: 'Stopped',
        title: 'robots.txt asks us not to read this page',
        body: (host: string, path: string) =>
          `${host}/robots.txt disallows ${path} for our crawler. We stop here and never override it.`,
        what: 'What you can do',
        ask: 'Ask the venue…',
      },
      refused: {
        not_draft: 'This venue has already gone live.',
        test_pending:
          'A test of this venue is already running. Try again in a minute.',
      },
    },
    ask: {
      eyebrow: 'Ask the venue',
      title: (venue: string) => `Ask ${venue} for permission`,
      sub: 'A ready-to-send note. It opens in your own email, so it comes from you. We don’t send anything.',
      to: 'To',
      toPlaceholder: 'booking@venue.com',
      subject: 'Subject',
      open: 'Open in email',
      copy: 'Copy',
      copied: 'Copied',
      close: 'Close',
      after:
        'The venue stays a draft, with nothing published, until you say they agreed. If you haven’t marked a reply in 14 days, it comes back in Needs you.',
      failed: 'Couldn’t record the ask. Try again.',
    },
    errors: {
      nameRequired: 'Give the venue a name.',
      linkRequired: 'Give the venue a link.',
      linkInvalid:
        'Use 2 to 60 lowercase letters, numbers and hyphens, with no hyphen at either end.',
      linkTaken: 'Another venue has this link. Pick another.',
      websiteRequired: 'Add the venue’s website.',
      websiteInvalid: 'Enter a website, like venue.com.',
      saveFailed: 'Couldn’t save. Try again.',
    },
  },

  deleteVenueConfirm: {
    trigger: 'Delete venue…',
    header: {
      eyebrow: 'Destructive action',
      description:
        "This can't be undone. The venue config, crawl schedule, and ticketing defaults will be removed.",
    },
    removed: {
      heading: 'What gets removed',
      items: [
        'Venue config (name, slug, source URL, ticketing)',
        'Crawl schedule + extraction strategy + history',
        'About / Capacity / Neighborhood editorial copy',
        'Identity art seed',
      ],
    },
    survives: {
      heading: 'What survives',
      items: [
        'Individual event records (orphaned, can be re-linked or re-deleted manually)',
        'Fan-submitted prices and confirmations on those events',
      ],
    },
    gate: {
      label: 'Type',
      keyword: 'DELETE',
      labelSuffix: 'to confirm.',
      placeholder: 'DELETE',
    },
    actions: {
      keep: 'Keep venue',
      deleting: 'Deleting…',
      deletePermanently: 'Delete permanently',
      typeToEnable: 'Type DELETE to enable',
    },
    errors: {
      deleteFailed: 'Delete failed — please try again',
    },
  },

  deleteVenueDialog: {
    trigger: 'Delete…',
    header: {
      dangerLabel: 'danger · permanent',
      titlePrefix: 'Delete',
    },
    body: {
      description:
        'This will permanently delete the venue and detach all events that reference it. This cannot be undone.',
      consequences: {
        venueDeleted: 'deleted from',
        venueTable: 'venues',
        tableSuffix: 'table.',
        eventsNulled: 'will have their',
        venueIdField: 'venue_id',
        nulledSuffix: 'nulled. Events remain published.',
        crawlsStop: 'All scheduled crawls for this venue stop immediately.',
        publicPagePrefix: 'Public page at',
        publicPagePath: 'concertcrawl.app/v/…',
        publicPageSuffix: 'will 404.',
      },
    },
    confirmInput: {
      labelPrefix: 'Type',
      labelSuffix: 'to confirm',
      matchMessage: 'Match — delete is now enabled.',
      mismatchPrefix: "Doesn't match",
      mismatchSuffix: '. Type exactly, including capitalization.',
    },
    footer: {
      escCancel: 'cancel',
      cancelButton: 'Cancel',
      deleteButtonIdle: 'Delete venue',
      deleteButtonPending: 'Deleting…',
    },
    errors: {
      deleteFailed: 'Delete failed. Please try again.',
    },
  },

  events: {
    errors: {
      actionFailed: 'Action failed',
      saveFailed: 'Save failed',
      // The PATCH's 409 `past_locked`.
      pastLocked:
        'On a past show only the title, times, a past date and Hide can change. A postponed one can also get a new date or status.',
      // The PATCH's 409 `duplicate_show`.
      duplicateShow:
        'Another listing at this venue already has that date and time.',
      // POST sold-out's 409 `not_on_sale`, by reason.
      notOnSale: {
        cancelled: 'A cancelled show can’t be marked sold out.',
        postponed:
          'A postponed show can’t be marked sold out. Set its new date first.',
        delisted: 'A show that’s no longer listed can’t be marked sold out.',
        fallback: 'This show isn’t on sale, so it can’t be marked sold out.',
      },
    },
  },

  eventReviewTable: {
    empty: 'No events pending review. All extractions have been verified.',
    columns: {
      event: 'Event',
      date: 'Date',
      flags: 'Flags',
      source: 'Source',
      actions: 'Actions',
    },
    source: {
      viewSource: 'View source',
    },
    actions: {
      approvePending: 'Saving…',
      approve: 'Approve',
      reject: 'Reject',
      approveAriaLabel: (title: string) => `Approve ${title}`,
      rejectAriaLabel: (title: string) => `Reject ${title}`,
    },
    errors: {
      approveFailed: 'Failed to approve event. Please try again.',
      deleteFailed: 'Failed to delete event. Please try again.',
    },
    confirms: {
      deleteEvent: 'Delete this event? This cannot be undone.',
    },
  },

  editor: {
    monoLabelPrefix: 'edit event ·',
    viewDetailButton: 'View detail',
    unsavedChangeTooltip: 'Unsaved change',
    sections: {
      identityNumber: '01',
      identityTitle: 'Identity',
      pricingNumber: '02',
      pricingTitle: 'Pricing',
      classificationNumber: '03',
      classificationTitle: 'Classification',
      statusNumber: '04',
      statusTitle: 'Status',
      artNumber: '05',
      artTitle: 'Identity art',
      dangerNumber: '06',
    },
    fields: {
      title: 'Title',
      titlePlaceholder: 'Event title',
      artist: 'Artist / lineup',
      artistPlaceholder: 'Headliner + support',
      tourName: 'Tour name',
      tourNamePlaceholder: 'e.g. The Rising Tide Tour',
      tourNameHelp:
        'Shows as the kicker above the title. Crawls rarely pick this up, so set it by hand. Leave blank to clear it.',
      venue: 'Venue',
      date: 'Date',
      doors: 'Doors',
      show: 'Show',
      priceLow: 'Price low',
      priceLowPlaceholder: '35',
      priceHigh: 'Price high',
      priceHighPlaceholder: '65',
      priceSource: 'Source',
      priceUpdated: 'Updated',
      genreTags: 'Genre tags',
      genreEmptyHelp:
        "No genre yet — this event won't surface in genre browse.",
      lifecycleLabel: 'status · events.status',
      availabilityLabel: 'availability',
      verificationLabel: 'verification',
      confidenceLabel: 'confidence',
      sourceLabel: 'source',
      noSource: 'no source',
    },
    status: {
      upcoming: 'Upcoming',
      postponed: 'Postponed',
      cancelled: 'Cancelled',
      available: 'Available',
      soldOut: 'Sold out',
      unverified: 'Unverified',
      verified: 'Verified',
    },
    saveBar: {
      dirty: 'You have unsaved changes',
      save: 'Save',
      discard: 'Discard',
      saving: 'Saving…',
      saveFailed: 'Failed to save.',
    },
    dangerZone: {
      title: 'Danger zone',
      body: 'Merge or remove this event. Every action is reflected in the audit log.',
      mergeIntoAnother: 'Merge with another event…',
      deleteEvent: 'Delete event…',
    },
    mergeDialog: {
      eyebrow: 'merge events',
      heading: 'Merge this event into another',
      body: 'Pick the canonical event. Watchlist rows, sold-out/cancelled reports, fan price submissions, and the price log will all be moved to it. This event will then be deleted.',
      searchLabel: 'Search by title, artist, or venue',
      searchPlaceholder: 'e.g. Lord Huron, Mission Ballroom…',
      searchingHint: 'Searching…',
      noResults: 'No matches.',
      resultsHint: (count: number) =>
        `${count} match${count === 1 ? '' : 'es'} — pick one.`,
      sameEventDisallowed: "That's this event — pick a different one.",
      previewHeading: (sourceTitle: string, targetTitle: string) =>
        `Merge "${sourceTitle}" → "${targetTitle}"`,
      previewBody:
        "All user-side data moves to the target, then this event is deleted. This can't be undone.",
      cancel: 'Cancel',
      confirm: 'Merge',
      pickAnother: 'Pick another',
      mergeFailed: 'Failed to merge.',
    },
    statusControls: {
      newDateLabel: 'New date',
      // Pre-fills with the event's current date; admin picks the rescheduled
      // date when known. The PATCH endpoint takes a YYYY-MM-DD string, so no
      // TBD sentinel — admins can save without changing the date if the
      // reschedule is still being worked out, then come back to set it.
      newDateHint:
        'Pre-filled with the current date. Pick the rescheduled date when you know it.',
      verifyToggleLabel: 'Verified',
      verifyHint:
        'Verifying confirms this event is publishable. Send back to review unsets it.',
      availabilityLabel: 'availability',
      available: 'Available',
      soldOut: 'Sold out',
      provenance: {
        title: 'Sold-out provenance',
        methodLabel: 'How did you confirm?',
        methodOptions: {
          saw_listing: 'Saw it listed',
          venue_site: 'Venue website',
          bought_myself: 'Tried to buy it',
          other: 'Other',
        },
        urlLabel: 'Source URL (optional)',
        urlPlaceholder: 'https://…',
        noteLabel: 'Note (optional, 280 chars max)',
        notePlaceholder: 'e.g. "Friday GA gone; pit waitlist still open."',
      },
    },
    art: {
      regenerate: 'Regenerate',
      placeholderLabel: 'identity art',
      bodyPrefix: 'Generated from ',
      bodyArtistPrefix: 'artist · ',
      bodySuffix:
        '. Regenerate rerolls the seed. Swaps to a real press photo automatically when one lands (Phase 8).',
    },
    upcomingHint:
      'Postponed, cancelled, and sold-out events all stay published with a fan-facing banner — none are hidden.',
    classification: {
      reviewNeededPillLabel: 'LLM flagged for review',
      reviewNeededPillTooltip:
        'The classifier had reasonable doubt about whether this is a concert.',
      // Mark non-concert (shown when hiddenFromConsumer=false)
      markNonConcertTitle: 'Mark as non-concert',
      markNonConcertBodyBefore: 'Adds the ',
      markNonConcertTag: 'non-concert',
      markNonConcertBodyAfter:
        ' tag and unpublishes from the consumer app. Stays in the system.',
      markNonConcertButton: 'Mark non-concert',
      // Mark as concert (shown when hiddenFromConsumer=true)
      markAsConcertTitle: 'Mark as concert',
      markAsConcertBody:
        'Republishes this event to every consumer-facing surface. Use this when the classifier wrongly hid a real concert.',
      markAsConcertButton: 'Mark as concert',
      // Confirm-modal copy. Mark-non-concert reuses the existing
      // review.allEvents.nonConcertConfirm block — EventConfirmModal
      // already routes the 'non-concert' kind there (see task 3.5),
      // and the copy is what we'd otherwise be duplicating. Only the
      // inverse direction needs a new block.
      markAsConcertConfirm: {
        heading: 'Mark as concert?',
        body: 'The event re-appears on every consumer-facing surface within one router refresh cycle. You can flip it back later if the classification was wrong.',
        confirm: 'Mark as concert',
        cancel: 'Cancel',
        eyebrow: 'classification',
      },
    },
  },

  review: {
    allEvents: {
      deleteConfirm: {
        heading: 'Delete this event?',
        body: "It'll be removed from the catalog and the consumer app immediately. Fan-submitted prices on it are dropped too. This is recorded in the audit log.",
        confirm: 'Delete event',
        cancel: 'Cancel',
        eyebrow: 'destructive action',
      },
      nonConcertConfirm: {
        heading: 'Mark as non-concert?',
        body: 'The event stays in the catalog but is hidden from every consumer-facing surface. You can flip this back later if the classification was wrong.',
        confirm: 'Mark non-concert',
        cancel: 'Cancel',
        eyebrow: 'classification',
      },
    },

    missing: {
      lastSeenLabel: 'last seen',
      actionPostponed: 'Postponed',
      actionCancelled: 'Cancelled',
      actionDismiss: 'Dismiss',
      actionConfirmMove: 'Confirm move',
      chipMissed: (count: number) =>
        `missed ${count} sweep${count === 1 ? '' : 's'}`,
      chipCadence: 'expected daily',
      classificationRemoved: 'Likely removed',
      classificationCrawlGap: 'Possible crawl gap',
      classificationDuplicate: 'Possible duplicate',
      classificationMoved: 'Possibly moved',
      clusterBadge: (count: number, venue: string) =>
        `${count} missing at ${venue}`,
      checkAtVenue: 'Check at venue',
      checkAtVenueAria: (title: string) =>
        `Check ${title} on the venue's own site, opens in a new tab`,
      openEventAria: (title: string) => `Edit the event record for ${title}`,
      // venueName arrives via a LEFT JOIN, so a row can carry a live venueId
      // with no name. The link still works, so it still needs a label.
      openVenueAria: (venue: string | null) =>
        venue === null
          ? 'Open the admin page for this venue'
          : `Open the admin page for ${venue}`,
      venueUnknown: '—',
    },
  },

  feedback: {
    title: 'Feedback',
    // `07/feedback` and `07/feedback-done`: the chips over the list.
    chips: {
      to_read: 'To read',
      bugs: 'Bugs',
      ideas: 'Ideas',
      shows: 'Shows',
      venues: 'Venues',
      done: 'Done',
    },
    chipsLabel: 'Feedback filters',
    search: 'Search feedback',
    doneCaption:
      'Done items keep who finished them and whether they got a reply. Open one to reopen it.',
    // `07/feedback-nothing-to-read`.
    empty: {
      title: 'All read',
      body: 'Bugs and error reports also show in Needs you. Ideas and venue suggestions wait here.',
    },
    // Undrawn: an empty Done, and a search with no hits.
    doneEmpty: 'Nothing done yet',
    noMatch: {
      title: 'No feedback matches',
      body: 'Check the spelling, or clear the search.',
    },
    row: {
      handle: (handle: string) => `@${handle}`,
      // An error report with no reporter came in from Sentry.
      sentry: 'Sentry',
      separator: ' · ',
      doneBy: (handle: string) => `Done by @${handle}`,
      done: 'Done',
      // Read out for the pink dot, which is decoration.
      unread: 'Unread',
      // Addendum 7 `04/feedback-hints`: the row's marks.
      screenshot: 'Screenshot',
      alsoInNeedsYou: 'Also in Needs you',
      // Lower case to match the raw values the row showed before 0117.
      categoryLabel: {
        bug: 'bug',
        idea: 'idea',
        praise: 'praise',
        other: 'other',
        error_report: 'error report',
        venue_suggestion: 'venue suggestion',
        missing_show: 'missing show',
      },
      // Prefixes — concatenated with the row handle so each button gets a
      // unique accessible name. The "Expand feedback" stem stays intact for
      // the ui-audit harness, which targets buttons by /expand feedback/i.
      // The row opens the item (4b); the stem stays for the harness.
      expandLabel: 'Expand feedback details from',
    },
    // P47-19 4b: one item, in the side panel (`07/a-feedback-item-in-flow`)
    // or as a page on the phone (`07/feedback-item-mobile`), with addendum 7's
    // error report and venue suggestion (`02-error-reports`, `03-…`).
    item: {
      // "Nov 7 · 9:02 PM"
      when: (day: string, time: string) => `${day} · ${time}`,
      quote: (message: string) => `“${message}”`,
      errorTitle: (page: string) => `Something went wrong on ${page}`,
      venueTitle: 'A venue suggestion',
      screenshotAlt: 'The screenshot sent with it',
      fields: {
        page: 'Page',
        doing: 'Was doing',
        build: 'App version',
        device: 'Device',
        // metadata.digest: a server digest, or for a browser error the
        // client-made ID (c-…) shown on the error page.
        errorId: 'Error ID',
        sentryEvent: 'Sentry event',
        from: 'From',
        sentFrom: 'Sent from',
        // `04/admin-missing-show-d`, in the board's order.
        alsoToldUs: 'Also told us',
        venue: 'Venue',
        date: 'Date',
        link: 'Link',
        lastCrawl: 'Last crawl',
        listedThatNight: 'Listed that night',
      },
      // A missing show's title, "Fontaines D.C., The Gothic".
      showTitle: (artist: string, venue: string | null) =>
        venue ? `${artist}, ${venue}` : artist,
      // "Fri, Dec 12"
      showDate: (day: string) => day,
      nothingThatNight: 'Nothing that night',
      neverCrawled: 'Not crawled yet',
      // "Nov 7 · 9:02 PM · 15 shows, not this one"
      lastCrawl: (when: string, upcoming: number, listed: boolean) =>
        `${when} · ${upcoming.toLocaleString('en-US')} ${upcoming === 1 ? 'show' : 'shows'}${listed ? '' : ', not this one'}`,
      // `04/admin-crawl-found-d`: "Dec 1 · 3:04 AM · listed it", once a crawl
      // moved the report to Done by itself.
      lastCrawlListedIt: (when: string) => `${when} · listed it`,
      // "@maya, @sam" or "2 others"; a reporter with no handle counts as an other.
      alsoToldUsList: (handles: string[], anonymous: number) => {
        const parts = [
          ...handles.map((handle) => `@${handle}`),
          ...(anonymous > 0
            ? [`${anonymous} ${anonymous === 1 ? 'other' : 'others'}`]
            : []),
        ];
        return parts.join(', ');
      },
      addTheShow: 'Add the show',
      showFootnote:
        'Add the show opens Add a show with the venue, artist, date and link filled in. When a crawl lists it, this moves to Done by itself.',
      copy: 'Copy',
      copied: 'Copied',
      copyFailed: "Couldn't copy",
      // A device the widget didn't name, or a user agent we can't read.
      unknownDevice: 'Unknown device',
      // Beside the Done pill (`12/feedback-reopen-d`), which already says Done.
      doneBy: (handle: string, day: string | null) =>
        `by @${handle}${day ? `, ${day}` : ''}`,
      // `04/admin-crawl-found-d`: beside the Done pill when a crawl, not an
      // admin, moved a missing show there. "The Dec 1 crawl listed it"
      crawlListedIt: (day: string) => `The ${day} crawl listed it`,
      copyLabel: (field: string) => `Copy ${field}`,
      note: 'Note to yourself',
      notePlaceholder: 'Saved as you type',
      markDone: 'Mark done',
      startAdding: 'Start adding it',
      reopen: 'Reopen',
      github: 'GitHub',
      reply: 'Reply…',
      replyPhone: 'Reply',
      // `07/reply-in-flow` and `07/reply-mobile`.
      replyForm: {
        title: (handle: string | null) =>
          handle ? `Reply to @${handle}` : 'Reply to this fan',
        about: (title: string) => `About “${title}”`,
        back: 'Back to the feedback',
        markDone: 'Also mark this done',
        note: 'Arrives as one notice in the app and one email, signed by you. It’s a single reply, not a conversation: if they answer, it comes back as new feedback.',
        notePhone:
          'One notice in the app and one email. If they answer, it comes back as new feedback.',
        send: 'Send reply',
        sending: 'Sending…',
        cancel: 'Cancel',
        // `12/reply-failed-d`.
        failed: 'Couldn’t send the reply',
        nothingSent: 'Your text is still here. Nothing was sent.',
        // No answer came back, so whether it went is not known.
        unsure:
          'Your text is still here. We didn’t hear back; it can only go out once.',
        reporterLeft: 'They’ve deleted their account. Nothing was sent.',
        noEmail: 'Their account has no email address. Nothing was sent.',
        // `12/reply-sent-d`.
        sentTitle: (handle: string | null) =>
          handle ? `Reply sent to @${handle}` : 'Reply sent',
        sentDone: 'Marked done.',
        sentNoEmail: 'It’s in the app. The email didn’t go out.',
        // Another try, or another admin, got there first.
        alreadyReplied: 'Already replied',
        alreadyRepliedBody: 'The reply below went out. Your text wasn’t sent.',
      },
      // A sent reply on its item (`12/reply-sent-d`).
      repliedJustNow: 'Replied just now',
      repliedSuffix: (doneBy: string) => `${doneBy} · replied`,
      yourReply: (when: string) => `Your reply · sent ${when}`,
      sentToday: (time: string) => `today, ${time}`,
      sentOn: (day: string, time: string) => `${day}, ${time}`,
      deliveredBoth: 'In the app and by email.',
      deliveredApp: 'In the app. The email didn’t go out.',
      errorFootnote:
        'One report from one person. Copy the Sentry event to find it in Sentry.',
      reopenFootnote: 'Reopen moves it back to To read.',
      reopenRepliedFootnote:
        'Reopen moves it back to To read. It was a single reply, so Reply stays off.',
      failed: {
        markDone: "Couldn't mark it done",
        reopen: "Couldn't reopen it",
        note: "Couldn't save your note",
        stillToRead: "It's still in To read.",
        stillDone: "It's still in Done.",
        noteKept: 'Your last note is still saved.',
      },
    },
  },

  generateInviteForm: {
    expiresLabel: 'Expires (optional)',
    submitPending: 'Generating…',
    submitIdle: 'Generate Code',
  },

  // 5b, boards 07/invite-codes* and addendum-3 12/code-taken-d.
  // Admin 2b: the Needs you queue. Boards: 02/needs-you-desktop, needs-you-mobile,
  // all-clear, couldnt-load; addendum-3 01/filter-empty-d.
  // 4d Prices (boards 06 prices-*, add-a-price-mobile). Strings are the boards'.
  pricesPage: {
    title: 'Prices',
    subtitle: 'Submitted prices, Price checks, and shows still missing one',
    approve: {
      label: 'Approve every price myself',
      helper:
        'On while fewer than 50 people submit prices. Turn it off and prices a second fan confirms publish on their own; only Price checks and outliers reach Needs you.',
      people: (count: number) =>
        `${count} ${count === 1 ? 'person' : 'people'} submitting`,
      // The phone draws no switch, only this line under the title.
      phoneOn: 'Approving every price yourself',
      phoneOff: 'Prices a second fan confirms publish on their own',
      saveFailed: "Couldn't save that setting",
    },
    tabsLabel: 'Prices',
    tabs: {
      missing: 'Missing a price',
      submitted: 'Submitted prices',
      checks: 'Price checks',
    },
    phoneTabs: {
      missing: 'Missing',
      submitted: 'Submitted',
      checks: 'Checks',
    },
    missing: {
      hint: 'A backlog, not a queue: no badge. Soonest and most-Watched first, with the ticket page one tap away.',
      listLabel: 'Shows missing a price',
      columns: {
        date: 'Date',
        show: 'Show',
        venue: 'Venue',
        watching: 'Watching',
      },
      watching: (count: number) => `${count} Watching`,
      ticketPage: 'Ticket page',
      addPrice: 'Add price',
      adding: 'Adding…',
      moreRows: (count: number) => `${count.toLocaleString('en-US')} more`,
      loadMore: 'Load more',
      loadingMore: 'Loading…',
      loadMoreFailed: "Couldn't load more shows.",
      empty: {
        title: 'Every show has a price',
        body: 'New shows without one appear here, soonest first.',
      },
    },
    add: {
      eyebrow: 'Price',
      sheetTitle: 'Add a price',
      openTicketPage: 'Open ticket page',
      lowest: 'Lowest',
      highest: 'Highest',
      highestOptional: 'Highest (optional)',
      free: "It's free",
      soldOut: 'Sold out',
      source: 'Where you saw it',
      sourcePlaceholder: 'axs.com/events/…',
      note: 'Publishes now, as your submission. Then the next show without a price opens here, so you can work down the list.',
      // One show from Event edit (`06/edit-price-desktop`'s note, first line).
      noteSingle:
        'Saved as your submission, so Submitted prices keeps the history.',
      publishAndNext: 'Publish and next',
      publish: 'Publish',
      nothingLeft: 'That was the last show without a price.',
      needsPrice: 'Enter the lowest price, for example $50.',
      needsHighest: 'Enter a highest price that is at least the lowest.',
      needsSource: 'Enter a web address, or leave it empty.',
      alreadyPriced: 'That show already has a price.',
      saveFailed: "Couldn't save that price",
      soldOutFailed: "Published the price, but couldn't mark the show sold out",
    },
  },
  // 4d Prices, the Price checks tab (boards 06 prices-price-checks,
  // price-checks-mobile, prices-no-checks; addendum-3 price-checks-resolved-d).
  pricesChecks: {
    viewsLabel: 'Price checks',
    views: { open: 'Open', resolved: 'Resolved' },
    listLabel: 'Open Price checks',
    resolvedLabel: 'Resolved Price checks',
    listedNow: 'Listed now',
    priceCheck: 'Price check',
    today: 'Today',
    yesterday: 'Yesterday',
    noHandle: 'a fan',
    ticketPage: 'Ticket page',
    watching: (count: number) => `${count} Watching`,
    takeAnswer: (price: string) => `Use ${price}`,
    keepAnswer: (price: string) => `Keep ${price}`,
    // The audit reason the resolve API requires; the board draws no reason field.
    reason: 'Decided from Prices, Price checks.',
    resolveFailed: "Couldn't save that answer",
    alreadyDecided: 'Someone already decided that Price check.',
    footnote:
      'The same items are in Needs you; this tab is the full list, including resolved ones with who decided and when. Both fans hear back in Submitted prices.',
    empty: {
      title: 'No open Price checks',
      body: 'When a fan disagrees with a price, it lands here and in Needs you.',
    },
    resolved: {
      columns: { show: 'Show', answer: 'Answer', decided: 'Decided' },
      used: (price: string) => `Used ${price}`,
      kept: (price: string) => `Kept ${price}`,
      showing: (shown: number, total: number) => `Showing ${shown} of ${total}`,
      loadMore: 'Load more',
      loadingMore: 'Loading…',
      loadMoreFailed: "Couldn't load more Price checks.",
      empty: {
        title: 'Nothing resolved yet',
        body: 'Decided Price checks appear here.',
      },
      // The phone's read-only sheet (`23/checks-resolved-detail-m`).
      sheet: {
        wasListed: 'Was listed',
        used: 'Used',
        kept: 'Kept',
        confirmed: (count: number) => `${count} confirmed`,
        quoted: (note: string) => `“${note}”`,
        decided: 'Decided',
        told: 'Told',
        note: 'Note',
        toldBoth: 'Both submitters',
        // Undrawn: one side told, or neither.
        toldOne: (who: string) => `${who} only`,
        toldNone: 'Neither submitter',
        openShow: 'Open show',
        readOnly:
          'Read only. A resolved check can’t be reopened here; a new Price check from a fan opens a new one.',
      },
    },
  },
  needsYou: {
    title: 'Needs you',
    summary: (decisions: number, handledToday: number) =>
      `${decisions} ${decisions === 1 ? 'decision' : 'decisions'}. Soonest for fans first.${
        handledToday > 0 ? ` ${handledToday} handled today.` : ''
      }`,
    filtersLabel: 'Kind of decision',
    filters: {
      all: 'All',
      shows: 'Shows',
      venues: 'Venues',
      artists: 'Artists',
      prices: 'Prices',
      bugs: 'Bugs',
    },
    when: {
      today: 'Today',
      tomorrow: 'Tomorrow',
      now: 'Now',
      inDays: (days: number) => `In ${days} days`,
    },
    watching: (count: number) => `${count} watching`,
    reports: (count: number) =>
      `${count} ${count === 1 ? 'report' : 'reports'}`,
    batch: 'Batch',
    // The batch card's impact slot (`02/a-batch-of-prices`): the days-ahead
    // window its shows fall in.
    batchWindow: (min: number, max: number) => `Shows in ${min}–${max} days`,
    hiddenUntilDecided: 'Hidden until you decide',
    everyEmail: 'Every email',
    noFanImpact: 'No fan impact yet',
    // Undrawn: the card's "what happened" line. The API sends evidence lines,
    // not a sentence, so each kind's line is built from them.
    what: {
      showDropped: (venue: string | null, lastSeen: string | null) =>
        `Dropped off ${venue ?? 'the venue'}'s calendar${lastSeen ? `, last seen ${lastSeen}` : ''}.`,
      showMoved: (venue: string | null) =>
        `Looks like it moved${venue ? ` to ${venue}` : ''}.`,
      venueFailing: (failures: string | null) =>
        failures
          ? `Failed ${failures} crawls in a row.`
          : 'Its crawl is failing.',
      venueBlocked: (status: string | null) =>
        status
          ? `The site refused the crawler (HTTP ${status}).`
          : 'The site refused the crawler.',
      venueNoReply:
        'You asked for permission to list their calendar. Nothing has come back.',
      // `addendum-3/06-venue-notice`. The two short lines are for a venue with
      // nothing left on its page, or with no count to go by: neither is drawn.
      venueNotice: (venue: string | null, others: number | null) => {
        const name = venue ?? 'venue';
        if (others === null)
          return 'Check the source before you answer them one by one.';
        if (others === 0) return `No other ${name} shows are left on the page.`;
        return `The other ${others} ${name} ${others === 1 ? 'show is' : 'shows are'} still there, so it’s probably the venue, not us.`;
      },
      // `status` arrives already in words (`matchStatus` below).
      artist: (status: string | null, reports: string | null) =>
        `${status ?? 'No match status'}${reports ? `. ${reports} open reports.` : '.'}`,
      eventLowConfidence: (confidence: string | null) =>
        `Reads like it may not be a concert${confidence ? `. Confidence ${confidence}` : ''}.`,
      priceCheck: (listed: string | null, checked: string | null) =>
        `Listed ${listed ?? 'a price'}, a fan checked ${checked ?? 'another'}.`,
      priceBatch: (count: string | null) =>
        count === '1'
          ? '1 new price, confirmed by a second fan.'
          : count === null
            ? 'New prices, each confirmed by a second fan.'
            : `${count} new prices, each confirmed by a second fan.`,
      bug: (page: string | null) => `Reported${page ? ` on ${page}` : ''}.`,
      emailFailing: (
        count: number,
        code: number | null,
        clock: string | null,
      ) =>
        `The last ${count} ${count === 1 ? 'send' : 'sends'} failed.${code !== null ? ` Resend said ${code}${clock ? ` at ${clock}` : ''}.` : ''}`,
    },
    // `01-snooze/filter-empty-d`.
    emptyFilter: (kindLabel: string, others: number) =>
      `No ${kindLabel.toLowerCase()} waiting. ${others} other ${others === 1 ? 'decision is' : 'decisions are'}.`,
    showAll: 'Show all',
    // The price batch card's lead answer carries its count: "Approve all 8"
    // (`02/a-batch-of-prices`). The API's label stays the bare "Approve all".
    approveAllCount: (count: number) => `Approve all ${count}`,
    allClear: {
      title: 'All clear',
      body: (handledToday: number) =>
        handledToday > 0
          ? `Nothing needs a decision. You handled ${handledToday} today.`
          : 'Nothing needs a decision.',
      openHealth: 'Open Health',
      // The facts card under the line (`02-needs-you/all-clear`).
      facts: {
        lastCrawl: "Last night's crawl",
        lastCrawlValue: (ok: number, total: number) => `${ok} of ${total} OK`,
        nextCrawl: 'Next crawl',
        snoozed: 'Snoozed',
        // `01-snooze/all-clear-d`: how many, and when the first comes back.
        snoozedValue: (count: number, nextBack: string | null) =>
          `${count} ${count === 1 ? 'item' : 'items'}${nextBack ? ` · next back ${nextBack}` : ''}`,
      },
    },
    // The price batch sheet (`02-needs-you/a-batch-of-prices`): a phone bottom
    // sheet that lists the batch's prices to untick before Approve.
    priceBatch: {
      title: (count: number) =>
        `${count} new ${count === 1 ? 'price' : 'prices'}`,
      sub: 'Each one matches a second fan’s submission. Untick any you want to look at first.',
      // The desktop panel (`10-needs-you-panels/price-batch-d`) says the same in
      // its own words, and adds what approving does.
      panelSub:
        'Shows in the next 30 days. Each matches a second fan’s price. Untick any you want to look at first; they come back as their own item.',
      footnote:
        'Approving publishes them and thanks the fans in Submitted prices. It counts as one decision.',
      fans: (count: number) => `${count} ${count === 1 ? 'fan' : 'fans'}`,
      approve: (count: number) => `Approve ${count}`,
      approving: 'Approving…',
      cancel: 'Cancel',
      rowLabel: (name: string) => `Approve ${name}`,
      // A price whose show has no title, and the line's metadata separator.
      untitled: 'Untitled show',
      metaSeparator: ' · ',
      loading: 'Loading the prices…',
      loadFailed: 'Couldn’t load the prices.',
      retry: 'Try again',
      // Some of the batch is gone from the pending list (approved, rejected or
      // withdrawn) since the queue was read.
      gone: (count: number) =>
        count === 1
          ? '1 price is no longer waiting.'
          : `${count} prices are no longer waiting.`,
      allGone: 'None of these prices is waiting any more.',
      approveFailed: 'Couldn’t approve. Nothing changed.',
    },
    panel: {
      yourAnswer: 'YOUR ANSWER',
      details: 'DETAILS',
      whatHappened: 'WHAT HAPPENED',
      checkedForYou: 'CHECKED FOR YOU',
      whoSeesIt: 'WHO SEES IT',
      matchingShow: 'MATCHING SHOW',
      whatMovingDoes: 'WHAT MOVING DOES',
      likelyCause: 'LIKELY CAUSE',
      lastRuns: 'LAST 14 RUNS',
      lastSeen: 'Last seen',
      match: 'Match',
      blockedChip: (status: string) => `Blocked: ${status}`,
      artist: {
        title: (reports: number, name: string) =>
          `${reports} ${reports === 1 ? 'fan says' : 'fans say'} this photo isn’t ${name}`,
        reportsChip: (count: number) =>
          `${count} ${count === 1 ? 'report' : 'reports'}`,
        reportedPhoto: (count: number) =>
          `${count} ${count === 1 ? 'fan' : 'fans'} reported the photo.`,
        reportedOther: (count: number) =>
          `${count} ${count === 1 ? 'fan' : 'fans'} reported this artist.`,
        candidates: 'CANDIDATES, BEST FIRST',
        playsDenver: 'Plays Denver',
        current: 'Current',
        use: (name: string) => `Use ${name}`,
        // `02/artist-wrong-artist-report-or-unsure-match`: the Denver act.
        useDenver: (name: string) => `Use ${name} (Denver)`,
        searchForAnother: 'Search for another',
        currentPhoto: 'current photo',
        keepPhoto: 'Keep current photo',
      },
      event: {
        title: (name: string) => `Is “${name}” a concert?`,
        whyUnsure: 'WHY WE’RE UNSURE',
        underBar: (score: string, bar: string) =>
          `Haiku gave it ${score}, under the ${bar} bar.`,
        overBar: (score: string, bar: string) =>
          `Haiku gave it ${score}, at or over the ${bar} bar, and it still waits for you.`,
        fromPage: 'FROM THE VENUE’S PAGE',
        wouldList: 'WHAT WE’D LIST',
        price: 'Price',
        artist: 'Artist',
        when: 'When',
        where: 'Where',
        note: 'Not a concert hides it for good and teaches nothing automatically. It’s a show lists it as is.',
        edit: 'Edit, then list',
      },
      priceCheck: {
        titleStarts: (event: string, tier: string | null, price: string) =>
          `${event}: a fan says ${tier ?? 'tickets'} starts at ${price}`,
        titleIs: (event: string, tier: string | null, price: string) =>
          `${event}: a fan says ${tier ?? 'tickets'} is ${price}`,
        twoPrices: 'THE TWO PRICES',
        listedNow: 'LISTED NOW',
        check: 'PRICE CHECK',
        submitted: (day: string) => `Submitted ${day}`,
        fans: (count: number) => `${count} ${count === 1 ? 'fan' : 'fans'}`,
        checker: 'The fan who checked',
        checkerValue: (all: number, approved: number) =>
          `${all} ${all === 1 ? 'price' : 'prices'}, ${approved === all ? 'all approved' : `${approved} approved`}`,
        watching: (count: number, when: string) =>
          `${count} ${count === 1 ? 'person is' : 'people are'} Watching. The show is ${when}.`,
        use: (price: string) => `Use ${price}`,
        keep: (price: string) => `Keep ${price}`,
        openTicket: 'Open ticket page',
        note: 'Both fans hear back in Submitted prices.',
        today: 'Today',
      },
      // `addendum-7/04-email-failing/email-item-m`.
      emailFailing: {
        failedChip: 'Failing',
        countChip: (failed: number, of: number) => `${failed} of ${of} failed`,
        whatHappened: 'WHAT HAPPENED',
        what: (count: number, code: number | null, since: string | null) =>
          `Resend refused the last ${count} ${count === 1 ? 'send' : 'sends'}${code !== null ? ` with ${code}` : ''}${since ? `, starting ${since}` : ''}.`,
        nothingSince: (lastGood: string) =>
          `Nothing has gone out since ${lastGood}.`,
        checked: 'CHECKED FOR YOU',
        failedRow: (code: number | null) =>
          code === null ? 'Failed' : `Failed · ${code}`,
        lastGood: 'Last good send',
        who: 'WHO SEES IT',
        whoBody:
          'Fans Watching a show that moves or is cancelled don’t get the email. Nothing is lost on the site.',
        resendStatus: 'Resend status',
        resendStatusHref: 'https://resend-status.com',
        clears: 'Clears itself when a send goes through.',
        evidenceProvider: 'Resend',
        cardProvider: (lastGood: string | null) =>
          lastGood ? `Resend · last good send ${lastGood}` : 'Resend',
      },
      bug: {
        newChip: (ago: string) => `New · ${ago}`,
        kind: 'Bug report',
        report: 'REPORT',
        context: 'CONTEXT',
        from: 'From',
        page: 'Page',
        device: 'Device',
        // The page a report came from, by its first path segment: the nav's own
        // names where the app has them. A segment with a second part is one
        // thing (an event, a venue, an artist), not the list. Unmapped pages
        // keep their path.
        pageNames: [
          ['', 'Home'],
          ['events', 'Browse'],
          ['e', 'Event'],
          ['venues', 'Venues'],
          ['artists', 'Artist'],
          ['watching', 'Watching'],
          ['history', 'Concerts'],
          ['following', 'Following'],
          ['crews', 'Crews'],
          ['passport', 'Passport'],
          ['me', 'Account'],
          ['search', 'Search'],
          ['about', 'About'],
          ['whats-new', 'What’s new'],
          ['changelog', 'What’s new'],
        ] as ReadonlyArray<readonly [string, string]>,
        pageNamesDetail: {
          events: 'Event',
          venues: 'Venue',
          crews: 'Crew',
        } as Record<string, string>,
        ago: (minutes: number) =>
          minutes < 60
            ? `${Math.max(1, minutes)} min ago`
            : minutes < 60 * 24
              ? `${Math.floor(minutes / 60)} h ago`
              : `${Math.floor(minutes / (60 * 24))} d ago`,
        screenshotAlt: 'The reporter’s screenshot',
        openGithub: 'Open in GitHub',
      },
      showDropped: {
        sameAct: 'Same act, another venue',
        noneFound: 'None found',
        otherFine: (count: number, venue: string | null) =>
          `The other ${count} ${venue ?? 'venue'} ${count === 1 ? 'show' : 'shows'} crawled fine, so this isn’t a page problem.`,
        title: (name: string, venue: string | null) =>
          `${name} dropped off ${venue ?? 'the venue'}’s calendar`,
        wasOn: (name: string, venue: string | null, date: string | null) =>
          `${name} was on ${venue ?? 'the venue'}’s calendar${date ? ` until ${date}` : ''}, then stopped appearing.`,
        watchers: (count: number) =>
          count === 0
            ? 'Nobody is Watching it yet.'
            : count === 1
              ? '1 person is Watching it.'
              : `${count} people are Watching it.`,
        itsWhen: (when: string) => `It’s ${when}, so it ranks first.`,
        answerNote:
          'Cancelled and Postponed tell Watchers; Still on keeps it listed and stops this warning for this show.',
      },
      // `addendum-3/06-venue-notice/venue-notice-d`.
      venueNotice: {
        what: (
          count: number,
          venue: string | null,
          seen: string | null,
          gone: string | null,
        ) =>
          `${count} shows were on ${venue ?? 'the venue'}’s calendar${seen ? ` on ${seen}` : ''} and gone${gone ? ` on ${gone}` : ' in the next run'}.`,
        others: (count: number) =>
          count === 0
            ? 'The page loaded fine, but no other shows are on it.'
            : `The page loaded fine and ${count} other ${count === 1 ? 'show is' : 'shows are'} still on it.`,
        shows: (count: number) => `THE ${count} SHOWS`,
        more: (count: number) => `${count} more`,
        watchers: (count: number) =>
          count === 0
            ? 'Nobody is Watching any of them yet.'
            : count === 1
              ? '1 person is Watching one of them.'
              : `${count} people are Watching one of them.`,
        first: (when: string) => `The first is ${when}.`,
        note: 'Look at each splits this into one show card per show, soonest first. Nobody is told anything until you answer a show.',
      },
      showMoved: {
        title: (name: string, venue: string) => `${name} moved to ${venue}`,
        nowLists: (venue: string) =>
          `${venue} now lists the same act on the same night.`,
        crawled: (day: string) => `crawled ${day}`,
        doesWhat: (
          venue: string | null,
          from: string | null,
          watchers: number,
        ) =>
          `Keeps one event${venue ? `, now at ${venue}` : ''}.${
            watchers > 0
              ? ` The ${watchers} Watchers keep it and get one “Moved” notice.`
              : ''
          }${
            from
              ? ` Prices submitted for ${from} stay on the history, not the new listing.`
              : ''
          }`,
      },
      venue: {
        failingTitle: (venue: string | null, failures: number | null) =>
          `${venue ?? 'The venue'} stopped crawling${failures ? ` after ${failures} failures` : ''}`,
        blockedTitle: (venue: string | null) =>
          `${venue ?? 'The site'} refused our crawler`,
        // Authored: one sentence per error class the triage names.
        cause: {
          bot_detection: 'The site refused the crawler.',
          server_error: 'The site’s server is returning errors.',
          timeout: 'The site is not answering in time.',
          robots_disallowed: 'robots.txt disallows the page.',
          network_error: 'We could not reach the site.',
          parse_failure:
            'The page loads, but we could not read the calendar from it.',
          crawl_error: 'The runs do not say why.',
          unknown: 'The runs do not say why.',
        },
        answered: (
          venue: string | null,
          status: string | null,
          when: string | null,
        ) =>
          `${venue ?? 'The site'} answered${status ? ` with ${status}` : ''}${when ? ` on ${when}` : ''}. We flagged it blocked straight away and won’t retry on our own.`,
        live: 'Live',
        autoPaused: (failures: number) => `Auto-paused: ${failures} failures`,
        runShows: (count: number) =>
          `${count} ${count === 1 ? 'show' : 'shows'}`,
        askVenue: 'Ask the venue',
        askVenueFailed: 'Could not note the ask. Try again.',
        robotsTxt: 'robots.txt',
        robotsResult: {
          yes: 'Blocks the crawler',
          no: 'Allows the crawler',
          allowsPath: (path: string) => `Still allows ${path}`,
          unchecked: 'Not checked',
        },
        ourPace: 'Our pace',
        pace: '1 page every 3–5 s',
        beforeThis: 'Before this',
        okRuns: (count: number) =>
          `${count} OK ${count === 1 ? 'run' : 'runs'} in a row`,
        pagesRun: 'Pages this run',
        pages: (count: number) => `${count} ${count === 1 ? 'page' : 'pages'}`,
        refused:
          'We flagged it blocked straight away and won’t retry on our own.',
        stayListed: (next: string | null, count: number | null) =>
          `${
            count === null
              ? 'Its shows stay'
              : count === 1
                ? 'Its 1 show stays'
                : `Its ${count} shows stay`
          } listed but won’t update.${next ? ` The next one is ${next}.` : ''}`,
        checkSource: 'Check source',
        failingNote:
          'Re-crawl tries the HTML, JSON-LD and Haiku steps again. If the page changed, Check source opens the venue’s Source tab to fix the address or the selector.',
        blockedNote: 'Re-crawl once is a single, manual try.',
        // `05/no-reply-d` and `no-reply-m`: a draft whose permission note has
        // gone 14 days without an answer.
        noReply: {
          waitingChip: 'Paused: waiting on permission',
          whatHappened: (venue: string | null, asked: string | null) =>
            `You sent ${venue ?? 'the venue'} a permission note${asked ? ` on ${asked}` : ''} from your own mail. We saved it as a draft and set this reminder for 14 days later.`,
          whereItStands: 'WHERE IT STANDS',
          asked: 'Asked',
          stepsDone: 'Steps done',
          basics: 'Basics',
          source: (found: string | null) =>
            found ? `Source (${found} shows found)` : 'Source',
          askedFor: 'Asked for by',
          fans: (count: string) => `${count} ${count === '1' ? 'fan' : 'fans'}`,
          nobodyYet: (venue: string | null) =>
            `Nobody yet. ${venue ?? 'The venue'} is a draft.`,
          note: 'They said yes ends the wait and leaves the draft where you left it. Ask again opens the note in your mail and restarts the 14 days.',
        },
      },
    },
    list: 'Decisions waiting',
    // The API sends an artist's match status as an enum; the queue says it in
    // words, and passes an unknown status through as it came.
    matchStatus: (status: string) =>
      status === 'no_match'
        ? 'No match found'
        : status === 'ambiguous'
          ? 'More than one artist fits'
          : status,
    // `02/answered-with-undo`: the dashed line that takes the answered card's place.
    // `01-snooze/answered-d`: a notifying answer says how many Watchers were
    // told, only when the API reports a number above zero.
    answered: (name: string, label: string, told: number | null = null) =>
      `${name} marked ${label}.${told ? ` ${told} ${told === 1 ? 'Watcher was' : 'Watchers were'} told.` : ''}`,
    // A venue notice after Look at each: its show cards are in the queue now.
    splitLine: (count: number) =>
      `Split into ${count} show ${count === 1 ? 'card' : 'cards'}.`,
    // The notice card's meta (`06/venue-notice-d`).
    noticeRun: (stamp: string) => `${stamp} run`,
    noticeFirst: (date: string) => `first show ${date}`,
    snoozedLine: (name: string) => `${name} snoozed.`,
    // `01-snooze/answered-d`: the return time, with Undo beside it.
    snoozedUntilLine: (name: string, when: string) =>
      `${name} snoozed until ${when}.`,
    listedMeta: (range: string) => `listed ${range}`,
    undo: {
      action: 'Undo',
      failed: "Couldn't undo that.",
      failedSaved: 'The answer stands.',
    },
    // The reason a price check's answer records in the audit log: the board
    // draws no reason field, so the queue states where the call was made.
    priceCheckReason: 'Decided from Needs you',
    answerFailed: {
      // `10-needs-you-panels/panel-answer-failed` names the answer that failed
      // ("Couldn't start the re-crawl"); the rest follow that pattern.
      title: "Couldn't save that answer",
      titles: {
        still_on: "Couldn't mark it still on",
        postponed: "Couldn't mark it postponed",
        cancelled: "Couldn't mark it cancelled",
        moved: "Couldn't move the show",
        move_to: "Couldn't move the show",
        look_at_each: "Couldn't split the notice",
        re_crawl_now: "Couldn't start the re-crawl",
        re_crawl_once: "Couldn't start the re-crawl",
        keep_paused: "Couldn't keep it paused",
        pause_crawling: "Couldn't pause crawling",
        pick_the_right_artist: "Couldn't save the artist",
        keep_this_match: "Couldn't keep the match",
        no_photo: "Couldn't hide the photo",
        not_a_concert: "Couldn't hide the event",
        its_a_show: "Couldn't keep the event",
        use_checked_price: "Couldn't settle the price check",
        keep_listed_price: "Couldn't settle the price check",
        approve_all: "Couldn't approve the prices",
        send_test: "Couldn't send the test",
      } as Record<string, string>,
      saved: 'The item stays here. Nothing changed.',
    },
    // A notifying answer sits behind a confirm and has no Undo (decision 2).
    confirmNotify: {
      title: (label: string) => `${label}?`,
      body: 'Fans watching this show are told right away. This can’t be undone.',
    },
    // `02/snooze-menu`.
    snooze: {
      menuLabel: 'Snooze this decision',
      oneDay: 'Snooze 1 day',
      oneDaySub: 'Back tomorrow at 8 AM.',
      aWeek: 'Snooze a week',
      backOn: (day: string) => `Back ${day} at 8 AM.`,
      untilDate: 'Until a date…',
      untilDateSub: 'For off-season venues and slow replies.',
      dateTitle: 'Snooze until',
      // `01-snooze/snooze-until-a-date-d`: when it comes back, and that a
      // venue filling up early does not bring it back early.
      returns: (day: string) => `Back on ${day} at 8 AM.`,
      staysSnoozed: (venue: string) =>
        `If ${venue} fills up before then, it stays snoozed; nothing comes back early.`,
      setDate: (day: string) => `Snooze until ${day}`,
      back: 'Back',
      previousMonth: 'Previous month',
      nextMonth: 'Next month',
      notUseful: 'Not useful…',
      notUsefulSub: (venue: string) =>
        `Turns this kind of warning off for ${venue}.`,
      // `01-snooze/not-useful-d`: the warning is named, the reason picked.
      reasonTitle: (warning: string, venue: string) =>
        `Turn off “${warning}” for ${venue}?`,
      reasonSub:
        'Other warnings for this venue keep coming. Turn it back on from the venue’s Overview.',
      reasons: [
        'It’s normal for this venue',
        'We already know why',
        'Other',
      ] as const,
      reasonNote: 'Anything to add? (optional)',
      turnOff: 'Turn it off',
      warningOf: {
        'show-dropped': 'Show dropped off',
        'show-moved': 'Show moved',
        'venue-failing': 'Crawl failing',
        'venue-blocked': 'Venue blocked',
        'venue-no-reply': 'No reply',
        'venue-notice': 'Shows dropped together',
        artist: 'Photo reports',
        'event-low-confidence': 'Not sure it’s a concert',
        'price-check': 'Price check',
        'price-batch': 'Price batch',
        bug: 'Bug report',
        'email-failing': 'Email failing',
      } as const,
      failed: "Couldn't snooze that",
    },
    // The phone's item page (`02/an-item-mobile`, `01-snooze/item-menu-m`):
    // the back row's ⋯ opens a sheet of the snooze rows plus the venue link.
    itemPage: {
      more: 'More actions',
      openVenue: (venue: string) => `Open ${venue}`,
      openVenueSub: 'The venue page, on its Runs tab.',
      close: 'Close',
    },
  },
  peoplePage: {
    title: 'People',
    subtitle:
      'Handles, not emails. Open someone to change their role or what they can try early.',
    phoneSubtitle: (total: number) => `${total} · handles, not emails`,
    search: 'Search by handle',
    chips: {
      label: 'Who to show',
      everyone: 'Everyone',
      beta: 'Beta',
      promoter: 'Promoter',
      admin: 'Admin',
      test: 'Test accounts',
      testShort: 'Test',
    },
    // Undrawn: the list opened from a code's "See all N".
    codeChip: (code: string | null) => (code ? `Code ${code}` : 'This code'),
    clearCode: 'Remove this filter',
    columns: {
      person: 'PERSON',
      role: 'ROLE',
      joined: 'JOINED',
      lastActive: 'LAST ACTIVE',
      watching: 'WATCHING',
    },
    roles: {
      user: 'Member',
      beta: 'Beta',
      promoter: 'Promoter',
      admin: 'Admin',
      sub_admin: 'Staff',
    },
    testTag: 'TEST',
    // JOINED after the date: "Oct 2 · code REDROCKS".
    joined: {
      code: (code: string) => `code ${code}`,
      poster: (code: string) => `poster ${code}`,
      founder: 'founder',
      test: 'test',
    },
    active: {
      now: 'Now',
      yesterday: 'Yesterday',
      minutes: (count: number) => `${count}m ago`,
      hours: (count: number) => `${count}h ago`,
      days: (count: number) => `${count}d ago`,
      // The phone's line: "Active 2h ago", "Active yesterday".
      phone: (when: string) => `Active ${when.toLowerCase()}`,
    },
    footer: (shown: number, total: number) =>
      `${shown} of ${total} · newest activity first`,
    // Undrawn: the pager under a list longer than one page.
    itemLabel: 'people',
    // Undrawn: the API stops reading accounts past its cap.
    truncated:
      'Not everyone is listed: there are more people than this list can read.',
    noResults: {
      title: 'Nobody matches',
      body: 'Check the spelling of the handle, or clear the filters.',
      clear: 'Clear filters',
    },
  },
  // 5a person page (`07/person`, `07/person-mobile`, addendum-3 `12/person-menu-d`).
  personPage: {
    back: 'People',
    joined: (date: string, how: string | null) =>
      how ? `Joined ${date} ${how}` : `Joined ${date}`,
    // Undrawn past "with code": how someone else came in.
    joinedAs: {
      code: (code: string) => `with code ${code}`,
      poster: (code: string) => `with poster ${code}`,
      founder: 'as a founder',
      test: 'as a test account',
    },
    active: (when: string) => `active ${when.toLowerCase()}`,
    stats: {
      watching: 'Watching',
      concerts: 'Concerts',
      submittedPrices: 'Submitted prices',
      feedback: 'Feedback',
    },
    role: 'Role',
    roleCaption: (role: string) =>
      `${role}. Beta testers see what is on for Beta in Feature flags and wear the Beta badge. Promoter is kept for later. Making someone an admin asks first.`,
    // Rule 10's line when the API refuses a role change (the self-demote 403).
    roleRefused: 'You can’t take Admin away from yourself.',
    roleFailed: 'The role didn’t change. Try again.',
    makeAdmin: {
      title: (name: string) => `Make ${name} an admin?`,
      body: 'Admins see every page here, including people’s emails when they choose to show them, and can change venues, prices and flags. This is logged.',
      confirm: 'Make admin',
    },
    // Undrawn: Admin to a lower role asks first with the same dialog (#25).
    removeAdmin: {
      title: (name: string, role: string) => `Make ${name} a ${role}?`,
      body: 'They stop seeing every page here, including people’s emails, and can no longer change venues, prices and flags. This is logged.',
      confirm: (role: string) => `Make ${role}`,
    },
    change: (from: string, to: string) => `${from} → ${to}`,
    toast: {
      title: (name: string, role: string) => `${name} is now ${role}`,
      betaOff:
        'Their Beta badge and Beta flags are off on their next page load.',
      betaOn:
        'Their Beta badge and Beta flags are on from their next page load.',
      undo: 'Undo',
    },
    account: 'Account',
    email: 'Email',
    showEmail: 'Show email',
    noEmail: 'No email on file',
    emailShown: 'Shown to you · logged',
    emailShownNote:
      'Shown for this visit only, and written to the Activity log with your handle. Hidden again when you leave the page.',
    emailFailed: 'Couldn’t show the email. Try again.',
    signsInWith: 'Signs in with',
    inviteCode: 'Invite code',
    inviteCodeCount: (code: string, count: number) =>
      `${code} · 1 of ${count} who joined with it`,
    testAccount: 'Test account',
    testAccountCaption:
      'Left out of counts, Beta and Needs you. Any role can be one.',
    testAccountFailed: 'Not saved, so the switch is back where it was.',
    recentTitle: 'Recent',
    recent: {
      price: (range: string, artist: string, venue: string) =>
        `Submitted ${range} for ${artist} at ${venue}`,
      feedback: (message: string) => `Feedback: “${message}”`,
      artist: {
        different_artist: (subject: string) =>
          `Reported the wrong artist on ${subject}`,
        wrong_photo: (subject: string) =>
          `Reported the wrong photo on ${subject}`,
        not_an_artist: (subject: string) =>
          `Reported ${subject} as not an artist`,
      },
      event: {
        'sold-out': (subject: string) => `Reported ${subject} sold out`,
        cancelled: (subject: string) => `Reported ${subject} cancelled`,
        postponed: (subject: string) => `Reported ${subject} postponed`,
        available: (subject: string) => `Reported ${subject} on sale again`,
      },
      other: (subject: string) => `Reported a problem with ${subject}`,
    },
    menu: {
      label: (name: string) => `More for ${name}`,
      signOut: 'Sign them out everywhere…',
      signOutHint: 'For a lost phone. They can sign in again.',
      // `A3/12/person-menu-d`: opens Submitted prices filtered to them.
      seePrices: 'See their Submitted prices',
      seePricesHint: (count: number) =>
        `${count} ${count === 1 ? 'price' : 'prices'}`,
    },
    signOut: {
      title: (name: string) => `Sign ${name} out everywhere?`,
      body: (name: string) =>
        `${name} is signed out on every phone and computer within a minute. Nothing else changes: their Watching, Concerts and prices stay. They can sign in again right away.`,
      confirm: 'Sign them out',
      done: (name: string) => `Signed ${name} out everywhere`,
      doneBody: 'They can sign in again.',
      failed: 'They weren’t signed out. Try again.',
    },
  },
  codesPage: {
    title: 'People',
    subtitle:
      'Invite codes let people in before launch. One code can seat many people.',
    newCode: 'New code',
    tabs: {
      label: 'People',
      people: 'People',
      codes: 'Invite codes',
      codesShort: 'Codes',
      posters: 'Posters',
    },
    columns: {
      code: 'CODE',
      seats: 'SEATS USED',
      expires: 'EXPIRES',
      status: 'STATUS',
      madeBy: 'MADE BY',
    },
    status: {
      active: 'Active',
      full: 'Full',
      expired: 'Expired',
      revoked: 'Revoked',
    },
    seatsUsed: (used: number, max: number) => `${used} of ${max}`,
    // A member's share code: its cap is a ceiling, never drawn.
    seatsJoined: (joined: number) => `${joined.toLocaleString('en-US')} joined`,
    never: 'Never',
    expiresOn: (date: string | null) =>
      date ? `Expires ${date}` : 'Expires never',
    posterLabel: (label: string | null) =>
      label ? `Poster · ${label}` : 'Poster',
    // A member's own share code, from `design_handoff_share_app`.
    memberLabel: (name: string | null) =>
      name ? `Personal · @${name}` : 'Personal',
    formerAdmin: 'A former admin',
    footer:
      'Revoked and expired codes stay listed, so you can see who they brought in.',
    empty: {
      title: 'No invite codes yet',
      // `max` is the seat cap (`MAX_SEATS`, 500), so the line can't drift.
      body: (max: number) =>
        `Make one for a friend or a poster. Each can seat up to ${max} people.`,
    },
    menu: {
      // Names the row, so a screen reader can tell the menus apart.
      trigger: (code: string) => `Actions for ${code}`,
      columnLabel: 'Code actions',
      copyLink: 'Copy link',
      copyLinkEnded: 'Shows “This code has ended” when opened.',
      copied: 'Link copied',
      copyFailed: "Couldn't copy the link.",
      makePoster: 'Make a poster',
      makePosterHint: 'Opens Posters with this code picked.',
      seeWhoJoined: 'See who joined',
      seeWhoJoinedHint: (joined: number) =>
        `Opens the code: ${joined} ${joined === 1 ? 'person' : 'people'}.`,
      edit: 'Edit…',
      editHint: 'Label, seats or expiry.',
      revoke: 'Revoke…',
      revokeHint: 'Nobody new can join. Asks first.',
      reactivate: 'Reactivate…',
      reactivateHint: 'Lets people join again. Asks first.',
    },
    panel: {
      byline: (label: string | null, maker: string) =>
        label ? `${label} · made by ${maker}` : `Made by ${maker}`,
      expires: 'Expires',
      lastUsed: 'Last used',
      whoJoined: (joined: number) => `Who joined with it · ${joined}`,
      joined: (date: string, role: string | null) =>
        role ? `Joined ${date} · ${role}` : `Joined ${date}`,
      roles: {
        admin: 'Admin',
        promoter: 'Promoter',
        beta: 'Beta',
        sub_admin: 'Staff',
      },
      addSeats: 'Add seats',
      seeAll: (joined: number) => `See all ${joined}`,
      // Undrawn: someone who joined before picking a handle.
      noHandle: 'No handle yet',
    },
    form: {
      editNote: 'The code itself can’t change; printed posters use it.',
      // `07/new-code-mobile` (the sheet).
      newTitle: 'New code',
      // `12/code-taken-d` (the desktop panel).
      newPanelTitle: 'New invite code',
      label: 'Label (only you see it)',
      code: 'Code',
      codeHint:
        'Letters and numbers. Suggested from the label; change it if you like.',
      codeTaken: (code: string, suggestion: string | null) =>
        suggestion
          ? `${code} is already a code. Try ${suggestion}.`
          : `${code} is already a code.`,
      codeRule: '4 to 20 letters and numbers. Not case-sensitive.',
      // Undrawn: the API reserves the generated codes' prefix.
      codeReserved: (prefix: string) => `Codes can't start with ${prefix}.`,
      seats: 'Seats',
      other: 'Other',
      otherLabel: 'Seats, 1 to 500',
      seatsNewHint: '1 to 500 people can join with it.',
      seatsEditHint: (used: number) =>
        `${used} already used; can’t go below that.`,
      seatsFloor: (used: number) => `${used} already used`,
      expires: 'Expires',
      keep: (date: string) => `Keep ${date}`,
      expiry: {
        never: 'Never',
        d7: '7 days',
        d30: '30 days',
        d90: '90 days',
      },
      posterNext: 'Make a poster for it next',
      posterNextHint: 'Opens Posters with this code picked.',
      save: 'Save',
      make: 'Make code',
      cancel: 'Cancel',
      makeFailed: "Couldn't make the code. Try again.",
      // SaveFailedToast's "what is still saved", e.g. "REDROCKS is still active."
      stillStatus: (code: string, status: string) =>
        `${code} is still ${status.toLowerCase()}.`,
    },
    revoke: {
      title: (code: string) => `Revoke ${code}?`,
      body: (code: string, joined: number) =>
        [
          `Nobody new can join with ${code}.`,
          // Nobody has joined yet: there are no accounts to reassure about.
          joined === 0
            ? null
            : joined === 1
              ? 'The 1 person who already joined keeps their account.'
              : `The ${joined} people who already joined keep their accounts.`,
          'A poster with this code will show “This code has ended” when scanned.',
        ]
          .filter(Boolean)
          .join(' '),
      keep: 'Keep it',
      confirm: 'Revoke',
    },
    reactivate: {
      title: (code: string) => `Reactivate ${code}?`,
      body: (code: string, max: number, used: number) =>
        `People can join with ${code} again, up to its ${max} ${max === 1 ? 'seat' : 'seats'} (${used} used).`,
      // `07/reactivate-a-code`, without "because…": no reason is stored.
      revokedOn: (date: string) => `It was revoked on ${date}.`,
      keep: 'Keep it ended',
      confirm: 'Reactivate',
    },
  },

  inviteCodes: {
    poster: {
      tabs: { codes: 'Codes', posters: 'Posters', label: 'Invite codes' },
      title: 'Print a poster',
      subtitle:
        'One shared code per poster. Pick the code, pick the look, print at Letter.',
      steps: { code: 'Code', look: 'Look', print: 'Print' },
      newCode: 'New poster code',
      seatsTaken: (taken: number, max: number) =>
        `${taken} of ${max} seats taken`,
      expiresNever: 'Never expires',
      expiresOn: (date: string) => `Expires ${date}`,
      full: 'Every seat is taken. Mint a new code to put up another poster.',
      personalNote:
        "Personal codes (1 seat) don't show here. A poster needs a code many people can use.",
      // From the mobile board: the one-card picker's count of the rest.
      moreCodes: (more: number, full: number) =>
        `${more} more poster code${more === 1 ? '' : 's'}${full > 0 ? `, ${full} full` : ''}`,
      form: {
        label: "Where it's going",
        labelHint: 'Only admins see this. It helps you tell posters apart.',
        seats: 'Seats',
        seatsOther: 'Other',
        seatsHint: 'How many people this one code lets in. 2 to 500.',
        expires: 'Expires',
        never: 'Never',
        days30: '30 days',
        days90: '90 days',
        submit: 'Mint and preview',
        pending: 'Minting…',
        cancel: 'Cancel',
        previewNote: "The preview switches to the new code once it's minted.",
        mintedNoId: "Minted, but couldn't select it. Find it in the list.",
        mintedMissing:
          "Minted, but the list didn't refresh. Reload the page to find it.",
        mintFailed: "Couldn't mint the code. Try again.",
      },
      look: {
        night: {
          name: 'Night',
          hint: 'Color printer. Reads best in a dark bar.',
        },
        paper: {
          name: 'Paper',
          hint: 'Any printer, black ink. Copies well, works on colored paper.',
        },
      },
      tearTabs: {
        name: 'Tear-off tabs',
        hint: 'Nine tabs with the code along the bottom. The QR shrinks to 3.5 in, so it scans from about 6 ft instead of 8.',
      },
      print: 'Print poster',
      qrDownload: 'QR as SVG',
      qrShort: 'QR',
      printTipsHeading: 'In the print dialog',
      printTips: [
        'Letter at 100% scale',
        'Margins: None',
        'Background graphics on (Night needs it)',
        'Headers and footers off',
      ],
      scanTip: 'Before you hang it, scan the printout from across the room.',
      previewLabel: 'Preview · 8.5 × 11 in',
      previewSpec: {
        full: 'QR 4.5 in · scans from about 8 ft',
        tabs: 'QR 3.5 in · scans from about 6 ft',
      },
      notPrintable:
        "That code can't be printed: it's full, expired, revoked or a personal code. Pick another.",
      noCodes: 'No poster codes yet. Mint one to print a poster.',
      // From 07/posters-mobile: the phone's own strings. Desktop keeps the
      // keys above.
      phone: {
        step: (num: number, name: string) => `${num} · ${name}`,
        change: 'Change',
        look: {
          night: 'Dark, glowing. Turn on Background graphics when printing.',
          paper: 'One ink on white. Cheapest to print.',
        },
        tearTabsHint: 'The QR shrinks to 3.5 in to make room.',
        checklist: [
          'US Letter, scale 100%',
          'Background graphics on',
          'Test scan from 6 ft',
        ],
        print: 'Print',
        // From 32/poster-preview-m and 32/poster-enlarged-m.
        enlarge: 'Enlarge',
        enlargedTitle: (look: string, code: string) => `${look} · ${code}`,
        paperSize: 'US Letter',
        close: 'Close',
        back: 'Back',
        pinchHint: 'Pinch to zoom. Check the QR scans before you print.',
      },
    },
  },

  generateField: {
    idle: {
      generateButton: 'Generate with AI',
    },
    loading: {
      label: 'Generating…',
      estimatedTime: '~3–5s',
      cancel: 'Cancel',
    },
    review: {
      suggestedLabel: 'suggested',
      llmBadge: 'llm',
      sourcesPrefix: 'SOURCES: ',
      accept: 'Accept',
      regenerate: 'Regenerate',
      discard: 'Discard',
    },
    accepted: {
      label: 'generated · accepted',
    },
    error: {
      fallback: 'Generation failed',
      retry: 'retry',
    },
  },

  shell: {
    brand: { admin: 'ADMIN' },
    // The phone back link's landmark (venue-overview-m draws "‹ Venues").
    phoneBack: { ariaLabel: 'Back' },
    nav: {
      ariaLabel: 'Admin',
      needsYou: 'Needs you',
      health: 'Health',
      venues: 'Venues',
      events: 'Events',
      artists: 'Artists',
      prices: 'Prices',
      people: 'People',
      featureFlags: 'Feature flags',
      crawlRuns: 'Crawl runs',
      operations: 'Operations',
      groups: { manage: 'MANAGE', system: 'SYSTEM' },
      badgeAriaLabel: (count: number) =>
        `${count} ${count === 1 ? 'decision' : 'decisions'} waiting`,
    },
    tabBar: { ariaLabel: 'Admin sections', more: 'More' },
    more: {
      title: 'More',
      details: {
        health: 'Venues, cost, email',
        // Addendum 10: venues that failed last night, are blocked or were
        // paused by the crawler, then Email failing named beside it, never
        // added to the number. Joined with " · ", venues first.
        healthVenues: (count: number) =>
          `${count} ${count === 1 ? 'venue' : 'venues'} failing`,
        healthEmail: 'Email failing',
        artists: (count: number) =>
          `${count} ${count === 1 ? 'artist' : 'artists'} to check`,
        prices: (count: number) => `${count} missing a price`,
        people: 'People, invite codes, posters',
        featureFlags: (count: number) =>
          `${count} ${count === 1 ? 'flag' : 'flags'}`,
        crawlRuns: (when: string) => `Last run ${when}`,
        operations: (count: number) => `${count} feedback to read`,
        operationsDescription: 'Feedback, emails, activity log',
      },
    },
    userMenu: {
      trigger: 'Your account',
      role: 'ADMIN',
      roleIn: (environment: string) => `ADMIN · ${environment}`,
      openApp: 'Open Concert Crawl',
      openAppHint:
        'The fan app, signed in as you. Admin stays one tap away in your menu there.',
      openAppHintPhone: 'The fan app, signed in as you. Admin is in its menu.',
      theme: 'Theme',
      themeHint: (name: string) => `Follows your theme in the app: ${name}.`,
      signOut: 'Sign out',
      signOutHint: 'On this device.',
    },
    environment: {
      staging: 'STAGING ADMIN',
      production: 'PRODUCTION',
      local: 'LOCAL',
    },
    environmentShort: {
      staging: 'STAGING',
      production: 'PRODUCTION',
      local: 'LOCAL',
    },
    topbar: {
      breadcrumbAriaLabel: 'Breadcrumb',
    },
    crumbs: {
      // The venue-name slot until the venue page sets its name
      // (`07/loading-venue-page` draws "Venues / …").
      venuePending: '…',
      // `07/not-found` draws "{Section} / Not found".
      notFound: 'Not found',
      details: 'Details',
    },
  },

  // `07/activity-log`: Operations' shell and its Activity log tab. The Emails
  // tab joins `tabs` when it is built.
  operations: {
    title: 'Operations',
    subtitle: 'Feedback, the emails we send, and a log of every admin change',
    tabsLabel: 'Operations sections',
    tabs: { feedback: 'Feedback', emails: 'Emails', log: 'Activity log' },
    // The tab's count is a bare number on screen; this reads it out.
    unreadCountLabel: (count: number) => `${count} unread`,
    // `07/activity-log-mobile` names the tab "Log" in the phone's segments.
    phoneTabs: { feedback: 'Feedback', emails: 'Emails', log: 'Log' },
    // `07/emails`, `07/emails-mobile` and `07/test-email-sent`.
    emails: {
      chipsLabel: 'Emails',
      // The board's names are example data: the list is what the app still
      // sends. An email the API lists that this map lacks shows its own label.
      names: {
        spotify_digest: 'Spotify digest',
        feedback_reply: 'Reply to feedback',
        admin_alert: 'Admin: test alert',
        invite_code: 'Invite code',
        crawl_failure: 'Admin: crawl paused',
        event_count_drop: 'Admin: events dropped',
        run_degraded: 'Admin: crawl degraded',
      },
      note: 'Only emails we still send.',
      sendTest: 'Send me a test',
      sending: 'Sending…',
      previewTitle: (name: string) => `Preview of ${name}`,
      previewLoading: 'Loading the preview',
      sentTitle: (to: string) => `Test sent to ${to}`,
      sentBody: (subject: string) => `“${subject}” · arrives in about a minute`,
      sendFailedTitle: "Couldn't send the test",
      sendFailedBody: {
        missing_api_key:
          'RESEND_API_KEY is not set on the API. Set it in Render and redeploy.',
        missing_admin_email:
          'ADMIN_EMAIL is not set on the API. Set it in Render and redeploy.',
        send_failed: 'Resend refused it. Nothing was sent.',
        request: 'The request failed. Nothing was sent.',
      },
      // The reason, then the provider's own words.
      sendFailedWith: (reason: string, detail: string) =>
        `${reason} Resend said: ${detail}`,
      // Only when the API lists no emails at all; the boards draw no list
      // without emails.
      emptyTitle: 'No emails to show',
    },
    log: {
      anyone: 'Anyone',
      anyPage: 'Any page',
      today: 'Today',
      columns: { when: 'WHEN', who: 'WHO', what: 'WHAT', where: 'WHERE' },
      footer:
        'Every admin change is kept, with who made it. Each row links to the thing it changed.',
      emptyTitle: 'No changes yet today',
      // An earlier day with nothing on it (undrawn: only Today's is worded).
      emptyDayTitle: (day: string) => `No changes on ${day}`,
      emptyBody: 'Pick another day, or anyone, to see earlier changes.',
      // `37/log-day-picker-d`: the stepper, its day chip and the month.
      previousDay: 'Previous day',
      nextDay: 'Next day',
      chooseDay: (day: string) => `Showing ${day}. Choose a day`,
      previousMonth: 'Previous month',
      nextMonth: 'Next month',
      weekdays: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
      dotLegend: 'A dot: changes that day',
      // `37/log-older-day-d`: the line that ends an earlier day.
      dayEnd: (day: string) => `That’s everything on ${day}.`,
      // Load more's failure, beside its Try again (`A3/09/load-more`).
      loadMoreFailed: 'Couldn’t load more changes.',
      // `37/log-filter-menus`, `37/log-filter-sheet-m`: Anyone and Any page.
      whoSheet: 'Who made the change',
      // Undrawn: the Any page sheet, on the Anyone sheet's pattern.
      pageSheet: 'Which page',
      findAdmin: 'Find an admin',
      // `37/log-day-picker-d`, `37/log-m`: the field left of the chips.
      search: 'Search the log',
      handle: (handle: string) => `@${handle}`,
      // A person's line under their handle: "You · 31 today",
      // "Sub-admin · none today", "8 today".
      personLine: (line: string, you: boolean, subAdmin: boolean) =>
        you ? `You · ${line}` : subAdmin ? `Sub-admin · ${line}` : line,
      // An admin's changes on the day shown; Today's board draws "8 today".
      changesOn: (count: number, isToday: boolean) =>
        count === 0
          ? isToday
            ? 'none today'
            : 'none that day'
          : `${count.toLocaleString('en-US')} ${isToday ? 'today' : 'that day'}`,
      anyoneNote: 'Every admin and sub-admin, you first.',
      anyPageNote: 'The sidebar’s pages, in its order.',
      pickedActor: (handle: string) => `Anyone: showing @${handle}`,
      pickedPage: (page: string) => `Any page: showing ${page}`,
      clearActor: 'Show anyone',
      clearPage: 'Show any page',
      actorsFailed: 'Couldn’t load the admins.',
      system: 'System',
      noPage: '—',
      // A target that has since been deleted (or couldn't be looked up): the
      // API sends no name for it, or no target at all.
      gone: '(deleted)',
      // An action this build has no sentence for: its key, made readable.
      unknown: (words: string) =>
        [`${words.charAt(0).toUpperCase()}${words.slice(1)} `, ''] as const,
      sentences: {
        'artist.match.update': ['Matched ', ''],
        'artist.match.confirm_auto': ['Confirmed the match for ', ''],
        'artist.match.auto': ['Matched ', ' to a photo and genre'],
        'artist.name.update': ['Renamed ', ''],
        'artist.name.unlock': ['Unlocked the name of ', ''],
        'artist.name.lock': ['Locked the name of ', ''],
        'artist.reports.dismiss': ['Dismissed the reports on ', ''],
        // `on` is the `hidden` flag; null when the row didn't keep it.
        'artist.visibility.update': (args: { on: boolean | null }) =>
          args.on === null
            ? (['Changed whether ', ' is hidden'] as const)
            : args.on
              ? (['Hid ', ''] as const)
              : (['Showed ', ' again'] as const),
        'contest.resolve': ['Answered a price check on ', ''],
        'contest.defer': ['Put off a price check on ', ''],
        'crawl.daily_cron': ['Started the daily crawl', ''],
        'crawl.trigger': ['Queued a crawl of ', ''],
        'crawl.trigger_all': ['Queued a crawl of all venues', ''],
        'crawl.trigger_test': ['Queued a test crawl of ', ''],
        'crawl.trigger_trial': ['Queued a test re-crawl of ', ''],
        'event.auto_cancel.stale': [
          'Marked ',
          ' cancelled after the venue stopped listing it',
        ],
        'event.bulk_auto_approve': ['Approved a batch of shows', ''],
        'event.bulk_delete': ['Deleted a batch of shows', ''],
        'event.bulk_mark_as_concert': [
          'Marked a batch of shows as concerts',
          '',
        ],
        'event.bulk_mark_non_concert': [
          'Marked a batch of shows as not concerts',
          '',
        ],
        'event.bulk_unverify': ['Unverified a batch of shows', ''],
        'event.create': ['Added ', ' by hand'],
        'event.delete': ['Deleted ', ''],
        'event.drift_duplicates_merged': ['Merged duplicate listings at ', ''],
        'event.fill_from_merge': ['Filled in ', ' from a merged listing'],
        'event.lineup.update': ['Edited the lineup of ', ''],
        'event.merge': ['Merged a duplicate into ', ''],
        'event.report.resolve': ['Resolved a report on ', ''],
        'event.sold_out.mark': ['Marked ', ' sold out'],
        'event.sold_out.clear': ['Marked ', ' not sold out'],
        'event.update': ['Edited ', ''],
        'event.venue.correct': ['Corrected the venue of ', ''],
        'event.venue.move': ['Moved ', ' to another venue'],
        'event.verify': ['Verified ', ''],
        'feature_flag.toggle': (args: { on: boolean | null }) =>
          args.on === null
            ? (['Changed the ', ' setting'] as const)
            : (['Turned ', args.on ? ' on' : ' off'] as const),
        'feedback.reply': ['Replied to a feedback item', ''],
        'feedback.update': ['Updated a feedback item', ''],
        'invite_code.create': ['Made invite code ', ''],
        'invite_code.edit': ['Edited invite code ', ''],
        'invite_code.reactivate': ['Reactivated invite code ', ''],
        'invite_code.revoke': ['Revoked invite code ', ''],
        'needs_you.answer': ['Answered an item in Needs you', ''],
        'needs_you.undo': ['Took back an answer in Needs you', ''],
        'needs_you.snooze': ['Snoozed an item in Needs you', ''],
        'needs_you.unsnooze': ['Unsnoozed an item in Needs you', ''],
        'notification.test_email': ['Sent a test email', ''],
        'price.promoted': ['Published a price for ', ' a second fan confirmed'],
        'price.pipeline.run': ['Ran the price pipeline for ', ''],
        'price.submission.admin_add': ['Added a price for ', ''],
        'price.submission.replace_listed': [
          'Replaced the listed price for ',
          '',
        ],
        'price.submission.edit_price': (args: { range: string | null }) =>
          [
            'Changed a price for ',
            args.range ? `: ${args.range}` : '',
          ] as const,
        'price.submission.reject': ['Rejected a price for ', ''],
        'price.submission.update': ['Updated a price for ', ''],
        // The Prices page's one toggle, saved on its own (the API files it here).
        'price.settings.update': (args: { approve: boolean | null }) =>
          args.approve === true
            ? (['Turned Approve every price myself on', ''] as const)
            : args.approve === false
              ? (['Turned Approve every price myself off', ''] as const)
              : (['Changed the price settings', ''] as const),
        // Read off the fields the save changed (its before and after).
        'settings.update': (args: {
          settings: 'budget' | 'approveOn' | 'approveOff' | null;
        }) =>
          args.settings === 'budget'
            ? (['Changed the LLM budget', ''] as const)
            : args.settings === 'approveOn'
              ? (['Turned Approve every price myself on', ''] as const)
              : args.settings === 'approveOff'
                ? (['Turned Approve every price myself off', ''] as const)
                : (['Changed the admin settings', ''] as const),
        'user.email_shown': ['Showed the email for ', ''],
        'user.role.update': (args: { role: string | null }) =>
          [
            'Changed the role of ',
            args.role ? ` to ${args.role}` : '',
          ] as const,
        'user.seeded': ['Added ', ''],
        'user.sessions_revoked': ['Signed ', ' out everywhere'],
        'user.test_account.set': (args: { on: boolean | null }) =>
          args.on === null
            ? (['Changed whether ', ' is a test account'] as const)
            : args.on
              ? (['Tagged ', ' as a test account'] as const)
              : (['Untagged ', ' as a test account'] as const),
        'venue.create': ['Added ', ''],
        'venue.update': ['Edited ', ''],
        'venue.delete': ['Deleted ', ''],
        'venue.remove': ['Removed ', ''],
        'venue.hide': ['Hid ', ''],
        'venue.show': ['Published ', ''],
        'venue.crawl_pause': (args: { until: string | null }) =>
          [
            'Paused crawling ',
            args.until ? ` until ${args.until}` : '',
          ] as const,
        'venue.crawl_resume': ['Resumed crawling ', ''],
        'venue.crawl_auto_paused': [
          'Paused crawling ',
          ' after it kept failing',
        ],
        'venue.crawl_auto_resumed': ['Resumed crawling ', ''],
        'venue.crawl_blocked': ['Flagged ', ' as blocking the crawler'],
        'venue.fault.acknowledge': ['Acknowledged a fault at ', ''],
        'venue.fault.unacknowledge': [
          'Took back a fault acknowledgement at ',
          '',
        ],
        'venue.ask_permission': ['Asked ', ' for permission to crawl'],
        'venue.permission_answer': [
          'Recorded the answer from ',
          ' on crawling',
        ],
        'venue.go_live': ['Took ', ' live'],
        'venue.suggestion.dismiss': [
          'Marked a suggested venue as not for us',
          '',
        ],
        'venue.suggestion.undo': [
          'Took back not for us on a suggested venue',
          '',
        ],
        'venue.guide.save': ['Saved the guide for ', ''],
        'venue.guide.draft': ['Drafted the guide for ', ''],
        'venue.guide.publish': ['Published the guide for ', ''],
        'venue.guide.unpublish': ['Unpublished the guide for ', ''],
        'venue.platform_changed': ['Changed the ticket platform of ', ''],
        'venue.platform_probe': ['Checked the ticket platform of ', ''],
      },
    },
  },

  featureFlags: {
    sectionEyebrow: 'RELEASE',
    sectionTitle: 'Feature flags',
    sectionSubtitle:
      'Turn a feature off and it disappears from every surface, and its API routes answer 404. A flag can only hide a feature, never grant one past its plan.',
    changedPrefix: 'Changed',
    neverToggled: 'Never changed',
    // The ladder (`07-people-flags-operations`): who sees a flag here.
    columnFlag: 'Flag',
    columnWhoSees: 'Who sees it here',
    columnVerified: 'Verified',
    stage: {
      off: 'Off',
      me: 'Me',
      beta: 'Beta',
      everyone: 'Everyone',
    },
    ladderAriaLabel: (label: string) => `Who sees ${label}`,
    peopleCount: (count: number) =>
      count === 1 ? '+ 1 person' : `+ ${count} people`,
    verifiedOn: 'Verified',
    notVerified: 'Not verified',
    // Production keeps a flag locked until it is verified in this admin. The
    // board's "Staging: <step>" and "Verified on staging" lines are not used:
    // production never reads staging (Hugh's ruling).
    lockedChip: 'Locked',
    lockedCaption: 'Verify it here to go wider.',
    lockedError:
      'This flag is not verified here yet, so it cannot go wider. Verify it first.',
    everyoneAsk: {
      title: (label: string) => `Turn ${label} on for everyone?`,
      body: (label: string) =>
        `Everyone sees ${label} on their next page load. You can step back to Beta at any time.`,
      step: (from: string, to: string) => `Production ${from} → ${to}`,
      accept: 'Turn on for everyone',
    },
    // Mark verified (`07-people-flags-operations/mark-verified-asks-first`).
    markVerified: {
      button: 'Mark verified',
      hint: 'Unlocks production',
      title: (label: string) => `Mark ${label} verified?`,
      body: 'Production unlocks for this flag. Nothing changes for fans until you turn it on there.',
      checks: {
        triedAsMe: 'Tried it as Me on staging',
        checkedOnPhone: 'Checked it on a phone',
        checkedFlagOff: 'Checked it with the flag off, too',
      },
      noteLabel: 'Note (optional)',
      notePlaceholder: 'Report sheet works; copy still in review',
      noteHelp: 'Shows on the flag in both admins.',
      accept: 'Mark verified',
      undo: 'Undo',
      undoAriaLabel: (label: string) => `Undo verified on ${label}`,
      error: 'Could not update the verified mark. Try again.',
    },
    // The flag drawer (`07-people-flags-operations/a-flag-in-staging-admin-in-flow`,
    // `flag-add-a-person`).
    drawer: {
      tag: 'Flag',
      openAriaLabel: (label: string) => `Open ${label}`,
      closeAriaLabel: (label: string) => `Close ${label}`,
      envStaging: 'Staging admin',
      envProduction: 'Production admin',
      whoSeesStaging: 'Who sees it on staging',
      whoSeesProduction: 'Who sees it in production',
      betaIs: (count: number) =>
        count === 1 ? 'Beta is 1 person.' : `Beta is ${count} people.`,
      alsoOn: 'Also on for:',
      noPeople: 'Nobody else is named yet.',
      noHandle: 'Deleted account',
      roles: {
        user: 'Member',
        beta: 'Beta',
        admin: 'Admin',
        sub_admin: 'Sub-admin',
        promoter: 'Promoter',
      },
      addedOn: (role: string, date: string) => `${role} · added ${date}`,
      test: 'TEST',
      removeAriaLabel: (handle: string) => `Remove ${handle}`,
      removed: (handle: string) => `Removed ${handle}`,
      undoRemove: 'Undo',
      addTrigger: 'Add a person by handle',
      addTitle: (label: string) => `${label} · add a person`,
      searchPlaceholder: 'Search handles',
      searchAriaLabel: 'Search people by handle',
      alreadySees: 'already sees it',
      add: 'Add',
      addAriaLabel: (handle: string) => `Add ${handle}`,
      noResults: 'No one matches.',
      searchError: 'Could not search. Try again.',
      addFooter: 'People already in the step say so. Test accounts are marked.',
      back: 'Back',
      peopleError: 'Could not update the people. Try again.',
      verifiedBy: (when: string, handle: string) =>
        `Verified ${when} by ${handle}`,
      history: 'History',
      historyEmpty: 'History starts Nov 2026',
      historyError: 'Could not load the history.',
      historyAdded: (actor: string, subject: string) =>
        `${actor} added ${subject}`,
      historyRemoved: (actor: string, subject: string) =>
        `${actor} removed ${subject}`,
      historyVerified: (actor: string) => `${actor} marked it verified`,
      historyUnverified: (actor: string) => `${actor} undid verified`,
      historyMoved: (actor: string, from: string, to: string) =>
        `${actor}: ${from} → ${to}`,
      historySet: (actor: string, to: string) => `${actor} set it to ${to}`,
    },
    confirmCancel: 'Cancel',
    saveError: 'Could not save the flag. Try again.',
  },

  pagination: {
    navAriaLabel: 'Pagination',
    firstAriaLabel: 'First page',
    previousAriaLabel: 'Previous page',
    nextAriaLabel: 'Next page',
    lastAriaLabel: 'Last page',
    pageLabel: 'Page',
    of: 'of',
    rowsLabel: 'rows',
    sizeSelectorAriaLabel: 'Rows per page',
    prev: 'Prev',
    next: 'Next',
    noResults: (itemLabel: string) => `No ${itemLabel}`,
  },

  // 4c Artists (`06/artists-*`). Board strings are verbatim; the rest went
  // through copy-review.
  artists: {
    title: 'Artists',
    subtitle:
      'The photo and genre fans see on every show. Fix it here; reports land here too.',
    tabs: {
      label: 'Artist lists',
      toCheck: 'To check',
      matched: 'Matched',
      series: 'Series',
      notArtists: 'Not artists',
    },
    toCheckCount: (count: number) => `${count} to check`,
    windows: {
      label: 'Next show',
      soon: 'Show in 60 days',
      later: 'Later',
      none: 'No show',
    },
    search: 'Search artists',
    kind: {
      reported: 'Unsure',
      unsure: 'Unsure',
      no_match: 'No match',
      check: 'Check',
    },
    reports: (count: number) =>
      `${count} wrong-artist ${count === 1 ? 'report' : 'reports'}`,
    matchedAutomatically: 'Matched automatically',
    candidates: (name: string) => `Spotify artists for ${name}`,
    searchCard: { title: 'Search', line: 'Pick someone else' },
    // The artist search (`06/artists-search-opens-the-side-panel`,
    // `06/artist-search-mobile`).
    searchPanel: {
      title: (name: string) => `Find the right ${name}`,
      forLine: (line: string) => `For ${line}`,
      separator: ' · ',
      // Desktop only: the open wrong-photo reports on the row.
      wrongPhoto: (count: number) =>
        `${count} ${count === 1 ? 'fan says' : 'fans say'} the current photo is wrong`,
      inputLabel: 'Search Spotify by name',
      exactName: 'Exact name',
      results: (count: number) =>
        `${count} ${count === 1 ? 'result' : 'results'}`,
      loading: 'Searching Spotify…',
      // Whole-sentence lines end with a period; labels and the loading line
      // don't.
      failed: "Couldn't reach Spotify.",
      // A typed search that found nobody.
      empty: 'No artist by that name. Try another spelling.',
      // Opened on a row with no saved candidates.
      noSaved: 'Nothing saved for this name yet. Search Spotify above.',
      // Exact name hid every hit.
      noExact: 'No exact name match. Turn off Exact name to see the rest.',
      use: 'Use',
    },
    // The open reports on a reported row: what Looks right would dismiss.
    reportList: {
      label: (name: string) => `Reports on ${name}`,
      loading: 'Loading reports…',
      failed: "Couldn't load the reports.",
      reason: {
        different_artist: 'Different artist, same name',
        wrong_photo: 'Right music, wrong photo',
        not_an_artist: 'Not an artist',
        other: 'Something else',
      },
      age: (days: number) => (days < 1 ? 'today' : `${days}d ago`),
      meta: (reason: string, age: string) => `${reason} · ${age}`,
      separator: ' · ',
      suggested: 'Suggested artist',
    },
    useSelected: 'Use selected',
    looksRight: 'Looks right',
    notAnArtist: 'Not an artist',
    pick: 'Pick',
    searchButton: 'Search',
    notAnArtistConfirm: {
      title: (name: string) => `Mark ${name} as not an artist?`,
      body: 'Its page comes down and matching stops.',
      confirm: 'Not an artist',
    },
    empty: {
      title: 'Every artist checks out',
      soon: 'No unsure or unmatched artists with a show in the next 60 days.',
      later: 'No unsure or unmatched artists with a show after 60 days.',
      none: 'No unsure or unmatched artists without a show.',
    },
    noResults: {
      title: 'No artist matches',
      body: 'Check the spelling, or clear the search.',
      clear: 'Clear search',
      elsewhereTitle: (tab: string) => `Not in ${tab}`,
      elsewhereBody: (tabs: string) => `That name is in ${tabs}.`,
      or: ' or ',
      comma: ', ',
    },
    /** A row's buttons name the artist for screen readers. */
    actionFor: (action: string, name: string) => `${action}: ${name}`,
    // Under "Couldn't change {name}", so the name isn't said twice.
    stillIn: (tab: string) => `It's still in ${tab}.`,
    subtitleShort: 'The photo and genre fans see on every show.',
    // Fans follow artists; Watching is for shows (locked vocabulary).
    matchedMeta: (upcoming: number, followerCount: number) =>
      `${upcoming} upcoming · ${followerCount} ${followerCount === 1 ? 'follower' : 'followers'}`,
    itsAnArtist: 'It’s an artist',
    changeMatch: 'Change match',
    menu: {
      label: (name: string) => `More for ${name}`,
      changeMatch: 'Change match…',
      changeMatchLine: 'Pick another Spotify artist.',
      notAnArtist: 'Not an artist…',
      notAnArtistLine: 'A tour name, promoter or sports.',
      series: 'Series…',
      seriesLine: 'A recurring night. Replaces the match.',
    },
    // Recurring nights (series plan PR 4): a human-set verdict, suggested by
    // the crawl at read time and never written until an admin taps Series.
    series: {
      // Index 0 is ISO weekday 1, Monday.
      weekdays: [
        'Mondays',
        'Tuesdays',
        'Wednesdays',
        'Thursdays',
        'Fridays',
        'Saturdays',
        'Sundays',
      ],
      // The nights share no weekday, so none is named.
      varying: 'A recurring night',
      line: (venue: string, when: string, nights: number, next: string) =>
        `${venue} · ${when} · ${nights} ${nights === 1 ? 'night' : 'nights'}, next ${next}`,
      noNights: 'No upcoming nights',
      looksLike: 'Looks like a series',
      suggestionLine: (nights: number, weekday: string, venue: string) =>
        `${nights} ${weekday} at ${venue} · no Spotify match`,
      primary: 'Series',
      confirm: {
        title: (name: string) => `Mark ${name} as a series?`,
        body: 'Its artist page comes down and the Spotify match is dropped. Its shows stay listed.',
        confirm: 'Series',
      },
      footnote:
        'Recurring nights at one venue. Their shows stay listed with a Series chip and a More nights list. No artist page, no Follow, not in artist search. It’s an artist sends one back to To check.',
      empty: {
        title: 'No series yet',
        body: 'Mark a recurring night as a series and it moves here.',
      },
    },
    emptyMatched: {
      title: 'No matches yet',
      body: 'Artists with a confirmed Spotify match land here.',
    },
    // Under the Not artists list (`06/artists-not-artists`).
    notArtistsFootnote:
      'Tours, promoters and non-music acts. Their shows keep the venue photo. Not an artist also hides it from To check.',
    emptyNotArtists: {
      title: 'Nothing marked',
      body: 'Mark a tour or promoter and it moves here.',
    },
    itemLabel: 'artists',
  },

  // The dashboard triage panel (#1215). Mirrors
  // design/design_handoff_admin_triage/triage-copy.jsx with the plan's
  // handoff-vs-reality reconciliations and the state-coverage audit's copy
  // actions applied: every nullable evidence field gets a branch rather than
  // an interpolation, ceiling has two variants, and "day" becomes "run"
  // wherever the underlying figure counts crawl runs.
  triage: {
    panel: {
      title: 'Needs attention',
      allClear: 'all clear',
      faultCount: (count: number) =>
        `${count} ${count === 1 ? 'fault' : 'faults'}`,
      queueCount: (count: number) => `${count} in queue`,
      syncedAt: (at: string) =>
        at === NO_SWEEP ? 'no sweep yet' : `checked ${at}`,
      refresh: 'Refresh',
      refreshing: 'Checking…',
    },

    // Tier strips. Lowercase mono — these are labels, not headlines.
    tiers: {
      faults: 'broken now',
      queues: 'work waiting',
      expected: 'marked expected',
    },

    // The acknowledged strip. It is folded shut because these rows are not
    // work — but the count stays visible, because an all-clear badge sitting
    // above three hidden faults is the summary this panel exists to avoid.
    expected: {
      by: (who: string, when: string) => `${who} · ${when}`,
      show: 'Show',
      hide: 'Hide',
    },

    // Severity bands, only rendered in the dense/banded presentation.
    bands: {
      hard: 'not crawling',
      loss: 'losing events',
      suspect: 'worth a look',
    },

    // `label` is the condition chip; `verb` completes the accessible sentence
    // "Bluebird Theater — {verb}."
    conditions: {
      blocked: { label: 'Blocked', verb: 'blocked by the venue' },
      failed: { label: 'Crawl failing', verb: 'failing to crawl' },
      wentDark: {
        label: 'Went dark',
        verb: 'returning far fewer events than usual',
      },
      ceiling: {
        label: 'Ceiling suspected',
        verb: 'possibly stuck on page one',
      },
      coverage: {
        label: 'Coverage gap',
        verb: 'missing ticket links it used to have',
      },
    },

    // Evidence lines. `stat` is the figure that earns the row; `detail` is the
    // context that makes the figure mean something.
    evidence: {
      blockedStat: (status: number | null) =>
        status === null ? 'Refusing to crawl' : `HTTP ${status}`,
      // `lastSuccess` is drawn from the endpoint's per-venue run-history
      // window, not the venue's whole lifetime, so a null means "none in the
      // recent runs" — not "never crawled successfully". The copy says only
      // what the data can evidence.
      blockedDetail: (refusals: number, lastSuccess: string | null) =>
        lastSuccess === null
          ? `${refusals} refusals in a row · no success in recent runs`
          : `${refusals} refusals in a row · last success ${lastSuccess}`,

      failedStat: (failures: number) => `${failures} failures in a row`,
      // An account-wide LLM refusal is the account's, not the venue's: it
      // never counts toward the pause, so the strike count would mislead.
      failedAccountWideStat: 'Account-wide LLM refusal',
      // The venue's own strikes still show: a venue one real failure from the
      // pause must not look harmless because the account is down.
      failedAccountWideDetail: (
        errorClass: string,
        failures: number,
        pauseAt: number,
      ) =>
        `${TRIAGE_ERROR_CLASS_LABELS[errorClass] ?? errorClass} · account-wide, never a strike` +
        (failures > 0
          ? ` · ${failures} earlier ${failures === 1 ? 'failure' : 'failures'}, pauses itself at ${pauseAt}`
          : ''),
      failedDetail: (errorClass: string, pauseAt: number) =>
        `${TRIAGE_ERROR_CLASS_LABELS[errorClass] ?? errorClass} · pauses itself at ${pauseAt}`,

      wentDarkStat: (baselineCount: number, count: number) =>
        `${baselineCount} → ${count} events`,
      // `window` is the length of the series actually plotted, not the
      // BASELINE_RUN_COUNT constant, which overstates the sample on a venue
      // with fewer than seven baseline runs.
      wentDarkDetail: (
        pct: number,
        window: number,
        avg: number,
        threshold: number,
      ) =>
        `${pct}% against a ${window}-run average of ${avg} · flags at ${threshold}%`,

      // Ceiling variant 1 — the same count reported run after run.
      ceilingPinnedStat: (count: number) => `stuck at ${count} events`,
      ceilingPinnedDetail: (
        runs: number,
        was: number | null,
        wasWhen: string | null,
      ) => {
        const head = `${runs} ${runs === 1 ? 'run' : 'runs'} at the same count`;
        if (was === null) return `${head} · no different count on record`;
        if (wasWhen === null) return `${head} · ${was} before that`;
        return `${head} · ${was} before ${wasWhen}`;
      },

      // Ceiling variant 2 — the furthest show on sale pulled back toward now.
      ceilingHorizonStat: (furthest: string | null, count: number) =>
        furthest === null
          ? `stuck at ${count} events`
          : `furthest show ${furthest}`,
      ceilingHorizonDetail: (
        shrankDays: number | null,
        best: string | null,
      ) => {
        const head =
          shrankDays === null
            ? 'horizon pulled back'
            : `horizon pulled back ${shrankDays} days`;
        return best === null ? head : `${head} · reached ${best} before`;
      },

      // Coverage states the covered figure — the panel's evidence line is
      // consistently "how much is working". `wasWhen` is a genuine
      // last-fully-covered date (venues.lastUrlCoverageOkAt, #1266); it stays
      // null for a venue with no fully-covered run on record, and the clause
      // drops.
      //
      // The clause deliberately carries no count. `expected` is TODAY's
      // upcoming total, while `wasWhen` is a past date — pairing them would
      // render "was 40/40 on Jul 12" off a catalogue that held some other
      // number on Jul 12. The date is the only fact the column actually
      // evidences; `coverageStat` already states the current figures.
      coverageStat: (matched: number, expected: number) =>
        `${matched} of ${expected} events have a ticket link`,
      coverageDetail: (uncovered: number, wasWhen: string | null) => {
        const head = `${uncovered} have neither a ticket nor an event link`;
        return wasWhen === null
          ? head
          : `${head} · last fully covered ${wasWhen}`;
      },
    },

    persistence: {
      label: 'for',
    },

    actions: {
      openRun: 'Open run',
      openVenue: 'Open venue',
      openDiagnostics: 'Diagnostics',
      openReview: 'Open Review',
      openSubmissions: 'Open prices',
    },

    queues: {
      eventFlags: {
        title: (count: number) => `${count} events flagged for review`,
        detail: (breakdown: string) =>
          breakdown.length > 0
            ? `${breakdown} · below the auto-approve threshold`
            : 'Below the auto-approve threshold',
      },
      priceSubmissions: {
        title: (count: number) => `${count} price submissions waiting`,
        detail: (breakdown: string) => breakdown,
      },
    },

    // The all-clear is a GOOD state, reported as a result with the numbers
    // that prove it.
    empty: {
      eyebrow: 'all clear',
      title: "Nothing's broken.",
      // `at` is '—' when no crawl run exists at all. Interpolating that reads
      // as "crawled clean at —", claiming a clean sweep that never ran.
      body: (venues: number, at: string, events: number) =>
        at === NO_SWEEP
          ? `No crawl has run yet across ${venues} venues. Nothing to report.`
          : `All ${venues} venues crawled clean at ${at}. ${events} events came in. Both queues are empty.`,
      aside: (next: string) => `Next sweep ${next}`,
      faultsClearStrip: (venues: number, at: string) =>
        at === NO_SWEEP
          ? `${venues} venues · no crawl has run yet`
          : `${venues} venues crawling clean · last checked ${at}`,
    },

    // Shown when the triage fetch fails. A broken health panel must not take
    // the health page down with it.
    degraded: {
      title: "Couldn't check venue health.",
      body: 'The triage service did not answer. Refresh to try again — crawl health below is unaffected.',
    },

    a11y: {
      // `acknowledged` is appended rather than folded into the all-clear
      // branch: "nothing is broken" while three faults sit marked expected is
      // true of the live list and misleading about the venue estate.
      announce: (faults: number, queued: number, acknowledged: number) => {
        const head =
          faults === 0 && queued === 0
            ? 'Nothing is broken. Both queues are clear.'
            : `${faults} ${faults === 1 ? 'fault' : 'faults'}, ${queued} ${queued === 1 ? 'item' : 'items'} in the queues.`;
        if (acknowledged === 0) return head;
        return `${head} ${acknowledged} ${acknowledged === 1 ? 'fault' : 'faults'} marked expected.`;
      },
      checking: 'Checking venue health…',
      degraded: 'Venue health could not be checked.',
      // `suspect` rows are not asserted to be broken — the band exists
      // because the condition may be a real 20-show venue.
      rowLabel: (
        venue: string,
        verb: string,
        stat: string,
        dur: string,
        band: string,
      ) =>
        `${venue} — ${verb}. ${stat}. ${band === 'suspect' ? 'Like this for' : 'Broken for'} ${dur}.`,
      queueRowLabel: (title: string) => title,
      expectedRowLabel: (venue: string, verb: string, reason: string) =>
        `${venue} — ${verb}, marked expected. ${reason}`,
      severity: {
        hard: 'Severity: not crawling',
        loss: 'Severity: losing events',
        suspect: 'Severity: worth a look',
      },
      // Runs, not days — the series is a run history, and skipped runs are
      // filtered out of it.
      evidenceChart: (window: number, series: number[], count: number) =>
        `Event counts across the last ${window} ${window === 1 ? 'run' : 'runs'}: ${series.join(', ')}. Latest ${count}.`,
    },

    // The absence of a dismiss button is a design decision the admin should
    // be able to read rather than discover.
    model:
      'Rows clear themselves on the next clean crawl. Mark one expected and it returns the moment its figure moves.',
  },

  // 4d Prices, the Submitted prices tab (boards 06 prices-submitted-prices,
  // prices-row-menu, reject-a-submitted-price, submitted-prices-mobile).
  pricesSubmitted: {
    filtersLabel: 'Filter submitted prices',
    filters: {
      all: 'All',
      waiting: 'Waiting for you',
      published: 'Published',
      'price-check': 'Price check',
    },
    // The phone's segment (A3 4d #21): short words, as the Prices segment's
    // phoneTabs ("Checks"), so four counted filters fit at 320.
    phoneFilters: {
      all: 'All',
      waiting: 'Waiting',
      published: 'Published',
      'price-check': 'Checks',
    },
    search: 'Search shows or people',
    // 4d#12: the list filtered to one fan, as a chip with the handle.
    // The count is left off until it has been counted for this fan.
    // The fan chip ("@handle · N") in two parts, so a long handle can
    // truncate while the count stays.
    fanHandle: (handle: string) => `@${handle}`,
    // The fan or show chip's total.
    narrowCount: (count: number) => ` · ${count}`,
    clearFan: 'Clear the fan filter',
    clearShow: 'Clear the show filter',
    listLabel: 'Submitted prices',
    columns: {
      show: 'Show',
      price: 'Price',
      from: 'From',
      backedBy: 'Backed by',
      state: 'State',
    },
    noHandle: 'A fan',
    fans: (count: number) => `${count} ${count === 1 ? 'fan' : 'fans'}`,
    priceCheck: 'Price check',
    // The state as plain text on a desktop; the phone draws pills.
    states: {
      waiting: 'Waiting for you',
      // Waiting, but not yours to decide yet: it still waits on fans or the
      // Needs you window (undrawn; Hugh's prod report). Approve still
      // publishes it.
      pending: 'Pending',
      published: 'Published',
      'price-check': 'In Needs you',
      'not-used': 'Not used',
      stale: 'Stale',
    },
    // 4d#8: the phone's pills read the desktop's words.
    phoneStates: {
      waiting: 'Waiting for you',
      pending: 'Pending',
      published: 'Published',
      'price-check': 'Price check',
      'not-used': 'Not used',
      stale: 'Stale',
    },
    empty: { title: 'No submitted prices', body: 'Nothing matches that.' },
    loadMore: 'Load more',
    loadingMore: 'Loading…',
    loadMoreFailed: "Couldn't load more prices.",
    showing: (shown: number, total: number) => `Showing ${shown} of ${total}`,
    // `43/approve-menu-d` (desktop) and `43/approve-sheet-m` (the phone's
    // sheet, titled "{show} · {price}"), in the board's order.
    menu: {
      label: 'Price actions',
      approve: {
        label: 'Approve',
        hint: (price: string, backers: number) =>
          `Publishes ${price} to fans now. ${backers === 1 ? '1 fan backs it' : `${backers} fans back it`}.`,
        // The phone drops the backer sentence.
        phoneHint: (price: string) => `Publishes ${price} to fans now.`,
      },
      openShow: {
        label: 'Open show',
        hint: (show: string, venue: string | null) =>
          venue === null ? show : `${show} · ${venue}`,
      },
      // The hint is the ticket page's host ("axs.com"); this when there is none.
      openTicket: { label: 'Open ticket', noTicket: 'No ticket page' },
      // The other prices on the row's show. The hint counts the show's prices
      // with this one (always 2 or more), matching the show chip's total.
      otherPrices: {
        label: 'Other prices',
        hint: (count: number) => `${count} for this show`,
      },
      editPrice: {
        label: 'Edit price',
        hint: 'Change the number before it goes live.',
        phoneHint: 'Change the number first.',
      },
      // The fan never hears why: their row just reads "We didn't use this price".
      reject: { label: 'Reject…', hint: 'Take it off the show' },
      sheetTitle: (show: string, price: string) => `${show} · ${price}`,
    },
    // Approve one waiting price (`43/approve-*`). No Undo (Hugh): the price
    // goes out to fans at once.
    approve: {
      approving: 'Approving…',
      publishedByYou: 'Published by you',
      didntApprove: 'Didn’t approve',
      doneTitle: (price: string, show: string) =>
        `Approved. ${price} is live on ${show}.`,
      failedTitle: 'Couldn’t approve that price.',
      failedBody: 'It’s still waiting. Nothing changed.',
      notWaitingBody: 'That price isn’t waiting any more.',
      // A 409 `price_check`: the price is held by an open Price check.
      priceCheckBody: 'It has an open Price check, so it waits there.',
    },
    reject: {
      eyebrow: 'Reject price',
      thisShow: 'this show',
      title: (price: string, show: string) => `Reject ${price} for ${show}?`,
      // What the fan's Submitted prices actually shows a rejected price as: a
      // closed row reading "We didn't use this price" (consumer
      // submissionClosedReason.not_used). No reason or note reaches them.
      body: (handle: string | null) =>
        `The price comes off the show. ${handle === null ? 'The fan' : `@${handle}`} sees it as closed in Submitted prices: “We didn't use this price.”`,
      reasonLabel: 'Reason',
      reasons: {
        'wrong-show': 'Wrong show',
        'wrong-amount': 'Wrong amount',
        resale: 'Resale price',
        'fees-included': 'Fees included',
        other: 'Other',
      },
      // The note is kept with the rejection for admins; the fan never sees it.
      noteLabel: 'Note (optional, admins only)',
      cancel: 'Cancel',
      confirm: 'Reject price',
      failed: "Couldn't reject that price",
      notWaiting: 'That price is no longer waiting for you.',
    },
    edit: {
      sheetTitle: 'Edit price',
      save: 'Save price',
      saveFailed: "Couldn't save that price",
      notEditable: 'That price can no longer be edited.',
    },
  },

  // The acknowledge control in the crawl inspector. Every string here has to
  // carry the same idea: this is not a dismiss. The figure is pinned, and the
  // fault comes back the moment it moves.
  faultAcknowledge: {
    title: 'Is this expected?',
    body: 'Pin the figure you judged expected. The fault stops showing, and comes straight back if that figure moves.',
    evidenceLabel: 'Pinning',
    noEvidence: 'no figure recorded',
    reasonLabel: 'Why is this expected?',
    reasonPlaceholder: 'Live Nation caps the list at 36.',
    confirm: 'Mark expected',
    confirming: 'Marking…',
    remove: 'Unmark',
    removing: 'Unmarking…',
    acknowledgedTitle: 'Marked expected',
    // The venue detail page has room for a chip, not a paragraph — the
    // condition and the pinned reason move into the tip.
    badge: 'Expected exception',
    badgeTipBody: (reason: string) =>
      `${reason} Unmark it from the run history in the crawl inspector.`,
    acknowledgedBy: (who: string, when: string) => `${who} · ${when}`,
    errors: {
      notAuthenticated: 'Session expired. Refresh and sign in again.',
      failed: "Couldn't save that. Nothing was changed.",
    },
  },
  // --- Admin redesign primitives (plan row 0b) ---
  // The permission note an admin sends from their own mail (Ask the venue). The
  // Needs you panel and the Add a venue flow open the same note.
  permissionNote: {
    subject: (venue: string) => `Listing ${venue} on Concert Crawl`,
    body: (venue: string) =>
      `Hi,\n\nI run Concert Crawl, a free calendar of live shows in Denver. I'd like to list the events on ${venue}'s public calendar page.\n\nOur crawler reads that page about once a day, waits between requests, and follows your robots.txt. More about it is at https://concertcrawl.app/bot\n\nIs that okay with you? A one-line reply is plenty.\n\nThanks`,
  },
  venueStatus: {
    onSite: { live: 'Live', hidden: 'Hidden', draft: 'Draft' },
    crawling: {
      crawling: 'Crawling',
      paused: 'Paused',
      autoPaused: 'Auto-paused: 3 failures',
      autoPausedShort: 'Auto-paused',
      blocked: 'Blocked',
      robotsDisallowed: 'Paused: robots.txt',
      notCrawled: 'Not crawled',
    },
  },
  kind: {
    show: 'SHOW',
    venue: 'VENUE',
    artist: 'ARTIST',
    event: 'EVENT',
    prices: 'PRICES',
    bug: 'BUG',
    email: 'EMAIL',
    flag: 'FLAG',
    priceCheck: 'PRICE CHECK',
    inviteCode: 'INVITE CODE',
    guide: 'GUIDE',
    // `07/feedback`'s kinds.
    idea: 'IDEA',
    errorReport: 'ERROR REPORT',
    venueSuggestion: 'SUGGEST A VENUE',
    missingShow: 'MISSING SHOW',
    merge: 'MERGE',
    reply: 'REPLY',
  },
  // The venue page's Hide, Take down and Delete confirms (`A3/03/hide-other-d`,
  // `A3/03/take-down-d`, `04/delete-venue`) and the delete-refused line
  // (`A3/03/delete-refused`), which the ⋯ menu (3a 4b part 2) also draws.
  venueConfirms: {
    // Rule 10 through `states.saveFailed`, shown inside the dialog.
    failed: {
      hide: (venue: string) => venue,
      hideSaved: 'It is still on the site.',
      takeDown: (venue: string) => venue,
      takeDownSaved: 'Its shows and prices are as they were.',
      delete: (venue: string) => venue,
      deleteSaved: 'It is still here, hidden.',
    },
    // "Can't delete: it has 12 past shows and 3 people Watching them."
    // With no shows at all (Watchers only), the shows clause drops.
    deleteRefused: (past: number, upcoming: number, watchers: number) => {
      const people = `${watchers.toLocaleString('en-US')} ${watchers === 1 ? 'person' : 'people'}`;
      if (past === 0 && upcoming === 0) {
        return `Can’t delete: ${people} ${watchers === 1 ? 'is' : 'are'} Watching its shows. It stays hidden instead.`;
      }
      const shows =
        upcoming > 0
          ? showCount(past + upcoming)
          : `${past.toLocaleString('en-US')} past ${past === 1 ? 'show' : 'shows'}`;
      const watching = watchers === 0 ? '' : ` and ${people} Watching them`;
      return `Can’t delete: it has ${shows}${watching}. It stays hidden instead.`;
    },
    // The board's "including Watching lists" is cut: Watching
    // (`routes/watching.ts`) doesn't filter hidden venues. The Watchers count
    // spans past shows too, so the clause carries no number.
    hide: {
      title: (venue: string) => `Hide ${venue} from the site?`,
      // A null count (no `deleteBlockers` on the payload) drops the number.
      body: (venue: string, shows: number | null) =>
        `${offTheSite(venue, shows)} and out of search. Fans Watching its shows get no notice. Crawling stops too.`,
      why: 'Why',
      reasons: {
        venue_closed: 'Venue closed',
        not_music_venue: 'Not a music venue',
        other: 'Other',
      },
      noteLabel: 'What’s going on',
      notePlaceholder: 'Renovation through March.',
      foot: 'You can show it again from the ⋯ menu. Nothing is deleted. A venue that asked us to remove its data uses Take down instead.',
      confirm: 'Hide venue',
    },
    // The board's "deleted for good" for the shows is false (POST /:id/remove
    // keeps the event rows) and "won't add it again" has nothing enforcing
    // it, so both are cut. The count is the upcoming one, as Hide's; prices go
    // for past shows too.
    takeDown: {
      title: (venue: string) => `Take down ${venue}?`,
      body: (venue: string, shows: number | null) =>
        `${offTheSite(venue, shows)}, and every price fans submitted for its shows is deleted for good. Nobody gets a notice, and crawling stops.`,
      warn: 'This can’t be undone. For a closed venue, hide it instead.',
      // Sent as the API's required reason, and kept in the audit log; the
      // note, when given, follows it there.
      reason: 'They asked us to remove their data',
      auditReason: (note: string) =>
        note === ''
          ? 'They asked us to remove their data'
          : `They asked us to remove their data: ${note}`,
      noteLabel: 'Who asked, and how (optional)',
      notePlaceholder: 'e.g. their booker emailed venues@ on Nov 2',
      confirm: 'Take down',
    },
    // Offered only on a hidden venue with no shows.
    remove: {
      title: (venue: string) => `Delete ${venue}?`,
      body: 'Only for a venue added by mistake. Deleting removes the venue and its run history. This can’t be undone.',
      field: 'Type the venue’s name to confirm',
      note: 'A venue with shows or Watchers can’t be deleted; hide it instead.',
      confirm: 'Delete venue',
    },
  },

  // 4b-1 Events list (`06/events`, `events-mobile`, `venue-filter`,
  // `status-filter`, `event-menu`, `past-shows`, `events-no-results`).
  // Board strings are verbatim; the Hidden reason words are Copy's (4b#8).
  eventsList: {
    title: 'Events',
    subtitle: (count: number) =>
      `${count.toLocaleString('en-US')} upcoming · one status each, the same words fans see`,
    phoneSubtitle: (count: number) =>
      `${count.toLocaleString('en-US')} upcoming`,
    // `36/past-d` and `36/past-m`.
    pastSubtitle: 'Past shows · corrections only',
    pastPhoneSubtitle: 'Past shows',
    pastCrumb: 'Past',
    search: 'Search shows or artists',
    when: { upcoming: 'Upcoming', past: 'Past' },
    // The phone's Upcoming / Past toggle (`36/past-m`).
    whenLabel: 'Shows',
    // 4b-1b (`06/venue-filter`, `06/status-filter`); with a pick, the chip
    // shows it (`04/filter-chips-picked`).
    anyVenue: 'Any venue',
    anyStatus: 'Any status',
    venuesPicked: (first: string, more: number) => `${first} +${more}`,
    // Venues picked by a linked URL, before a load has named them.
    venueCount: (count: number) =>
      count === 1 ? '1 venue' : `${count} venues`,
    statusesPicked: (count: number) => `${count} statuses`,
    // One night, from Add a show's "See all N on Events" (admin addendum 8):
    // the picked chip with its ×.
    dayClear: (date: string) => `${date}, clear the night`,
    // Past's status menu (`36/past-status-menu-d`).
    pastStatusHint: 'Pick more than one; the chip counts them.',
    // Past's footer (`36/past-d`): the dates the loaded shows span.
    pastShowing: (span: string) => `Showing ${span} · newest first`,
    separator: ' · ',
    loadOlder: 'Load older',
    // Screen-reader only, after a past row's title: "Pink Fuzz, Sat Nov 7".
    rowDate: (date: string) => `, ${date}`,
    // The picked chip's accessible name: the pick alone doesn't say which
    // filter it is.
    venuePickedLabel: (pick: string) => `Venue: ${pick}`,
    statusPickedLabel: (pick: string) => `Status: ${pick}`,
    clearVenues: 'Clear the venue filter',
    clearStatuses: 'Clear the status filter',
    noPrice: 'No price',
    hidden: 'Hidden',
    findVenue: 'Find a venue',
    clear: 'Clear',
    show: (count: number) => `Show ${count.toLocaleString('en-US')}`,
    status: {
      available: 'Tickets available',
      soldout: 'Sold out',
      postponed: 'Postponed',
      cancelled: 'Cancelled',
      moved: 'Moved',
      delisted: 'No longer listed',
      played: 'Played',
    },
    // The list's tag under the title, and Event edit's header beside the
    // status chip (addendum 6 item 19). `admin` is the API's catch-all
    // (hidden and not flagged for review), so the tag names no actor. Drawn
    // uppercase (`02/events-statuschip-d`, `-m`).
    hiddenTag: {
      unsure: 'Hidden · unsure',
      admin: 'Hidden · by admin',
    },
    columns: {
      date: 'Date',
      show: 'Show',
      venue: 'Venue',
      status: 'Status',
      price: 'Price',
      watching: 'Watching',
      concerts: 'Concerts',
    },
    none: '—',
    // The phone card spells a missing price out (`06/events-mobile`).
    phoneNoPrice: 'No price',
    watching: (count: number) => `${count.toLocaleString('en-US')} Watching`,
    went: (count: number) => `${count.toLocaleString('en-US')} went`,
    loadMoreFailed: 'Couldn’t load more shows.',
    empty: {
      title: 'No shows match',
      body: 'Try another venue or status, or include past shows.',
      clear: 'Clear filters',
    },
    menu: {
      label: (title: string) => `Actions for ${title}`,
      edit: 'Edit',
      editHint: 'Title, lineup, date, status, price',
      viewFan: 'View on Concert Crawl',
      viewFanHint: 'The fan page, in a new tab',
      viewVenue: 'View on the venue’s site',
      viewVenueHint: 'The listing we crawled',
    },
  },
  // `06/event-edit`, `06/event-edit-mobile`, `07/loading-event-edit`.
  eventEdit: {
    onConcertCrawl: 'On Concert Crawl',
    onVenueSite: 'On the venue’s site',
    onVenueSitePhone: 'Venue’s site',
    // Addendum 6 `19/event-edit-hidden-header`: date · venue. The Watching
    // count left the header with it (orchestrator ruling); a show with no
    // venue reads its date alone.
    meta: (date: string, venue: string | null) =>
      venue ? `${date} · ${venue}` : date,
    menu: {
      merge: 'Merge with another listing…',
      mergeHint: 'For duplicates. Keeps Watchers and prices',
    },
    // Admin 4b E4: the merge panel's pick list and compare cards.
    // `06/merge-duplicates` (desktop) and `gap-1-merge-duplicates/*` (phone).
    merge: {
      title: 'Merge duplicates',
      sub: 'Two listings for one show. Pick the one to keep; Watchers, prices and reports move to it.',
      phoneTitle: 'Merge with another listing',
      pickSub: 'Which listing is the same show?',
      thisListing: 'This listing',
      likelyHeading: 'Likely the same show',
      likelyHint: 'same venue and day',
      searchHeading: 'Or find it',
      searchLabel: 'Search all shows',
      searching: 'Searching…',
      noResults: 'No shows match.',
      // `merge-nothing-found`: a venue-less listing has no venue to name.
      nothingFound: (venue: string | null, day: string) =>
        `No other listing${venue === null ? '' : ` at ${venue}`} on ${day}. If the duplicate has another date or venue, search for it.`,
      pickLoadFailed: 'Couldn’t load the other listings.',
      retry: 'Try again',
      first: 'First listing',
      second: 'Second listing',
      keep: 'Keep',
      rows: {
        venue: 'Venue',
        day: 'Day',
        lineup: 'Lineup',
        from: 'From',
        watching: 'Watching',
        price: 'Price',
        reports: 'Reports',
      },
      sameVenueAndDay: 'Same venue and day on both',
      fromCrawl: 'the crawl',
      // A2: "added by @handle"; an admin with no handle reads "added by hand".
      fromHandle: (handle: string) => `added by @${handle}`,
      fromHand: 'added by hand',
      noLineup: 'none',
      noPrice: 'no price',
      noReports: 'none',
      // 4b#16: open event reports by kind; artist reports never move.
      reportCount: (count: number, kind: string) =>
        `${count} ${kind} report${count === 1 ? '' : 's'}`,
      hiddenTag: 'hidden',
      watchingCount: (count: number) => `${count} Watching`,
      // One sentence from the preview's numbers (see `buildMergeSummary`).
      summary: {
        lead: 'After merging:',
        onePrice: 'one price',
        keptPrice: (price: string) => `the ${price} price`,
        oneReport: 'one report',
        reports: (count: number) => `${count} reports`,
        redirects: (which: string) => `The ${which} listing redirects here.`,
        redirectsAndCrawl: (which: string) =>
          `The ${which} listing redirects here, and the next crawl updates this one instead of adding it again.`,
        silent: 'Nobody gets a notice.',
      },
      confirm: (which: string) => `Merge into the ${which}`,
      cancel: 'Cancel',
      merging: 'Merging…',
      // `merge-failed`: snap-back; the merge is one transaction, so nothing moved.
      failedTitle: 'Couldn’t merge',
      failedBody:
        'Both listings are as they were. Nothing moved, and nobody was told.',
      // The compare step's own read failed or the pair can't be merged.
      compareFailed: 'Couldn’t load the comparison.',
      pastMismatch:
        'One of these has already played and the other hasn’t, so they can’t be merged.',
      searchFailed: 'Couldn’t search.',
    },
    show: {
      title: 'Show',
      titleField: 'Title',
      // B+ addendum 7 `05/tour-name-d`, `05/tour-name-states`.
      tourName: 'Tour name',
      tourNameNone: 'None',
      tourNameHint:
        'Optional. Fans see it above the title. If the venue’s listing names a tour, the crawl’s name replaces this one.',
      venue: 'Venue',
      date: 'Date',
      doors: 'Doors',
      showTime: 'Show',
      // `06/event-edit`, `06/event-edit-mobile`.
      lineup: 'Lineup',
      lineupHint:
        'Each name links to its artist. Amber means unsure: opens the match on Artists.',
      // Undrawn: the keys on a lineup chip, read to screen readers only.
      lineupKeys:
        'Delete removes it. Alt and an arrow key move it along the bill.',
      // Undrawn: a chip's name for screen readers, since its tint is colour
      // only.
      lineupChip: (
        name: string,
        role: string,
        match: 'matched' | 'unsure' | 'typed',
      ) => {
        if (match === 'unsure') return `${name}, ${role}, unsure match`;
        if (match === 'matched') return `${name}, ${role}, matched`;
        return `${name}, ${role}, no match on Artists`;
      },
      lineupNewTab: (label: string) => `${label}, opens in a new tab`,
    },
    // E2-D: the Venue field's picker (`06/event-edit`, addendum 5
    // `04/venue-picker-d`). Undrawn; copy-reviewed.
    venue: {
      // A crawled show still to come: the API refuses the move.
      crawledLocked: 'Set by the crawl. It follows the venue’s listing.',
      // POST /venue's 409 `duplicate_show`, then a link to the other show.
      duplicate: 'That venue already lists this show on the same night.',
      openIt: 'Open it',
      // POST /venue's 409 `crawled_show`, a race with the crawl. E5-b's
      // "Can’t delete: the crawl found this show…" pattern.
      crawled:
        'Can’t move: the crawl found this show. It follows the venue’s listing.',
      // POST /venue's 400 `venue_not_found`.
      notFound: 'That venue isn’t available any more. Pick another.',
      // `04/venue-picker-d`: under the list's first 5 rows; `others` is how
      // many venues it leaves out.
      typeToFind: (others: number) =>
        `Type to find the other ${others.toLocaleString('en-US')}…`,
      // The confirm before a move that tells its Watchers. The venue is in
      // the title, so the body leaves it out.
      confirmTitle: (show: string, venue: string) =>
        `Move ${show} to ${venue}?`,
      confirmBody: (watchers: number) =>
        watchers === 1
          ? 'Its 1 Watcher is told it moved.'
          : `Its ${watchers.toLocaleString('en-US')} Watchers are told it moved.`,
      confirmFoot: 'The old venue’s next crawl won’t add it back.',
      confirm: 'Move show',
    },
    crawl: {
      title: 'From the crawl',
      source: 'Source',
      sourceValue: (venue: string, method: string | null) =>
        method === null ? `${venue} calendar` : `${venue} calendar · ${method}`,
      /** The reader that found the show; `null` for one with no word. */
      method: (strategy: string | null): string | null => {
        if (strategy === 'structured_data') return 'JSON-LD';
        if (strategy === 'llm') return 'Haiku';
        return null;
      },
      firstSeen: 'First seen',
      lastSeen: 'Last seen',
    },
    // addendum-5 `04/date-picker-d` and `04/time-picker-d`.
    pickers: {
      weekdays: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
      previousMonth: 'Previous month',
      nextMonth: 'Next month',
      today: 'Today',
      pastAllowed: 'Past dates are allowed here',
      futureOnly: 'Only dates from today on',
      timeHint: 'Type any time, or pick one. Half hours listed.',
      timeList: 'Half hours',
    },
    // `06/event-edit` Status card (Moved: Hugh, 11-14).
    status: {
      title: 'Status',
      available: 'Tickets available',
      soldout: 'Sold out',
      postponed: 'Postponed',
      cancelled: 'Cancelled',
      moved: 'Moved',
      // `06/event-edit` under the pills: "Moved to <b>Globe Hall</b> ·
      // Watchers were told on Nov 11." Split around the bold venue.
      movedLead: 'Moved to ',
      movedTold: (date: string) => ` · Watchers were told on ${date}.`,
      delisted: 'No longer listed',
      // addendum-5 `04/listed-again`.
      delistedSince: (date: string) => `Since ${date}`,
      delistedWhy: (venue: string, date: string, watching: number) =>
        `It dropped off the ${venue} calendar in the ${date} run. The crawler sets this; you can’t pick it. ${watching.toLocaleString('en-US')} Watching were not told.`,
      listedAgain: 'Listed again',
      listedAgainHint: 'If the venue still has it',
      listedBack: (status: string) =>
        `Back to the status it had before: ${status}. Pick another if that’s wrong. Saves with the page; nobody is told.`,
      hide: 'Hide from site',
      hideHint: 'For not-a-concert or duplicates.',
    },
    // addendum-3 `10/postponed-d`, `10/postponed-m` (4b#6). New date is held
    // for the date and time pickers.
    postponed: {
      title: (show: string) => `${show} is postponed?`,
      notice: (watching: number) =>
        watching === 0
          ? 'Nobody is Watching it yet.'
          : `${watching.toLocaleString('en-US')} ${watching === 1 ? 'person' : 'people'} Watching it get one notice.`,
      stays: 'The show stays listed as Postponed until it has a date.',
      noDate: 'No new date yet',
      newDate: 'New date',
      confirm: 'Mark postponed',
      failed: 'mark it postponed',
    },
    // Admin addendum 9: Mark cancelled, with no refund field. The body counts
    // Watchers; the box shows what the fan page's button will be.
    cancelled: {
      title: (show: string) => `Mark ${show} cancelled?`,
      notice: (watching: number) =>
        watching === 0
          ? 'Nobody is Watching it yet.'
          : `${watching.toLocaleString('en-US')} ${watching === 1 ? 'Watcher gets' : 'Watchers get'} one notice.`,
      stays: 'The show stays listed as Cancelled until its date passes.',
      confirm: 'Mark cancelled',
      keep: 'Keep it',
      failed: 'mark it cancelled',
      fanBox: {
        label: 'ON THE FAN PAGE',
        ticket: {
          lead: 'Opens ',
          tail: ', this show’s ticket link. Refunds are the vendor’s to give.',
        },
        venue: {
          lead: 'No ticket link, so fans get ',
          tail: ', the venue’s site.',
        },
        none: 'No ticket or venue link, so the button is the disabled one.',
      },
    },
    // B+ addendum 7 §6: `06/sold-out-mark-d`, `-confirm-d`, `-live-d`,
    // `06/sold-out-states`.
    soldOut: {
      question: 'How do you know it’s sold out?',
      methods: {
        saw_listing: 'Saw it listed',
        venue_site: 'Venue website',
        bought_myself: 'Tried to buy it',
        other: 'Other',
      },
      sourceLabel: 'Source link (optional)',
      sourcePlaceholder: 'https://…',
      noteLabel: 'Note (optional)',
      notePlaceholder: 'For example: Friday GA gone; pit waitlist still open.',
      noteCount: (length: number, max: number) => `${length} / ${max}`,
      // Undrawn with nobody Watching: the postponed notice's zero line.
      notice: (watching: number) =>
        watching === 0
          ? 'Nobody is Watching it yet. Fans see it as Confirmed by Concert Crawl.'
          : `Saving tells the ${watching.toLocaleString('en-US')} Watching. Fans see it as Confirmed by Concert Crawl.`,
      confirmTitle: (show: string) => `Mark ${show} sold out?`,
      confirmBody: (watching: number) =>
        watching === 0
          ? 'Nobody is Watching it yet. Fans see Sold out, marked Confirmed by Concert Crawl.'
          : `The ${watching.toLocaleString('en-US')} Watching are told it’s sold out. Fans see Sold out, marked Confirmed by Concert Crawl.`,
      confirm: 'Mark sold out',
      howYouKnew: 'How you knew',
      howTheyKnew: 'How they knew',
      source: 'Source',
      note: 'Note',
      noneValue: 'None',
      recordTitle: 'Why it’s sold out',
      fan: 'Fan',
      admin: 'Admin',
      handle: (handle: string) => `@${handle}`,
      // Undrawn: a reporter with no handle, as People's panel says it.
      noHandle: 'No handle yet',
      quote: (note: string) => `“${note}”`,
      noNote: 'No note recorded.',
      noneRecorded: 'None recorded',
      reported: 'Reported',
      madeLive: 'Made live',
      marked: 'Marked',
      madeLiveValue: (when: string, confirms: number) =>
        confirms === 0
          ? when
          : `${when} · ${confirms.toLocaleString('en-US')} ${confirms === 1 ? 'fan' : 'fans'} confirmed`,
      when: (date: string, time: string) => `${date}, ${time}`,
      recordFoot:
        'A record: it can’t be edited. Picking Tickets available clears it and tells the Watching.',
    },
    // `04/hide-from-site`, without the Why row: no column holds a reason yet.
    hide: {
      title: (show: string) => `Hide ${show} from the site?`,
      body: (show: string, watching: number) =>
        `${show} disappears from the app, including Watching lists and search. ${
          watching === 0
            ? 'Nobody is Watching it.'
            : `${watching.toLocaleString('en-US')} ${watching === 1 ? 'person is' : 'people are'} Watching it; they get no notice.`
        }`,
      foot: 'You can show it again here. Nothing is deleted.',
      confirm: 'Hide show',
      failed: 'hide it',
      saved: 'It’s still on the site.',
      menu: 'Hide from site…',
      menuHint: 'Not a concert, or a duplicate',
    },
    unhideFailed: {
      what: 'Hide from site',
      saved: 'It’s still hidden.',
    },
    // B+ addendum 6 item 36 (`36/past-show-m`) and addendum 5 `04/past-show-d`:
    // a past show takes corrections that notify nobody.
    past: {
      banner:
        'This show has played. Fixes change the record on artist pages and in fans’ Concerts. Nobody is told.',
      // A past show that never played (cancelled, no longer listed): the
      // drawn banner, without "has played" (orchestrator ruling).
      bannerNotPlayed:
        'This show is in the past. Fixes change the record on artist pages and in fans’ Concerts. Nobody is told.',
      went: (count: number) =>
        `${count.toLocaleString('en-US')} marked “I went”`,
      noStatus: (status: string) => {
        if (status === 'cancelled')
          return 'A cancelled show has no status to set.';
        if (status === 'delisted')
          return 'A show no longer listed has no status to set.';
        return 'A played show has no status to set.';
      },
      hideHint: 'Takes it off artist pages and Concerts.',
      priceRecord: 'A record. It can’t be edited.',
    },
    // `36/postponed-passed-d`: a postponed show whose date passed.
    passed: {
      meta: (date: string, venue: string | null) =>
        venue ? `Was ${date} · ${venue}` : `Was ${date}`,
      bannerLead: (date: string) => `${date} has passed with no new date.`,
      bannerBody: (watching: number) =>
        watching === 0
          ? 'It stays Postponed until you set the new date or mark it cancelled.'
          : `It stays Postponed until you set the new date or mark it cancelled. ${watching.toLocaleString('en-US')} Watching keep it.`,
      originalDate: 'Original date',
      newDate: 'New date',
      pick: 'Pick the new date',
      notSet: (watching: number) =>
        watching === 0
          ? 'Not set yet.'
          : `Not set yet. Setting it tells the ${watching.toLocaleString('en-US')} Watching.`,
    },
    statusSaved: (status: string) => `The status is still ${status}.`,
    // `06/event-edit` Price card and `06/edit-price-desktop` (4b#19).
    price: {
      title: 'Price',
      listed: 'Listed price',
      from: 'From',
      // The board's ", matching" is left off: the count is every Submitted
      // price that stands, not only those that match the listed price.
      fromValue: (count: number) =>
        count === 0
          ? 'No Submitted prices'
          : `${count.toLocaleString('en-US')} Submitted ${count === 1 ? 'price' : 'prices'}`,
      ticketPage: 'Ticket page',
      ticketValue: (host: string, checked: string | null) =>
        checked === null ? host : `${host} · checked ${checked}`,
      edit: 'Edit price',
      // The replace route's 409: a Price check on the show holds every price
      // write until it is resolved.
      priceCheckOpen:
        'A Price check is open on this show. Resolve it from Price checks.',
      submitted: 'Submitted prices',
      note: 'Edit price opens the same price sheet as Prices, and is saved as your submission, so the history stays in one place.',
    },
    saveBar: {
      unsaved: (count: number) =>
        count === 1 ? '1 unsaved change' : `${count} unsaved changes`,
      discard: 'Discard',
      save: 'Save',
      saving: 'Saving…',
    },
    saveFailed: {
      what: 'the show',
      saved: (title: string) => `The title is still “${title}”.`,
      // Undrawn: a tour name that didn't save, as the title's line.
      savedTour: (tour: string) =>
        tour === ''
          ? 'It still has no tour name.'
          : `The tour name is still “${tour}”.`,
      savedWhen: (date: string) =>
        `It’s still on ${date}, at the times it had.`,
      // Undrawn: a lineup that didn't save, as the title's line.
      savedLineup: 'The lineup is as it was.',
      // Undrawn: a venue move that didn't save, as the lineup's line.
      savedVenue: (venue: string) => `The venue is still ${venue}.`,
      // Undrawn: the fields saved and then the lineup (or venue) failed.
      // `fields` is a list of `fieldNames`, e.g. "title and date".
      savedFields: (fields: string) => `The ${fields} saved.`,
      fieldNames: {
        title: 'title',
        tourName: 'tour name',
        date: 'date',
        doorsTime: 'doors time',
        showTime: 'show time',
        lineup: 'lineup',
        venue: 'venue',
      },
    },
    none: '—',
  },
  // E5-b Delete…, on a show added by hand only (plan 4b#10). The ⋯ line is
  // `06/event-menu`'s; no board draws the dialog (🔸), so it follows
  // `04/delete-venue`, and its strings are drafts for copy-review. The two
  // refusals name no other action: Hide is held.
  eventDelete: {
    menu: 'Delete…',
    menuHint: 'Only for shows added by mistake',
    title: (title: string) => `Delete ${title}?`,
    body: 'Only for a show added by mistake. Deleting removes the show and its lineup. This can’t be undone.',
    field: 'Type the show’s title to confirm',
    confirm: 'Delete show',
    // Rule 10, shown inside the dialog, with Delete's own verb.
    failed: (title: string) => `Couldn’t delete “${title}”. It’s still listed.`,
    // DELETE's 409 `not_manual`.
    notManual:
      'Can’t delete: the crawl found this show, so it would add it back.',
    // DELETE's 409 `has_dependents`: "Can't delete: it has 3 Watchers and
    // 1 Submitted price." Zero counts drop out.
    hasDependents: (counts: {
      watchers: number;
      concerts: number;
      submittedPrices: number;
      redirects: number;
    }) => {
      const plural = (count: number, one: string, many: string) =>
        `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
      const parts = [
        counts.watchers > 0 && plural(counts.watchers, 'Watcher', 'Watchers'),
        counts.concerts > 0 && plural(counts.concerts, 'Concert', 'Concerts'),
        counts.submittedPrices > 0 &&
          plural(counts.submittedPrices, 'Submitted price', 'Submitted prices'),
        counts.redirects > 0 &&
          `${plural(counts.redirects, 'merged listing', 'merged listings')} pointing here`,
      ].filter((part): part is string => typeof part === 'string');
      if (parts.length === 0)
        return 'Can’t delete: other records still point at this show.';
      const last = parts.pop();
      const list =
        parts.length === 0 ? last : `${parts.join(', ')} and ${last}`;
      return `Can’t delete: it has ${list}.`;
    },
  },
  // 4b-3 Add a show by hand (`06/add-a-show-by-hand`, addendum 3
  // `11/add-a-show-lineup-d`, addendum 5 `04/add-show-errors-d`). Strings the
  // boards don't draw are drafts for copy-review. The form's own strings
  // join this object with the form (E3 PR C3).
  addShow: {
    open: 'Add a show',
    title: 'Add a show by hand',
    lede: 'For a show the crawler can’t see. The next crawl won’t remove it.',
    // The phone's full screen returns to Events.
    back: 'Events',
    titleField: 'Title',
    titlePlaceholder: 'The show’s name, as fans would search it',
    venue: 'Venue',
    venuePlaceholder: 'Pick a venue',
    date: 'Date',
    datePlaceholder: 'Pick a date',
    doors: 'Doors',
    show: 'Show',
    timeNone: '—',
    ticket: 'Ticket link',
    ticketPlaceholder: 'https://',
    lineup: 'Lineup',
    priceNote: 'Add a price after it’s saved, from the show.',
    submit: 'Add show',
    submitting: 'Adding…',
    cancel: 'Cancel',
    venuePicker: {
      title: 'Venue',
      search: (count: number) =>
        `Search ${count.toLocaleString('en-US')} venues`,
      noMatch: 'No venues match',
      loadFailed: 'Couldn’t load venues.',
      tryAgain: 'Try again',
    },
    lineupField: {
      add: 'Add an artist',
      hint: 'The first is the headliner. Drag to reorder. Each name is matched on Artists.',
      // No drag on the phone: the arrow moves an act up the bill.
      hintPhone:
        'The first is the headliner. Use the arrow to move an act up. Each name is matched on Artists.',
      headliner: 'Headliner',
      support: 'Support',
      chipLabel: (name: string, role: string) => `${name}, ${role}`,
      remove: (name: string) => `Remove ${name}`,
      moveEarlier: (name: string) => `Move ${name} up the bill`,
      suggestions: 'Matching artists',
      addTyped: (name: string) => `Add “${name}” as typed`,
    },
    // Admin addendum 8 (`01/warning-spec`, `02/ways-out-spec`): the amber card
    // under Date, Doors and Show. "Mission Ballroom already has a show on
    // Fri, Dec 4." with one row per show (up to three) and its own Open it.
    duplicate: {
      lead: (venue: string) => `${venue} already has `,
      one: 'a show',
      many: (count: number) => `${count} shows`,
      on: ' on ',
      end: '.',
      time: (time: string | null) => time ?? 'No show time',
      crawl: 'From the crawl',
      byHand: 'Added by hand',
      hidden: 'Hidden from fans',
      open: 'Open it ›',
      openFor: (headliner: string) => `Open it: ${headliner}`,
      foot: 'Add anyway adds yours as well. Nothing is merged.',
      footHidden: 'Add anyway adds yours as well. Hidden shows stay hidden.',
      seeAll: (count: number) => `See all ${count} on Events ›`,
      // The API's 409: a show with this exact venue, date, headliner and
      // show time is already listed, so this one can't be added.
      exact:
        'This show is already listed, with the same headliner and show time.',
      exactFoot: 'Change the headliner or show time to add a second one.',
      addAnyway: 'Add anyway',
    },
    // Event edit's toast after a save that cleared the warning.
    added: (venue: string, count: number, date: string) =>
      `Added. ${venue} now has ${count} shows on ${date}.`,
    saveFailed: {
      title: 'Couldn’t add the show',
      body: 'Nothing was added. What you typed is still here.',
      // Undrawn, a draft for copy-review: a 400 the form can't pin on a
      // field, so the toast offers no Try again.
      refused: 'Nothing was added. Check the form, then add it again.',
      // Undrawn, a draft for copy-review: a save that timed out may still
      // have landed, and no single new show was found.
      maybe:
        'It may have been added. Check the venue’s shows before adding it again.',
    },
    // One line per API field code (`ADD_SHOW_ERROR_CODES`).
    errors: {
      title_required: 'Add a title.',
      title_too_long: 'Keep the title under 300 characters.',
      venue_required: 'Pick a venue.',
      venue_not_found: 'That venue is gone. Pick another.',
      date_required: 'Pick a date.',
      date_past: 'That date has passed.',
      time_invalid: 'Enter a time, like 7:30 PM.',
      show_before_doors: 'Before doors.',
      ticket_url_invalid: 'Enter a full link, starting with https://',
      headliner_required: 'Add the headliner.',
      lineup_name_required: 'Every act needs a name.',
      lineup_name_too_long: 'Keep each name under 200 characters.',
      lineup_name_invalid: 'One name has no letters to match on.',
      lineup_role_invalid: 'Couldn’t read the lineup. Try again.',
      lineup_too_long: 'A bill holds 50 acts at most.',
      artist_not_found:
        'One artist is no longer on Artists. Remove it and type the name again.',
    } satisfies Record<AddShowErrorCode, string>,
  },
  panel: { close: 'Close' },
  confirm: { cancel: 'Cancel' },
  states: {
    couldntLoad: {
      // Curly apostrophes, as `02/couldnt-load` draws them.
      title: (page: string) => `Couldn’t load ${page}`,
      titleGeneric: 'Couldn’t load this page',
      body: 'This page didn’t load. Nothing you decided is lost.',
      tryAgain: 'Try again',
      openHealth: 'Open Health',
    },
    /** The screen-reader label on a loading skeleton. */
    loading: 'Loading',
    saveFailed: {
      title: (what: string) => `Couldn't change ${what}`,
      body: (saved: string) => `${saved} Nothing changed.`,
      tryAgain: 'Try again',
      dismiss: 'Dismiss',
    },
    // `07/offline-mobile`. The board reads "Changes wait until you're back",
    // which promises a write queue; there is none, a save made offline fails
    // (copy-review: STALE, reworded to what happens).
    offline: {
      banner: "Offline. You can't save until you're back.",
    },
    notFound: {
      title: "That page isn't here",
      body: 'It may have moved or been deleted.',
      back: 'Back to Health',
    },
    // `07/signed-out`. The board's body promises unsaved changes are "kept until
    // you're back"; that holds only because "Sign in again" opens Clerk's modal
    // over the page instead of navigating, so the line says what stays
    // (copy-review: TIGHTEN).
    signedOut: {
      title: 'You were signed out',
      body: 'Your session ended. What you were editing stays on this page.',
      signIn: 'Sign in again',
    },
  },
} as const;
