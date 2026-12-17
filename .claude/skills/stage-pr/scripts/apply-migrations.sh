#!/usr/bin/env bash
# Applies the migrations this branch adds (compared with a base ref) to the hosted Supabase
# project, each in one transaction with its schema_migrations row under the local file's
# version, so local and remote histories stay in step and no rename is needed. Then applies
# them to the local stack when it is running.
#
# Usage: apply-migrations.sh [base-ref] [--dry-run]
#   base-ref   defaults to origin/stage
#   --dry-run  list what would be applied, change nothing
#
# Needs SUPABASE_ACCESS_TOKEN (from the Keychain via ~/.zshrc) and supabase/.temp/project-ref.
set -euo pipefail

base="origin/stage"
dry=0
for arg in "$@"; do
    case "$arg" in
        --dry-run) dry=1 ;;
        *) base="$arg" ;;
    esac
done

root="$(git rev-parse --show-toplevel)"
cd "$root"

ref_file="supabase/.temp/project-ref"
[[ -f "$ref_file" ]] || { echo "No $ref_file: run 'supabase link' first" >&2; exit 1; }
ref="$(tr -d '[:space:]' < "$ref_file")"
: "${SUPABASE_ACCESS_TOKEN:?SUPABASE_ACCESS_TOKEN is not set}"

api="https://api.supabase.com/v1/projects/$ref/database/query"

query() {
    # $1: SQL. Prints the JSON answer; fails on an HTTP error.
    local body status out
    body="$(jq -n --arg q "$1" '{query: $q}')"
    out="$(mktemp)"
    status="$(curl -sS -o "$out" -w '%{http_code}' -X POST "$api" \
        -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
        -H 'Content-Type: application/json' \
        --data-binary "$body")"
    if [[ "$status" != 2* ]]; then
        echo "Management API answered $status:" >&2
        cat "$out" >&2
        rm -f "$out"
        return 1
    fi
    cat "$out"
    rm -f "$out"
}

# Committed or not, every migration file the branch adds over the base.
files="$( {
    git diff --name-only --diff-filter=A "$base"...HEAD -- supabase/migrations
    git diff --name-only --diff-filter=A HEAD -- supabase/migrations
    git ls-files --others --exclude-standard -- supabase/migrations
} | grep '\.sql$' | sort -u || true)"

if [[ -z "$files" ]]; then
    echo "No new migrations over $base."
    exit 0
fi

remote="$(query 'select version, name from supabase_migrations.schema_migrations')"

applied=()
skipped=()
for f in $files; do
    base_name="$(basename "$f" .sql)"
    version="${base_name%%_*}"
    name="${base_name#*_}"
    if jq -e --arg v "$version" 'any(.[]; .version == $v)' <<<"$remote" >/dev/null; then
        skipped+=("$base_name (already applied)")
        continue
    fi
    # Applied before under another version (the MCP's apply_migration stamps its own).
    other="$(jq -r --arg n "$name" '[.[] | select(.name == $n) | .version] | first // empty' <<<"$remote")"
    if [[ -n "$other" ]]; then
        skipped+=("$base_name (applied remotely as $other: rename the local file to match)")
        continue
    fi
    if (( dry )); then
        applied+=("$base_name (dry run)")
        continue
    fi
    sql="$(cat "$f")"
    query "begin;
$sql
;
insert into supabase_migrations.schema_migrations (version, name) values ('$version', '$name');
commit;" >/dev/null || { echo "Failed on $f: nothing after it was applied." >&2; exit 1; }
    applied+=("$base_name")
done

echo "Hosted project $ref:"
for a in "${applied[@]+"${applied[@]}"}"; do echo "  applied  $a"; done
for s in "${skipped[@]+"${skipped[@]}"}"; do echo "  skipped  $s"; done

if (( ! dry )) && supabase status >/dev/null 2>&1; then
    echo "Local stack:"
    supabase migration up --local 2>&1 | grep -viE 'new version|recommend updating' | tail -2 | sed 's/^/  /'
fi
