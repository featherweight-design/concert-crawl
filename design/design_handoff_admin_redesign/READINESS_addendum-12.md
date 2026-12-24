# Readiness Review: Admin redesign addendum 12 (Check now, name lock)

**Verdict:** 🟢 Green
**Audited:** 2026-12-23

- **Name lock:** the API exists (`PATCH /v1/admin/artists/:id/name`, and `nameLockedAt` on the list), so this is web only.
- **Check now:** no endpoint reads a ticket page today. The build adds one that stores the last result per show, so the state outlives the page ("You can leave this page.") and a refusal can hold until the next day.
- **States:** every state is drawn on the phone; the desktop is drawn for "Not checked" and "price read", and the others follow the same row.
- **Check now, decided in the build:** `ticket_page_checks` keeps the last check per show. A refusal holds for every show on that seller until the next day in Denver. The row is left out for a link on the venue's own site while that venue is paused, blocked or removed, and both holds are asked again before the page and every redirect. A 403 on the venue's own site shows here only: it doesn't flag the venue blocked, which stays the crawl's to do. No LLM and no browser: a page that draws its prices with script reads "No price on the page".
- **Undrawn, taken from the nearest pattern:** a failed unlock reads like a failed save ("Couldn’t unlock the name. Try again."); a press that never reached our server reads "Couldn’t start the check", and an older result names its day ("Read Dec 22, 9:22 AM").
