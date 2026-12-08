# Plan: P23 release toolchain — gate the release path before publicize

> **Date**: 2026-12-08 | **Based on spec**: .gos/task/p23/spec.md

## Requirement ID note

State registers this task's requirements as R-01 (umbrella) and R-40..R-46;
the spec numbers the same seven bodies R-02..R-08. Covers tags below use the
state IDs (the bidirectional gate resolves against state.requirements):
R-40=promote subcommand, R-41=semver verdict, R-42=obligation predicate,
R-43=seed hardening, R-44=npm files/main, R-45=template fill, R-46=delegation
shell.

## Decision Inventory

- [x] D-154: promote as `gos changelog promote` subcommand on one node source → T6, T8, T10
- [x] D-155: release-day obligation lives in the shared predicate via an opts today leg → T3, T7
- [x] D-156: seed() TOCTOU hardening (isFile gate, containment, exclusive-write create) → T1, T5
- [x] D-157: npm files prunes `.opencode/plugins`, README de-declared, `main` moves with require guard → T4
- [x] D-158: release template fills validate+promote via the subcommand; publish stays a stub → T9

## Requirement Claims

- [x] R-01: umbrella — gate the release path before publicize → T11, T12 (satisfied through its R-40..R-46 decomposition)
- [x] R-40: `gos changelog promote <tag>` state-free subcommand with full gate → T6, T11
- [x] R-41: semver verdict one implementation in changelog-core, both consumers → T2, T8
- [x] R-42: obligation predicate today leg + bullet-novelty tightening → T3, T7
- [x] R-43: seed() isFile gate, containment, exclusive-write create path → T1, T5
- [x] R-44: files drops plugins + explicit README; main moves with require.main guard → T4
- [x] R-45: release template fills validate + promote jobs → T9
- [x] R-46: release-promote.sh pure delegation shell + RELEASE.md rewrite → T10

## Patterns to Follow

- Section tests: `test/sections/T<n>-<name>.test.sh` with a `# gos-map:fn …`
  header (template: test/sections/T77-gitseed-neveroverwrite.test.sh); next
  free numbers are T144+.
- Core edits stay English-only, no AI-process artifacts; comments describe
  WHAT the code does (see AGENTS.md Code Style).
- No two tasks in one wave own the same file (lessons be49bdd4 parallel-wave
  in-flight-file sweep, f44c8122 shared-TESTBASE race): changelog-core.cjs
  and T53 are owned by exactly one task per wave.
- seed() skippedDetail reasons are a closed set; the sole consumer
  (bin/lib/ops/brownfield.cjs) treats unknown reasons as report-only — grow
  the set and migrate assertions in the same batch.
- The changelog family mutates under its own lock
  (ops/changelog-core acquire/release); lint is format-only and clock-free.
- Write-class subcommands declare themselves in the nav registry
  (bin/lib/nav/registry-consts.cjs SUBCLASS_OVERRIDES) and in the state.cjs
  command table — undeclared writers are invisible to help and fail the
  registry self-check.

## Execution Waves

### Wave 1 (parallel, no dependencies)

#### T1: fsio writeExclusiveText primitive
- **Covers**: D-156, R-43
- **Files**: bin/lib/core/fsio.cjs
- **Read first**: bin/lib/core/fsio.cjs (writeAtomicText, line ~257), bin/lib/ops/gitseed.cjs (seed create/overwrite paths, lines ~275-293)
- **Approach**: direct `wx` open on the dest, write, fsync, close; EEXIST
  propagates to the caller (never retried internally); the failure path
  removes its own debris (no temp litter). Export beside writeAtomicText.
- **Done when**: `grep -n "function writeExclusiveText" bin/lib/core/fsio.cjs` matches AND the export list contains it AND `node bin/gos.cjs section run changelog` still exits 0 (fsio is shared — no regression)
- **Depends on**: none

#### T2: changelog-core anchored official-semver grammar verdict
- **Covers**: D-154, R-41
- **Files**: bin/lib/ops/changelog-core.cjs, test/sections/T53-changelog-core.test.sh
- **Read first**: bin/lib/ops/changelog-core.cjs (compareTag, promoteUnreleased), scripts/release-validate.sh (the bash comparator being converged, SEMVER_RE at :47)
- **Approach**: one grammar function `isOfficialSemver(tag)` (anchored
  regex): leading zeros rejected in every numeric part, prerelease and
  build metadata accepted, uppercase `V` prefix rejected (only lowercase
  `v` stripped by callers). Stated choice: build metadata ACCEPTED.
  Golden tag cases (prerelease, build metadata, leading zero, uppercase V)
  pin accept/reject in T53 under S-series check IDs. `compareTag`
  untouched (ordering-only).
- **Done when**: `grep -n "isOfficialSemver" bin/lib/ops/changelog-core.cjs` matches AND `grep -c "check('S" test/sections/T53-changelog-core.test.sh` is ≥ 4 AND `bash test/sections/T53-changelog-core.test.sh` passes
- **Depends on**: none

#### T4: npm files/census/main batch with require.main guard
- **Covers**: D-157, R-44
- **Files**: package.json, census.json, bin/gos.cjs, test/pack-check.sh
- **Read first**: package.json (files/main), census.json (rows `.opencode/plugins`, `README.md`), bin/gos.cjs (bare main() call), test/pack-check.sh
- **Approach**: files drops `.opencode/plugins/` and `README.md` only —
  `.opencode/commands/` STAYS in files; main → `bin/gos.cjs`; census flips
  `.opencode/plugins` to npm:false while README.md stays npm:true
  (auto-include note updated); bin/gos.cjs gains a
  `require.main === module` guard so `require('@chenw521/gos')` is
  side-effect free. pack-check gains a zero-side-effect require()
  assertion (spawn node -e require, assert no stdout/exit 0).
- **Done when**: `npm pack --dry-run` manifest carries no `.opencode/plugins/` path (`.opencode/commands/` remains) AND `grep -n "require.main" bin/gos.cjs` matches AND `bash test/pack-check.sh` is green
- **Depends on**: none

### Wave 2 (depends on Wave 1)

#### T3: obligation predicate today leg + bullet-novelty tightening
- **Covers**: D-155, R-42
- **Files**: bin/lib/ops/changelog-core.cjs, test/sections/T53-changelog-core.test.sh, test/sections/T109-changelog-structural.test.sh
- **Read first**: bin/lib/ops/changelog-core.cjs (batchAddsChangelogRecord, line ~411), test/sections/T109-changelog-structural.test.sh (B4 case, lines ~134-137)
- **Approach**: noBaseText branch gains `opts.today`: ok also when the
  newest version section is dated today AND holds ≥1 entry (taskRefs-
  insensitive); a failing today-verdict quotes the section date it saw.
  Git-shape newest-section leg tightens from heading novelty to bullet
  novelty: a recycled-base bullet under a new heading no longer counts —
  this flips T109's B4 fixture (HEAD_PROMOTED recycles de-stamped base
  bullets) from green to red by design, so T109 migrates in the same
  task: the fixture gains one genuinely-new bullet so B4 keeps proving
  "honest promote satisfies the leg" while the recycled-bullet shape gets
  its own red assertion. Pure: today arrives as an argument, never a
  clock call.
- **Done when**: `grep -n "opts.today" bin/lib/ops/changelog-core.cjs` matches AND T53 adds: same-day dated section green, empty hand-dated section red, recycled-bullet section red AND `bash test/sections/T53-changelog-core.test.sh` passes AND `bash test/sections/T109-changelog-structural.test.sh` passes with the migrated B4
- **Depends on**: T2

#### T5: seed() hardening — isFile gate, containment, exclusive create
- **Covers**: D-156, R-43
- **Files**: bin/lib/ops/gitseed.cjs, bin/lib/ops/brownfield.cjs, test/sections/T77-gitseed-neveroverwrite.test.sh, test/sections/T56-init-git.test.sh
- **Read first**: bin/lib/ops/gitseed.cjs (seed, askConflict, skip reason set), bin/lib/core/fsio.cjs (writeExclusiveText from T1), bin/lib/ops/brownfield.cjs (skippedDetail consumer, line ~402), test/sections/T77-gitseed-neveroverwrite.test.sh (reason closed set)
- **Approach**: non-regular dest (lstat isFile) fails closed with a named
  reason; every dest (incl. caller-supplied files maps) passes containment
  — nearest existing ancestor realpath stays inside root, `..` segments
  rejected; create path re-cuts onto writeExclusiveText with EEXIST
  re-entering the conflict ladder from a fresh lstat (never a blind
  retry); skippedDetail closed set grows with named reasons; brownfield
  five-state assertions migrate in the same batch; contract text narrows
  atomicity to the overwrite/.gos-bak path and names the residual
  double-write window.
- **Done when**: T77 extension passes: symlink leaf skipped with named reason, symlink parent dest skipped (no escape), injected third-party create goes down the EEXIST ladder (verdict honest), no debris AND `bash test/sections/T77-gitseed-neveroverwrite.test.sh` green AND `bash test/sections/T6-brownfield.test.sh` green
- **Depends on**: T1

#### T6: `gos changelog promote` subcommand
- **Covers**: D-154, R-40
- **Files**: bin/lib/task/changelog.cjs, bin/lib/nav/registry-consts.cjs, bin/lib/core/state.cjs, test/sections/T144-changelog-promote.test.sh, test/sections/T46-module-structure.test.sh, .gos/ai-trace-whitelist.json, .gos/codebase/edge-baseline.json, .gos/codebase/network.md
- **Read first**: bin/lib/task/changelog.cjs (cmdChangelog dispatch, add lock pattern), bin/lib/ops/changelog-core.cjs (promoteUnreleased, isOfficialSemver from T2, lock helpers), bin/lib/nav/registry-consts.cjs (SUBCLASS_OVERRIDES), bin/lib/core/state.cjs (changelog entry, ~1552), test/sections/T63-cli-wiring.test.sh (registry pin)
- **Cross-cutting riders on this task**: the module-structure fn baseline
  (T46) moves with the batch's new functions; the ai-trace whitelist
  re-pins frozen-string lines shifted by the wave insertions; the
  codebase edge baseline and network views refresh through `gos map
  scan` as the functions land.
- **Approach**: state-free dispatch (no active-task gate, no summary
  resolution). Gate order with the idempotence short-circuit placed
  explicitly: changelog missing / no-header / no-unreleased (distinct
  reasons) → multi-[Unreleased] rejected → argv tag through
  isOfficialSemver (uppercase V rejected, never normalized) → canonical
  heading form (leading v stripped) → IDEMPOTENCE SHORT-CIRCUIT: tag ==
  newest section ∧ [Unreleased] empty ∧ section dated today ⇒
  `already-promoted` exit 0, BEFORE the ordering leg (compareTag treats
  equality as rollback, so an ordering-first layout would make the
  idempotent case unreachable) → ordering leg rejects strictly-lower tags
  only → non-empty [Unreleased] → per-bullet validateEntry on every
  [Unreleased] entry → tag == package.json version when package.json
  exists (named `no-package-json` reason when absent). `--dry-run`:
  read-only gate, no lock. Real promote: bounded-wait lock,
  promoteUnreleased write, release lock. Registry: SUBCLASS_OVERRIDES
  gains `'changelog.promote': 'write'`; state.cjs changelog entry gains
  the promote subs/flags/next lines in the same batch (T63 pins this
  table — run it as the regression surface).
- **Done when**: T144 passes: every gate failure exits non-zero with its named reason and leaves CHANGELOG.md untouched; real promote writes the canonical section with stamps stripped; re-run reads `already-promoted` exit 0; dry-run takes no lock AND `grep -n "changelog.promote" bin/lib/nav/registry-consts.cjs` matches AND `bash test/sections/T63-cli-wiring.test.sh` stays green
- **Depends on**: T2

#### T8: release-validate.sh consumes the shared grammar verdict
- **Covers**: D-154, R-41
- **Files**: scripts/release-validate.sh, test/sections/T146-semver-cross-exam.test.sh
- **Read first**: scripts/release-validate.sh (POSIX ERE semver block, lines ~46-52, SEMVER_RE at :47), bin/lib/ops/changelog-core.cjs (isOfficialSemver from T2)
- **Approach**: the bash ERE block is deleted and replaced by a node call
  into changelog-core's grammar function (same verdict source as the
  promote command — comparator drift closed at the syntax layer). T146
  drives the golden tag cases through BOTH consumers (script + grammar
  function) and asserts identical verdicts — behavioral proof, no
  source-grep assertion; the 7868f7a7 exemption list is not extended.
- **Done when**: `grep -n "isOfficialSemver\|changelog-core" scripts/release-validate.sh` matches AND `! grep -q "SEMVER_RE" scripts/release-validate.sh` holds (the ERE comparator is really gone, not just shadowed) AND `bash test/sections/T146-semver-cross-exam.test.sh` passes with identical verdicts on all golden cases
- **Depends on**: T2

### Wave 3 (depends on Wave 2)

#### T7: predicate call-site migration — gate + archive pass today
- **Covers**: D-155, R-42
- **Files**: bin/lib/ops/gate.cjs, bin/lib/task/archive.cjs
- **Read first**: bin/lib/ops/gate.cjs (changelogObligationLeg, line ~756; non-git file-shape branch ~802), bin/lib/task/archive.cjs (ship ritual calls, lines ~323-357)
- **Approach**: the non-git file-shape branch (gate.cjs ~802) and the two
  archive.cjs file-shape call sites (~330, ~353) pass
  `{ today: clcore.utcToday() }` alongside existing refsOpts; the third
  archive site (~357) is git-shape — passing today there is harmless and
  keeps the call sites uniform. Failure lines quote the section date.
- **Done when**: `grep -n "utcToday()" bin/lib/ops/gate.cjs` and `grep -n "today:" bin/lib/task/archive.cjs` match the migrated sites AND `bash test/sections/T61-gate-wiring.test.sh` stays green
- **Depends on**: T3

#### T9: release template validate+promote fill + workflow-lint extension
- **Covers**: D-158, R-45
- **Files**: templates/git/node/release.yml.tpl, test/workflow-lint.sh
- **Read first**: templates/git/node/release.yml.tpl, .github/workflows/release.yml (self-repo write-back pattern), bin/lib/task/changelog.cjs (promote CLI surface from T6)
- **Approach**: validate job runs `npx -y @chenw521/gos@<pinned> changelog
  promote $GOS_RELEASE_TAG --dry-run` with the tag passed through an env
  indirection (`GOS_RELEASE_TAG: ${{ inputs.tag }}`); promote job: real
  promote, job-level `contents: write`, commit+push CHANGELOG.md, then the
  GitHub Release; publish stays an annotated stub. workflow-lint renders
  the template and lints it like any workflow, asserting the three job
  contracts (pinned scoped invocation, contents:write + commit-back,
  stubbed publish).
- **Done when**: `grep -n "@chenw521/gos@" templates/git/node/release.yml.tpl` matches (bare `npx gos` absent) AND `grep -n "contents: write" templates/git/node/release.yml.tpl` matches AND `bash test/workflow-lint.sh` passes with the render+lint extension green
- **Depends on**: T6

#### T10: delegation shell + RELEASE.md rewrite
- **Covers**: D-154, R-46
- **Files**: scripts/release-promote.sh, .github/RELEASE.md
- **Read first**: scripts/release-promote.sh (current inline node heredoc, GOS_SELF_ROOT/GOS_RELEASE_ROOT overrides), .github/RELEASE.md (script path reference + promote section)
- **Approach**: the script shrinks to a pure delegation shell
  (`exec node bin/gos.cjs changelog promote "$@"`). The old
  GOS_SELF_ROOT/GOS_RELEASE_ROOT override capability is explicitly
  ABANDONED — the subcommand resolves the changelog through its own root
  resolver and there is no consumer of cross-root promotion; RELEASE.md
  deletes the override section (not "kept where it still applies") and
  rewrites the promote section onto the subcommand, with the gate's named
  reasons replacing the old prose.
- **Done when**: `grep -c "exec node bin/gos.cjs changelog promote" scripts/release-promote.sh` returns 1 AND `bash scripts/release-promote.sh v999.0.0 --dry-run` exits with a named reason (wiring proof, run in a sandbox checkout) AND `grep -n "changelog promote" .github/RELEASE.md` matches
- **Depends on**: T6

### Wave 4 (depends on Wave 3)

#### T11: sandbox same-day release-day obligation case
- **Covers**: D-155, R-40, R-01
- **Files**: test/sections/T145-release-day-obligation.test.sh
- **Read first**: bin/lib/ops/gate.cjs (non-git file-shape branch), bin/lib/task/changelog.cjs (promote from T6)
- **Approach**: non-git sandbox tree seeded with a CHANGELOG carrying
  [Unreleased] bullets AND a package.json with `version: 0.1.0` (the
  promote gate refuses without it via the `no-package-json` reason — the
  fixture must satisfy that leg). Run `gos changelog promote v0.1.0`
  (real), then `gos gate all` and the archive ship ritual the same day —
  `unreleased-nonempty` no longer fires while the newest section carries
  today's date; the empty [Unreleased]-plus-today-section case stays
  green; a stale-dated section (yesterday) still fails with the quoted
  date.
- **Done when**: `bash test/sections/T145-release-day-obligation.test.sh` passes all three branches (promote→gate green, hand-dated-empty red, stale-date red)
- **Depends on**: T6, T7

#### T12: concerns closeouts by hash anchor
- **Covers**: R-01, R-42, R-43, R-44, R-46
- The closeout lands in .gos/concerns.md, a machine-local untracked
  ledger outside `git diff`'s reach; no tracked artifact exists, so this
  task declares no Files and the diff-hit leg correctly skips it.
- **Read first**: .gos/concerns.md (rows [0c347a67], [cc928b96], [e1224c44], [4b55189d])
- **Approach**: close the four rows citing hash anchors, never row
  positions; each closeout names the cure (seed hardening, release-day
  predicate leg + promote subcommand, npm files prune, delegation shell).
  Run only after T4/T5/T7/T10 are all green.
- **Done when**: `grep -c "\[2026" .gos/concerns.md` drops by 4 AND `bash test/sections/T23-concerns.test.sh` stays green
- **Depends on**: T4, T5, T7, T10

## Observable Truths

### T-01: dry-run gate is read-only and named
- **Expected**: `gos changelog promote <tag> --dry-run` verifies the full gate without writing; every failure exits non-zero with its named English reason; CHANGELOG.md untouched
- **Verify**: T144 cases — corrupt tag / empty [Unreleased] / rollback tag each exit non-zero, file mtime+bytes unchanged

### T-02: real promote writes canonical section, locked, idempotent
- **Expected**: [Unreleased] bullets sit under `## [<tag>] - <today>` in canonical form, stamps stripped; write ran under the changelog lock; re-run reads `already-promoted`, exit 0
- **Verify**: T144 promote→re-promote sequence, second exit 0

### T-03: release-day obligation passes after promote
- **Expected**: non-git tree, promote then `gos gate all` / archive ship ritual same day — `unreleased-nonempty` no longer fires
- **Verify**: `bash test/sections/T145-release-day-obligation.test.sh`

### T-04: seed TOCTOU windows closed
- **Expected**: third-party file inside the create window goes down the EEXIST conflict ladder (never overwritten, honest verdict); symlink dest — leaf or parent — skipped with a named reason, no root escape
- **Verify**: `bash test/sections/T77-gitseed-neveroverwrite.test.sh` extension cases

### T-05: npm payload honest, require side-effect free
- **Expected**: pack manifest carries no `.opencode/plugins/`; files array carries neither dropped element; README.md still in tarball via auto-include; `require('@chenw521/gos')` resolves bin/gos.cjs with zero side effects
- **Verify**: `npm pack --dry-run` output + `bash test/pack-check.sh` green

### T-06: release template lints with filled jobs
- **Expected**: validate job runs pinned scoped npx dry-run with env-indirected tag; promote job carries contents:write + commit-push; publish stays a stub
- **Verify**: `bash test/workflow-lint.sh` render+lint extension

### T-07: semver verdicts identical across consumers
- **Expected**: release-validate.sh and changelog-core grammar return identical verdicts on the golden tag cases
- **Verify**: `bash test/sections/T146-semver-cross-exam.test.sh`

## Red Team Round 4 (plan-attack) record

Independent subagent attack on wave deps / interface docking / untestable
done-when; 11 findings (3 Critical / 4 Major / 4 Minor), all ACCEPTED with
evidence verified in-repo before folding:

| # | Sev | Finding → plan change |
|:--|:--|:--|
| 1 | Critical | T9 (dep T6) sat in the "parallel" Wave 2 → moved to Wave 3 |
| 2 | Critical | T3's bullet-novelty flip breaks T109 B4 with no owner → T109 added to T3 Files with fixture migration |
| 3 | Critical | T4 done-when "no `.opencode/` path" unpassable (`.opencode/commands/` stays) → narrowed to `.opencode/plugins/` |
| 4 | Major | Idempotence unreachable if ordering leg runs first (compareTag treats equality as rollback) → T6 approach pins the short-circuit before ordering |
| 5 | Major | T2+T3 same-wave same-file (changelog-core.cjs, T53) vs lessons be49bdd4/f44c8122 → T3 moved to Wave 2, depends T2; waves now W1=T1,T2,T4 · W2=T3,T5,T6,T8 · W3=T7,T9,T10 · W4=T11,T12 |
| 6 | Major | Promote undeclared in nav registry (registry-consts.cjs SUBCLASS_OVERRIDES + state.cjs subs) → both files added to T6, T63 pinned as regression surface |
| 7 | Major | T8 done-when already satisfied today (`changelog-core` string pre-exists at release-validate.sh:44) → added `! grep -q SEMVER_RE` reverse criterion |
| 8 | Minor | T7 said "all three archive sites" are file-shape — only two are → wording fixed |
| 9 | Minor | Delegation shell silently drops GOS_SELF_ROOT/GOS_RELEASE_ROOT overrides → T10 states the abandonment; RELEASE.md deletes the section |
| 10 | Minor | T11 fixture lacks package.json — promote gate would die on `no-package-json` → fixture seeds version 0.1.0 |
| 11 | Minor | T2 "≥4 golden assertions" had no executable grep → pinned to S-series check IDs (`grep -c "check('S" ≥ 4`) |

## Risks

- Reason-set growth ripples into brownfield five-state assertions → T5
  migrates the assertions in the same batch; unknown reasons fail loud
  (report-only), never silent.
- The today leg masking a genuinely empty release → the leg demands ≥1
  entry in the dated section; T11 asserts the empty hand-dated section
  stays red.
- files/census/main drift if migrated separately → one batch (T4),
  pack-check as the joint gate.
- Semver convergence flips existing tag verdicts → golden cases pin the
  grammar before the script switches (T2 before T8); deltas stated.
- Delegation shell changes release-promote exit codes → pure exec; the
  self-repo workflow treats non-zero as failure either way; T10 wiring
  proof confirms named reasons surface.
