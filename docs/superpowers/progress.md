# Concert Crawl — Progress

The full phase log up to 2026-10-31 is kept in the private archive. New rows go in the table below.

| Phase | Name                                                                                                                                                  | Status |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Ops   | Daily crawl started by a Vercel Cron Job, GitHub schedule as backup                                                                                   | ✅     |
| Ops   | Crawl alert when a venue's robots.txt can't be read three crawls running, then weekly: inbox, email and Sentry (was a silent skip)                    | ✅     |
| Ramp  | Invite-code posters: multi-use codes (#76), poster page and pre-filled invite link (#79)                                                              | ✅     |
| Ramp  | Posters for open sign-up: no code or seats on the sheet, a scan opens the shows, and the admin counts scans (migration 0142)                          | ✅     |
| Ramp  | Approve every show report myself: a confirmed fan report waits in Needs you (migration 0143)                                                          | ✅     |
| Fix   | Full test pass: ages only when a listing states them, Watch sets a state, billed spelling for support acts, failed taps say so                        | ✅     |
| Edit  | Edit your Concerts: add a show you went to, from the Concerts rail (#127, PR4)                                                                        | ✅     |
| Admin | Reply to feedback, part 1: one stored reply per item, sent as a What you missed notice and one email, audited                                         | ✅     |
| Admin | Reply to feedback, part 2: the reply form in Operations (panel, phone sheet), and the reply sheet a fan opens from What you missed                    | ✅     |
| Admin | Feedback replies are in the app only: the email is off behind one constant, and the admin wording follows it                                          | ✅     |
| Price | Several fans can each file an update on the same price (migration 0139 drops the one-per-price index)                                                 | ✅     |
| Ramp  | Open sign-up: sign-in and /bot wording follow the public switch; handles and crew names with slurs or hard swearing are refused                       | ✅     |
| Notif | Weekly digest is opt-in: every follower eligible, nobody mailed until they turn it on (migration 0124)                                                | ✅     |
| Notif | Weekly digest held behind the `weekly-digest` flag (off by default): no send and no Settings switch; never sends without MAILING_ADDRESS              | ✅     |
| Admin | Add a venue lists the venues people asked for: robots.txt line, Set it up, Ask the venue, Not for us with Undo on the phone                           | ✅     |
| Photo | Spotify photos re-fetched by stored id, dropped when Spotify no longer has them, never served past 30 days (artist-search PR 7)                       | ✅     |
| Admin | A saved Spotify search is never served past 30 days: the picker searches again and genres read as unknown                                             | ✅     |
| Data  | Saved Spotify searches past 30 days are cleared at the start of each daily match run; the match, photo and verdict stay                               | ✅     |
| Photo | Spotify photo refresh keeps up: own daily budget sized from the catalogue, oldest photo first, refetch at day 20 so none reaches the 30-day ceiling   | ✅     |
| Find  | Artist search API-A: MusicBrainz rows carry a type, follow-by-MBID returns the slug, list cap 8 (dark)                                                | ✅     |
| Find  | Artist search U3: tap an act with no page for a preview, Follow in it, sheet, card and palette drill-in                                               | ✅     |
| Find  | Artist preview follow-up: a visible Close, 84 and 96 plates, back row and palette footer hints, Open their page chevron                               | ✅     |
| Admin | Add a venue 3c-2: test crawl of a draft venue keeps nothing and moves no streak, pause or block (migration 0129)                                      | ✅     |
| Admin | Add a venue 3c-3a: Ask the venue, Go live and the suggested-venues list, with Not for us and Undo (migration 0132)                                    | ✅     |
| Admin | Add a venue 3c-3b: a draft with no answer in 14 days reaches Needs you, and Ask the venue works on a blocked venue                                    | ✅     |
| Admin | Add a venue 3e-2a: Source step with the live test crawl, and the draft resumes on it                                                                  | ✅     |
| Admin | Add a venue 3e-2a: Ask the venue sheet and dialog, recording the ask on Open in email or Copy                                                         | ✅     |
| Admin | Venue Source: the ticketing feed's seller and venue ID are editable on desktop too, with the platform probe (was phone only)                          | ✅     |
| Admin | Change and lock an artist's name from the Matched list (addendum 12)                                                                                  | ✅     |
| Admin | Add a venue 3e-2b: Review and Go live, Gone live, and the Venues + link replaces the old modal                                                        | ✅     |
| Admin | Add a venue 3e-5: Go live also publishes the guide when its gate passes, and says so when it stays a draft                                            | ✅     |
| Admin | Add a venue 3e-4: First-timer guide step drafted from the venue pages, editable sections, Skip for now                                                | ✅     |
| Admin | Add a venue 3e-3b: Icon step with reference images, drafts, upload, the neon hero preview and the hero setting, Skip for now                          | ✅     |
| Admin | A venue's own icon and backdrop reach fans: venue page, Venues index, venue filter, search, artist pages, Passport (were saved and never sent)        | ✅     |
| B+    | About in the account menu: About Concert Crawl row with a New pill until /about is seen, static version footer                                        | ✅     |
| Auth  | Clerk Frontend API proxy at /__clerk behind NEXT_PUBLIC_CLERK_PROXY_URL, so Brave Shields can't block sign-in; off until set per environment          | ✅     |
| Data  | Recurring series verdict: series match status hides the row like Not an artist, old artist URL redirects to the next night (migration 0136)           | ✅     |
| Data  | Missing a show? API: fan reports a show we lack, with a duplicate check against listed shows; stored for admin review, never fetched (migration 0137) | ✅     |
| Data  | Recurring series PR 3: series field on events, the repeat chip, Series header and More nights block on the event page, series night search result     | ✅     |
| UI    | Missing a show? PR 3: the fan form in Send feedback (venue picker, fields, errors, duplicate and sent states), missing-show sign-in intent card       | ✅     |
| UI    | Missing a show? PR 4: the dashed Missing a show? link at the end of Browse, on filtered-empty Browse, search no-results and the venue page            | ✅     |
| UI    | Start adding it: venue suggestion panel link, Add a venue opens on Basics with the fan message quoted, clamp, Show all and Back to it                 | ✅     |
| Admin | Needs you venue notice: one run that drops 5 shows, or a quarter of a venue's listings, is one card; Look at each splits it, with Undo (addendum 3)   | ✅     |
| Admin | Crawl runs under half the venue's usual read Low: run chips, Overview bars, venue list, batch counts (Hugh's 8-run median rule, 2026-11-24)           | ✅     |
| Admin | Needs you asks about a venue listing under half its usual shows, with a likely cause and an Off-season snooze (Hugh, 2026-11-24)                      | ✅     |
| Admin | Off-season is a pause reason, and Stop ends a running Crawl all after its current venue (Hugh, 2026-11-24; migration 0140)                            | ✅     |
| Admin | Venue Details: Change, Draw one and Pick one open the icon step and the hero setting picker, each saved on its own                                    | ✅     |
| UI    | Admin More: the Health row counts venues failing, blocked or crawler-paused as plain text, with Email failing named beside it (addendum 10)           | ✅     |
| UI    | Watching rows carry the Series label (the shared weekday, else Series), ahead of the price source; on a phone it is the one that stays                | ✅     |
| Data  | A show the crawl folds as a renamed duplicate leaves a redirect, so its old link opens the live listing; crawler integration tests run in CI          | ✅     |
| Data  | Hi-Dive full listing: the crawler pages through the venue's own Plot listing instead of the 24 shows on page 1; venue host sets the reader            | ✅     |
| Admin | A tier's second box-office price is refused with a reason: on approve, in the Needs you batch (the rest still go through), on confirm and on resolve  | ✅     |
| Admin | Check now reads a price check's ticket page under the crawl rules, from Needs you and Prices (addendum 12, migration 0141)                            | ✅     |
| Admin | Undo toast on desktop after Not for us, and the phone Save bar meets the tab bar with no gap                                                          | ✅     |
| UI    | Error messages on the admin Prices screens, and the Rejected state, use the readable danger colour instead of near black on the dark themes           | ✅     |
| Data  | Same-page identity: a listing on a stored show's page, date and time keeps that show's row when the extractor credits another act on the bill         | ✅     |
| Data  | Marquis, Fillmore, Summit and The Junkyard read from the Ticketmaster Discovery API instead of their sites, once `TICKETMASTER_API_KEY` is set        | ✅     |
| Data  | Editing a waiting price: the top can be cleared, an update keeps its tier, a changed price starts its confirms over, and Edit opens the price tapped  | ✅     |
| UI    | A failed Confirm or Withdraw on a price says so in a toast, and a confirm names the price on screen, so an old page can't confirm an edited one       | ✅     |
| UI    | Spotify photo credit: logo and link on event and artist pages, one credit under each list that shows a Spotify photo                                  | ✅     |
| Data  | Ball Arena reads from the Ticketmaster API; games and other non-concerts stay hidden by Ticketmaster's own category                                   | ✅     |
