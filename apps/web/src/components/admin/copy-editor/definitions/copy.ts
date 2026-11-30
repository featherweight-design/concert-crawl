import type { CopyEditorStrings } from '@fwd-stack/copy-editor/client';

// The on-page copy editor's own UI strings (staging, admins only). Deliberately not named
// `*_COPY`: the editor's walker lists every `_COPY` export as editable copy, and the editor
// must not offer its own chrome for editing. Admin copy: exempt from the em-dash rule.
export const COPY_EDITOR_STRINGS: CopyEditorStrings = {
  edit: 'Edit',
  save: 'Save',
  cancel: 'Cancel',
  submit: 'Send as pull request',
  stale:
    'The text for {key} changed since you opened it. Reload to see the new version.',
  rateLimited: 'Too many sends. Try again in {n} seconds.',
  readOnly: 'Edit in code',
  waiting: 'Opening the pull request',
  opened: 'Pull request opened',
  failed: 'Could not send the edits. Nothing was changed.',
  trayTitle: 'Pending edits ({n})',
  empty: 'No edits yet. Tap any text to change it.',
  editing: 'Editing copy',
  hint: 'Tap text to edit it',
  done: 'Done',
  close: 'Close',
  remove: 'Remove',
  clear: 'Clear all',
  current: 'Current',
  draft: 'New text',
  submitting: 'Sending',
  notReady: 'The editor is not ready yet.',
  unsaved: 'Unsaved changes',
  sendAnyway: 'Send anyway',
  rejected: 'The server rejected these edits',
  timeout: 'Still waiting. Check the repository for the pull request.',
  missing: 'Missing placeholders',
  extra: 'Unknown placeholders',
  discardAsk: 'Discard this edit?',
  keepEditing: 'Keep editing',
  discard: 'Discard',
  clearAsk: 'Clear every pending edit?',
  loadFailed: 'Could not load the copy list.',
  retry: 'Retry',
};
