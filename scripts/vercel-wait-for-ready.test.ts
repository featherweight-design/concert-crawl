import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

// Runs .github/scripts/vercel-wait-for-ready.sh against a stubbed `curl` that
// serves a fixture deployments list, so the exit-code contract is proved
// without the Vercel API. The staging smoke and e2e workflows branch on it:
// 0 serving, 124 benign skip, 125 not healthy.

const SCRIPT = path.resolve(
  __dirname,
  '../.github/scripts/vercel-wait-for-ready.sh',
);
const PROJECT = 'prj_test123';
const PUSHED = 'a'.repeat(40);
const OLDER = 'b'.repeat(40);
const NEWER = 'c'.repeat(40);

// What Vercel returned for a push its Ignored Build Step skipped: CANCELED,
// never built, with this message (typographic apostrophe and all).
const SKIPPED_MESSAGE =
  'The deployment was canceled because the commit didn’t affect this project.';

type Deployment = {
  state: string;
  sha: string;
  errorMessage?: string;
};

function deploymentsJson(list: Deployment[]): string {
  return JSON.stringify({
    deployments: list.map((entry) => ({
      state: entry.state,
      readyState: entry.state,
      meta: { githubCommitSha: entry.sha },
      ...(entry.errorMessage ? { errorMessage: entry.errorMessage } : {}),
    })),
  });
}

const workDir = mkdtempSync(path.join(tmpdir(), 'vercel-wait-'));
afterAll(() => rmSync(workDir, { recursive: true, force: true }));

function run(list: Deployment[]): { status: number | null; stderr: string } {
  const fixture = path.join(workDir, 'deployments.json');
  writeFileSync(fixture, deploymentsJson(list));
  // `sleep` is stubbed so a case that polls until the 1s deadline does not wait
  // out the script's 10s poll interval.
  for (const [name, body] of [
    ['curl', `cat "${fixture}"`],
    ['sleep', 'exit 0'],
  ] as const) {
    const stub = path.join(workDir, name);
    writeFileSync(stub, `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(stub, 0o755);
  }
  const result = spawnSync('bash', [SCRIPT, PROJECT, PUSHED, '1'], {
    env: {
      ...process.env,
      PATH: `${workDir}:${process.env.PATH ?? ''}`,
      VERCEL_TOKEN: 'test-token',
      VERCEL_ORG_ID: 'team_test',
    },
    encoding: 'utf8',
  });
  return { status: result.status, stderr: result.stderr };
}

describe('vercel-wait-for-ready.sh', () => {
  it('exits 0 when the deployment for the SHA is READY and current', () => {
    const result = run([
      { state: 'READY', sha: PUSHED },
      { state: 'READY', sha: OLDER },
    ]);
    expect(result.status).toBe(0);
  });

  it('exits 124 when the Ignored Build Step skipped the SHA (recorded as CANCELED)', () => {
    const result = run([
      { state: 'CANCELED', sha: PUSHED, errorMessage: SKIPPED_MESSAGE },
      { state: 'READY', sha: OLDER },
    ]);
    expect(result.status).toBe(124);
    expect(result.stderr).toContain('skipped');
  });

  it('exits 124 when several skipped pushes sit above a healthy build', () => {
    const result = run([
      { state: 'CANCELED', sha: NEWER, errorMessage: SKIPPED_MESSAGE },
      { state: 'CANCELED', sha: PUSHED, errorMessage: SKIPPED_MESSAGE },
      { state: 'READY', sha: OLDER },
    ]);
    expect(result.status).toBe(124);
  });

  it('exits 124 at the deadline when the SHA has no deployment and the newest is a skip', () => {
    const result = run([
      { state: 'CANCELED', sha: NEWER, errorMessage: SKIPPED_MESSAGE },
      { state: 'READY', sha: OLDER },
    ]);
    expect(result.status).toBe(124);
  });

  it('exits 125 when the SHA was skipped but the newest real build failed', () => {
    const result = run([
      { state: 'CANCELED', sha: PUSHED, errorMessage: SKIPPED_MESSAGE },
      { state: 'ERROR', sha: OLDER },
    ]);
    expect(result.status).toBe(125);
  });

  it('still exits 125 for a build that was really cancelled', () => {
    const result = run([
      { state: 'CANCELED', sha: PUSHED },
      { state: 'READY', sha: OLDER },
    ]);
    expect(result.status).toBe(125);
    expect(result.stderr).toContain('CANCELED');
    expect(result.stderr).toContain('no message');
  });

  it('still exits 125 for a failed build of the SHA', () => {
    const result = run([
      { state: 'ERROR', sha: PUSHED },
      { state: 'READY', sha: OLDER },
    ]);
    expect(result.status).toBe(125);
  });

  it('exits 124 when a newer build is READY over a READY one for the SHA', () => {
    const result = run([
      { state: 'READY', sha: NEWER },
      { state: 'READY', sha: PUSHED },
    ]);
    expect(result.status).toBe(124);
  });
});
