---
name: stage-pr
description: Split this repo's uncommitted changes into grouped commits, run the checks, apply new Supabase migrations to the hosted project and the local stack, push the branch and open a PR to stage. With --prod it also merges that PR, opens the stage → main release PR and merges it. Use for "/stage-pr", "commit this and open a PR", "ship it to stage", "/stage-pr --prod", "release this to main".
---

# Commit, migrate, PR to stage (and `--prod` to main)

Arguments: `--prod` (also release to main). Anything else is a hint for the branch name or
PR title.

The whole run is one request: when the user types `/stage-pr`, don't stop to ask before each
step. Stop and report only when a step fails or something below says to ask.

Never push to `stage` or `main` directly (`git push origin stage|main`). Both move only by
merging PRs with `gh pr merge`.

## 1. Branch

```bash
git fetch -q origin
git status --short --branch
```

- On `stage` or `main` with changes: cut a branch that carries them,
  `git checkout -b <type>/<short-name>` (type from the change: `feat`, `fix`, `chore`,
  `docs`, `refactor`). Don't pull first: the working tree has changes.
- On a feature branch: stay. If it's behind `origin/stage`, merge `origin/stage` in after
  committing (step 3), never rebase a pushed branch.
- Nothing to commit and nothing unpushed: say so and stop (`--prod` still goes on to step 6
  if `origin/stage` is ahead of `origin/main`).

## 2. Group the changes

Read every change before committing it:

```bash
git status --short
git diff --stat
git diff                       # tracked files
git ls-files --others --exclude-standard   # new files: read each one
```

Group them by [references/commit-grouping.md](references/commit-grouping.md): one commit per
change a reviewer would read on its own, migrations with the code that calls them, skills and
agents in their own `CHORE:` commit, cross-cutting CHANGELOG / CLAUDE.md edits in a last
`DOCS:` commit. Leave secrets and scratch files unstaged (the list is in the reference).

If `CHANGELOG.md` doesn't mention a user-facing change, add a line under Unreleased before
committing (the project's CLAUDE.md asks for it).

## 3. Check, then commit

Run the checks once on the whole working tree before the first commit (Node 22: `source
~/.nvm/nvm.sh && nvm use 22.18.0`):

```bash
npm run lint          # fixes what it can; re-read the diff if it changed files
npm run type-check
npm run test
```

A failure the change caused: fix it, then go on. A failure that was already on `stage`
(check with `git stash` only if unsure, and pop it straight after): say so in the PR body and
go on. A failure you can't fix: stop and report it with the output.

Commit each group with `git add <paths>` and `git commit -F -` (message format in the
reference, ending with the session's attribution line). Then `git status --short` must show
only the files you chose to leave out.

## 4. Migrations

```bash
.claude/skills/stage-pr/scripts/apply-migrations.sh --dry-run   # what's new over origin/stage
.claude/skills/stage-pr/scripts/apply-migrations.sh
```

It applies each new migration to the hosted project in one transaction with its
`schema_migrations` row under the local version (no rename needed), skips ones already there,
then runs `supabase migration up --local` if the local stack is up.

- "Invalid access token": the Keychain token expired. Stop and tell the user to make a new
  one at supabase.com/dashboard/account/tokens and store it with
  `security add-generic-password -U -a "$USER" -s SUPABASE_ACCESS_TOKEN -w '<token>'`.
- "applied remotely as <version>": `git mv` the local file to that version, commit it as
  `CHORE: Match migration version to the hosted project`.
- A migration fails remotely: nothing after it was applied. Stop and report the error; don't
  edit an applied migration, write a new one.
- Changed files in `supabase/functions/`: don't deploy them here. List them in the report and
  the PR body as "Edge Function changed, not redeployed".

## 5. Push and open the PR to stage

```bash
git push -u origin HEAD
gh pr list --head "$(git branch --show-current)" --state open --json number,url
```

An open PR for the branch already: push updates it; edit its body if the summary changed
(`gh pr edit <n> --body-file -`). Otherwise create it with the feature template in
[references/pr-bodies.md](references/pr-bodies.md):

```bash
gh pr create --base stage --title "<title>" --body-file - <<'MD'
...
MD
```

Without `--prod`, report the PR URL, the commits (subject lines), the migrations applied and
anything left unstaged, and stop.

## 6. `--prod`: merge to stage, release to main

Only with `--prod`.

1. Wait for the PR's checks if it has any: `gh pr checks <n> --watch --fail-fast`. A failed
   check stops the run (report it; don't merge).
2. Merge into stage the way the repo does (merge commits):
   `gh pr merge <n> --merge`. Conflicts: merge `origin/stage` into the branch, resolve, rerun
   step 3's checks, push, try again; stop and ask if a conflict isn't clearly mechanical.
3. List what the release carries:
   `.claude/skills/stage-pr/scripts/release-prs.sh`. Empty means main already has everything:
   say so and stop.
4. Run the migrations script against main as the base, to catch anything on stage that the
   hosted project still lacks:
   `.claude/skills/stage-pr/scripts/apply-migrations.sh origin/main`.
5. Open the release PR (title and body from the release template; reuse an open stage → main
   PR if there is one, updating its title and body):
   `gh pr create --base main --head stage --title "Release: stage to main (…)" --body-file -`
6. Wait for its checks as in 1, then `gh pr merge <n> --merge`.
7. Bring the local branches up to date: `git checkout stage && git pull -q`, and leave the
   feature branch in place (the user deletes branches).

Report both PR URLs, that main now has the release, and the migrations applied.

## Report

Short, in plain words: the branch, each commit's subject, the migrations applied (hosted and
local) or "no migrations", files left out and why, the PR URL(s), and anything that failed or
wasn't checked.
