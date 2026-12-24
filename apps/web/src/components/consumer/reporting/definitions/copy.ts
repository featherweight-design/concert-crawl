export const REPORTING_COPY = {
  // ── ReportFooterLink ─────────────────────────────────────────────
  reportFooterLink: {
    eyebrow: 'Spot something off?',
    title: 'Report a status change',
    titleHasStatus: 'Tickets still available?',
    subtitle: 'Sold out, cancelled, or postponed? Let fans know.',
    subtitleHasStatus: (statusLabel: string) =>
      `A fan reported this show as ${statusLabel}. If there's new information, let the people know!`,
    bottomNote:
      'Reports are reviewed by the community. Good-faith reports help everyone.',
    // The gate is announced, not drawn (#1247): signed out the row looks
    // identical and only the accessible name carries the invitation.
    ariaSignedOut: 'Report a status change: sign up to report',
    ariaSignedOutHasStatus: 'Tickets still available? Sign up to report',
  },

  // ── ReportSheet ──────────────────────────────────────────────────
  reportSheet: {
    ariaLabel: 'Report a status change',
    // Radiogroup wrapping the status options
    typeGroupAriaLabel: 'Report type',
    eyebrow: 'Status report',
    eyebrowContext: 'Status report',
    cancelButton: 'Cancel',
    heading: 'What happened?',
    headingContext: 'What changed?',
    subtitle:
      'We surface this to other fans so they can confirm. Pick the closest match. You can add detail on the next step.',
    subtitleByStatus: {
      'sold-out':
        "This show is currently marked as sold out. Tell us what you saw. We'll route it to other fans to confirm.",
      cancelled:
        "This show is currently marked as cancelled. Tell us what you saw. We'll route it to other fans to confirm.",
      postponed:
        "This show is currently marked as postponed. Tell us what you saw. We'll route it to other fans to confirm.",
    } as Record<string, string>,
    currentlyLive: 'Currently live',

    options: {
      soldOut: {
        title: 'Sold out',
        subtitle: 'Tickets are no longer available from the primary vendor.',
      },
      postponed: {
        title: 'Postponed',
        subtitle:
          "Show is rescheduled to a later date. We'll keep the page up.",
      },
      cancelled: {
        title: 'Cancelled',
        subtitle: 'Show is off entirely. Removes it from upcoming.',
      },
      available: {
        title: 'Tickets available',
        subtitle: 'Tickets are back. The sold-out flag is wrong or stale.',
      },
    },

    footnote:
      "We'll ask how you know on the next step. An email from the venue, an artist's social post, or a venue announcement all count: anything we can point other fans at.",

    continueButton: 'Continue →',
    continueHint: 'Pick what changed to continue',
  },

  // ── EvidenceForm ─────────────────────────────────────────────────
  evidenceForm: {
    ariaLabel: 'Add evidence for your report',
    signedOutError: 'You must be signed in to file a report.',
    genericError:
      "That didn't go through. Your answers are still here. Try again.",
    // Radiogroup wrapping the evidence options
    methodGroupAriaLabel: 'Evidence method',
    // Footnote explaining what happens after the report is filed
    // The count is the one the API applies to this show (ER_POLICY).
    promotionNote: (confirmsNeeded: number) =>
      `Live after ${confirmsNeeded} fan confirms · or admin promotion`,
    eyebrow: 'Evidence',
    cancelButton: 'Cancel',
    // The top-right link on the evidence step goes back a step.
    backButton: '← Back',
    heading: 'How do you know?',

    // Shown in place of the form once the report is filed. Promotion at the
    // threshold fans out to the show's watchers (event-reports.ts, #1064).
    reportFiled: {
      eyebrow: 'Got it',
      heading: 'Report filed.',
      body: (confirmsNeeded: number) =>
        `Other fans will see it on the show page. Once ${confirmsNeeded} of them confirm, it goes live and everyone watching hears about it.`,
      recap: (statusLabel: string, showTitle: string) =>
        `${statusLabel} · ${showTitle}`,
      progress: (confirmsNeeded: number) => `Pending · 0 of ${confirmsNeeded}`,
      backButton: 'Back to show',
    },

    // Shown in place of the form when the API says this user already has an
    // open report on the show (409 report_exists).
    alreadyReported: {
      eyebrow: 'Already reported',
      heading: "You've flagged this one.",
      // Names the status, as the board does ("Your Postponed report...").
      body: (statusLabel: string | null) =>
        `Your ${statusLabel === null ? '' : `${statusLabel} `}report is still waiting on fans. One open report per show, so withdraw it first if you got it wrong.`,
      seeReportButton: 'See your report',
      withdrawButton: 'Withdraw',
      withdrawError: "Couldn't withdraw it. Try again.",
    },

    evidenceOptions: {
      gotEmail: {
        label: 'Got an email',
        description: 'From the venue or ticketing service',
      },
      sawSocial: {
        label: 'Saw it on social',
        description: 'Twitter, Instagram, Facebook announcement',
      },
      venuePosted: {
        label: 'Venue posted it',
        description: 'On their website or calendar',
      },
      wasThere: {
        label: 'I was there or called the venue',
        description: 'First-hand knowledge',
      },
      somethingElse: {
        label: 'Something else',
        description: 'Other information',
      },
    },

    sourceLinkLabel: 'Source link (optional)',
    sourceLinkPlaceholder: 'https://',
    notesLabel: 'Notes (optional)',
    notesPlaceholder: 'Any other context…',
    charCountSuffix: (current: number, max: number) => `${current} / ${max}`,

    imminentWarning: (
      daysUntil: number,
      confirmsNeeded: number,
      usualConfirms: number,
    ) =>
      `This show is ${daysUntil === 0 ? 'today' : daysUntil === 1 ? 'tomorrow' : `in ${daysUntil} days`}, so reports need ${confirmsNeeded} confirms instead of ${usualConfirms}.`,

    submitButton: 'File report',
  },

  // ── ReportTypeMark ───────────────────────────────────────────────
  reportTypeMark: {
    pendingLabel: 'pending',
    pendingDot: '·',
  },

  // ── ConfirmReportSheet ───────────────────────────────────────────
  confirmReportSheet: {
    ariaLabel: 'Confirm community report',
    // Radiogroup wrapping the verify options
    methodGroupAriaLabel: 'Confirmation method',
    eyebrow: 'Confirm report',
    cancelButton: 'Cancel',
    heading: 'Is this right?',
    subtitle: 'Only what you know firsthand.',
    recapCard: {
      anonymousLabel: 'Anonymous',
      // The lead sentence of each kind, as the pending card reads it
      // (more-st-confirm_rep_m).
      lead: {
        cancelled: 'A fan reports the show is cancelled.',
        postponed: 'A fan reports the show is being rescheduled.',
        available: 'A fan reports tickets are back.',
        'sold-out': 'A fan reports the show is sold out.',
      },
    },
    verifyOptions: {
      sawSameSource: {
        label: 'I saw the same source',
        description: 'The link or post they pointed to.',
      },
      ownEvidence: {
        label: 'I have my own evidence',
        description: "An email, a post or the venue's site.",
      },
      heardFromVenue: {
        label: 'I heard from someone at the venue',
        description: 'Staff, box office or the promoter.',
      },
    },
    cautionNote: 'False confirms affect your community standing.',
    confirmButton: 'Confirm',
    // "This isn't right." muted, then the link in signal (more-st-confirm_rep_m).
    counterReportLead: "This isn't right.",
    counterReportLink: 'File a counter-report.',
  },

  // ── LiveReportBanner ─────────────────────────────────────────────
  liveReportBanner: {
    headlines: {
      'sold-out': 'This show is sold out.',
      cancelled: 'This show has been cancelled.',
      postponed: 'This show has been postponed.',
    },
    reportedBy: (handle: string, confirmCount: number, timeAgo: string) =>
      `Reported by @${handle} · ${confirmCount} confirms · ${timeAgo}`,
    reportedAnonymous: (confirmCount: number, timeAgo: string) =>
      `${confirmCount} confirms · ${timeAgo}`,
    // A status the crawler read off the venue's own calendar: no reporter, no
    // confirms (addendum 2, 13-cancelled-variants/event-cancelled-by-crawler).
    fromVenueCalendar: (timeAgo: string) =>
      `From the venue's calendar · ${timeAgo}`,
    // A status an admin set by hand (B+ addendum 3, decided with Hugh
    // 2026-11-12).
    confirmedByConcertCrawl: (timeAgo: string) =>
      `Confirmed by Concert Crawl · ${timeAgo}`,
    // A cancelled card always sends the fan to the ticket vendor: we never
    // know who holds the money, so no link variant promises a refund (admin
    // addendum 9, Hugh 2026-11-30).
    cancelledBody:
      "The show's off. Contact your ticket vendor for refund details.",
    // The other two cards' second sentences, as their boards draw them
    // (08-prices-and-status/more-st-ev_post_m, more-st-ev_sold_m).
    postponedBody:
      "New date not announced yet. Keep it in Watching and we'll tell you when it lands.",
    // Only a Watching fan gets the back-on-sale notice, so the card
    // points at Watching instead of promising a watch nobody has set.
    soldOutBody:
      'Official waitlist may open closer to the date. Watching the show gets you a note if tickets return.',
    // The public page has no Watching action to point at, so the two bodies
    // that promise to follow the show drop that clause there.
    postponedBodyReadOnly: 'New date not announced yet.',
    soldOutBodyReadOnly: 'Official waitlist may open closer to the date.',
  },

  // ── PendingSoldOutCard ───────────────────────────────────────────
  pendingSoldOutCard: {
    stripBadge: 'Sold out · pending',
    confirmsProgress: (confirms: number, needed: number) =>
      `${confirms} of ${needed}`,
    soldOutPill: 'Sold out',
    reportedBy: (handle: string) => `Reported by @${handle}`,
    reportedAnonymously: 'Reported anonymously',
    footerQuestion: 'Tickets still available?',
    confirmButton: 'Confirm sold out',
    yourReportLabel: 'Your report',
    withdrawButton: 'Withdraw',
    viewLink: 'View',
  },

  // ── PendingReportBanner ──────────────────────────────────────────
  pendingReportBanner: {
    // How the reporter knows, by stored method.
    methodFirstHand: 'First-hand',
    methodSawListing: 'Saw listing',
    methodVenueSite: 'Venue site',
    methodOther: 'Other',
    confirmProgress: (confirms: number, needed: number) =>
      `${confirms} of ${needed}`,
    cancelledBadge: 'Cancelled · pending',
    postponedBadge: 'Postponed · pending',
    cancelledLead: 'A fan reports the show is cancelled.',
    postponedLead: 'A fan reports the show is being rescheduled.',
    // Tickets available: a fan says a sold-out show has tickets again (B+ A3).
    availableBadge: 'Tickets available · pending',
    availableLead: 'A fan reports tickets are back.',
    footerQuestion: 'Saw something different?',
    confirmButton: 'Confirm',
    yourReportLabel: 'Your report',
    withdrawButton: 'Withdraw',
    waitingForConfirms: 'Waiting for confirms',
    // Link out to the evidence URL attached to a report
    viewEvidenceAria: 'View the evidence',
    viewEvidenceLink: 'VIEW',
    attributionPrefix: 'Reported by',
    attributionSelf: 'you',
    reportedBy: (handle: string) => `@${handle}`,
    reportedAnonymously: 'Anonymous',
  },
} as const;
