'use client';

import type { ReactNode } from 'react';
import '@fwd-stack/copy-editor/client/theme.css';
import { CopyEditorProvider } from '@fwd-stack/copy-editor/client';
import { COPY_EDITOR_STRINGS } from './definitions/copy';

// Mounted by the root layout only on staging builds. The server still decides per request:
// the provider asks /api/copy-editor/rows once and renders nothing extra on a 404 (not an
// admin, wrong host), so a non-admin sees no editor and no control.
export function CopyEditorMount({ children }: { children: ReactNode }) {
  return (
    <CopyEditorProvider
      strings={COPY_EDITOR_STRINGS}
      basePath="/api/copy-editor"
      storageKey="concert-crawl:copy-edits:v1"
    >
      {children}
    </CopyEditorProvider>
  );
}
