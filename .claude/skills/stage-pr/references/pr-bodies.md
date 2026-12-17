# PR bodies

Match the repo's past PRs (`gh pr view 150`, `gh pr view 151`). Plain words, what changed for
the players and GMs first, then the code-level notes a reviewer needs.

## Feature PR (branch → stage)

Title: the main commit's subject (`FEAT: Players can leave a campaign they joined`). With
several unrelated commits, a title naming the main one and "and …".

```markdown
## Summary

- **<Feature>**: what a player or GM can now do, and where.
- Code notes a reviewer needs (new RPC, new table, shared component changed).
- Migration `<file>.sql` is **already applied to the hosted project**. ← or "No migrations."

## Test plan

- [x] `npm run test`, type-check, lint
- [x] <what was exercised: RPC in a rolled-back transaction, browser smoke test on dev:local …>
- [ ] <anything not checked, said plainly>

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

Only tick what was actually run in this session or recorded as run earlier in it.

## Release PR (stage → main, `--prod`)

Title: `Release: stage to main (<short list of the features>)`.

```markdown
## Summary

- **<Feature>** (#<n>): one line.
- …

All migrations in this release are already applied to the hosted project, through `<last migration file name without .sql>`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```
