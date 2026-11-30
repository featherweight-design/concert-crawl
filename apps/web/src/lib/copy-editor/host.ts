import 'server-only';
import { currentUser } from '@clerk/nextjs/server';
import { createHandlers } from '@fwd-stack/copy-editor/server';
import type { CopyHost } from '@fwd-stack/copy-editor/core';
import { adminEnvironment } from '@/lib/admin/environment';
import { listStrings, validate } from './copy-rows';

// Exact hostnames the editor answers on. Fail closed: any other host reads as a 404, even
// when the build says staging.
export const STAGING_HOSTS = ['staging.concertcrawl.app'] as const;

// Same check as requireRole('admin') in lib/auth.ts, without its redirect: a route handler
// must answer the kit's empty 404, not a sign-in redirect. Re-run on every request.
const isEditor: CopyHost['isEditor'] = async () => {
  const user = await currentUser();
  return user && user.publicMetadata['role'] === 'admin'
    ? { id: user.id }
    : null;
};

let rowsOnce: ReturnType<typeof listStrings> | undefined;

const host: CopyHost = {
  // Rows are re-read per request; the files cannot change within a deployment, so keep one
  // parse per instance.
  listStrings: () => (rowsOnce ??= listStrings()),
  validate,
  // The web process never writes copy files: the import workflow runs applyEdits.
  applyEdits: () =>
    Promise.reject(new Error('applyEdits runs in the workflow')),
  isEditor,
  environment: () => (adminEnvironment() === 'staging' ? 'staging' : 'other'),
  stagingHosts: STAGING_HOSTS,
  target: {
    repo: 'featherweight-design/concert-crawl',
    workflowFile: 'copy-edit-import.yml',
    baseBranch: 'main',
  },
  userAgent: 'ConcertCrawl-copy-editor/1.0',
  tokenEnvName: 'COPY_EDITOR_DISPATCH_TOKEN',
  hooks: {
    report: (tag, err) => console.error(tag, err),
  },
};

export const copyEditorHandlers = createHandlers(host);
