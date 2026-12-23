import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Integration test config — exercises crawlVenue against a real Postgres
// (the apps/api test DB at port 5433). Kept in a separate config from the
// default mocked Vitest run so unit tests never need a database; CI runs it in
// the Integration Tests job. Run via `pnpm --filter @concert-crawl/crawler-core
// test:integration`.
export default defineConfig({
  resolve: {
    alias: {
      // Listed before the bare-specifier alias so the subpath wins — Vite
      // matches string aliases by prefix, and '@concert-crawl/db' would
      // otherwise rewrite this to <index.ts>/upcoming-events.
      '@concert-crawl/db/union-bill': path.resolve(
        __dirname,
        '../../packages/db/src/union-bill.ts',
      ),
      '@concert-crawl/db/event-merge-fill': path.resolve(
        __dirname,
        '../../packages/db/src/event-merge-fill.ts',
      ),
      '@concert-crawl/db/upcoming-events': path.resolve(
        __dirname,
        '../../packages/db/src/lib/upcoming-events.ts',
      ),
      '@concert-crawl/db': path.resolve(
        __dirname,
        '../../packages/db/src/index.ts',
      ),
      '@concert-crawl/logger': path.resolve(
        __dirname,
        '../../packages/logger/src/index.ts',
      ),
      // Aliased to src (like db/logger) so the fan-out integration tests
      // never run against a stale dist build of these workspace packages.
      '@concert-crawl/push': path.resolve(
        __dirname,
        '../../packages/push/src/index.ts',
      ),
      '@concert-crawl/entitlements': path.resolve(
        __dirname,
        '../../packages/entitlements/src/index.ts',
      ),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    testTimeout: 30000,
    include: ['**/*.integration.test.ts'],
    fileParallelism: false,
    forks: {
      singleFork: true,
    },
    globalSetup: './src/test/setup/global-setup.ts',
    env: {
      DATABASE_URL:
        process.env['DATABASE_URL_TEST'] ??
        'postgresql://postgres:postgres@localhost:5433/concert_crawl_test',
    },
  },
});
