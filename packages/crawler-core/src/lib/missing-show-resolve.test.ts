import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Missing a show? invariant (plan 2026-12-01-missing-show): the Done by itself
 * matcher never fetches a URL and never queues a crawl. It runs inside the
 * crawl, so unlike the API's report path it cannot be held off crawl imports
 * by name. Instead its imports are an allowlist (the database, the query
 * builder, validation, the logger and the system audit writer), and those
 * local modules are held to the same list. A later change that reaches for a
 * fetcher, a dispatch or a crawl trigger fails here and has to argue with the
 * plan.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const MATCHER_PATH = [
  path.join(here, 'missing-show-resolve.ts'),
  path.join(here, 'system-audit.ts'),
];

const ALLOWED_IMPORTS = new Set([
  'drizzle-orm',
  'zod',
  '@concert-crawl/db',
  '@concert-crawl/db/upcoming-events',
  '@concert-crawl/logger',
  '@concert-crawl/types',
  './system-audit.js',
]);

const importsOf = (source: string): string[] =>
  [...source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].flatMap(
    (match) => (match[1] ? [match[1]] : []),
  );

describe('the missing-show matcher never fetches or queues a crawl', () => {
  it.each(MATCHER_PATH)('%s imports only the allowed modules', (file) => {
    const specifiers = importsOf(readFileSync(file, 'utf8'));
    expect(specifiers.length).toBeGreaterThan(0);
    expect(specifiers.filter((spec) => !ALLOWED_IMPORTS.has(spec))).toEqual([]);
  });

  it.each(MATCHER_PATH)(
    '%s makes no fetch or dispatch call and touches no crawl trigger',
    (file) => {
      const source = readFileSync(file, 'utf8');
      expect(source).not.toMatch(/\bfetch\w*\s*\(/i);
      expect(source).not.toMatch(/\bdispatch\w*\s*\(/i);
      expect(source).not.toMatch(/crawlTrigger|crawl_trigger|crawlQueue/i);
    },
  );
});
