#!/usr/bin/env bash
# Removes worktrees (and their local branches) that have no open PR.
# Worktrees with an open PR are always kept.
#
# Usage:
#   ./scripts/clean-worktrees.sh <branch>...            # scoped: only these branches
#   ./scripts/clean-worktrees.sh --dry-run <branch>...  # preview a scoped run
#   ./scripts/clean-worktrees.sh --all                  # full sweep (human use only)
#   ./scripts/clean-worktrees.sh --all --dry-run        # preview a full sweep
#
# Agents MUST scope to the branch(es) they worked on this session — other
# PR-less worktrees may belong to concurrent sessions. The full sweep is
# reserved for a human.

set -euo pipefail

DRY_RUN=false
ALL=false
SCOPE_BRANCHES=()

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=true ;;
    --all) ALL=true ;;
    --*)
      echo "ERROR: unknown flag: $arg" >&2
      exit 1
      ;;
    *) SCOPE_BRANCHES+=("$arg") ;;
  esac
done

if [[ "$ALL" == true && ${#SCOPE_BRANCHES[@]} -gt 0 ]]; then
  echo "ERROR: --all cannot be combined with branch names." >&2
  exit 1
fi

if [[ "$ALL" == false && ${#SCOPE_BRANCHES[@]} -eq 0 ]]; then
  echo "ERROR: no branches given. Pass the branch(es) you worked on, or --all for a full sweep." >&2
  echo "  Usage: ./scripts/clean-worktrees.sh [--dry-run] (<branch>... | --all)" >&2
  exit 1
fi

[[ "$DRY_RUN" == true ]] && echo "Dry run — no changes will be made."
echo ""

in_scope() {
  [[ "$ALL" == true ]] && return 0
  local candidate
  for candidate in "${SCOPE_BRANCHES[@]}"; do
    [[ "$candidate" == "$1" ]] && return 0
  done
  return 1
}

# Derive the primary worktree path from the first entry in the worktree list
# (always the primary, regardless of which worktree this script is run from).
# awk must consume the whole stream (no early `exit`) — exiting early closes
# the pipe and, under `set -o pipefail` with many worktrees, git dies with
# SIGPIPE and fails the script.
PRIMARY_WORKTREE=$(git worktree list --porcelain | awk '/^worktree / && !seen { print substr($0, 10); seen = 1 }')

# Fail fast if gh is unavailable or unauthenticated — an empty result would
# cause every worktree to look PR-less and get deleted
if ! open_branches=$(gh pr list --state open --json headRefName --jq '.[].headRefName' 2>&1); then
  echo "ERROR: Could not fetch open PRs via gh:" >&2
  echo "  $open_branches" >&2
  echo "  Run 'gh auth login' or check your network connection." >&2
  exit 1
fi

removed=0
skipped=0

while IFS='|' read -r wt_path branch; do
  # Always keep the primary worktree
  [[ "$wt_path" == "$PRIMARY_WORKTREE" ]] && continue

  # Skip detached HEADs (no branch); only worth reporting in a full sweep
  if [[ -z "$branch" ]]; then
    [[ "$ALL" == true ]] && echo "SKIP  (detached HEAD): $wt_path"
    ((skipped++)) || true
    continue
  fi

  # Out-of-scope worktrees may belong to concurrent sessions — leave untouched
  if ! in_scope "$branch"; then
    ((skipped++)) || true
    continue
  fi

  if grep -qxF "$branch" <<<"$open_branches"; then
    echo "SKIP  (open PR): $branch"
    ((skipped++)) || true
  elif [[ -n "$(git -C "$wt_path" status --porcelain 2>/dev/null)" ]]; then
    # `git worktree remove` refuses a worktree with modified or untracked files
    # (fatal, exit 128) and set -e would abort the whole sweep there, skipping
    # every later branch, `git worktree prune` and the test-DB prune. Never
    # --force: those files may be the only copy. Keep it and say why.
    echo "SKIP  (uncommitted changes): $branch  [$wt_path]"
    ((skipped++)) || true
  else
    echo "REMOVE: $wt_path  [$branch]"
    if [[ "$DRY_RUN" == false ]]; then
      if git worktree remove "$wt_path"; then
        git branch -D "$branch" 2>/dev/null || true
      else
        # Any other refusal (locked worktree, submodule): keep it, carry on.
        echo "SKIP  (git would not remove it): $branch"
        ((skipped++)) || true
        continue
      fi
    fi
    ((removed++)) || true
  fi
done < <(git worktree list --porcelain | awk '
  /^worktree / { path = substr($0, 10); branch = "" }
  /^branch /   { branch = substr($0, 19) }
  /^$/         { if (path != "") print path "|" branch; path = ""; branch = "" }
  END          { if (path != "") print path "|" branch }
')

[[ "$DRY_RUN" == false ]] && git worktree prune

echo ""
if [[ "$DRY_RUN" == true ]]; then
  echo "Dry run complete. Would remove: $removed worktree(s), would skip: $skipped (open PRs, uncommitted changes, out of scope, or detached HEAD)."
else
  echo "Done. Removed: $removed worktree(s), skipped: $skipped (open PRs, uncommitted changes, out of scope, or detached HEAD)."
fi
