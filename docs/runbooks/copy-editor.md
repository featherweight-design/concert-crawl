# Copy editor (staging, admins only)

An on-page editor for the app's own copy, from `@fwd-stack/copy-editor` (pinned to the tag
`copy-editor-v0.1.0`). An admin on `staging.concertcrawl.app` taps text, edits it and sends the
edits. The server dispatches the `Copy edit import` workflow, which writes the edits into the
`definitions/copy.ts` files and opens a pull request. Nothing reaches `main` without the normal
review and CI.

## How it is gated

All three must hold, on every request, or the routes answer an empty 404:

1. `NEXT_PUBLIC_SENTRY_ENVIRONMENT` is `staging` (`adminEnvironment()`).
2. The request host is exactly `staging.concertcrawl.app`.
3. The Clerk user's `publicMetadata.role` is `admin`.

The layout mounts the editor only on staging builds. The submit route re-checks all three itself.

## One-time setup (console, by hand)

1. **Environment.** Repo Settings, Environments, New environment named `copy-editor`. Under
   Deployment branches and tags, choose "Selected branches and tags" and add `main` only.
   Optionally add required reviewers.
2. **PR token.** A fine-grained personal access token (or a GitHub App token) for this repo only,
   with Contents: read and write, and Pull requests: read and write. Add it as an **environment
   secret** on `copy-editor`, named `COPY_EDITOR_PR_TOKEN`. Not a repository or organization
   secret: only the `publish` job, on `main`, may see it.
3. **Dispatch token.** A second fine-grained token for this repo with Actions: read and write
   only. Set it as `COPY_EDITOR_DISPATCH_TOKEN` in the **staging** Vercel project's environment
   (server side, no `NEXT_PUBLIC_` prefix). Do not set it on production.
4. `main` stays protected, so the opened PR needs review and CI like any other.

## What it edits

Every `export const *_COPY` object in `apps/web/src/**/definitions/copy.ts`. Plain string leaves
(about 83%) are editable. Functions, template strings with expressions, arrays of objects and
concatenations show as read-only ("edit in code"). Edits are checked for empty text, line breaks,
placeholders (`{name}` must stay exactly as it was) and, outside admin copy, em-dashes. The editor's
own UI strings live in `components/admin/copy-editor/definitions/copy.ts` and are not editable by
design.

## Notes

- There is no audit-log write: the web app has no database access, and the repo's audit helper
  lives in the API. The record of an edit is the pull request (its description names the editor's
  Clerk id) and the workflow run.
- The rate limit is the kit's in-process default, per serverless instance. Admins only, staging
  only.
- The workflow runs the host module with `node --import tsx` because the kit ships TypeScript.
