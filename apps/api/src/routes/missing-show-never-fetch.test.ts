import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Missing a show? invariant (plan 2026-12-01-missing-show): a fan report never
 * queues a crawl and never fetches a URL. The fan's link is stored and shown to
 * admins, never requested by us, so a report cannot point the crawler (or any
 * server request) at a host the reporter chose. This holds the report path to
 * that by its imports and calls: a later change that reaches for a fetch or a
 * crawl helper fails here and has to argue with the plan.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const REPORT_PATH = [
  path.join(here, 'feedback.ts'),
  path.join(here, '../lib/missing-show-match.ts'),
];

// Module specifiers the report path may never import: the crawler and its
// dispatch, crawl scheduling, and any HTTP client. Matched against the
// specifier with the workspace scope removed, since every package in it is
// `@concert-crawl/...`; `@concert-crawl/crawler-core` still fails on `crawl`.
const FORBIDDEN_IMPORT =
  /crawl|dispatch|fetch|queue|undici|axios|\bgot\b|playwright|node:https?/i;
const WORKSPACE_SCOPE = /^@concert-crawl\//;

const forbidden = (spec: string): boolean =>
  FORBIDDEN_IMPORT.test(spec.replace(WORKSPACE_SCOPE, ''));

const importsOf = (source: string): string[] =>
  [...source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].flatMap(
    (match) => (match[1] ? [match[1]] : []),
  );

describe('the missing-show report path never fetches or queues a crawl', () => {
  it.each(REPORT_PATH)('%s imports no fetch or crawl helper', (file) => {
    const specifiers = importsOf(readFileSync(file, 'utf8'));
    expect(specifiers.length).toBeGreaterThan(0);
    expect(specifiers.filter(forbidden)).toEqual([]);
  });

  it('catches a crawl import inside the workspace scope', () => {
    expect(forbidden('@concert-crawl/crawler-core')).toBe(true);
    expect(forbidden('../lib/crawler-dispatch.js')).toBe(true);
    expect(forbidden('@concert-crawl/db')).toBe(false);
  });

  it.each(REPORT_PATH)('%s makes no fetch call', (file) => {
    expect(readFileSync(file, 'utf8')).not.toMatch(/\bfetch\s*\(/);
  });
});
