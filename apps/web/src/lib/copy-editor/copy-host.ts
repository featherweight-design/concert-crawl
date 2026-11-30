// HOST_MODULE for the import workflow (.github/workflows/copy-edit-import.yml): the three
// functions the wrapper needs. The web routes import copy-rows.ts only, so the write path
// (and prettier) never enters a serverless bundle.
export { listStrings, validate } from './copy-rows';
export { applyEdits } from './apply-edits';
