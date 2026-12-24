# Readiness Review: Admin redesign addendum 12 (Check now, name lock)

**Verdict:** 🟢 Green for the name lock; 🟡 Yellow for Check now (one server decision, below)
**Audited:** 2026-12-23

- **Name lock:** the API exists (`PATCH /v1/admin/artists/:id/name`, and `nameLockedAt` on the list), so this is web only.
- **Check now:** no endpoint reads a ticket page today. The build adds one that stores the last result per show, so the state outlives the page ("You can leave this page.") and a refusal can hold until the next day.
- **States:** every state is drawn on the phone; the desktop is drawn for "Not checked" and "price read", and the others follow the same row.
- **Undrawn, taken from the nearest pattern:** a failed unlock reads like a failed save ("Couldn’t unlock the name. Try again.").
