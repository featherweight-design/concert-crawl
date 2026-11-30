// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyEdits, listStrings, validate } from './copy-host';

const SOURCE = `export const DEMO_COPY = {
  title: 'Hello there',
  greet: 'Hi {name}',
  nested: { 'a.b': "It's here" },
  list: ['one', 'two'],
  fn: (n: number) => \`\${n} shows\`,
};
export const OTHER_STUFF = { title: 'Leave me' };
`;

let dir = '';
let cwd = '';

beforeEach(() => {
  cwd = process.cwd();
  dir = mkdtempSync(join(tmpdir(), 'copy-host-'));
  mkdirSync(join(dir, 'src/area/definitions'), { recursive: true });
  writeFileSync(join(dir, 'src/area/definitions/copy.ts'), SOURCE);
  writeFileSync(join(dir, '.prettierrc'), '{"singleQuote": true}');
  process.chdir(dir);
});
afterEach(() => {
  process.chdir(cwd);
});

const rowFor = async (suffix: string) => {
  const rows = await listStrings();
  const row = rows.find((item) => item.key.endsWith(suffix));
  if (!row) throw new Error(`no row ${suffix}`);
  return row;
};

describe('listStrings', () => {
  it('lists only exported *_COPY objects and marks functions read-only', async () => {
    const rows = await listStrings();
    expect(rows.some((row) => row.key.includes('OTHER_STUFF'))).toBe(false);
    expect((await rowFor('DEMO_COPY.fn')).readOnly).toBe(true);
    expect((await rowFor('DEMO_COPY.title')).readOnly).toBe(false);
  });
});

describe('validate', () => {
  it('rejects empty text, line breaks, changed placeholders and em-dashes', async () => {
    const greet = await rowFor('DEMO_COPY.greet');
    expect(validate(greet, 'Hello {name}')).toEqual([]);
    expect(validate(greet, 'Hello').length).toBeGreaterThan(0);
    expect(validate(greet, '').length).toBeGreaterThan(0);
    expect(validate(greet, 'Hi\n{name}').length).toBeGreaterThan(0);
    expect(validate(greet, 'Hi — {name}').length).toBeGreaterThan(0);
  });

  it('allows a leading dash sign-off and a whole-string dash, not a mid-string one', async () => {
    const title = await rowFor('DEMO_COPY.title');
    const dash = String.fromCodePoint(0x2014);
    expect(validate(title, `${dash} Sam`)).toEqual([]);
    expect(validate(title, dash)).toEqual([]);
    expect(validate(title, `Sam ${dash} Lee`).length).toBeGreaterThan(0);
    expect(validate(title, `${dash} Sam ${dash} Lee`).length).toBeGreaterThan(
      0,
    );
    expect(validate(title, 'a\u2028b').length).toBeGreaterThan(0);
  });

  it('exempts admin copy from the em-dash rule', async () => {
    const title = await rowFor('DEMO_COPY.title');
    expect(
      validate(
        { ...title, file: 'components/admin/x/definitions/copy.ts' },
        'A — B',
      ),
    ).toEqual([]);
  });
});

describe('applyEdits', () => {
  it('rewrites only the edited leaves, keeping quote style and the rest of the file', async () => {
    const title = await rowFor('DEMO_COPY.title');
    const nested = await rowFor('DEMO_COPY.nested.a\\.b');
    const second = await rowFor('DEMO_COPY.list.1');
    const result = await applyEdits([
      { key: title.key, from: title.text, to: "Don't miss it" },
      { key: nested.key, from: nested.text, to: 'Over there' },
      { key: second.key, from: second.text, to: 'deux' },
    ]);
    expect(result).toEqual({ files: 1, edits: 3 });
    const out = readFileSync(join(dir, 'src/area/definitions/copy.ts'), 'utf8');
    // Prettier picks the quote with fewer escapes, so an apostrophe moves to double quotes.
    expect(out).toContain('title: "Don\'t miss it"');
    expect(out).toContain('Over there');
    expect(out).toContain("'deux'");
    expect(out).toContain("'one'");
    expect(out).toContain("OTHER_STUFF = { title: 'Leave me' }");
  });

  it('refuses a stale edit, a read-only row and an unknown key', async () => {
    const title = await rowFor('DEMO_COPY.title');
    const fn = await rowFor('DEMO_COPY.fn');
    await expect(
      applyEdits([{ key: title.key, from: 'old', to: 'x' }]),
    ).rejects.toThrow('Stale');
    await expect(
      applyEdits([{ key: fn.key, from: fn.text, to: 'x' }]),
    ).rejects.toThrow('Read-only');
    await expect(
      applyEdits([{ key: 'nope:X.y', from: 'a', to: 'b' }]),
    ).rejects.toThrow('Unknown');
  });

  it('refuses a repeated key in one batch', async () => {
    const title = await rowFor('DEMO_COPY.title');
    const edit = { key: title.key, from: title.text, to: 'Again' };
    await expect(applyEdits([edit, edit])).rejects.toThrow('Duplicate');
  });
});
