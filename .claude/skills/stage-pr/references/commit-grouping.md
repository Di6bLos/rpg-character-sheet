# Grouping changes into commits

One commit per change a reviewer would read on its own. A commit must build and pass lint by
itself: never split a file from the code that needs it.

## Message format

The repo's history uses `TYPE: Sentence in the imperative or as a title`, no scope:

- `FEAT:` a new feature or player-visible behaviour
- `FIX:` a bug fix
- `REFACTOR:` same behaviour, different code
- `DOCS:` CHANGELOG, CLAUDE.md, README, comments only
- `CHORE:` tooling, config, `.claude/` skills and agents, dependencies
- `TEST:` tests or fixtures only
- `STYLE:` formatting only

Body (optional): a short paragraph of what and why when the subject isn't enough. End every
message with the attribution line from the session's system reminder, after a blank line.
Pass the message with a heredoc:

```bash
git commit -F - <<'MSG'
FEAT: Players can leave a campaign they joined

Co-Authored-By: ...
MSG
```

## What goes together

| Files                                                             | Goes with                                                        |
| ----------------------------------------------------------------- | ---------------------------------------------------------------- |
| `supabase/migrations/*.sql`                                       | the store / composable / page that calls the new RPC or column   |
| `types/*.ts` changes                                              | the code that needed the type                                    |
| `tests/*` for a feature                                           | that feature's commit (a test-only change is its own `TEST:`)    |
| `tests/fixtures/**` golden tables                                 | the rules change that moved them                                 |
| `data/**/generated/*.json`                                        | the generator change (`scripts/*-data.ts`) that produced them    |
| `CHANGELOG.md`, `CLAUDE.md` lines about a feature                 | that feature's commit, when the lines are about one feature only |
| `CHANGELOG.md`, `CLAUDE.md` covering several commits              | one `DOCS:` commit last                                          |
| `.claude/skills/**`, `.claude/agents/**`                          | a `CHORE:` commit of their own                                   |
| `assets/styles/**`, `components/ui/**` shared changes             | the feature that needed them, unless they stand alone            |
| Formatting-only churn in files the change doesn't otherwise touch | a `STYLE:` commit, or drop it if it came from a tool by accident |

When a file holds hunks of two changes, stage hunks by patch file, not with `git add -p`
(interactive flags aren't available):

```bash
git diff -- path/file.ts > /tmp/full.patch   # edit a copy down to the hunks for commit 1
git apply --cached /tmp/commit1.patch
```

If that gets fiddly, keep the file in the commit it mostly belongs to and say so in the body.

## Never commit

`.env*`, `supabase/functions/.env`, `.local/**`, `.playwright-mcp/**`, screenshots, scratch
files, `.claude/settings.local.json`, anything with a key or token. Leave them unstaged and
name them in the report.
