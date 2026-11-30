import { readFile, writeFile } from 'node:fs/promises';
import ts from 'typescript';
import { format, resolveConfig } from 'prettier';
import type { ChangeSet, SubmittedEdit } from '@fwd-stack/copy-editor/core';
import { copyRoot, listStrings } from './copy-rows';

/** Splits `a.b\.c.d` on unescaped dots and unescapes each part (the walker's escaping). */
const splitPath = (path: string): string[] => {
  const parts: string[] = [];
  let current = '';
  for (let i = 0; i < path.length; i++) {
    const ch = path[i];
    if (ch === '\\' && i + 1 < path.length) {
      current += path[i + 1];
      i += 1;
    } else if (ch === '.') {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
};

const unwrap = (node: ts.Expression): ts.Expression => {
  let current = node;
  while (
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isParenthesizedExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isTypeAssertionExpression(current)
  ) {
    current = current.expression;
  }
  return current;
};

const propName = (name: ts.PropertyName): string | null =>
  ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)
    ? name.text
    : null;

/** The string leaf a key points at, or null when the key no longer resolves to one. */
const findLeaf = (
  sf: ts.SourceFile,
  exportName: string,
  path: string[],
): ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | null => {
  let node: ts.Expression | undefined;
  for (const stmt of sf.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (ts.isIdentifier(decl.name) && decl.name.text === exportName) {
        node = decl.initializer;
      }
    }
  }
  for (const part of path) {
    if (node === undefined) return null;
    const here: ts.Expression = unwrap(node);
    let next: ts.Expression | undefined;
    if (ts.isObjectLiteralExpression(here)) {
      for (const prop of here.properties) {
        if (ts.isPropertyAssignment(prop) && propName(prop.name) === part) {
          next = prop.initializer;
        }
      }
    } else if (ts.isArrayLiteralExpression(here)) {
      next = here.elements[Number(part)];
    }
    node = next;
  }
  if (node === undefined) return null;
  const leaf = unwrap(node);
  return ts.isStringLiteral(leaf) || ts.isNoSubstitutionTemplateLiteral(leaf)
    ? leaf
    : null;
};

/** Source text of `text` as a literal with the same quote style as `leaf`. */
const literalFor = (leaf: ts.Node, sf: ts.SourceFile, text: string): string => {
  const quote = leaf.getText(sf)[0] ?? "'";
  const body = text
    .replaceAll('\\', '\\\\')
    .replaceAll(quote, `\\${quote}`)
    .replaceAll('${', '\\${');
  return `${quote}${body}${quote}`;
};

export const applyEdits = async (
  edits: SubmittedEdit[],
): Promise<ChangeSet> => {
  const root = copyRoot();
  const rows = new Map((await listStrings()).map((row) => [row.key, row]));
  const byFile = new Map<string, SubmittedEdit[]>();
  const seen = new Set<string>();
  for (const edit of edits) {
    if (seen.has(edit.key)) throw new Error(`Duplicate key: ${edit.key}`);
    seen.add(edit.key);
    const row = rows.get(edit.key);
    if (row === undefined) throw new Error(`Unknown key: ${edit.key}`);
    if (row.readOnly) throw new Error(`Read-only row: ${edit.key}`);
    if (row.text !== edit.from) throw new Error(`Stale edit: ${edit.key}`);
    const list = byFile.get(row.file) ?? [];
    list.push(edit);
    byFile.set(row.file, list);
  }
  let count = 0;
  for (const [file, list] of byFile) {
    const full = `${root}/${file}`;
    const source = await readFile(full, 'utf8');
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const patches: { start: number; end: number; text: string }[] = [];
    for (const edit of list) {
      const colon = edit.key.indexOf(':');
      const [exportName, ...path] = splitPath(edit.key.slice(colon + 1));
      const leaf = exportName ? findLeaf(sf, exportName, path) : null;
      if (leaf === null || leaf.text !== edit.from) {
        throw new Error(`Cannot locate ${edit.key}`);
      }
      patches.push({
        start: leaf.getStart(sf),
        end: leaf.getEnd(),
        text: literalFor(leaf, sf, edit.to),
      });
    }
    patches.sort((left, right) => right.start - left.start);
    let next = source;
    for (const patch of patches) {
      next = next.slice(0, patch.start) + patch.text + next.slice(patch.end);
    }
    // The commit hook formats with Prettier; do the same so CI's format check holds.
    const options = (await resolveConfig(full)) ?? {};
    await writeFile(full, await format(next, { ...options, filepath: full }));
    count += list.length;
  }
  return { files: byFile.size, edits: count };
};
