import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Runs scripts/clean-worktrees.sh in a throwaway repo with a stubbed `gh`
// that reports no open PRs. A worktree with untracked files made
// `git worktree remove` fatal (exit 128), which aborted the sweep partway:
// the branches after it were never removed. The script now keeps such a
// worktree, says why, and carries on.

const SCRIPT = path.resolve(__dirname, 'clean-worktrees.sh');

let root = '';
let repo = '';
let env: NodeJS.ProcessEnv = {};

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: repo, env, encoding: 'utf-8' });

const run = (...args: string[]) =>
  spawnSync('bash', [SCRIPT, ...args], { cwd: repo, env, encoding: 'utf-8' });

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'clean-worktrees-'));
  repo = path.join(root, 'repo');
  const bin = path.join(root, 'bin');
  execFileSync('mkdir', ['-p', repo, bin]);
  writeFileSync(path.join(bin, 'gh'), '#!/usr/bin/env bash\nexit 0\n');
  chmodSync(path.join(bin, 'gh'), 0o755);
  env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH ?? ''}`,
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.com',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.com',
  };
  git('init', '-q', '-b', 'main');
  git('commit', '-q', '--allow-empty', '-m', 'init');
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('clean-worktrees.sh', () => {
  it('keeps a docs/ worktree with untracked files and still removes the next branch', () => {
    const dirty = path.join(repo, '.worktrees', 'docs', 'dirty');
    const clean = path.join(repo, '.worktrees', 'fix', 'clean');
    git('worktree', 'add', '-q', dirty, '-b', 'docs/dirty');
    git('worktree', 'add', '-q', clean, '-b', 'fix/clean');
    writeFileSync(path.join(dirty, 'scratch.txt'), 'only copy');

    const result = run('docs/dirty', 'fix/clean');

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('SKIP  (uncommitted changes): docs/dirty');
    expect(existsSync(dirty)).toBe(true);
    expect(existsSync(clean)).toBe(false);
    expect(git('branch', '--list', 'docs/dirty')).toContain('docs/dirty');
    expect(git('branch', '--list', 'fix/clean')).toBe('');
  });

  it('removes a clean docs/ worktree and its branch', () => {
    const wt = path.join(repo, '.worktrees', 'docs', 'tidy');
    git('worktree', 'add', '-q', wt, '-b', 'docs/tidy');

    const result = run('docs/tidy');

    expect(result.status).toBe(0);
    expect(existsSync(wt)).toBe(false);
    expect(git('branch', '--list', 'docs/tidy')).toBe('');
  });
});
