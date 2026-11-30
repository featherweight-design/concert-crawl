import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// `__dirname`, not `import.meta.url`, as in EventsSkeleton.test.tsx.
// Comments are stripped, so a token a comment still names is not "defined".
const readCss = (path: string) =>
  readFileSync(resolve(__dirname, path), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );
const GLOBALS_CSS = readCss('../../../../app/globals.css');
const ADMIN_CSS = readCss('../../../../app/(protected)/admin/admin.css');

/** Set by next/font on the root element in `app/layout.tsx`, not in a stylesheet. */
const FONT_VARIABLES = new Set(['--font-mono']);

const isDefined = (token: string) =>
  FONT_VARIABLES.has(token) ||
  [GLOBALS_CSS, ADMIN_CSS].some((css) =>
    new RegExp(`(^|[\\s;{])${token}\\s*:`, 'm').test(css),
  );

const sources = readdirSync(__dirname).filter(
  (name) => /\.tsx?$/.test(name) && !/\.test\./.test(name),
);

describe('merge surfaces', () => {
  // A `var()` of a token no stylesheet defines resolves to nothing, so a
  // card drawn with `var(--surface)` rendered transparent. The drawn fill
  // is `--surface-1`.
  it.each(sources)('%s only uses tokens a stylesheet defines', (name) => {
    const code = readFileSync(resolve(__dirname, name), 'utf8');
    const tokens = [...code.matchAll(/var\((--[a-z0-9-]+)/g)].map(
      (match) => match[1],
    );
    expect(tokens.filter((token) => !isDefined(String(token)))).toEqual([]);
  });
});
