# Scripts

- `apply-migrations.sh [base-ref] [--dry-run]`: applies the migrations the branch adds over `base-ref` (default `origin/stage`) to the hosted project through the Management API, each with its `schema_migrations` row under the local version, then to the local stack if it runs. Skips ones already applied, and flags ones applied under another version.
- `release-prs.sh`: the PRs merged into `stage` that `main` lacks, for the release PR.
