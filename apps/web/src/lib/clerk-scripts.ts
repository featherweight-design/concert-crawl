// The exact Clerk script versions the browser loads.
//
// Left unset, Clerk asks for a MAJOR tag (`clerk-js@6`, `ui@1`), and its frontend API answers each
// with a 307 to the newest release in that major, marked `private, no-store`. So every full page
// load paid two uncacheable redirects before either script, a round trip each. An exact version is
// served `immutable` with no redirect.
//
// Pinned by hand because nothing installed names the exact release: `@clerk/shared` carries only
// the major it targets. `clerk-scripts.test.ts` reads that major out of the installed package and
// fails when a dependency bump moves it, so a pin can never point at a major the SDK no longer
// speaks. Within the major, bumping these is how a reader gets Clerk's fixes: request the tag
// (`/npm/@clerk/clerk-js@6/dist/clerk.browser.js`) and read the redirect for the current release.
//
// First set on 2026-11-12 to the releases the major tags resolved to, so pinning changed where the
// browser gets them from and not what it runs. Last raised 2026-12-28.
//
// How they are kept current: a pin does not move by itself, so `clerk-scripts.test.ts` fails when
// the installed `@clerk/nextjs` (which Dependabot bumps) was built against a newer release than
// the pin. Raise the pin to the tag's current release (read the redirect above) in that bump's PR.
export const CLERK_JS_VERSION = '6.50.6';
export const CLERK_UI_VERSION = '1.48.0';
