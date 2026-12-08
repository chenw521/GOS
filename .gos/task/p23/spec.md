# Spec: P23 release toolchain — gate the release path before publicize

> **Date**: 2026-12-08 | **Level**: Lv3 | **Status**: Draft (post red team)

## Goal

Close the four release-path gaps before the package goes public: seed()
TOCTOU hardening in gitseed, a fully gated `gos changelog promote`
subcommand participating in the changelog lock (retiring the ungated
helper script), release-day semantics for the changelog obligation
predicate, and a verify-and-prune pass over the npm files manifest.

## Motivation

The release path currently promotes through `scripts/release-promote.sh`
(consumed by this repo's own release workflow), which carries no semver
syntax gate, no tag==package.json gate and no changelog lock — the exact
debt recorded under concerns [4b55189d]. The seed writer has two proven
TOCTOU windows (a third-party file created inside the window is silently
overwritten while the verdict reports `created`; a symlink dest is
silently followed), the changelog obligation predicate structurally
fails on release day in the file-shape scenario, and the npm tarball
ships a file no consumer can reach (`.opencode/plugins/`) while `main`
points at it. Each gap carries a concerns row; none has a designed cure.

## Requirements (R-NN)

- **R-01**: Gate the release path before publicize: gitseed seed() TOCTOU
  hardening, release-promote semver gate plus changelog-lock
  participation, explicit release-day lint rule so promoteUnreleased does
  not structurally fail same-day obligations, verify-and-prune the npm
  files concern. (auto from intent)
- **R-02**: `gos changelog promote <tag>` exists as a CLI subcommand,
  state-free (no active-task gate, no summary resolution), carrying the
  full precondition gate: official-semver syntax verdict on the argv tag
  (shared grammar, see R-03); tag == package.json version when
  package.json exists, named `no-package-json` reason when it does not;
  ordering above the newest section; non-empty [Unreleased]; per-bullet
  validateEntry on every [Unreleased] entry (promote may not launder
  entries into the lint-exempt zone); rejection of multi-[Unreleased]
  documents; distinct `changelog-missing` / `no-header` / `no-unreleased`
  reasons. `--dry-run` runs the gate read-only with no lock; a real
  promote writes under the changelog lock (bounded wait, then die with
  the holder pid). Idempotence: tag == newest section ∧ [Unreleased]
  empty ∧ section dated today ⇒ green no-op (`already-promoted`).
- **R-03**: The semver verdict has one implementation in changelog-core:
  an anchored official-semver grammar function (leading zeros rejected,
  build metadata accepted or rejected — one choice, stated) consumed by
  both the promote command and scripts/release-validate.sh; `compareTag`
  remains ordering-only. The promote command writes the canonical tag
  form into the heading (strips the leading v/V; uppercase V is rejected
  at the gate, never silently normalized). Golden tag cases (prerelease,
  build metadata, leading zero, uppercase V) pin accept/reject on both
  consumers.
- **R-04**: The shared obligation predicate's noBaseText branch accepts a
  release-day record: Unreleased nonempty OR the newest version section
  dated today with at least one entry (today passed in as an opts
  argument, sourced from `utcToday()` at every call site; the leg is
  taskRefs-insensitive, matching the current file-shape semantics; a
  failing verdict quotes the section date it saw). The git-shape
  newest-section leg tightens from heading novelty to bullet novelty: at
  least one de-stamped bullet whose text is absent from base — a hand
  crafted section recycling base bullets no longer satisfies a batch.
- **R-05**: seed() gains an isFile gate (non-regular dests fail closed
  with a named reason), containment validation on every dest (nearest
  existing ancestor realpath must stay inside root; `..` segments
  rejected — parent-dir symlinks cannot escape the repo), and an
  exclusive-write create path: direct `wx` open on the dest, write,
  fsync (create-time atomic visibility is yielded by contract; the
  atomicity contract text narrows to the overwrite/.gos-bak path);
  EEXIST re-enters the conflict ladder from a fresh lstat (never a
  blind retry through writeAtomicText); the failure path cleans its own
  debris. The skippedDetail reason closed set grows with named reasons;
  the brownfield five-state consumer and the reason-set test migrate in
  the same batch.
- **R-06**: package.json files drops `.opencode/plugins/` and the
  explicit README.md entry; census flips `.opencode/plugins` to
  npm:false while `README.md` stays npm:true (npm's README auto-include
  keeps it in the tarball — only the redundant declaration is removed);
  `main` moves to `bin/gos.cjs` in the same batch together with a
  require.main guard making `require()` side-effect free; concerns
  closeouts cite hash anchors [0c347a67] [cc928b96] [e1224c44]
  [4b55189d], never row positions.
- **R-07**: The release workflow template fills the validate job (pinned
  scoped invocation `npx -y @chenw521/gos@<pinned> changelog promote
  <tag> --dry-run` — the bare name `gos` is a third-party package) and
  the promote job (real promote, job-level `contents: write`, env
  indirection for the tag input, commit+push of CHANGELOG.md, then the
  GitHub Release — mirroring this repo's own release.yml pattern);
  publish stays an annotated stub.
- **R-08**: `scripts/release-promote.sh` becomes a pure delegation shell
  (`exec node bin/gos.cjs changelog promote "$@"`), so this repo's
  release workflow keeps its entry point while gaining the full gate and
  the lock; concerns [4b55189d] closes with the migration. `.github/
  RELEASE.md` corrects its script path reference and rewrites the
  promote section onto the subcommand.

## Observable Truths (T-NN)

- **T1**: `gos changelog promote vX.Y.Z --dry-run` verifies the full gate
  without writing; every gate failure exits non-zero with its named
  English reason and CHANGELOG.md is untouched.
- **T2**: After a real promote, [Unreleased] bullets sit under
  `## [<tag>] - <today>` in canonical tag form with stamps stripped; the
  read-modify-write ran under the changelog lock; re-running promote on
  the same tag reads `already-promoted` and exits 0.
- **T3**: After a promote, the same-day non-git-tree obligation run of
  `gos gate all` / `gos archive` passes — `unreleased-nonempty` no longer
  fires while the newest section carries today's date.
- **T4**: A third-party file appearing inside the seed create window is
  no longer overwritten (EEXIST sends it down the conflict ladder) and a
  symlink dest — leaf or parent component — is skipped with a named
  reason instead of being followed or escaping root.
- **T5**: `npm pack --dry-run` manifest carries no `.opencode/plugins/`;
  the files array carries neither element; README.md remains in the
  tarball via auto-include with census npm:true unchanged;
  `require('@chenw521/gos')` resolves `bin/gos.cjs` with zero side
  effects; `bash test/pack-check.sh` is green.
- **T6**: The rendered release template's validate job runs the pinned
  `npx -y @chenw521/gos@<pinned> ... --dry-run` line with env-indirected
  tag input; the promote job carries contents:write plus commit-push;
  the publish job remains a stub; workflow-lint renders the template and
  lints it like any workflow.
- **T7**: Sandbox verdict cross-examination: release-validate.sh and the
  changelog-core grammar function return identical verdicts on the
  golden tag cases (behavioral proof, no source-grep assertion — the
  7868f7a7 exemption list is not extended).

## Truth → assertion home map

| Truth | Home |
|:--|:--|
| T1, T2 | changelog CLI section tests (new promote cases beside the T54 add/lint family) |
| T3 | sandbox case: non-git tree, promote then gate all + archive ship ritual same-day |
| T4 | T77 seed family extension: symlink leaf, symlink parent, EEXIST ladder re-entry, debris check |
| T5 | test/pack-check.sh (census-1) + new zero-side-effect require() assertion |
| T6 | workflow-lint extension: render templates/git/node/release.yml.tpl, lint, assert the three job contracts |
| T7 | sandbox cross-examination script: shared golden cases through both consumers |

## Approach

### Selected Approach

Converge on the node side: changelog-core gains the semver grammar
function, the promote command gate legs, and the release-day +
bullet-novelty legs of the obligation predicate. task/changelog.cjs
gains the promote subcommand. fsio gains `writeExclusiveText`; seed()
re-cuts create and read paths onto it with containment validation.
package.json/census migrate in one batch with the require.main guard.
The workflow template fills two of three jobs from the pinned subcommand
invocation; the helper script becomes a delegation shell.

### Alternatives (Rejected)

- ~~Bash promote script paired with release-validate.sh~~: widens the
  acknowledged comparator drift into the lock and path layers (D-154).
- ~~Release-day rule as a lint rule~~: lint is format-only and
  clock-free by design; it is not on the failure path (D-155).
- ~~Full double-write window closure in seed()~~: the .gos-bak bottom
  line already bounds the residual window; re-verification changes
  semantics not outcomes (D-156).
- ~~Keep plugins shipped with docs~~: no consumption path exists under
  node_modules installs; guidance would point at air (D-157).
- ~~Bare `npx gos` in the template~~: `gos` on the npm registry is an
  unrelated third-party package (v1.0.2); only the scoped name may be
  invoked (red team round 1, finding 1).

## Design Decisions (D-NN)

### D-154: Release promote lands as a `gos changelog promote` subcommand on one node source

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| gos subcommand (chosen) | lock/resolver/validators all live node-side; comparator drift already self-declared; the existing helper script is ungated and lockless | single source, zero drift; family semantics add\|lint\|promote; lock participation free; the ungated script retires into a delegation shell | bash comparator must converge too or drift survives | changelog family, template promote step, release-day flow, scripts/release-promote.sh |
| standalone bash script | pairs with release-validate.sh | symmetric with existing script shape | lock/resolver duplicated cross-language; promoteUnreleased is already a node pure function | one new script + a wider drift surface |
| subcommand + thin wrapper | CI without local gos needs a shell entry | dual entry covers CI | one more file face; wrapper is an npx alias | GA-5 template step if npx proves insufficient |

why-not: standalone bash script — turns the acknowledged comparator drift
into lock and path drift; subcommand + thin wrapper — one more file face
until a real consumer proves npx insufficient.
recommendation: gos subcommand — conditional: the existing helper script
becomes a pure delegation shell so the self-repo workflow keeps its
entry point (R-08).
deepen: any option — ask for another dig round.

### D-155: Release-day obligation lives in the shared predicate via an opts today leg

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| predicate today leg (chosen) | file-shape is the only structural gap (git-shape cured by b3421e2, proven by sandbox run) | minimal fix in one predicate; concerns row closable | 3 call sites migrate in the same batch | gate non-git branch, archive ship ritual, future CI legs |
| lint rule | intent wording says "lint rule" | literal wording match | lint is format-only, clock-free, off the failure path | changes the lint family contract |
| caller-side special case | gap is non-git only | zero core change | one semantics copied three times | every future call site |

why-not: lint rule — breaks the clock-free contract for wording's sake;
caller special case — three copies of one semantics invite drift.
recommendation: predicate leg — conditional: today arrives as an opts
argument sourced from utcToday(); the leg demands at least one entry in
the dated section so an empty hand-dated section cannot satisfy it;
failing verdicts quote the section date.
deepen: any option — ask for another dig round.

### D-156: seed() TOCTOU hardening: isFile gate, containment, exclusive-write create path

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A+B closure (chosen) | create window proven: silent overwrite + dishonest verdict; read window: symlinks silently followed; parent-dir symlinks escape root | both windows closed; verdict honest; directory variant degrades gracefully; containment blocks escapes | new fsio primitive; create-time atomic visibility yielded by contract; reason set grows (brownfield five-state assertions migrate) | seed consumers: brownfield/init/CI master-consistency |
| read-side minimal patch | symlink hole is the only proven damage | smallest diff | proven silent data loss in the create window survives; parent-dir escapes survive | same consumers, windows 1 and escape unguarded |
| full closure incl. double-write | window 3: read→confirm third-party edit lost | theoretically complete | bak already bounds it; re-verification changes semantics not outcomes | none |

why-not: read-side minimal patch — the proven silent overwrite is an
incident breeder; full closure incl. double-write — ceremonial code
beyond the bak bottom line.
recommendation: A+B — conditional: the new primitive lands beside
writeAtomicText in fsio as direct wx-on-dest; EEXIST re-enters the
ladder from a fresh lstat; containment validation covers every dest
including caller-supplied files maps; the reason set and brownfield
assertions migrate together; the residual double-write window stays
named in the contract text.
deepen: any option — ask for another dig round.

### D-157: npm files prunes `.opencode/plugins` (manifest and census); README.md keeps auto-include; `main` moves with a require guard

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| prune plugins + de-declare README (chosen) | plugins has no npm consumption path; npm includes README automatically so the explicit entry is redundant, not removable content | tarball loses one dead file; census-1 stays green (README remains npm:true); two stale concerns close | files/census/main/guard migrate in one batch | npm payload honesty, pack-check census, concerns ledger |
| keep + document | assumes npm users hand-link the plugin | covers an imagined scenario | hosts cannot discover node_modules paths; guidance points at air | a consumption path that does not exist |
| closeout only | concerns closure is owed anyway | zero regression risk | dead weight ships in every tarball; 0c347a67 ages another layer | none |

why-not: keep + document — documenting an unreachable path is a false
promise; closeout only — keeps proven dead weight in the payload;
flipping README.md to npm:false — contradicts the npm auto-include rule
and turns census-1 permanently red (red team rounds 1-3, unanimous).
recommendation: prune — conditional: census labels, the main move and
the require.main guard migrate in one batch; pack-check green before
closeout.
deepen: any option — ask for another dig round.

### D-158: The release template fills validate and promote via the promote subcommand; publish stays a stub

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| fill validate+promote (chosen) | scripts/ never ships to user repos, so CI gates arrive only via npx gos; the self-repo release.yml already demonstrates the write-back pattern | template runs; gate single-sourced; publish honestly blank | promote command implements gate+write+dry-run; template needs contents:write and pinned scoped npx | D-154 command design, release-day CI flow |
| template untouched | this phase's theme is gating, not CI | smallest scope | one more task owed before publicize; TODO template keeps shipping | a follow-up task |
| fill all three jobs | assumes a standard npm build chain | looks complete | oversteps: build chains and NPM_TOKEN are user-repo facts | every user repo's publish surface |

why-not: template untouched — a TODO template contradicts "gate the
release path before publicize"; fill all three jobs — publish machinery
belongs to the user repo.
recommendation: fill validate+promote — conditional: the gate is built
into the promote command (--dry-run reuse); the invocation pins the
scoped package at a fixed version; the tag input travels through an env
indirection; the promote job commits the changelog back before creating
the release (mirroring the self-repo release.yml pattern).
deepen: any option — ask for another dig round.

## Scope

### In Scope

- `bin/lib/ops/changelog-core.cjs`: shared semver grammar verdict
  function, promote gate legs, obligation-predicate today leg and
  bullet-novelty tightening.
- `bin/lib/task/changelog.cjs`: `promote` subcommand (state-free gate +
  locked write + `--dry-run` + idempotent no-op).
- `scripts/release-validate.sh`: consumes the shared grammar verdict.
- `scripts/release-promote.sh`: becomes a pure delegation shell (R-08).
- `bin/lib/core/fsio.cjs`: `writeExclusiveText` primitive (direct
  wx-on-dest, debris-free failure path).
- `bin/lib/ops/gitseed.cjs`: isFile gate, containment validation,
  exclusive-write create path, skippedDetail reason set; brownfield
  five-state consumer migration.
- `bin/gos.cjs`: require.main guard (R-06 companion).
- `package.json` (files, main), `census.json` (plugins npm:false,
  README note update).
- `templates/git/node/release.yml.tpl`: validate + promote job fill
  (pinned scoped npx, env indirection, contents:write, commit-back).
- gate.cjs non-git branch + archive.cjs ship ritual: pass
  `utcToday()`-sourced today.
- concerns closeouts by hash anchor: [0c347a67] [cc928b96] [e1224c44]
  [4b55189d].
- `.github/RELEASE.md`: script path fix + promote section rewrite.

### Out of Scope

- The npm publish step itself (build chain, NPM_TOKEN) — user-repo
  facts.
- The package-name switch back to `get-organized-system` (concerns
  [1a03dc0a], open-source launch checklist — separate concern).
- Tag-push trigger enablement in the release template (commented
  option stays commented).
- Retroactive promotion of historic CHANGELOG sections.
- The residual read→confirm double-write window in seed() (bounded by
  .gos-bak; named in the contract, not closed — D-156).

## Deferred Ideas

- DI-1: A `scripts/release-promote.sh` wrapper removal (delete the shell
  entirely and repoint the self-repo workflow at npx), if a reviewer
  rules the delegation shell redundant ([when: first post-ship review of
  the release workflow]).
- DI-2: Publish-job templating per ecosystem (python/pypi sibling), if
  GOS gains non-node seeded workflows ([when: a non-node seed layer
  lands]).

## Red Team Record (Lv2+ mandatory before user approval)

| Round | Perspective | Findings | Dispositions (A/AP/R-with-facts/D) |
|:---|:---|:---|:---|
| 1 | misuse/safety | 13 (3 Major headline: bare `npx gos` is a third-party package; main move executes the CLI on require; README npm:false vs census-1) | A: pinned scoped invocation + require.main guard + README stays npm:true (folded into R-02/R-06/R-07). A: env indirection for tag input (R-07). A: containment validation closes parent-dir symlink escape (R-05). A: bullet-novelty tightening kills the recycled-bullet false-green (R-04). A: promote gate adds per-bullet validateEntry (R-02). A: hash-anchor concerns citations (R-06). A: named no-package-json reason + state-free promote (R-02). A: golden-tag convergence deltas acknowledged (R-03). AP: CI lock boundary — per-worktree lock declared; cross-runner concurrency guarded by the workflow DAG plus the SHA-consistency assertion, stated in R-07. |
| 2 | edge/exception | 12 (1 Critical: README census-1 permanent red; 9 Major: require side effects, semver convergence flip, false-green section branch, non-idempotent promote, wx semantics, symlink parents, template write-back, CI gate death on missing state, UTC midnight) | A: same as round-1 folds (README, guard, grammar golden cases, canonical heading form, idempotent no-op, direct wx-on-dest, containment, state-free promote). A: UTC midnight — today stays strict utcToday(); failing verdict quotes the section date so the message diagnoses the boundary instead of misdirecting (AP on the yesterday-leg proposal: widening to yesterday would green a stale day; rejected with facts). A: multi-[Unreleased] rejection + three-way missing/header reason split (R-02). |
| 3 | completeness | 10 (2 Critical: README conflict; live promote path scripts/release-promote.sh + self-repo release.yml missed by the spec) | A: motivation corrected — the ungated helper script and its workflow consumer are the debt (verified: scripts/release-promote.sh:45, .github/workflows/release.yml:86,97); R-08 adds the delegation shell and concerns [4b55189d] closure. A: concerns rows 20/22 join the closeout set by hash anchor. A: truth→home map added; T6's home is a workflow-lint render extension; T7 becomes behavioral cross-examination (7868f7a7 exemption list not extended). A: RELEASE.md drift folded into R-08. A: deferred ideas gain trigger conditions. A: writeExclusiveText debris-free failure path pinned (R-05). |

> Disposition key: ACCEPT(design change landed) / ACCEPT-PARTIAL /
> REJECT(factual counter-evidence cited) / DEFER(to DI-n).
> Verdict line: converged (a zero-finding round) or escalated-to-user.
> Verdict: rounds 1-3 converged into the R-NN folds above; no finding
> required user escalation — every Critical was verified against the
> repo (release-promote.sh exists and is consumed; npm view gos = 1.0.2;
> bin/gos.cjs bare main() call; npm README auto-include) before its
> disposition.

## Risks

- Reason-set growth ripples into brownfield five-state assertions →
  migrate assertions in the same batch as the set; the sole closed-set
  consumer (bin/lib/ops/brownfield.cjs) treats unknown reasons as
  report-only, so orderings fail loud not silent (R-05).
- The today leg could mask a genuinely empty release if a section is
  dated today by hand → the leg demands at least one entry in the dated
  section, and the git-shape path independently demands bullet novelty
  against base after R-04's tightening (R-04).
- files/census/main drift if migrated separately → one batch, pack-check
  as the joint gate (R-06).
- Semver convergence flips existing tag verdicts in either direction →
  golden tag cases pin the grammar choice before the script switches
  over; deltas are stated, not silent (R-03).
- The delegation shell changes release-promote exit codes → the shell is
  a pure exec; the self-repo workflow treats non-zero as failure either
  way, and the named reasons replace the old prose (R-08).
