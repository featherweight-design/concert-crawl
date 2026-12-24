export const CONSUMER_COPY = {
  // Shared date-group heading used by the calendar, events list and venue
  // event list. All three render the same count, so it lives in one place.
  showCount: (count: number) => `${count} show${count !== 1 ? 's' : ''}`,

  // ── Shared price-card eyebrow ──────────────────────────────────────
  // The uppercase label above the price on every price-card variant
  // (SoldOutPriceCard, MixedTierCard, MultiTierLiveCard, PendingSoldOutCard).
  // One constant so the four cards can't drift apart.
  ticketsEyebrow: 'Tickets',

  // ── Browse — no-data (tonight / no filter active) ──────────────────
  emptyTonightEyebrow: 'Tonight',
  emptyTonightTitle: 'No shows tonight, grandpa.',
  emptyTonightBody:
    'Slow night on the calendar. Browse the rest of the week, things usually pick up by the weekend.',
  emptyTonightCta: 'View this week',

  // ── Browse — filtered (filter active, zero results) ────────────────
  emptyFilteredEyebrow: 'Filtered',
  emptyFilteredTitle: 'Crickets.',
  emptyFilteredBody:
    'Nothing found with these filters. Drop one, or stretch the dates and try again.',
  emptyFilteredCta: 'Clear filters',

  // ── Browse — calendar (selected day has no events) ─────────────────
  emptyCalEyebrow: 'No shows',
  emptyCalTitle: 'Nothing on this day.',
  emptyCalBody: 'Try a different day or drop a filter.',

  // ── Calendar jump picker (#642) ────────────────────────────────────
  jumpPickerCueSuffix: 'Jump to a date',
  jumpPickerDialogPrefix: 'Jump to a date',
  jumpPickerFooterHint: 'Dots = shows on sale',
  jumpPickerEmptyPrefix: 'Crickets in',
  jumpPickerEmptySuffix: 'Try later.',
  jumpPickerToday: 'Today',
  jumpPickerClose: 'Close date picker',
  jumpPickerPrevMonth: 'Previous month',
  jumpPickerNextMonth: 'Next month',
  jumpPickerPrevWeek: 'Previous week',
  jumpPickerNextWeek: 'Next week',
  // ── "Back to Today" surface control (#1006) ────────────────────────
  backToTodayLabel: 'Today',
  backToTodayAriaPrefix: 'Back to today',
  // Screen-reader-only cue appended to a WeekStrip day when it has shows on
  // sale (the visible dot indicator is aria-hidden).
  weekStripDayShows: 'shows on sale',

  // ── Venue ──────────────────────────────────────────────────────────
  // Venue profile header — map link and the about-section eyebrow.
  venueProfile: {
    directionsLink: 'Directions',
    aboutEyebrow: 'About',
    statCapacity: 'Capacity',
    statUpcoming: 'Upcoming',
    statType: 'Type',
    upcomingHeading: 'Upcoming',
    showCount: (count: number) => `${count} ${count === 1 ? 'show' : 'shows'}`,
  },
  venueEmptyEyebrow: 'Upcoming',
  venueEmptyTitle: 'Nothing booked yet.',
  venueNoShows:
    "We haven't found any scheduled shows for this venue yet. Check back soon.",

  // ── Venue first-timer guide (#764) ─────────────────────────────────
  venueGuide: {
    sectionTitle: 'Before you go',
    sectionEyebrow: 'First-timer guide',
    calloutEyebrow: 'New here',
    callout: {
      question: (venueShortName: string) => `First time at ${venueShortName}?`,
      populatedSub: 'Two minutes of stuff worth knowing before you walk in.',
      thinSub: "Here's what we've got so far.",
    },
    eventChip: (venueShortName: string) =>
      `First time at ${venueShortName}? Guide`,
    eventChipArrow: '→',
    insiderTipEyebrow: 'Insider tip',
    accessibilityNotDocumented: 'NOT DOCUMENTED',
    accessibilityPlaceholder:
      'Not documented yet. Worth calling the venue before you head out.',
    // Lowercased here rather than at the call site — the labels are sentence
    // openers elsewhere, and none of them is a proper noun.
    stillGathering: (chipLabels: string[]) =>
      `Still gathering: ${chipLabels.map((label) => label.toLowerCase()).join(', ')}.`,
    thinFooter: (venueShortName: string) =>
      `That's the lot for now. ${venueShortName}'s new to us.`,
    // Returner — collapsed by default for someone who has already been to the
    // room, so the guide stays one tap away without taking the page over.
    returner: {
      // `sectionEyebrow` would label the one card a returner can see with the
      // reason it isn't for them. Same guide, state-neutral name.
      eyebrow: 'Venue guide',
      /**
       * Collapsed: the topics inside, so the tap is an informed one. The bare
       * `+N` is deliberate — at 390px the strip truncates, and spelling out
       * "+N more" clips the number it was meant to clarify.
       */
      preview: (chipLabels: string[], extraCount: number) =>
        `${chipLabels.join(' · ')}${extraCount > 0 ? ` +${extraCount}` : ''}`,
      /** Expanded: the strip has nothing left to preview, so it says why. */
      expandedSummary: 'The stuff worth knowing before you walk in',
      toggleAriaLabel: 'Venue guide',
      collapseLabel: 'Hide the guide',
    },
    chipLabels: {
      accessibility: 'Accessibility',
      parking: 'Parking',
      age_policy: 'Age policy',
      bag_check: 'Bag check',
      coat_check: 'Coat check',
      will_call: 'Will-call / entry',
      food_drink: 'Food + drink',
      transit: 'Getting there',
    },
  },

  // ── Watching ───────────────────────────────────────────────────────
  // The B+ empty card's eyebrow (`bp-s-empty_watching_m`). Uppercased by CSS.
  watchingEmptyEyebrow: 'Watching',
  watchingEmptyTitle: 'No shows, grandpa.',
  watchingEmptyBody:
    'Watch a show and it lands here. We track the price from then on.',
  watchingEmptyCta: "Browse tonight's shows",

  // ── Search ─────────────────────────────────────────────────────────
  searchNoResultsEyebrow: 'No results',
  searchNoResultsTitle: 'Nobody by that name.',
  searchNoResultsBody:
    'Not an act or a venue we can find. Check the spelling, or try part of the name.',
  searchFailedEyebrow: 'Search',
  searchFailedTitle: "Search didn't load.",
  searchFailedBody: 'Something went wrong on our end. Give it another go.',
  searchFailedRetry: 'Try again',
  searchNoResultsCta: 'Browse all shows',
  // Missing a show? entry points (missing-show plan PR 4): the dashed link
  // under an empty or finished list, and the mono line above it on Browse.
  missingShowLink: 'Missing a show?',
  browseEndLine: "That's all we have listed.",

  // ── Shared / misc ──────────────────────────────────────────────────
  loadMore: 'Load more shows',
  // B+ (COPY.md): next to the pink wave on Browse's first load, and the Load
  // more button's label while the next page fetches.
  loadingShows: 'Loading shows',
  ticketsCta: 'Get tickets',
  doorsLabel: 'Doors',
  showLabel: 'Show',
  cancelledLabel: 'Cancelled',
  postponedLabel: 'Postponed',
  // No longer listed (B+ A5): the stale sweep's cancellation, inferred from
  // the venue page dropping the show. It never says Cancelled, because
  // nobody confirmed that. Shared by the row chip and the detail pill so the
  // two can never call the state different things.
  noLongerListedLabel: 'No longer listed',
  noLongerListedLine: 'The venue took this show down. It may be off.',
  // Source line under the detail card (addendum 2, item 12). The date is the
  // sweep's delisted_at in Mountain Time, shown as a short date.
  noLongerListedSince: (date: string) =>
    `Not on the venue’s calendar since ${date}`,
  freeLabel: 'Free',
  venueUpcoming: 'Upcoming shows',
  heroTonight: 'Tonight',
  heroCommunityPick: 'Community Pick',

  // ── Price-update form ──────────────────────────────────────────────
  disputeForm: {
    heading: 'What did you see instead?',
    // Price only: the update keeps the original's seller and ticket type.
    subheading: 'Just the price. Same seller, same ticket type.',
    floorLabel: 'Floor',
    floorPlaceholder: '35',
    floorErrorMin: 'Has to be at least $1.',
    floorErrorMax: 'Cap is $2,000.',
    ceilingLabel: 'Ceiling',
    ceilingPlaceholder: '75',
    ceilingErrorMax: 'Cap is $2,000.',
    ceilingErrorBelowFloor: "Ceiling can't be below floor.",
    authError: 'You must be signed in to update a price.',
    genericError: 'Something went wrong.',
    cancelButton: 'Cancel',
    submitButton: 'Submit update',
    submittingButton: 'Submitting…',
    successTitle: 'Logged.',
    successBody: 'Your alternate price will show up alongside this one.',
    successCta: 'Back to show',
  },

  // ── Verify sheet ───────────────────────────────────────────────────
  verifySheet: {
    instructions:
      'Confirm what you saw, update what looks off. Confirms move a price out of pending.',
    closeButton: 'Close',
  },

  // ── Submit price card CTA ──────────────────────────────────────────
  submitPriceCardCta: {
    heading: 'Submit another price',
    subheading: 'Prices are confirmed by the community before they go live.',
    ctaLabel: 'Submit',
    // The gate is announced, not drawn (#1247): signed out, the card looks
    // identical and only the accessible name carries the invitation.
    ariaSignedOut: 'Submit another price: sign up to submit',
  },

  // ── Sold out CTA ───────────────────────────────────────────────────
  soldOutCta: {
    label: 'Sold out',
    ariaLabel: 'Sold out',
  },

  // ── PriceDisplay ────────────────────────────────────────────────
  // Shown on the event detail page — price card and community handoff card
  priceDisplay: {
    // Sentence fragments that wrap an interpolated value (handle, venue,
    // amount). They read as partial sentences on their own; that is why they
    // are functions rather than bare strings.
    attribution: 'by',
    feesToggle: (fees: string) => `+${fees} fees`,
    boxOfficeSource: (prep: string, venueName: string) =>
      `${prep} ${venueName} box office`,

    // Community handoff card (no price)
    communityBadge: 'community',
    ticketsLabel: 'Tickets',
    noPriceYet: 'No price yet.',
    yourCall: 'Your call.',
    communityGapBody:
      "Ticketing APIs don't share prices with us, and we're not waiting on them. The community fills the gap, so if you saw a number out there, drop it here.",
    submitPriceButton: 'Submit a price',
    anonymousWorksHint: 'Anonymous works · confirms move it live',

    // Price card top label
    boxOfficeLabel: 'Box office',

    // Headline qualifiers
    faceValueNoFees: 'face value · no fees',
    startingAllIn: 'starting, all-in',
    allIn: 'all-in',
    faceValue: 'face value',

    // Sold-out pill
    soldOutPill: 'Sold out',

    // Fee breakdown
    faceValueRow: 'Face value',
    allInIncludingFees: 'all-in, including fees',

    // Alternate sources section
    orPayForConvenience: 'Or pay for convenience',
    allInSuffix: 'all-in',

    // Trust mark labels
    resaleLabel: 'resale',
    communityLabel: 'community',
    boxOfficeTrustLabel: 'box office',
    vendorLabel: 'vendor',

    // Box office attribution verbs
    boughtVerb: 'Bought',
    sawVerb: 'Saw',
    submittedByPrefix: 'Submitted by',
    anonymousFan: 'an anonymous fan',
    byPhoneSuffix: '· by phone',

    // Community observation labels
    calledVerb: 'Called',
    byPhoneObservation: 'by phone',
    inPersonObservation: 'in person',

    // Sold out reporter
    reportedSoldOutBy: 'Reported sold out by',
    reportedSoldOut: 'Reported sold out',
    fansConfirmedSuffix: 'fans confirmed',
    fanConfirmedSuffix: 'fan confirmed',
  },

  // ── CommunityPriceChip ──────────────────────────────────────────
  // Shown on the event detail page — community price summary chip
  communityPriceChip: {
    communityBadge: 'community',
    confirmedBadge: 'confirmed',
    pendingBadge: 'pending',
    seenOnPrefix: 'seen on',
    submittedByPrefix: 'Submitted by',
    fanSingular: 'fan',
    fanPlural: 'fans',
    sawTheSame: 'Saw the same',
    reportSingular: 'report',
    reportPlural: 'reports',
  },

  // ── SubmissionList ──────────────────────────────────────────────
  // Shown on the event detail page — list of community price submissions
  submissionList: {
    confirmedBadge: 'confirmed',
    pendingBadge: 'pending',
    youBadge: 'you',
    seenOnPrefix: 'seen on',
    confirmingLabel: 'Confirming…',
    confirmButton: 'Confirm',
    disputeButton: 'Update',
    noSubmissions: 'No submitted prices yet.',
  },

  // ── Submit price modal ──────────────────────────────────────────
  // Shown in the price submission modal, accessible from event detail and watching pages
  submitPrice: {
    modal: {
      ariaLabel: 'Submit price',
      closeAriaLabel: 'Close',
      checkingLabel: 'Checking…',
    },
    header: {
      eyebrow: {
        // One rail on the error screen, drawn in the header (more-p-error_m).
        error: 'Didn’t save · price channel',
        success: 'Got it · submitted',
        alreadySubmitted: 'Already submitted',
        open: 'Community prices · open',
      },
      code: {
        error: 'ERR',
        success: 'SENT',
        alreadySubmitted: 'DONE',
        open: 'OPEN',
      },
    },
    form: {
      contextEyebrow: 'Submit a price',
      antiabuseNotice:
        'Prices are capped at $2,000 and stay pending until fans confirm.',
      floorLabel: 'Floor',
      floorPlaceholder: '35',
      ceilingLabel: 'Ceiling',
      ceilingPlaceholder: '75',
      tierLabel: 'Tier *',
      vendorLabel: "Where it's listed *",
      howFoundLabel: 'How you found out *',
      footerNote: 'Anonymous to other fans. Three prices per show per 24h.',
      submitButton: 'Submit price',
    },
    success: {
      heading: 'Got it.',
      body: 'Your price is pending. Once other fans confirm it, it goes live and you get some cred.',
      backButton: 'Back to show',
      // The pending stub under the body (B+ more-p-submit_done_m)
      stub: {
        meta: (tier: string, vendor: string) => `${tier} · ${vendor}`,
        status: (needed: number) => `Pending · 0 of ${needed}`,
      },
    },
    error: {
      heading: 'Didn’t go through.',
      networkWithdrawError:
        "Couldn't reach the server. Check your connection and try again.",
      apiWithdrawError:
        'Something went wrong withdrawing your price. Try again or come back later.',
      defaultError:
        "Couldn't reach the server. Your inputs are still here. Try again or come back later.",
      tryAgainButton: 'Try again',
      closeButton: 'Close',
    },
    alreadySubmitted: {
      heading: 'Already in.',
      limitNote: 'You can submit up to three times per show every 24h.',
      editButton: 'Edit your price',
      withdrawButton: 'Withdraw',
    },
  },

  // ── Feedback modal ──────────────────────────────────────────────
  // Opened from the account menu's Send feedback row
  feedback: {
    // `07/fan-the-reply`: the one reply to a fan's note.
    reply: {
      us: 'Concert Crawl',
      title: (sender: string | null) =>
        sender ? `${sender} from Concert Crawl` : 'Concert Crawl',
      repliedToday: 'Replied today',
      repliedYesterday: 'Replied yesterday',
      repliedOn: (day: string) => `Replied ${day}`,
      youWrote: (day: string) => `You wrote · ${day}`,
      quote: (message: string) => `“${message}”`,
      sendMore: 'Send more feedback',
      done: 'Done',
      footnote:
        'Replies can’t be answered here; Send more feedback starts a new note.',
    },
    modal: {
      ariaLabel: 'Feedback',
      closeAriaLabel: 'Close',
      form: {
        heading: 'Send feedback',
        categoryGroupLabel: 'Kind of feedback',
        // The box's label sits above it and the hint is its placeholder.
        // `none` shows until a kind is picked.
        field: {
          none: {
            label: "What's on your mind?",
            hint: 'Pick a kind above, then tell us.',
          },
          bug: {
            label: 'What happened?',
            hint: 'What did you tap, and what did you expect?',
          },
          idea: {
            label: "What's the idea?",
            hint: 'What would make it better for you?',
          },
          praise: {
            label: 'What do you love?',
            hint: "Tell us what's working.",
          },
          other: { label: "What's on your mind?", hint: 'Anything at all.' },
        },
        // Suggest a venue swaps the one box for these three (addendum 3,
        // 02-suggest-a-venue). The box's text moves into Anything else.
        venue: {
          nameLabel: 'Venue name',
          namePlaceholder: 'Which venue?',
          websiteLabel: 'Website (optional)',
          websitePlaceholder: 'Their site or calendar page',
          websiteHint: "Helps us check we're allowed to read it.",
          notesLabel: 'Anything else? (optional)',
          notesPlaceholder: 'What should we know?',
        },
        note: 'We read every note.',
        screenshotAttachLabel: 'Attach a screenshot',
        screenshotAttachSublabel: 'PNG or JPEG, up to 6 MB',
        screenshotOptional: 'Optional',
        screenshotRemoveAriaLabel: 'Remove screenshot',
        screenshotSizeMb: (size: string) => `${size} MB`,
        screenshotSizeKb: (size: string) => `${size} KB`,
      },
      categories: {
        bug: "Something's broken",
        idea: 'An idea',
        venueSuggestion: 'Suggest a venue',
        missingShow: 'A missing show',
        praise: 'Something I love',
        other: 'Other',
      },
      errors: {
        categoryRequired: 'Pick what kind of note this is.',
        messageRequired: 'Tell us a little more first.',
        venueNameRequired: 'Tell us which venue.',
        screenshotTooBig: 'That image is too big. Try a smaller screenshot.',
        // Names the two everyone has; WebP, GIF and AVIF also pass.
        screenshotWrongType: "That file type won't work. Try a PNG or JPEG.",
      },
      // Missing a show? (missing-show plan PR 3). The fan names a show at a
      // venue we check that is not listed; we look at the venue's calendar.
      missingShow: {
        heading: 'Missing a show?',
        lede: "Tell us what's on and we'll check the venue's calendar.",
        venueLabel: 'Venue',
        venueChange: 'Change',
        venueChoose: 'Choose a venue',
        artistLabel: "Who's playing?",
        artistPlaceholder: 'Artist or band',
        dateLabel: 'Date',
        linkLabel: 'Link (optional)',
        linkPlaceholder: 'Where you saw it',
        linkHint: 'Helps us find it faster.',
        errors: {
          venue: 'Pick the venue.',
          artist: "Tell us who's playing.",
          date: 'Pick the date.',
          datePast: 'That date has passed.',
          link: "That link doesn't look right.",
        },
        picker: {
          title: 'Which venue?',
          back: 'Back',
          searchLabel: 'Search venues we check',
          empty: 'No venue matches that.',
          loadError: "Couldn't load the venues.",
          retry: 'Try again',
          suggestLead: 'Not one we check? ',
          suggestLink: 'Suggest a venue',
          suggestTail: ' instead.',
        },
        sent: {
          venueLine: (venue: string) => `We'll check ${venue}'s calendar.`,
        },
        duplicate: {
          eyebrow: 'We already have it',
          heading: "Good news, it's listed.",
          question: (venue: string) => `Is this the show you mean at ${venue}?`,
          open: 'Open the show',
          different: "No, it's a different show",
          differentNote: 'That sends your note anyway.',
          loadError: "Couldn't load that show. It's listed all the same.",
        },
      },
      footer: {
        submit: 'Send',
        submitting: 'Sending…',
      },
      success: {
        heading: 'Thanks. We got it.',
        body: 'We read every note.',
        primaryAction: 'Done',
      },
      // Send failed: the form stays as the fan left it, with this banner
      // above Try again. The draft is saved the moment the send fails.
      sendFailed: {
        title: "Signal lost. It didn't send.",
        body: "We saved your note on this device. Try again now, or close this and it'll be here next time.",
        primaryAction: 'Try again',
      },
      contextDisclosure: {
        toggleLabel: 'What we send with it',
        fields: {
          page: 'Page',
          device: 'Device',
          theme: 'Theme',
          appVersion: 'App version',
          account: 'Account',
        },
      },
      draftBanner: {
        message: 'Saved draft restored.',
        discardLabel: 'Discard draft',
        discardAriaLabel: 'Discard saved draft',
        saveFailed:
          "Couldn't save your draft. Your text is still here. Try sending now.",
      },
    },
  },

  // ── Release notes ───────────────────────────────────────────────
  // Shown on the About page
  releaseNotes: {
    // The feature page (B+ B21, more-r3-whatsnew): the big capabilities, one
    // card each. The cards' own words live in lib/definitions/about.ts.
    featurePage: {
      eyebrow: 'What’s in Concert Crawl',
      titleLead: 'What you can ',
      titleAccent: 'do here.',
      sub: 'The big stuff, one card each.',
      feedbackLead: 'Spotted a bug or got an idea?',
      feedbackCta: 'Send us a note.',
      backAria: 'Back',
      // Board sample for the Prices card art; not a real price.
      priceSample: '$44',
      priceFans: '✓ 2 fans',
      // Board samples for the Passport card art: made-up nights.
      stampSamples: [
        {
          artist: 'Neon Parade',
          venueSlug: 'marquis-theater',
          venueName: 'Marquis Theater',
          date: '2026-11-05',
          dateLabel: 'Thu, Nov 5',
        },
        {
          artist: 'Moth & Flame',
          venueSlug: 'the-black-box',
          venueName: 'The Black Box',
          date: '2026-10-08',
          dateLabel: 'Thu, Oct 8',
        },
        {
          artist: 'Static Choir',
          venueSlug: 'globe-hall',
          venueName: 'Globe Hall',
          date: '2026-10-03',
          dateLabel: 'Sat, Oct 3',
        },
      ],
    },
  },

  // ── User menu ───────────────────────────────────────────────────
  // Shown in the account dropdown menu (desktop popover + mobile bottom sheet) accessible from the avatar in the top-right corner of the nav.
  userMenu: {
    // An account with no handle and no name (addendum-3 lane 9d): never the
    // email, which the menu would otherwise print under the avatar.
    identityFallback: 'Your account',
    ariaLabels: {
      accountMenu: 'Account menu',
      accountMenuSignedOut: 'Account menu: sign up or sign in',
      menuTitle: 'Account',
      // #737: the pip is a DOT, never a count — the number is announced here
      // instead. Used by the desktop avatar trigger AND bottom-nav slot 4, so
      // both account affordances name the same thing the same way.
      accountMenuUnread: (count: number): string =>
        `Account menu, ${count} unread ${
          count === 1 ? 'notification' : 'notifications'
        }`,
      /** Polite live-region text, announced when the unread count changes. */
      unreadAnnouncement: (count: number): string =>
        `${count} unread ${count === 1 ? 'notification' : 'notifications'}`,
    },
    signedOut: {
      eyebrow: 'NOT SIGNED IN',
      line: 'Browsing as a guest',
      signUp: 'Sign up free',
      signUpHref: '/sign-up',
      alreadyHaveAccount: 'Already have an account?',
      signIn: 'Sign in',
      signInHref: '/sign-in',
      howItWorks: 'How Concert Crawl works',
      // The tour itself is post-sign-up — it reads and writes as the account
      // taking it — so this row leads to the thing that produces one rather
      // than to a route that would bounce a guest off a sign-in wall.
      howItWorksHref: '/sign-up',
      // The same row as signed in: About is public, so it goes straight there.
      about: 'About Concert Crawl',
      aboutHref: '/about',
      terms: 'Terms',
      termsHref: '/legal/terms',
      privacy: 'Privacy',
      privacyHref: '/legal/privacy',
    },
    sections: {
      you: 'You',
      app: 'App',
      operations: 'Operations',
    },
    rows: {
      submittedPrices: 'Submitted prices',
      submittedPricesMeta: (count: number) => `${count} live`,
      theme: 'Theme',
      // Same words as the signed-out row: it is the same tour, and two names
      // for one thing reads as two things. `entry=menu` is what turns the
      // tour's rail from "Skip" into "Close" — someone who opened it from
      // here is visiting, not being funnelled through it.
      howItWorks: 'How Concert Crawl works',
      howItWorksHref: '/onboarding?entry=menu',
      // B+ addendum 16: the one way into About.
      about: 'About Concert Crawl',
      aboutHref: '/about',
      settings: 'Settings',
      sendFeedback: 'Send feedback',
      // The pill on a row this device has not opened yet: Send feedback, About.
      newPill: 'New',
      admin: 'Admin',
      signOut: 'Sign out',
      // The Share Concert Crawl sheet's row: last in You when signed in, first
      // in App for a guest once the app is open.
      shareApp: 'Share Concert Crawl',
    },
  },

  // ── Search ──────────────────────────────────────────────────────
  // Shown in the search bar and search result states across the app
  search: {
    // SearchBar
    searchPlaceholder: 'Search artists, venues…',
    backAriaLabel: 'Back',
    clearSearchAriaLabel: 'Clear search',

    // SearchPalette
    paletteSearchPlaceholder: 'Search artists or venues…',
    paletteClearAriaLabel: 'Clear',
    paletteEscHint: 'esc',
    paletteNavigateHint: 'navigate',
    paletteOpenHint: 'open',
    // B19: the footer's third hint (`more-r3-palette`), the dialog's name and
    // the field's name, which a placeholder alone does not give it.
    paletteCloseHint: 'close',
    paletteAriaLabel: 'Search',
    inputAriaLabel: 'Search artists or venues',

    // SearchDefaultState section headers
    recentSectionLabel: 'Recent',
    // B19: the × on a recent-search chip.
    removeRecentAriaLabel: (query: string) =>
      `Remove ${query} from recent searches`,
    popularSectionLabel: 'Popular this week',

    // SearchDefaultState price fallback
    priceNotAnnounced: 'TBA',

    // SearchResultsState section headers (count appended at runtime). Artists
    // is the one artist list (ours and MusicBrainz's); Shows is the rows
    // derived from events, which open a filtered Browse.
    artistsSectionPrefix: 'Artists',
    showsSectionPrefix: 'Shows',
    venuesSectionPrefix: 'Venues',

    // SearchResultsState venue sub-label
    upcomingShowSingular: 'upcoming show',
    upcomingShowPlural: 'upcoming shows',

    // The artist row's second line. The marker is kind 1 only (an act with
    // shows); the rest read from MusicBrainz when it has a line for the act.
    showsMarker: (count: number) =>
      `${count} ${count === 1 ? 'show' : 'shows'}`,
    nextShowLine: (date: string, venue: string) => `Next ${date} · ${venue}`,
    noUpcomingDates: 'No upcoming Denver dates',
    noDatesYet: 'No Denver dates yet',
    artistTypeLabel: { person: 'Solo artist', group: 'Band' },
    artistFallbackLine: 'Artist',

    // Search states
    keepTyping: 'Keep typing. Two letters start the search.',
  },

  // ── Filter bar ──────────────────────────────────────────────────
  // Shown in the browse page filter bar — date, venue, price, and genre filters
  filterBar: {
    // Heading
    locationLine: 'Denver',
    headingTitle: "What's on?",

    // List/Cal view toggle
    viewList: 'List',
    viewCal: 'Cal',

    // Clear controls
    clearAllFiltersAriaLabel: 'Clear all filters',
    clearSearchButton: 'Clear search',

    // Filter labels
    whenLabel: 'When',
    whereLabel: 'Where',
    priceLabel: 'How much',
    vibeLabel: 'Vibe',

    // Filter placeholders
    whenPlaceholder: 'Any date',
    wherePlaceholder: 'Any venue',
    pricePlaceholder: 'Any price',
    vibePlaceholder: 'Any vibe',

    // When options
    whenTonight: 'Tonight',
    whenThisWeekend: 'This weekend',
    whenThisWeek: 'This week',
    whenNextWeek: 'Next week',

    // Price options
    priceUnder25: 'Under $25',
    // "to", as the B+ boards draw it: a spaced hyphen is voiced as "dash" or
    // "minus" by screen readers.
    price25to50: '$25 to $50',
    price50Plus: '$50+',
    priceTbd: 'Price TBA',

    // FilterSheet
    filterSheet: {
      closeAriaLabel: 'Close filter sheet',
    },

    // Desktop segmented bar (B+ B6a). The eyebrows render uppercase in CSS.
    // When, Where and Vibe reuse the labels above; My artists reuses the
    // following chip's label, and Everyone the crew lens picker's.
    segment: {
      whoEyebrow: 'Who',
      priceEyebrow: 'Price',
      // The bar says "night" where the mobile sheet says "date".
      whenPlaceholder: 'Any night',
      followOff: 'Off',
      followOn: 'On',
      followedCount: (count: number) => `${count} followed`,
      clearAria: (label: string) => `Clear ${label}`,
      // Where and Vibe are multi-select (addendum 2, item 6): the segment
      // names the first pick and counts the rest, "Bluebird +1".
      moreCount: (label: string, more: number) => `${label} +${more}`,
      // The same "+1" as moreCount, drawn apart so the name can ellipsise.
      moreSuffix: (more: number) => `+${more}`,
    },

    // The phone chip once Where or Vibe holds more than one value.
    venueCount: (count: number) =>
      `${count} ${count === 1 ? 'venue' : 'venues'}`,
    vibeCount: (count: number) => `${count} ${count === 1 ? 'vibe' : 'vibes'}`,
    // Every one of the 16 Vibes picked (addendum 11): the chip and the desktop
    // segment say so, with no count and no "+N".
    vibeAll: 'All vibes',
    // The legend's tail once five to fifteen Vibes are on: the first three
    // names show, this counts the rest.
    vibeLegendMore: (more: number) => `+${more} more`,
    // Two Vibes read as their names (`bp-vibe-browse_vibe_m`), the pair the
    // chip's two-dot stack draws; more fall back to the count above.
    vibeNames: (names: readonly string[]) => names.join(', '),

    // The count line under the desktop bar
    showCount: (count: number) => `${count} ${count === 1 ? 'show' : 'shows'}`,
    showCountMatch: (count: number) =>
      `${count} ${count === 1 ? 'show matches' : 'shows match'}`,
    // The legend for an active Vibe filter (`04-genre-and-vibe`, COPY.md):
    // the visible form is each pick's dot and name in the count row, and this
    // sentence is what a screen reader hears beside them. DRAFT copy for
    // Hugh's call; two picks read "A and B", more read "A, B and C".
    vibeLegend: (genres: readonly string[]) => {
      const names = genres.map((genre) => genre.toLowerCase());
      const last = names[names.length - 1];
      const list =
        names.length > 1
          ? `${names.slice(0, -1).join(', ')} and ${last}`
          : (last ?? '');
      return `Only ${list} shows, each marked by its dot.`;
    },
    // The count line while Browse loads (`load_browse_d`).
    showCountPending: '… shows',
    clearAll: 'Clear all',

    // Desktop filter popovers
    popover: {
      clear: 'Clear',
      whoTitle: 'Crew lens',
      whereSub: 'Every venue we crawl, with its icon.',
      whereSearch: 'Find a venue',
      whereNoMatch: 'No venue by that name.',
      vibeSub:
        "Every genre has a color. It's the dot on each show, and the glow around its photo.",
      // The line under each Vibe option, keyed by genre bucket
      // (`bp-vibe-vibe_pop_d`).
      vibeKinds: {
        electronic: 'house, techno, bass, ambient',
        'hip-hop': 'rap, r&b, grime',
        pop: 'k-pop, pop rock',
        indie: 'indie, bedroom pop',
        rock: 'alternative, garage, psych',
        metal: 'metalcore, doom, darkwave',
        punk: 'post-punk, emo, ska',
        folk: 'americana, bluegrass',
        country: 'country, outlaw',
        jazz: 'blues, soul, funk',
        latin: 'reggaeton, cumbia',
        reggae: 'dub, dancehall',
        jam: 'jam, improv',
        world: 'afrobeat, global',
        classical: 'orchestral, choral',
        comedy: 'stand-up',
      } satisfies Record<string, string>,
      // The Vibe popover's footer button, with the events response's total.
      vibeShow: (count: number) =>
        `Show ${count} ${count === 1 ? 'show' : 'shows'}`,
    },

    // The phone Filters button and sheet (B+ B6b). Section eyebrows, Clear all,
    // Clear, "Find a venue", the Vibe line and "Show N shows" reuse the
    // strings above.
    phone: {
      filters: 'Filters',
      filtersAria: (count: number) =>
        count > 0 ? `Filters, ${count} on` : 'Filters',
      // The link from a section to its full list: "All 21", "All 16".
      allCount: (count: number) => `All ${count}`,
      backAria: 'Back to Filters',
      // The sheet's button when there is no count to show (Cal view).
      apply: 'Apply filters',
    },
  },

  // ── App header ──────────────────────────────────────────────────
  // Shown in the top navigation bar on all consumer pages
  appHeader: {
    brand: {
      name: 'concert',
      accent: 'crawl.',
    },
    nav: {
      tabs: [
        // An artist page is reached from Browse, and the boards light Browse
        // there; it has no tab of its own.
        { label: 'Browse', href: '/events', matchPrefixes: ['/artists'] },
        { label: 'Venues', href: '/venues' },
        // "My shows" is the container for Watching + History + Artists; the
        // href stays /watching because that is still the default landing
        // sub-tab.
        {
          label: 'My shows',
          href: '/watching',
          matchPrefixes: ['/history', '/following', '/passport'],
        },
        { label: 'Crews', href: '/crews' },
      ] as const,
    },
    search: {
      ariaLabel: 'Search',
      placeholder: 'Search artists or venues…',
      keyboardShortcut: '⌘K',
    },
    auth: {
      signIn: 'Sign in',
      signInHref: '/sign-in',
      signUp: 'Sign up',
      signUpHref: '/sign-up',
    },
    anonDisc: {
      testId: 'anon-disc',
    },
  },

  // ── Bottom nav ──────────────────────────────────────────────────
  // Shown in the mobile bottom navigation bar
  bottomNav: {
    nav: {
      ariaLabel: 'Main navigation',
      tabs: [
        {
          key: 'browse',
          label: 'browse',
          href: '/events',
          matchPrefixes: ['/artists'],
        },
        { key: 'venues', label: 'venues', href: '/venues' },
        {
          key: 'watching',
          label: 'my shows',
          href: '/watching',
          matchPrefixes: ['/history', '/following', '/passport'],
        },
        { key: 'crews', label: 'crews', href: '/crews' },
      ] as const,
      // Slot 5's accessible name comes from userMenu.ariaLabels — it opens the
      // same menu as every other account trigger, so it names the same thing.
    },
  },

  // ── Watching page ───────────────────────────────────────────────
  // Shown on the Watching page — the shows a user is watching
  watching: {
    watchingContent: {
      eyebrow: 'WATCHING',
      showsSingular: 'show',
      showsPlural: 'shows',
      priceSummaryHeld: 'prices held',
      priceSummaryDropped: 'dropped',
      priceSummaryUp: 'went up',
      priceSummarySoldOut: 'sold out',
      bucketTonight: 'Tonight',
      bucketThisWeek: 'This week',
      bucketNextWeek: 'Next week',
    },
    // Hiding a No longer listed show from your own list, with Undo.
    dismiss: {
      hidden: (artist: string) => `${artist} is hidden from Watching.`,
      undo: 'Undo',
      failed: "Couldn't hide that. Try again.",
      // A 409: the venue listed the show again, so the row comes back as live.
      stillListed: "It's back on the venue's calendar, so it stays.",
      undoFailed: "Undo didn't go through.",
      retry: 'Try again',
    },
    watchingItem: {
      removeAriaLabel: (artist: string) => `Remove ${artist} from watching`,
      // The × on a No longer listed row hides it for you; the watch stays.
      dismissAriaLabel: (artist: string) =>
        `Hide ${artist} from your Watching list`,
      soldOut: 'SOLD OUT',
      priceTba: 'tba',
      savedPrefix: 'saved',
      savedPricePrefix: 'at $',
    },
    // DeltaTag — the "no meaningful change since you saved" reading. The
    // drop/spike readings are formatted numbers, not copy.
    sourcePill: {
      boxofficeLabel: 'Box office',
      boxofficeTooltip: 'Box office price straight from the venue',
      standardLabel: 'Community',
      standardTooltip: 'Community price, submitted by a fan',
      resaleLabel: 'Resale',
      resaleTooltip: 'Resale price from the secondary market, not face value',
    },
    // The signed-out teaching state. Distinct from `watchingEmpty*` above,
    // which is the signed-in "no shows yet" state for a different person.
    signedOut: {
      eyebrow: 'WATCHING',
      title: 'Keep an eye on it.',
      lede:
        "Watching is your shortlist of shows you don't want to miss, and a " +
        'price tracker on each one. Nothing to set up. It just needs an ' +
        'account to save to.',
      exampleAlt:
        'Example: a Watching list showing three shows, one with a ' +
        'seven-dollar price drop.',
      exampleRows: [
        {
          artist: 'Geese',
          meta: 'Ogden · Tonight · 9:00 PM',
          price: '$25',
          delta: '−$7',
          tone: 'var(--success)',
        },
        {
          artist: 'Wednesday',
          meta: 'Mission · Tue · 8:00 PM',
          price: '$30',
          delta: 'flat',
          tone: 'var(--fg-subtle)',
        },
        {
          artist: 'Bright Eyes',
          meta: 'Red Rocks · May 6 · 7:00 PM',
          price: '—',
          delta: 'SOLD OUT',
          tone: 'var(--warning)',
        },
      ],
      facts: [
        {
          key: '01',
          title: 'The eye is the whole gesture.',
          body: 'Tap it on any show, from a card or the detail page, and it lands here.',
        },
        {
          key: '02',
          title: 'We watch the price, not you.',
          body:
            'Drops, spikes, and sell-outs show up against what it cost when ' +
            'you started watching.',
        },
        {
          key: '03',
          title: 'Free, and it stays free.',
          body: 'No card, ever.',
        },
      ],
      signUp: 'Sign up free',
      signUpHref: '/sign-up',
      alreadyHaveAccount: 'Already have an account?',
      signIn: 'Sign in',
      signInHref: '/sign-in',
      keepBrowsing: 'OR KEEP BROWSING →',
      keepBrowsingHref: '/events',
    },
  },

  // ── Venues index ────────────────────────────────────────────────
  // Shown on the /venues page — venue cards, filter bar, and empty states
  venuesIndex: {
    pageHeading: 'Venues',
    venueCountSuffix: 'in Denver',

    statLabels: {
      capacity: 'Capacity',
      upcoming: 'Upcoming',
      distance: 'Distance',
      shows: 'shows',
    },

    featureCard: {
      flagship: '★ Flagship',
      directions: 'Directions',
    },

    filterBar: {
      sortPrefix: 'Sort',
      clearMobile: '× Clear',
      clearDesktop: '× Clear filters',
    },

    emptyState: {
      heading: 'No venues match.',
      body: "Drop a filter or two and they'll come back.",
      clearButton: '× Clear filters',
    },
  },

  // ── Watch show button ───────────────────────────────────────────
  // Shown on event cards and the event detail page — the primary CTA to watch/unwatch a show
  watchShowButton: {
    button: {
      ariaWatch: 'Watch this show',
      ariaWatching: 'Watching, click to stop',
      // Signed out the eye opens the tier picker, so the name states that
      // outcome. No visible word is added — the pixels are identical to
      // signed-in-at-rest, and only the accessible name differs.
      ariaWatchSignedOut: (artist: string) =>
        `Watch ${artist}: sign up to start watching`,
      // Used when the calling surface has no artist name in scope (WatchZone).
      thisShowFallback: 'this show',
    },
    // Postponed: the Watch toggle takes the ticket CTA's slot, since there is
    // no date to buy for yet.
    newDate: {
      on: 'Watching for the new date',
      off: 'Watch for the new date',
    },
  },

  // ── Post-signup return seam ─────────────────────────────────────
  // The welcome-back strip: what replayed while the visitor was signing up
  // (logged-out UX deliverable 7; board `bp-s-extras_board`). The follow line
  // is its sibling.
  returnSeam: {
    watching: (show: string) => `Now watching ${show}.`,
    following: (artist: string) => `Now following ${artist}.`,
    kept: 'Kept while you signed up',
    view: 'View',
  },

  // ── Who else is watching ────────────────────────────────────────
  // The social-proof surface under the Watch button on event detail (#762).
  // "in the crawl" is the warm handle for "other Concert Crawl users" — never
  // "users", never "event".
  watchers: {
    loading: 'Counting the crawl…',
    // Sentence tails, joined after the rendered handles:
    one: 'is watching this one.',
    areWatching: 'are watching.',
    plusOthers: (count: number) => `+ ${count} more in the crawl, watching.`,
    countOnly: (count: number) =>
      `${count} in the crawl are watching this one.`,
    countOnlyHonest: "No handles to drop yet. Beta's early.",
    rosterToggle: (count: number) => `see all ${count}`,
    rosterHide: 'show fewer',
    rosterTitle: 'The crawl on this show',
    rosterOthers: (count: number) =>
      `${count} other ${count === 1 ? 'watcher' : 'watchers'}, no handle yet`,
    // The affordance the retired "N watching · alerts on price + sold out"
    // count tail used to carry now rides under the inactive Watch button. It
    // claims tracking and nothing else: fan-out fires only from the admin
    // price-review path, so a crawled drop notifies nobody (#1107).
    watchHint: 'Watch to track the price.',
    // The watching half of the same line. Both states carry copy so the strip
    // holds its height across a toggle.
    watchStatusOn: "You're watching this one.",
  },

  // ── Small event row ─────────────────────────────────────────────
  // Shown in venue pages and watching lists — compact event row
  smallEventRow: {
    priceNotAnnounced: 'tba',
  },

  // ── Event title ─────────────────────────────────────────────────
  // Shown on event cards and the event detail page — event title with supporting artists
  eventTitle: {
    lead: 'with',
    moreSuffix: 'more',
    // Co-billed heading chip label once expanded; collapsed it reads formatMoreCount.
    showFewer: 'Show fewer',
    tourAriaLabel: (tourName: string) => `Tour: ${tourName}`,
    // Screen-reader roster conjunction (e.g. "A, B, and C").
    rosterConjunction: 'and',
  },

  // ── Event detail ────────────────────────────────────────────────
  // Shown on the event detail page
  eventDetail: {
    // The back chip's accessible name now lives in BACK_CHIP_COPY.label
    // (components/consumer/back-chip/definitions/copy.ts) — one string shared
    // by every surface that renders the chip.

    // Info row labels
    venueLabel: 'Venue',
    dateLabel: 'Date',
    doorsShowLabel: 'Doors / Show',
    agesLabel: 'Ages',
    // Drawn only when the venue's own listing states a limit (`statedAges`).
    allAges: 'All Ages',
    minimumAge: (years: number) => `${years}+`,
    // Read-only price row on the public mirror (#72). The authed page renders
    // the full price block instead, so this label has exactly one caller.
    priceRowLabel: 'Tickets',

    // Primary CTA
    getTickets: 'Get Tickets',
    visitVenueWebsite: 'Visit Venue Website',
    noTicketsAvailable: 'No tickets available',
    noTicketsAriaLabel: 'No tickets available',
    soldOut: 'Sold out',
    soldOutAriaLabel: 'Sold out',
    // Cancelled: the ticket link stays, neutral. It opens the vendor's page;
    // it never promises that page holds a refund (admin addendum 9).
    visitTicketVendor: 'Visit Ticket Vendor',
    // No longer listed card (B+ A5). The chip is the shared
    // `noLongerListedLabel` and the headline the shared `noLongerListedLine`,
    // as drawn in addendum 2 item 12 (no separate heading).
    noLongerListedAriaLabel: 'Show status: no longer listed',

    // About section
    aboutLabel: 'About',

    // Related shows section — count appended at runtime
    moreAtVenuePrefix: 'More at',
    showSingular: 'show',
    showPlural: 'shows',
    // More nights of a recurring series. A name already ending in "nights"
    // ("Swing Nights") must not repeat it.
    moreNightsHeading: (series: string) =>
      /nights$/i.test(series.trim())
        ? `More ${series}`
        : `More ${series} nights`,
    nightSingular: 'night',
    nightPlural: 'nights',
    seriesExplainer: 'Watch the nights you want; there is no one to Follow.',
  },

  // ── Venues page ─────────────────────────────────────────────────
  // Shown on the venues listing page
  venuesPage: {
    pageTitle: 'Venues',
    zeroCountLabel: '0 in Denver',

    // Empty state
    emptyEyebrow: 'Denver',
    emptyTitle: 'No venues yet.',
    emptyBody: 'They land here as we add them.',
  },

  // ── Error page ──────────────────────────────────────────────────
  // Shown on error pages within the protected app shell
  error: {
    errorHeading: 'Something went wrong',
    errorBody:
      'An error occurred loading this page. Try again, or sign out and back in.',
    tryAgainButton: 'Try again',
    signOutButton: 'Sign out',
    // The standalone error page (12-error-page): the eyebrow, the signed-out
    // body and way out, and the copyable error-ID chip.
    eyebrow: 'Error',
    signedOutBody:
      'An error occurred loading this page. Try again in a moment.',
    goHomeButton: 'Go home',
    homeLinkLabel: 'Concert Crawl home',
    wordmarkLead: 'concert',
    wordmarkTail: 'crawl.',
    errorIdLabel: 'Error ID',
    copyErrorId: 'Copy error ID',
    copiedErrorId: 'Copied',
  },

  // ── Problem report (from an error page) ─────────────────────────
  // Asks what broke while it is fresh. Lands in admin feedback as a bug, with
  // the error's id so the team can find the matching report.
  errorReport: {
    // The Tell us card under the error (12-error-page): prompt, form, sending,
    // sent and failed.
    card: {
      eyebrow: 'Tell us · Beta',
      tagOptional: 'Optional',
      tagOpen: 'Open',
      tagSending: 'Sending',
      heading: 'What were you doing?',
      sub: 'One tap is enough. We’ll send the error ID with it.',
      chips: [
        'Browsing shows',
        'Searching',
        'Opening a show',
        'My shows',
        'Submitting a price',
        'Something else',
      ],
      chipsLabel: 'What you were doing',
      notePlaceholder: 'Anything else? (optional)',
      noteLabel: 'Anything else',
      attachHeading: 'We’ll attach these',
      errorId: 'Error ID',
      page: 'Page',
      device: 'Device',
      cancel: 'Cancel',
      send: 'Send',
      sending: 'Sending…',
      sentEyebrow: 'Got it · Beta channel',
      sentTag: 'Sent',
      sentHeading: 'Loud and clear.',
      sentBody: 'Thanks. We’ll reach out if we need more.',
      sentLabel: 'Sent',
      withErrorId: 'with error',
      failedEyebrow: 'Didn’t send · Beta channel',
      failedTag: 'Err',
      failedHeading: 'Signal lost.',
      failedBody:
        'We couldn’t send that just now. It’s saved on this device, and we’ll send it the next time Concert Crawl opens.',
      savedHeading: 'Saved on this device',
      edit: 'Edit',
      sendAgain: 'Send again',
      // Refused (addendum-2 18-error-page/error-report-refused-m): a rate
      // limit or a rejection. Not saved, not retried. The rail reuses
      // failedEyebrow with this code.
      // The rail is mono and uppercased in CSS, so this reads LIMIT, as drawn.
      refusedTag: 'Limit',
      refusedHeading: 'Not sent.',
      // No "below": on desktop the error ID chip sits beside the card.
      refusedBody:
        'We couldn’t take this report, so it isn’t saved. If it keeps happening, the error ID is all we need.',
      done: 'Done',
    },
  },

  // ── Route not-found ─────────────────────────────────────────────
  // Shown when a route calls notFound() — an artist, venue or event slug that
  // isn't in the database, and now also any route hidden behind an off feature
  // flag. Deliberately separate from `error`: nothing broke, so the page offers
  // a way onward rather than a retry. The body stays route-agnostic for that
  // reason: a flagged-off /crews is not a show that came off the calendar.
  notFound: {
    heading: 'Nothing here.',
    body: 'That page doesn’t exist. The link may be old, or we may have moved it.',
    browseButton: 'Browse shows',
    // The tile and eyebrow (bp-s-notfound_m / _d).
    code: '404',
    eyebrow: 'Not found',
  },

  // ── Public event mirror (/e/:id) ────────────────────────────────
  // The read-only page someone lands on from a shared poster link (#72). It
  // has no Watching pill, no price submission and no reports — those all need
  // an account — so the one thing it offers instead is a way in.
  publicEvent: {
    signUpPrompt: 'Watch this show, track prices, and get alerts.',
    signUpButton: 'Create an account',
    // Under the button, for the visitor who already has an account (B+ B8).
    alreadyIn: 'Already in?',
    signInLink: 'Sign in',
    // The mirror's own 404. A shared link outlives the show it points at, so
    // "old link" is the likeliest story, not "you typed it wrong".
    notFoundHeading: 'This show is gone.',
    notFoundBody:
      "We couldn't find that show. The link may be old, or the show may have come off the calendar.",
    notFoundHomeButton: 'Go to Concert Crawl',
    notFoundBrowseButton: 'Browse shows',
    // The gone page's tile and eyebrow (B+ B8, bp-s-public_gone_m).
    notFoundCode: '404',
    notFoundEyebrow: 'Shared link',
    // The price card's seller lines (B+ addendum 10). `{tier}` is the stored
    // tier (GA, Reserved, VIP, Pit, Lawn) and the card sets the qualifier in
    // mono capitals; `{seller}` is the vendor's display name, set in bold.
    priceQualifier: '{tier} · all-in',
    priceQualifierBoxOffice: '{tier} · no fees',
    soldBy: 'Sold by {seller}',
    // The card splits the line around `resaleWord` and sets it in the Resale
    // trust colour, as the Where it's sold line does.
    soldByResale: 'Sold by {seller} · resale',
    resaleWord: 'resale',
    soldByBoxOffice: 'Sold by {seller} · face value',
    // The box office as the subject of "Sold by". An Also row names it as
    // the vendor map does ("Venue box office").
    boxOfficeSeller: 'the venue box office',
    alsoLabel: 'Also',
    alsoMore: '+{count} more',
    // Case C: every listed price is resale.
    resaleOnlyNote: 'Only resale is listed so far, usually above face value.',
    // Case D: under "Sold out". `aboveFaceValue` is set in the Resale colour.
    soldOutResale: 'Resale from {price} on {seller} · above face value',
    aboveFaceValue: 'above face value',
  },

  // ── Confirm and Withdraw errors ─────────────────────────────────
  // The error toasts for a waiting price on the event detail page.
  priceActions: {
    confirmFailed: "Your confirm didn't go through. Try again.",
    confirmEdited: 'That price was just edited. Take another look.',
    confirmAlready: 'You already confirmed this price.',
    confirmRefused: "That price can't take your confirm anymore.",
    withdrawFailed: "Your price didn't come down. Try again.",
    withdrawRefused: "That price can't be withdrawn anymore.",
  },

  // Toasts for a one-tap control whose write failed: the control has already
  // gone back to how it was, so the line says so and what to do.
  toggleFailures: {
    watchFailed: "Your watch didn't save. Try again.",
    unwatchFailed: "Still on your list. That didn't go through. Try again.",
    followFailed: "Your follow didn't save. Try again.",
    unfollowFailed: "Still following. That didn't go through. Try again.",
    goingFailed: "Didn't save that you're going. Try again.",
    themeFailed: "Your theme didn't save. Try again.",
  },

  // ── PendingCardB ────────────────────────────────────────────────
  // Shown on the event detail page — pending price card for community and box-office tiers
  pendingCardB: {
    // Strip left group
    pending: 'Pending',
    of: 'of',
    confirmed: 'confirmed',
    // Joins the strip's "Pending · 1 of 2 confirmed" and the qualifier's
    // "GA · seen on AXS" (more-p-price_states).
    separator: ' · ',
    // Strip right side: "{N} to go"
    toGo: 'to go',
    // Imminent-show tag + tooltip. Shown when the show is within the imminent
    // window (SP_POLICY.imminentThresholdDays) and the confirm requirement is
    // therefore bumped, so the "3 of 3" strip doesn't read as a mistake (#895).
    imminentTag: 'Days away',
    // Parametrised from SP_POLICY so the stated window/thresholds can never
    // drift from what the server actually enforces (the drift this copy fixes).
    imminentTooltip: (thresholdDays: number, imminent: number, base: number) =>
      `Shows within ${thresholdDays} ${thresholdDays === 1 ? 'day' : 'days'} need ${imminent} ${imminent === 1 ? 'confirmation' : 'confirmations'} instead of ${base}, so prices stay accurate as the date gets close.`,
    // Eyebrow labels
    boxOfficeLabel: 'Box office',
    ticketsLabel: 'Tickets',
    // "Face value · no fees" line (box-office only)
    faceValueNoFees: 'face value · no fees',
    // Vendor line prefix
    seenOnPrefix: 'seen on',
    // Attribution line
    submittedByPrefix: 'Submitted by',
    you: 'you',
    anonymousFan: 'an anonymous fan',
    // Footer — other view
    confirmPrice: 'Confirm price',
    // Same announced-not-drawn gate as the submit card (#1247).
    ariaConfirmPriceSignedOut: 'Confirm price: sign up to confirm',
    sawDifferentNumber: 'Saw a different number?',
    ariaSawDifferentNumberSignedOut:
      'Saw a different number? Sign up to submit a price',
    // Footer — self-locked view
    yourSubmissionLabel: 'Your price',
    // Was a flat 'Waiting on one more fan', which contradicted the "N to go"
    // strip in this same card whenever the imminent policy bumped `needed`.
    // The card can still be rendering while `remaining` hits zero — an
    // optimistic confirm lands before the price is promoted out of pending —
    // so that case gets its own line rather than 'Waiting on 0 more fans'.
    waitingOnFans: (remaining: number) => {
      if (remaining <= 0) return 'Confirms are in';
      if (remaining === 1) return 'Waiting on one more fan';
      return `Waiting on ${remaining === 2 ? 'two' : String(remaining)} more fans`;
    },
    // Footer — submitter view
    editButton: 'Edit',
    withdrawButton: 'Withdraw',
  },

  // ── Settings ────────────────────────────────────────────────────
  settings: {
    submissionAge: (ago: string) => `${ago} ago`,
    anonymousLabel: 'anonymous fan',
    anonymousExplainer:
      "You're browsing as an anonymous fan. Pick a handle to get credit for the prices you submit (it applies retroactively).",
    heroCredNudge: 'Submit a price to start earning.',
    heroJoinedLabel: 'joined',
    heroEditButton: 'Edit',
    goingAnonymousWarning:
      'Clearing your handle makes you anonymous again. You may lose your handle and your past prices will no longer show your name.',
    handlePlaceholder: 'lowercase_handle',
    handleHint: 'Lowercase letters, numbers, underscores. 3–20 characters.',
    handleErrors: {
      tooShort: 'Handle must be at least 3 characters.',
      invalidChars: 'Only lowercase letters, numbers, and underscores.',
      reserved: 'That handle is reserved.',
      notAllowed: 'Pick a different handle.',
      taken: 'That handle is taken.',
    },
    cityPlaceholder: 'Denver',
    cityHint: 'Never shown publicly.',
    dangerZone: {
      signOut: 'Sign out',
      signOutSubtitle: "Burn your tokens. We'll remember you.",
      deleteAccount: 'Delete account',
      deleteAccountSubtitle:
        'Permanently remove your handle, profile, and Concerts.',
      deleteCardBody:
        "This is permanent. Your handle, email, and profile are gone. Submitted prices stay on the public record, but your name is removed from them. You can't undo deletion.",
      deleteAccountCta: 'Delete my account',
      deleteSheetTitle: 'Delete account permanently',
      deleteSheetBody:
        "Your handle and profile will be gone. Prices you submitted will stay (they're part of the public record), but your name will be removed from them. Other fans' confirmations belong to them and will persist.",
      deleteConfirmPlaceholder: 'Type DELETE to enable',
      deleteButtonArmed: 'Delete my account permanently',
      deleteButtonDisabled: 'Delete permanently',

      // ── DeleteAccountSheet — shared by the mobile sheet and the
      // desktop dialog, which render the same words in two branches.
      confirmHeading: 'Delete your account?',
      confirmCantUndo: "This can't be undone.",
      confirmBodyLead: 'Your handle',
      confirmBodyRest: (submissionCount: number) =>
        `email, and profile are deleted. ${submissionCount} submitted ${
          submissionCount === 1 ? 'price stays' : 'prices stay'
        } on the public record. Your name is removed from them.`,
      // "Type DELETE to confirm." — split because DELETE is bolded.
      confirmLabelLead: 'Type',
      confirmLabelToken: 'DELETE',
      confirmLabelTail: 'to confirm.',
      // The desktop dialog's input placeholder is just the token, where
      // the mobile sheet uses `deleteConfirmPlaceholder` above.
      confirmPlaceholderDesktop: 'DELETE',
      // Deliberately says nothing about what survived. Deletion can stop at
      // any point, and the sheet cannot tell how far it got.
      deleteFailed: "We didn't finish deleting. Try again.",
      keepAccountButton: 'Keep my account',
      deletingButton: 'Deleting…',
      // Desktop-only confirm label; mobile swaps between
      // `deleteButtonArmed` / `deleteButtonDisabled`.
      deleteForeverButton: 'Delete forever',
    },
    appearanceSection: 'Appearance',
    accountSection: 'Account',
    // COPY.md ruling 5: the boards title this "My submissions", but the locked
    // word is Submitted prices.
    submissionsSection: 'Submitted prices',
    listsSection: 'Lists',
    dangerSection: 'Danger zone',
    emailRow: 'Email',
    connectedAccountRow: 'Connected Account',
    passwordRow: 'Password',
    clerkLinkLabel: 'Manage via Clerk →',
    watchlistRow: 'Watching',

    // ── Settings shell chrome ─────────────────────────────────────
    // Shared by SettingsRoute (mobile) and SettingsRouteDesktop, except
    // where a key is suffixed `Desktop` — those are cases where the two
    // shells deliberately word the same section differently.
    mobileHeaderBack: '← Done',
    mobileHeaderTitle: 'Settings',
    // The desktop top bar's brand pill (more-s-d_profile): the pill names where
    // it goes, and the label on the right names where you are.
    desktopBarBrowse: 'Browse',
    desktopBackToBrowse: 'Back to browse',
    operationsSection: 'Operations',
    adminRow: 'Admin',
    profileSection: 'Profile',
    profileSectionSub: 'What other fans see when you submit a price.',
    appearanceSectionSub:
      'Nine themes. Pick the one that hurts your eyes least.',
    accountSectionSub:
      'Your account credentials are managed securely. Click any row to update.',
    dangerSectionSub: 'The exits.',
    desktopNavAriaLabel: 'Settings sections',
    editProfileDialogAriaLabel: 'Edit profile',
    // Shown when a profile has no city set.
    cityFallback: '—',
    submissionsTotal: (total: number) => `${total} total`,
    submissionsConfirmedSuffix: (confirmedCount: number) =>
      ` · ${confirmedCount} confirmed`,
    // Mobile summary card: the cred half of "41 total · 41 confirmed · +41 cred".
    submissionsCredSuffix: (cred: number) => ` · +${cred} cred`,
    submissionsLatestLabel: 'Latest',
    // The three stat tiles over the list (COPY.md: the stat labels).
    submissionStats: {
      submitted: 'Submitted',
      confirmed: 'Confirmed',
      cred: 'Cred earned',
    },
    submissionsBack: '← Settings',
    // Filter chips over the list, each with its count.
    submissionFilters: {
      all: 'All',
      live: 'Live',
      pending: 'Pending',
      priceChecks: 'Price checks',
    },
    submissionFilterLabel: (label: string, count: number) =>
      `${label} ${count}`,
    submissionsFilterAria: 'Filter submitted prices',
    // Month heading: "NOVEMBER · 6" (month name, then how many that month).
    submissionsMonthHeading: (month: string, count: number) =>
      `${month} · ${count}`,
    submissionsConfirmedSuffixDesktop: (confirmedCount: number) =>
      ` · ${confirmedCount} confirmed by other fans.`,

    // ── Desktop profile panel ─────────────────────────────────────
    // `handleExplainer*` wraps the highlighted @handle; the lead and tail
    // are one sentence split only because the middle is styled.
    handleExplainerLead: 'Other fans see',
    handleExplainerTail:
      "on every price you've submitted, and can tag you on confirmations. Drop the handle any time to go anonymous. The prices you've already submitted get reattributed.",
    // `anonymousCardLead` + `anonymousCardLabel` are also one sentence,
    // split because the label renders in italics.
    anonymousCardLead: 'Submitting as',
    anonymousCardLabel: 'anonymous fan.',
    anonymousCardBody:
      "That's fine. Most fans stay anonymous. If you want credit on your prices (and the option to be tagged when someone confirms one), pick a handle.",
    pickHandleCta: 'Pick a handle',

    // ── Download your data (#1573) ────────────────────────────────
    // The row is the last thing in Account. `limited` and `failed` render
    // beneath it rather than in its detail line, so the label never has to
    // double as an error message. `wait` is formatted client-side from the
    // 429's Retry-After header; the server sends seconds, not prose.
    dataExport: {
      label: 'Download your data',
      restDetail: 'Everything we store on you, as a file. Takes a second.',
      pendingDetail: 'Putting your file together…',
      chipRest: 'JSON',
      chipPending: 'Working',
      limitedRail: 'Hold on',
      limited: (wait: string) => `One export an hour. Try again in ${wait}.`,
      failedRail: "Didn't work",
      failed:
        "Signal lost. The export didn't come through. Give it another go.",
      waitMinutes: (minutes: number) =>
        `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`,
      waitSeconds: (seconds: number) =>
        `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`,
      // Matches the server's Content-Disposition. Deliberately not
      // date-stamped: the timestamp is inside the payload as `exportedAt`.
      fileName: 'concertcrawl-data-export.json',
    },

    // ── Our legal documents (AccountManagementRow + desktop Account panel) ──
    // When signed out these live in the user menu; when signed in that menu
    // drops them, so this is the only link outside the paid checkout panel.
    legalTerms: 'Terms',
    legalTermsHref: '/legal/terms',
    legalPrivacy: 'Privacy',
    legalPrivacyHref: '/legal/privacy',

    // ── Clerk attribution (AccountManagementRow + desktop Account panel) ──
    // Names Clerk because it renders directly above the LegalLinksCard's own
    // Privacy row and would otherwise read as a duplicate of it.
    clerkAttribution:
      'Sign-in credentials and connected accounts are managed by Clerk.',
    clerkPrivacyLink: "Clerk's Privacy Policy →",

    // ── ThemePickerInline ─────────────────────────────────────────
    themeTapHint: 'tap to switch',

    // ── CredChip ──────────────────────────────────────────────────
    credChipLabel: 'cred',
    // The chip's accessible name when it opens the cred tip (TIP_CONTENT.cred).
    credChipTipLabel: (cred: string) => `${cred} cred, what's this?`,

    // ── ProfileEntryAvatar ────────────────────────────────────────
    profileEntryAriaLabel: (handle: string) => `@${handle}, settings`,
    profileEntryAriaLabelAnon: 'Settings',

    // ── MySubmissionsList — empty state ───────────────────────────
    emptySubmissionsTitle: "You haven't submitted any prices yet.",
    emptySubmissionsBody:
      'The next show you go to, drop the price you saw. Two fans confirm and it goes live.',

    // ── SubmissionItem ────────────────────────────────────────────
    // The submitter never counts themself, so "other" is the accurate count
    // (addendum-9 item 4). Same line on the phone and the desktop row.
    // Other fans only: the submitter's own price is not a confirm.
    submissionConfirms: (confirms: number) =>
      `${confirms} other ${confirms === 1 ? 'fan' : 'fans'} confirmed.`,
    // The cred a confirmed row earned, drawn in caps by the row's style.
    submissionCredTag: (cred: number) => `+${cred} cred`,
    // Why a closed row closed, beside its CLOSED pill (addendum-4 §6).
    submissionClosedReason: {
      stale: 'No second fan in time',
      archived: 'A newer price replaced it',
      // An admin rejected it, or a Price check update that wasn't used (it
      // lost, or another update or the resolution settled the check).
      // Neutral on purpose: no reason, no note, no claim that anything
      // replaced it.
      not_used: "We didn't use this price",
    },
    // The sort note at the right end of the filter row (desktop only).
    submissionsNewestFirst: 'Newest first',
    // The next batch of the list; N is up to 20 (the last batch is smaller).
    submissionsLoadMore: (count: number) => `Load ${count} more`,
    // A filter with no rows: the shared state card (`bp-s-empty_search_m`).
    submissionsFilterEmpty: {
      // The same eyebrow Browse's filtered-empty state wears (`emptyFilteredEyebrow`).
      eyebrow: 'Filtered',
      // Echoes the old search empty title ("Nothing under that name."). The chip's
      // own label fills it, so it reads for Live, Pending and Price checks
      // alike; All is never empty when the page has rows.
      title: (label: string): string => `Nothing under ${label}.`,
      action: 'Show all',
    },
    submissionDisputed: 'Someone disputed this. Tap to see what they saw.',

    // ── EditProfileForm ───────────────────────────────────────────
    editCancelButton: '← Cancel',
    editProfileTitle: 'Edit profile',
    editSavingButton: 'Saving…',
    editCheckingButton: 'Checking…',
    editSaveButton: 'Save',
    editSaveErrorFallback:
      "That didn't save. Your changes are still here. Try again.",
    avatarColorLabel: 'Avatar color',
    avatarColorSwatchAriaLabel: (color: string) => `Avatar color: ${color}`,
    // The two picker eyebrows (B+ more-s-e_mix, COPY.md: kept as deliberate
    // voice). Drawn in capitals by the style, not the string.
    avatarMixTwoEyebrow: 'Mix two',
    avatarSolidEyebrow: 'Or keep it solid',
    avatarPairSwatchAriaLabel: (first: string, second: string) =>
      `Avatar colors: ${first} and ${second}`,
    // What each colour looks like, for the swatch labels: a screen reader has
    // no use for the token names.
    avatarColorNames: {
      signal: 'blue',
      accent: 'pink',
      success: 'green',
      warning: 'amber',
    },
    handleLabel: 'Handle',
    cityLabel: 'City',
  },

  // ── Multi-tier price display ────────────────────────────────────
  // Shared copy for TierAlternateRow, MultiTierLiveCard, MixedTierCard, PendingStack
  // ── Price staleness ─────────────────────────────────────────────
  // StaleStamp + relTimeAgo — shown wherever a price carries an observation
  // timestamp, so every surface words staleness identically.
  priceStaleness: {
    // Plain at every age: the "could be stale" wording went with the stale
    // chip (Hugh, 2026-11-10; addendum 4 item 5).
    asOf: (relTime: string) => `as of ${relTime}`,
    justNow: 'just now',
    daysSuffix: 'd ago',
    hoursSuffix: 'h ago',
    minutesSuffix: 'm ago',
    // Spelled out for the price card's own age line, which sets the age in mono
    // caps: "3D AGO" reads as three-dimensional, "3 DAYS AGO" does not
    // (copy-review, addendum 4 item 5).
    daysAgoLong: (count: number) =>
      `${count} ${count === 1 ? 'day' : 'days'} ago`,
    hoursAgoLong: (count: number) =>
      `${count} ${count === 1 ? 'hour' : 'hours'} ago`,
    minutesAgoLong: (count: number) =>
      `${count} ${count === 1 ? 'minute' : 'minutes'} ago`,
    unknown: 'unknown',
    // Deliberately not "Price check" (locked to the admin dispute review) and
    // deliberately not "confirm" (already the antonym of pending on the
    // corroboration flow). This reports a price still on sale, which makes it
    // fresh, not confirmed.
    stillAccurateAction: 'Still this price?',
    stillAccuratePending: 'Saving…',
  },

  multiTier: {
    // TierAlternateRow — pending middle column: "pending · {confirms}/{needed}"
    pendingTemplate: (confirms: number, needed: number) =>
      `pending · ${confirms}/${needed}`,
    // MultiTierLiveCard / MixedTierCard — price card top label
    fromLabel: 'from',
    // MultiTierLiveCard / MixedTierCard — alternate tiers section header
    otherTiersEyebrow: 'Other tiers',
    // MultiTierLiveCard: how the last price check ended (more-st-disputes_board,
    // "After review"). Shown for 14 days. "held" is always an admin decision;
    // an update can win by an admin's call or by fan confirms, so its line
    // names neither. {was} is the price it replaced, e.g. "$44" or "$44–$60".
    checkHeld: 'Checked by an admin. This number held.',
    checkUpdated: (was: string) => `Updated after a price check. Was ${was}.`,
  },

  // ── CorroborationSheet ──────────────────────────────────────────
  // Bottom sheet for confirming a pending price submission
  corroborationSheet: {
    ariaLabel: 'Corroborate price submission',
    eyebrow: 'Confirm price',
    heading: (floor: number, ceiling?: number) =>
      ceiling != null && ceiling > floor
        ? `Did you also see $${floor}–$${ceiling}?`
        : `Did you also see $${floor}?`,
    subtitle:
      "Confirms move a price from pending to live. Pick how you checked. We're trying to keep this honest, not fast.",

    // VerifyOption labels and descriptions
    options: {
      sameVendor: {
        label: (vendor: string) => `Same vendor (${vendor})`,
        description: (vendor: string) =>
          `I just checked ${vendor} and saw the same number.`,
        boxOfficeLabel: 'Venue box office',
        boxOfficeDescription:
          'I also checked the venue box office and saw the same price.',
      },
      otherVendor: {
        label: 'A different vendor / site',
        description: 'I checked another ticketing site and the number matches.',
      },
      sawListing: {
        label: 'Saw the price at the box office',
        description:
          'In person or by phone. Counts as a community confirm with box-office origin.',
      },
      boughtMyself: {
        label: 'Bought a ticket at the box office',
        description:
          'Confirms this price AND opens a separate gold-tier box-office price for your purchase.',
      },
    },

    // Confirm CTA
    confirmButton: 'Confirm: same number',

    // Escape line: the question is muted, the action is the link (B+ more-p-check_m)
    escapeLead: 'Saw a different tier or a different price?',
    escapeAction: 'Submit an update instead.',

    // The rail's status code, right of the hairline (B+ bp-s-confirm_price_m)
    status: (confirms: number, needed: number) =>
      `PENDING · ${confirms}/${needed}`,
    closeAriaLabel: 'Close',

    // Honesty disclaimer shown at bottom of verify options
    honestyDisclaimer:
      'Confirming is a community action. Only confirm if you actually checked the price.',

    // Self-locked state
    selfLocked: {
      // The rail tag and the title (B+ bp-s-confirm_self_m)
      railTag: 'YOURS',
      heading: (floor: number, ceiling?: number) =>
        ceiling != null && ceiling > floor
          ? `Your $${floor}–$${ceiling} is pending.`
          : `Your $${floor} is pending.`,
      // How many more fans it needs, from the data, not a fixed two.
      waitingNotice: (others: number) =>
        others <= 0
          ? "You can't confirm your own price, and the confirms it needs are in."
          : `You can't confirm your own price, but ${others} other ${others === 1 ? 'fan' : 'fans'} can.`,
      editButton: 'Edit your price',
      withdrawButton: 'Withdraw',
    },

    // Radiogroup wrapping the VerifyOption list
    verifyOptionsAriaLabel: 'Verification method',

    // Shown on a box-office submission inside SubmissionDetailCard
    boxOfficeFaceValueNote: 'face value · no fees',

    // SubmissionDetailCard labels
    vendorLabel: 'VENDOR',
    byLabel: 'BY',
    whenLabel: 'WHEN',
    viaAnonymous: 'anonymous',
    viaHandlePrefix: '@',
  },

  // ── DisputedPriceCard ───────────────────────────────────────────
  // Card showing a live price with a pending counter-submission against it
  disputedPriceCard: {
    strip: {
      badgeLabel: 'update pending',
      sawVerb: 'saw',
      anonymousLabel: 'anonymous',
    },
    body: {
      ticketsLabel: 'Tickets',
      seenOnPrefix: 'seen on',
      submittedByPrefix: 'Submitted by',
      fansConfirmed: (count: number) => `${count} fans confirmed`,
    },
    footer: {
      preButtonCopy: 'Got a different number?',
      buttonLabel: 'Submit an update',
      // Same announced-not-drawn gate as the submit card (#1247).
      ariaButtonLabelSignedOut: 'Submit an update: sign up to submit a price',
      // The two submitters' views (more-st-disputes_board, "The two
      // submitters"): the original submitter has nothing to do, the fan with
      // an update pending can take it back.
      yourPriceLabel: 'Your price',
      submitterNote: 'Someone saw a different number. An admin will pick one.',
      yourUpdateLabel: 'Your update',
      waitingNote: 'Waiting on review.',
      withdrawButton: 'Withdraw',
    },
  },

  // ── CounterSubmitSheet ──────────────────────────────────────────
  // Bottom sheet for submitting a counter/update to an existing price submission
  counterSubmitSheet: {
    // The rail (more-st-counter_m, more-st-counter_done_m): a status word, then
    // the state's code on the right.
    railOpen: 'Price update',
    railOpenCode: 'Open',
    railSent: 'Got it · Submitted',
    railSentCode: 'Sent',
    railError: 'Price update',
    railErrorCode: 'Not sent',
    closeAria: 'Close',
    heading: 'Update the price.',
    // "Currently listed: **$44** on Ticketmaster. …" — the price is bold, so the
    // line comes in three parts.
    subtitleLead: 'Currently listed: ',
    subtitleTail: (vendor: string) =>
      ` on ${vendor}. Your update goes pending until another fan confirms.`,
    // The tier and vendor are the checked price's own, shown locked.
    tierLabel: 'Tier',
    vendorLabel: "Where it's listed",
    lockedNote:
      'Same tier and vendor as the listed price, so the two numbers compare.',
    floorLabel: 'Floor',
    floorPlaceholder: '',
    ceilingLabel: 'Ceiling',
    ceilingPlaceholder: 'optional',
    howFoundLabel: 'How you found out *',
    howFoundBoughtMyself: 'Bought it myself',
    howFoundSawListing: 'Saw the listing',
    howFoundAtVenue: 'At the venue',
    // Fine print centred under the submit button.
    honestyFootnote:
      'By submitting you confirm this is accurate to the best of your knowledge. Intentionally false reports may result in account suspension.',
    submitButton: 'Submit update',
    submittingButton: 'Submitting…',
    cancelButton: 'Cancel',
    successHeading: 'Update submitted.',
    successBody: 'Your update is pending. Confirms move it forward.',
    successBackButton: 'Back to show',
    withdrawFailed: "Couldn't withdraw it. Try again.",
    errorHeading: "Didn't go through.",
    errorBody:
      "Couldn't reach the server. Your inputs are still here. Try again or come back later.",
    errorTryAgainButton: 'Try again',
    errorCloseButton: 'Close',
  },

  // ── Price region ────────────────────────────────────────────────
  // Shown on the event detail page — face-value framing, provenance CTAs,
  // multi-source tier display, alt-source rows, and add-tier success states.
  priceRegion: {
    faceValue: {
      eyebrow: 'Face value ≠ resale',
      headlineDefault: "That's resale, not face value.",
      headlineNoPrice: 'All we can see is resale.',
      // Single subline — property table state #12 (no-price) only overrides the
      // headline; subline copy is shared between the sold-out-with-resale (#10)
      // and no-price-with-resale (#12) variants.
      subline: 'Only resale tickets left. Know the box-office price? Add it.',
      ladderResaleLabel: 'Resale',
      ladderResaleSub: (vendor: string) => `${vendor} · marked up over face`,
      ladderResaleRightFallback: 'available, above face value',
      ladderBoxofficeLabel: 'Box office',
      ladderBoxofficeSub: 'the printed price · no fees',
      ladderBoxofficeRight: 'not reported',
      ctaLabelDefault: 'Add the box-office price',
      ctaLabelNoPrice: "Add a price you've seen",
      caption: 'Goes live once fans confirm',
    },
    // LOCKED §9 Q1 — ContributeFaceValueCard copy (Appendix A.1).
    // Differs from faceValue.* — eyebrow drops the "≠ resale" framing, body
    // pitches contribution directly. New component, new copy block.
    contributeFaceValue: {
      eyebrow: 'Face value',
      headline: 'No price to show. Yet.',
      subline: 'Sold out, nothing listed. Know the box-office number? Add it.',
      ladderBoxofficeLabel: 'Box office',
      ladderBoxofficeSub: 'the printed price · no fees',
      ladderBoxofficeRight: 'not reported',
      ctaLabel: 'Add the box-office price',
      caption: 'Goes live once fans confirm',
    },
    // SoldOutPriceCard status badge — one constant for the mobile and desktop
    // call sites so the two layouts stay in parity.
    soldOutBadge: 'Sold out',
    // LOCKED §9 Q1 — SoldOutPriceCard variant='no-listing' caption (Appendix A.2).
    soldOutNoListingCaption:
      'No tickets listed anywhere we can see. Not even resale.',
    provenance: {
      getTickets: 'Get Tickets',
      seeResale: 'See resale tickets',
      captionBoxoffice: (vendor: string) => `${vendor} · face value, no fees`,
      captionPrimary: (vendor: string) =>
        `Official vendor · ${vendor} · face + fees`,
      captionResale: (vendor: string) =>
        `${vendor} resale · usually above face value`,
      ariaLabelBoxoffice: (vendor: string) =>
        `Get tickets at the box office via ${vendor}: face value, no fees`,
      ariaLabelPrimary: (vendor: string) =>
        `Get tickets via ${vendor}: official vendor, face value plus fees`,
      ariaLabelResale: (vendor: string) =>
        `Buy resale on ${vendor}: usually above face value`,
    },
    mtListChip: {
      fromPrefix: 'from',
      // LOCKED §9 Q2 — MT_ListChip kind='resale' trailing tag (Appendix A.3).
      // NON-NEGOTIABLE that this always renders on the resale variant.
      resaleTag: 'resale',
    },
    // LOCKED §9 Q3 — DisputedPriceCard / PendingCardB footer pointer (Appendix A.4).
    dispute: {
      counterPointerLabel: 'Someone posted a different price. See it',
    },
    multiSource: {
      eyebrow: 'Tickets',
      fromLabel: 'from',
      metaTemplate: (vendor: string) =>
        `seen on ${vendor} · face value · no fees`,
      orPayConvenience: 'Or pay for convenience',
      otherTiers: 'Other tiers',
    },
    altSourceRow: {
      pricePrefix: '$',
      kindLabels: {
        boxoffice: 'box office',
        resale: 'resale',
        community: 'community',
      },
    },
    addTierSuccess: {
      headline: (tier: string) => `${tier} price is in. Thanks.`,
      bodyTemplate: (price: string, source: string) => `$${price} ${source} · `,
      // The submitter counts as observation #1, so the numerator is always 1
      // and the denominator is the event's corroboration policy — 2 normally,
      // SP_POLICY.confirmsRequiredImminent for a show inside the imminent
      // window. Hardcoding "1/2 ... one more fan" made this surface contradict
      // the pending rail's "1 of 3 confirmed" on every imminent show.
      pendingFragment: (confirmsNeeded: number) => {
        const remaining = Math.max(confirmsNeeded - 1, 0);
        const tail =
          remaining === 1
            ? 'one more fan confirms'
            : `${remaining === 2 ? 'two' : String(remaining)} more fans confirm`;
        return `sits pending · 1/${confirmsNeeded} until ${tail}.`;
      },
      addAnotherEyebrow: 'This show has more than one tier?',
      addPillTemplate: (tier: string) => `+ Add ${tier.toLowerCase()}`,
      helperLine:
        'Each tier is its own price. Only add the ones you actually saw.',
      doneButton: 'Done',
      // Shown instead of the add-tier pills when the caller has used all
      // contribution acts for this event today (#876). Deliberately vague —
      // must NOT claim "you've submitted all tiers/sources."
      limitReachedLine:
        "That's your three for this show today. If prices change, come back tomorrow.",
      // Per copy-rule — SourceCategory enum → label string used inside bodyTemplate.
      sourceLabels: {
        boxoffice: 'box office',
        standard: 'standard',
        resale: 'resale',
      },
    },
    disputeRace409Toast:
      'Another update was just submitted. Refresh to see it.',
    adminDeferPillLabel: 'Admin requested more info',
  },

  // ── Submit price v2 ─────────────────────────────────────────────
  // Shown in the redesigned price submission form. Replaces the howFound-bearing
  // form. Field order: source → number → tier → vendor.
  // NOTE: required markers are NOT embedded in label strings. The shipped
  // `FormLabel` primitive accepts a `req` boolean prop and renders a
  // `var(--accent)`-colored asterisk separately. Required fields: source +
  // vendor — pass `req` to FormLabel at the call site.
  submitPriceV2: {
    // Rendered as one sentence with `$2,000` bolded and `pending` italicised,
    // so it has to be stored as the individual text nodes around that markup.
    capNote: {
      beforeCap: 'Prices are capped at ',
      cap: '$2,000',
      betweenCapAndPending: ' and stay ',
      pending: 'pending',
      afterPending: ' until fans confirm.',
    },
    sourceLabel: "Where's this price from?",
    sourceHelper:
      'Box office is face value, the most useful number for other fans.',
    sourceOptionBoxoffice: 'Box office',
    sourceOptionStandard: 'Standard ticket',
    sourceOptionResale: 'Resale',
    floorLabelBoxoffice: 'Face value',
    floorLabelStandard: 'Floor',
    floorLabelResale: 'Resale price',
    floorHintBoxoffice: 'the printed price',
    floorPlaceholder: '32',
    ceilingLabel: 'Ceiling',
    ceilingPlaceholder: 'optional',
    tierLabel: 'Tier',
    vendorLabel: 'Vendor',
    vendorOptionVenue: 'Venue',
    vendorOptionAXS: 'AXS',
    vendorOptionTicketmaster: 'Ticketmaster',
    vendorOptionSeatGeek: 'SeatGeek',
    vendorOptionDICE: 'DICE',
    vendorOptionEventbrite: 'Eventbrite',
    vendorAutoFilledNote: 'Auto-filled because source is box office',
    // Multi-tier bundle form (#832). {tier} and {count} are replaced at the
    // call site with .replace() — no i18n framework in play.
    multiTier: {
      addTierButton: '+ Add another tier',
      panelFallbackHeading: 'Another tier',
      // {tier} = the panel's tier name, or panelFallbackHeading when unset.
      removeTierAriaLabel: 'Remove {tier}',
      submitButtonMulti: 'Submit {count} tiers',
      submitButtonEdit: 'Save changes',
      errorAlreadySubmitted:
        'You already submitted a {tier} price. Edit it from the event page.',
    },
  },

  // ── Vendor labels ───────────────────────────────────────────────
  // Display labels for stored vendor enum values. Round-3 locked decision #2:
  // the box-office vendor never renders as the venue's own name, so this label
  // stays generic. Read it through vendor-display.ts, not directly.
  vendors: {
    venueBoxOffice: 'Venue box office',
    // The picker's catch-all reads "Somewhere else", which only works as a
    // choice. Rendering a stored value needs a noun: "seen on another seller".
    otherVendor: 'another seller',
  },

  // ── Where it's sold (B+ TS3, bp-s-tiers_board VENDORS) ──────────
  // Verbatim from the board. The row's seller name comes from vendor-display
  // ("Somewhere else" for `Other`, the picker's own label, since a row title
  // needs the choice form rather than the "another seller" noun).
  whereItsSold: {
    eyebrow: "Where it's sold",
    // `{tier}` is the stored tier: GA, Reserved, VIP, Pit, Lawn.
    allIn: '{tier} · all-in',
    // Box office carries its tier too, so two box office tiers never read alike
    // (`40/where-its-sold` a).
    faceValue: '{tier} · face value · no fees',
    // The resale line (`40/where-its-sold` b), with `resaleWord` set in the
    // Resale trust colour: the card splits the line around that word.
    resaleLine: '{tier} · resale · all-in',
    resaleWord: 'resale',
    // The letter tile for `Other` (plan default): no seller, no initial.
    otherTile: '?',
  },

  // ── Shareable cards (#72) ───────────────────────────────────────
  share: {
    // Poster taglines. ⚠️ VERBATIM — these are the signed-off output of the
    // voice pass (#782) recorded in the handoff README's voice table. Do not
    // rewrite, re-punctuate, or sentence-case them. Read them through
    // `lib/share/taglines.ts`, never by indexing this object directly.
    taglines: {
      going: 'found this one on Concert Crawl. see you in the pit.',
      soldout: "sold out. now we're all refreshing stubhub at 2am together.",
    },
    // The badge drawn on the poster for each state. `going` is third-person
    // on purpose: it is the fallback for every event that is not sold out, and
    // the route renders it with no session at all for OG
    // crawlers — so a first-person "I'm going" asserts an attendance the card
    // never checked. Handoff §1 locks this pill as `GOING`.
    stateLabels: {
      going: 'Going',
      soldout: 'Sold out',
    },
    // The signature set into the foot of every poster. Not a logo glyph —
    // the handoff's §1 is explicit that the poster carries no mark.
    wordmark: 'ConcertCrawl',
    // The B+ card's footer countdown (more-r3-share_shapes: "4 DAYS AWAY").
    // Set in mono caps, so these are sentence case and the card uppercases
    // them. A past show draws no countdown at all.
    countdown: {
      today: 'Today',
      tomorrow: 'Tomorrow',
      daysAway: (days: number): string => `${days} days away`,
    },
    // Trigger + sheet chrome.
    triggerLabel: 'Share this show',
    sheetTitle: 'Share this show',
    // Poster shape. Only the Poster direction ships, so there is no direction
    // switcher — the shape picker is the whole of the sheet's configuration.
    ratioLabel: 'Shape',
    // Labels, not keys — the handoff locks the `story`/`square`/`link` keys and
    // their pixel dimensions, not what the buttons say. `link` reads as a
    // destination under a "Shape" legend, so it is labelled by its shape.
    ratios: {
      story: 'Story',
      square: 'Square',
      link: 'Wide',
    },
    // Share sheet destinations.
    //
    // ⚠️ The handoff prototype mocked six tiles — Instagram Story, Instagram
    // Feed, X, Messages, Save, Copy. The first four have no honest web
    // implementation: no URL scheme hands a PNG to Instagram or Messages from
    // a browser, and a tile that opens a compose window with the image missing
    // is worse than no tile at all. The OS share sheet does all four properly
    // wherever the platform supports it, so that is the one tile.
    destinations: {
      systemShare: 'Share…',
      saveImage: 'Save image',
      copyLink: 'Copy link',
    },
    // Transient states on the destination buttons.
    copyLinkDone: 'Link copied',
    shareFailed: "Couldn't share. Try saving the image instead.",
    // Preview states. The poster is rendered on demand and measured at
    // 2.7–6.8s on staging, so the preview is a blank box for long enough that
    // it has to say what it is doing.
    previewLoading: 'Drawing your poster…',
    previewFailed: "Couldn't draw the poster. The link below still works.",
    // Alt text for the rendered poster. {artist}, {venue}, {date} and {state}
    // are substituted at render time.
    altTemplate:
      'Concert Crawl poster for {artist} at {venue}, {date}. {state}.',
    // What a link to the public mirror unfurls as in iMessage, Slack and on
    // Twitter/X. {artist}, {venue}, {date} and {city} are substituted at
    // request time. The image alt is deliberately terser than `altTemplate`:
    // the unfurl already shows the title beside it, so repeating "Concert
    // Crawl poster for" there says the same thing twice.
    og: {
      titleTemplate: '{artist} at {venue}',
      descriptionTemplate:
        '{date} in {city}. Details and prices on Concert Crawl.',
      imageAltTemplate: '{artist} at {venue}, {date}',
    },
  },

  // ── Concert Passport (#85) ──────────────────────────────────────
  // The keepsake card built from Concert History. Unlike the poster this is
  // about the person, not a show, so nothing here names an artist or a venue.
  passport: {
    pageTitle: 'Your Passport',
    // The card is the page. This line only says what it is made of, because a
    // subtitle that re-describes the card the reader is looking at is noise.
    pageSubtitle: 'Every night you marked yourself going to, stamped.',
    // With stamps, the subtitle counts them (`passport_book`, `passport_book_m`):
    // "11 nights, 8 venues, three pages so far." Pages read as words to ten.
    statsSubtitle: (nights: number, venues: number, pages: number): string => {
      const words = [
        'zero',
        'one',
        'two',
        'three',
        'four',
        'five',
        'six',
        'seven',
        'eight',
        'nine',
        'ten',
      ];
      const pageCount = words[pages] ?? String(pages);
      return `${nights} ${nights === 1 ? 'night' : 'nights'}, ${venues} ${venues === 1 ? 'venue' : 'venues'}, ${pageCount} ${pages === 1 ? 'page' : 'pages'} so far.`;
    },
    // Upcoming shows and no stamps yet (addendum 4 item 8, `passport-next-d`
    // and `passport-next-m`). The board's draft wording; `date` is "Feb 22".
    firstStampSubtitle: (date: string) =>
      `Your first stamp lands after ${date}.`,
    // No "Copy link" — a passport has no public page to link to, and offering
    // one would imply the card is shareable by URL when it is deliberately not.
    shareLabel: 'Share…',
    // The phone top bar's two icon buttons (`more-r3-passport_m`): screen-reader
    // names only, the bar draws a chevron and the share glyph.
    topBarBack: 'Back to Concerts',
    topBarShare: 'Share your Passport',
    // The card is drawn on demand and takes a moment. Held on the share button
    // until the image is in hand, because a button that looks ready and then
    // does nothing for several seconds reads as broken.
    preparingLabel: 'Preparing…',
    saveLabel: 'Save image',
    shareFailed: "Couldn't share. Try saving the image instead.",
    downloadName: 'concert-passport.png',
    // The state before a single show has been marked attended. Not a locked
    // state: the plan is fine, the stamp book is simply empty.
    emptyEyebrow: 'Passport',
    emptyTitle: 'No stamps yet',
    emptyBody:
      'Mark yourself going to a show and it lands here once the night has passed.',
    emptyCta: 'Find a show',
    // ── B+ booklet (B13). Rendered uppercase by CSS where the board is.
    breadcrumb: 'My shows · Concerts',
    bookletLabel: 'Passport pages',
    /** The identity page's short name on a Jump to button: `ID · 1`. */
    idPageShort: 'ID',
    /** The start of the code line, `P<CCRAWL<<HUGH<<<<DENVER<<2026<<<4N4V`. */
    codePrefix: 'P<CCRAWL',
    pageLabel: (page: number): string => `Page ${page}`,
    spreadOf: (spread: number, total: number): string =>
      `Spread ${spread} of ${total}`,
    nextPageWaiting: 'Next page is waiting',
    swipeForPages: (left: number, right: number): string =>
      `Swipe for pages ${left} · ${right}`,
    /** The only spread, ID and page 1. The nights are the whole booklet's. */
    pageNights: (page: number, nights: number): string =>
      `Page ${page} · ${nights} ${nights === 1 ? 'night' : 'nights'}`,
    /** The last spread on a phone. The nights are the whole booklet's. */
    pagesNights: (left: number, right: number, nights: number): string =>
      `Pages ${left} · ${right} · ${nights} ${nights === 1 ? 'night' : 'nights'}`,
    jumpTo: 'Jump to',
    // Jump to buttons read `ID · 1` and `2 · 3`; these are what they announce.
    jumpIdentity: 'Identity page',
    jumpIdentityAndPage: (page: number): string => `Identity and page ${page}`,
    jumpPages: (left: number, right: number): string =>
      `Pages ${left} and ${right}`,
    previousPage: 'Previous page',
    nextPage: 'Next page',
    /** The slot the next stamp lands in. */
    nextSlot: 'Next',
    upNext: 'Up next',
    nextStamp: 'Next stamp',
    inDays: (days: number): string =>
      days <= 0 ? 'Tonight' : days === 1 ? 'In 1 day' : `In ${days} days`,
    moreGoing: (count: number): string => `+ ${count} more you're going to`,
    venuesCollected: 'Venues collected',
    collectedCount: (collected: number, total: number): string =>
      `${collected} of ${total}`,
    /** Read after a venue's name when it has a stamp. */
    collectedSuffix: 'collected',
  },

  // ── ThemeToggle ─────────────────────────────────────────────────
  // The per-theme button labels come from THEME_META in @/theme/themes;
  // only the radiogroup's own accessible name lives here.
  themeToggle: {
    groupAriaLabel: 'Theme',
  },

  // ── Dispute price page ──────────────────────────────────────────
  disputePage: {
    cancelLink: '← Cancel',
    // "Price check" is the locked term; this page used to say "dispute".
    heading: 'Price check',
    disputingLabel: "You're checking",
    requirement:
      "A price check needs the price you saw. Seller and ticket type stay the same. If you saw something different, log it. That's how we find the truth.",
  },
} as const;

// ── Vendor picker (#1193) ─────────────────────────────────────────
// Display strings for the "Where it's listed" field. Keyed by the stored enum
// value so the display string can be re-worded without touching the contract —
// `viagogo` really is lowercase, and the catch-all reads "Somewhere else" while
// persisting as `Other`.
export const VENDOR_PICKER_COPY = {
  label: "Where it's listed",
  // The chip reads "More…" so it fits the row; the accessible name spells it
  // out, since an ellipsis says nothing to a screen reader.
  moreTrigger: 'More…',
  // Names the question too: the trigger sits outside the radiogroup, so it
  // inherits no label from it.
  moreTriggerLabel: "Where it's listed: more vendors",
  sheetTitle: "Where it's listed",
  popoverTitle: 'More vendors',
  // Accessible name for the fourth chip once it holds a value — the state has
  // to be in the name, since a disclosure button can't be a radio.
  selectedTriggerLabel: "Where it's listed: {vendor}. Change vendor",
  clearLabel: 'Clear {vendor}',
  groups: {
    primary: { label: 'Primary', caption: 'sold at face value' },
    resale: { label: 'Resale', caption: 'priced above face value' },
  },
  vendors: {
    VenueBoxOffice: 'Venue box office',
    AXS: 'AXS',
    Ticketmaster: 'Ticketmaster',
    Etix: 'Etix',
    Eventbrite: 'Eventbrite',
    DICE: 'DICE',
    StubHub: 'StubHub',
    SeatGeek: 'SeatGeek',
    VividSeats: 'Vivid Seats',
    Viagogo: 'viagogo',
    TicketNetwork: 'TicketNetwork',
    Other: 'Somewhere else',
  },
} as const;
