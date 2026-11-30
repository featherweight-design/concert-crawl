// The copy editor's data half: which strings exist, which edits are valid, and how an
// accepted edit is written back into a copy file. The web routes and the import workflow
// (`.github/workflows/copy-edit-import.yml`, HOST_MODULE) both load this file, so it imports
// only by relative path and touches no Next, Clerk or React module. Node loads it in the
// workflow through tsx.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { composeRules, placeholderRule } from '@fwd-stack/copy-editor/core';
import type { CopyString, Rule } from '@fwd-stack/copy-editor/core';
import { walkCopy } from '@fwd-stack/copy-editor/walker';

// The walker reads every `export const *_COPY` in the app. Anything else exported from a
// definitions file (ratios, regexes, helpers) is not copy and is never listed.
const INCLUDE = /_COPY$/;

// The workflow runs from the repo root, a Vercel function from apps/web.
export const copyRoot = (): string =>
  existsSync('apps/web/src') ? resolve('apps/web/src') : resolve('src');

export const listStrings = (): Promise<CopyString[]> =>
  walkCopy({ root: copyRoot(), include: INCLUDE });

const DASH = String.fromCodePoint(0x2014);

const noEmDash: Rule = (row, next) => {
  // Admin copy is exempt, as are the two forms CLAUDE.md allows: a whole-string placeholder
  // and a leading dash such as the sign-off.
  if (row.file.includes('/admin/')) return null;
  const rest = next.startsWith(`${DASH} `) ? next.slice(2) : next;
  if (rest === DASH) return null;
  return rest.includes(DASH) ? 'no em-dashes in copy' : null;
};

const notEmpty: Rule = (_row, next) =>
  next.trim() === '' ? 'text cannot be empty' : null;

const noControlChars: Rule = (_row, next) =>
  /[\u0000-\u001f\u007f\u2028\u2029]/.test(next)
    ? 'no line breaks or control characters'
    : null;

export const validate = composeRules(
  notEmpty,
  noControlChars,
  placeholderRule,
  noEmDash,
);
