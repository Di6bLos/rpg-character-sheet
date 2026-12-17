#!/usr/bin/env bash
# Lists the PRs merged into stage that main doesn't have yet, one per line as
# "#<number>\t<title>", for the release PR's title and summary.
# Usage: release-prs.sh   (fetches origin first)
set -euo pipefail
git fetch -q origin main stage
git log origin/main..origin/stage --merges --format='%s' \
    | sed -nE 's/^Merge pull request #([0-9]+) from .*/\1/p' \
    | while read -r n; do
        printf '#%s\t%s\n' "$n" "$(gh pr view "$n" --json title -q .title)"
    done
