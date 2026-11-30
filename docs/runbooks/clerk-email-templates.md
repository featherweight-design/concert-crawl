# Clerk email templates (Emails v2)

Clerk sends Concert Crawl's four code emails: sign-in, verify email, password reset and new device. They are not in this repo's email pipeline, so the Emails v2 redesign reaches them only as dashboard paste steps. This runbook is those steps. There is no code change.

Source of truth: `design/design_handoff_emails_v2/` (verdict Yellow, item 6 of its engineering decisions). The invite and the weekly digest are built in code (`apps/api/src/emails/`) and are not covered here.

## Before you start

- **Do staging first, then production.** Staging and production are two Clerk apps, **Concert Crawl Staging** and **Concert Crawl**, each with its own templates (see [production-launch.md](production-launch.md), Step 1). Paste into Concert Crawl Staging's Production instance, run the checks below, then repeat on Concert Crawl.
- **Confirm the plan allows template edits.** Clerk limits editing email templates by plan. If the editor is read-only, stop; changing plan is a spend decision for Hugh.
- **Keep Clerk's current version.** Before replacing a template, copy its HTML, subject and plain text into a scratch note, so you can put it back.
- Nothing here changes who gets an email. Sign-up with a taken address and sign-in or reset for an unknown address still send nothing (Clerk's Strict protection and the custom-auth rules).

## The four templates

| Email               | Paste this HTML                            | Plain text                                     | Subject                                   | Preheader (already in the HTML)                         |
| ------------------- | ------------------------------------------ | ---------------------------------------------- | ----------------------------------------- | ------------------------------------------------------- |
| Sign-in code        | `reference/clerk-sign-in-code.html`        | `reference/text/clerk-sign-in-code.txt`        | Your Concert Crawl sign-in code           | Enter it on the sign-in page. It works for 10 minutes.  |
| Verify email code   | `reference/clerk-verify-email-code.html`   | `reference/text/clerk-verify-email-code.txt`   | Confirm your email for Concert Crawl      | Enter the code to finish making your account.           |
| Password reset code | `reference/clerk-password-reset-code.html` | `reference/text/clerk-password-reset-code.txt` | Your Concert Crawl password reset code    | Enter it on the reset page, then choose a new password. |
| New-device code     | `reference/clerk-new-device-code.html`     | `reference/text/clerk-new-device-code.txt`     | Confirm it’s you: your Concert Crawl code | Someone signed in with your password on a new device.   |

Paths are under `design/design_handoff_emails_v2/`. The subjects and preheaders are COPY.md's `si.*`, `su.*`, `pr.*` and `nd.*` rows. No subject or preheader carries the code (Hugh, 2026-11-14).

Clerk's template names may not match these labels word for word. Match on what the template sends: a one-time code for sign-in, for confirming an email address, for resetting a password, and for confirming a sign-in from a new device. If Clerk sends sign-in and email verification from one shared "verification code" template, use the sign-in version there and note it in the record below.

## Steps, per template

1. Open the Clerk dashboard on the right instance, then **Customization → Emails**, then the template.
2. **Check the variables first.** The HTML uses `{{otp_code}}`, `{{requested_from}}` and `{{requested_at}}`, with the device line wrapped in `{{#if requested_from}} … {{/if}}`. Compare these against the variable list the editor shows. If a name differs, change it in the pasted HTML (and the plain text) to Clerk's name; never remove the `{{#if}}` wrapper, because the device line must be left out, not blank, when Clerk has no device.
3. Set the **sender name** to `Concert Crawl`. Leave the sender address as it is.
4. Set the **subject** from the table.
5. Replace the body with the reference HTML, the whole file. If the editor will not take raw table HTML, rebuild it with the editor's blocks in the same order: header, title, one line, the code box, the device line, the safety lines, the footer. The layout is one column, so it maps either way.
6. Paste the matching `.txt` into the plain-text field, if the template has one.
7. Save, then use the editor's preview or test send.

## Checks

Send each email to yourself for real on staging (sign in with a code, sign up, reset a password, sign in from a new browser) and confirm:

- The code shows once, whole, in the large mono box, and copies as one value. It is never a link or a button.
- "Works for 10 minutes. Only the newest code works." sits under the code.
- With a device known, the "Asked for from … at …" line shows; when Clerk has none, the line is gone, not empty.
- Light by default; in a dark-mode client it switches to the Electric palette (Gmail on Android in dark, Apple Mail in dark).
- The mark image loads (`https://concertcrawl.app/email/cc-mark-96.png`); with images blocked, its alt text reads "Concert Crawl".
- The footer reads `Concert Crawl · Featherweight Design, LLC · Denver, CO`, with no mailing address line (Q3 is still open).
- Nothing in any email has an em-dash.

## Rolling back

Paste Clerk's saved version back (the note from "Before you start"), or use the editor's reset-to-default if it has one. Rolling back one template does not affect the others.

## Record

When a template is live on an instance, add a row:

| Date | Instance | Templates | By  | Notes |
| ---- | -------- | --------- | --- | ----- |
