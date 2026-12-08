# Release Process

Maintainer-facing operations guide for releasing GOS. This documents what
IS — the automation lives in `.github/workflows/release.yml`,
`scripts/release-validate.sh`, and `scripts/release-promote.sh` (a thin
delegation shell, see "Changelog promote" below); nothing here overrides
them. End-user
documentation stays in the top-level `README.md` / `README.zh-CN.md`.

## Workflow stages (release.yml)

Releases are **manual dispatch only** (GitHub Actions
`workflow_dispatch`, input: `tag`) — a single-person human gate ahead of
every irreversible action. Three ordered stages:

1. **validate** — every precondition must pass before anything runs:
   semver tag shape, `tag == package.json version`, tag above the newest
   CHANGELOG version, non-empty `[Unreleased]`, working npm credentials
   (`scripts/release-validate.sh`). The exact rules are enforced by code;
   this table is a map, not the law.
2. **publish** — `npm publish` (irreversible) with the version already
   validated to equal the tag.
3. **promote** — only after a successful publish: `gos changelog
   promote <tag>` folds `[Unreleased]` into the version section (see
   "Changelog promote" below), then the workflow commits `CHANGELOG.md`,
   renders the manual top region of the release body via
   `gos changelog notes <tag>` (see "Release notes" below), and creates
   the GitHub Release with `--generate-notes`.

Irreversible actions always run last, so a failed validation can never
leave a half-released state behind. Between stages the workflow re-pins
the commit SHA, so a stage cannot silently run against a moving ref.

## Tag discipline

- Tags are `vX.Y.Z` (exact semver), must equal `package.json` `version`,
  and must sort above the newest version section already in
  `CHANGELOG.md`.
- `[Unreleased]` must be non-empty at validate time — the change record
  is part of the delivery, not an afterthought (changelog lint's
  same-day obligation enforces this during development; ship gate
  blocks otherwise).
- Version bumps are deliberate commits (`version` chore), not drive-by
  edits.

## npm publish

- Publishes to **registry.npmjs.org** as the scoped package
  `@chenw521/gos` — the registry itself moved from the GitHub
  Packages private beta to npmjs; `publishConfig`
  points at npmjs and `.npmrc` is deliberately not tracked.
- Credentials come from the `NPM_TOKEN` secret; validate runs a real
  credential check (`npm whoami` class) before anything irreversible.
- Scoped packages default to restricted access; public visibility is an
  explicit access decision at publish/afterwards, aligned with the
  publicize milestone (branch-protection and access rulings parked
  under the publicize trigger, concern 98c5d641).

## Changelog promote

The promote stage delegates to `gos changelog promote <tag>`;
`scripts/release-promote.sh` is a thin entry point that execs exactly
that subcommand, so the workflow's `RELEASE_TAG` argument passes through
unchanged. The subcommand is the gate — promote has no separate
validation step:

- Preconditions are enforced as named failure reasons (all non-zero
  exits): `changelog-missing`, `no-header`, `no-unreleased`,
  `multi-unreleased`, `invalid-tag` (semver rejection),
  `version-rollback`, `nothing-to-release`, `invalid-entry`,
  `no-package-json`, `package-version-mismatch`.
- `--dry-run` runs the same ladder read-only — no lock taken, nothing
  written — for checking a tag (e.g. in CI) without promoting.
- A real promote re-reads and re-gates under the dedicated changelog
  lock, so a file changed while waiting is re-verified before the
  write.
- Re-promoting a tag whose section is already the newest, dated today,
  with `[Unreleased]` empty is an idempotent no-op (`already-promoted`,
  exit 0).

The subcommand only edits `CHANGELOG.md`; the git commit of the promote
and the GitHub Release creation belong to the release workflow. There
are no root overrides: the subcommand resolves the changelog root
itself.

## Release notes

The release body has two halves. The manual top region is rendered by
`gos changelog notes <tag>`: an optional descriptive headline, curated
`⭐ Highlights`, `📝 Other changes` with `🐛 Bug fixes` / `🧰
Enhancements` sub-groups, and a previous-release line. GitHub auto notes
(`gh release create --generate-notes`) append the grouped PR listing and
the Full Changelog link below it.

- **Headline and highlights are drafted by the `release-notes` agent
  skill before the workflow dispatch** — that pre-dispatch moment is the
  skill's trigger. The skill works under a hard evidence protocol (every
  quote is an exact substring of the section's bullet text, every cited
  PR resolved via `gh` in the drafting session) and presents candidates
  for human selection; the chosen values ride the workflow's `headline`,
  `highlights`, and `prev-url-prefix` dispatch inputs (all optional —
  absent inputs omit their blocks).
- The PR grouping comes from `.github/release.yml` (categories keyed on
  the `enhancement` and `bug` labels with a catch-all). The file is a
  seeded asset, bootstrap-if-missing: a repo that already owns one keeps
  its own copy.
- The renderer is read-only and fail-closed: it never edits the
  changelog, and a section-shape problem (missing section, duplicate
  tag, malformed headline, unresolvable highlights token) exits non-zero
  with a named reason instead of feeding a broken body to
  `gh release create`.

## Benchmark pinning (dormant)

The external task-suite benchmark is currently retired and being
rebuilt (see README "Benchmark in progress"). **No live pinning
obligation exists today.** When the benchmark returns, each release
must re-sync the benchmark's pinned GOS version+SHA, and a history
rewrite (as in ) additionally requires grepping the benchmark
repo for cross-repository SHA references before force-pushing. The rule
is recorded here so the obligation revives with the benchmark.

## Rollback & concurrency

- `release-<ref>` has `cancel-in-progress: true`: a second dispatch on
  the same ref cancels a running one. A run cancelled **between publish
  and promote** leaves exactly the half-released state the stage
  ordering tries to prevent — npm has the version, `CHANGELOG.md` does
  not. Recovery: run `gos changelog promote <tag>` manually
  (the same gate the workflow uses), then commit `CHANGELOG.md` and
  create the GitHub Release, rather than re-dispatching.
- `npm unpublish` is limited (72h window, and only if no dependents);
  treat publish as irreversible in practice. A bad release is fixed by
  a patch release, not by unpublish.
- The GitHub Release body regenerates from the CHANGELOG section plus the
  dispatch inputs (headline/highlights/prev-url-prefix) — re-editing the
  release after the fact is safe; the CHANGELOG commit is the source of
  truth.
