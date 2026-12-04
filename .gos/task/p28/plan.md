# Plan: P28 — quick-fix batch 2: thirteen daily-friction papercuts

> **Date**: 2026-12-02 | **Based on spec**: .gos/task/p28/spec.md

Twenty tasks in five waves: the thirteen spec decisions plus two
plan-time discoveries (T19 — the auto wave driver could not enter BUILD on
this phase-claimed task; found at the first `auto run`, fixed before wave
1 because the loop needs it to start; T20 — three small papercuts surfaced
by the same run, folded in at wave 3). Every task is one vertical slice of
one decision. Wave membership is file-disjoint: no two tasks in the same
wave edit the same file (parallel executors share one worktree). `gate.cjs`
is touched by five tasks (T1, T8, T12, T15, T17) and therefore appears
once per wave; `commit.cjs` by two (T16, T17); `init.cjs` by one per wave
(T9, T16); the locale tables by three (T4, T11, T16); `state.cjs` COMMANDS
/ enums by three (T4, T11, T14); `status.cjs` by two (T12, T16); `help.cjs`
by two (T14, T16); `config.cjs` by two (T10, T20); `phase.cjs` by two
(T11, T20). The design-bearing remainder of the same run — the over-broad
`rm -rf /` deny entry, the missing held-wave clear verb, out-of-repo
evidence and store cleanup — is tracked outside this batch as #99, #100
and #101.

## Wave Protocol (main-session owned — workers never touch these)

Three shared files break wave disjointness and are owned by the main
session at wave boundaries, never by a parallel worker:

1. `test/sections/T46-module-structure.test.sh` pins the scanned file set,
   `fnTotal`, `arrowsTotal` and per-file `fnDist`. After each wave's
   workers return, the main session recalibrates EXPECT for the wave's
   function deltas (appending the drift note), runs
   `bash test/run-sections.sh T46`, and only then commits the wave.
2. `test/run-sections.sh` is the harness every worker runs sections
   through (bash reads scripts incrementally). Its one edit —
   `export GOS_HEADLESS_CONFIRM=1` beside the `GOS_HEADLESS=1` anchor —
   is landed by the main session BEFORE wave 1 dispatch (no concurrent
   section run exists then; old code ignores the variable, so landing it
   early is a no-op) and is DECLARED under T18 so the diff-hit gate sees
   it. Workers never edit the runner; T18 verifies the line is present.
3. `census.json` / `bash test/pack-check.sh`: pack-check flags every
   untracked (`??`) file under a `git:true` census entry, so it is
   evaluated by the main session after `git add` of the wave's declared
   files, never inside a worker. New source/test files inherit their
   top-level census entry (`bin`, `test`) — no census edit is expected.
4. After wave 5 aggregation the main session runs the full suite once
   (`bash test/run-sections.sh`) and diagnoses any red section from
   `.gos/cache/section-runs/<ts>.log` + `run-manifest.json`.
5. The hook master copy correction (`hooks/pre-push.sh`: replace
   `CI gates the merge` with `subject pre-checked by the squash lint`)
   is a main-session commit AFTER `commit ship` and BEFORE the pull
   request — `hooks/**` is never a task file (the plan validator refuses
   it as a tampering surface, so it cannot be declared for the diff-hit
   gate), and every prior `hooks/*.sh` edit landed exactly this way: a
   standalone branch commit squash-merged by the PR, which makes it part
   of the same change on main. Then refresh the installed copy with
   `node bin/gos.cjs setup --commitlint`.

## Decision Inventory

- [x] D-141: post-freeze decisions exempt the forged-anchor leg → T1
- [x] D-142: `decision defer` verb + deferred-aware coverage consumers and displays → T4, T12
- [x] D-143: glob matcher brace expansion + directory prefix (shared matcher, plan-Files dialect) → T2, T8
- [x] D-144: requirement claim mirrors project-only rows; commit-plan Covers↔requirements leg → T17
- [x] D-145: replay materializes the cited artifact; manual branch refuses up front → T6
- [x] D-146: forbid layer store exclusion, ERE dialect tiers, exit-aware grep → T15
- [x] D-147: `gos push` composes with the pre-push guard via scoped env → T5
- [x] D-148: machine-local zone seed + tracked-ness-respecting add guard → T9, T13
- [x] D-149: model routing projection (adapter family, session dedup, warning) → T7, T10
- [x] D-150: router matrix structural Lv4 gate + risk-primacy banding → T3
- [x] D-151: headless intent gate (default unconfirmed, advance enforcement, opt-in env) → T16, T18
- [x] D-152: phase claim per-phase level storage + advisory → T11
- [x] D-153: init coding form registered in the help registry → T14

## Requirement Claims

- [x] R-01: thirteen daily-friction papercuts (umbrella intent) → T1–T20 (T19: the auto wave driver's phase-claimed spec path defect; T20: model-id heuristics, paused-run detail line, claimed-state path pinning — both found at the first auto run)
- [x] R-36 / R-39: gate/commit class (#86 #84 #83 #77 #74 #73 #72) → T1, T2, T5, T6, T8, T13, T15, T17
- [x] R-37: routing class (#85 #82) → T3, T7, T10
- [x] R-38: UX/workflow class (#76 #75 #97 #89) → T4, T11, T12, T14, T16, T18

## Patterns to Follow

- Module headers: `'use strict'`; sibling requires direct, cross-directory via `../core/index.cjs`; never destructure a require (T46); never introduce a require cycle — inject collaborators as function arguments when two modules need each other.
- Exports: `Object.assign(module.exports, {...})` in knowledge/core modules (siblings hold live references); `module.exports = {...}` only where the module is a leaf.
- Refusals: `core.die(...)` (exit 1) for CLI verbs; `core.gateFail(code, { verdict, evidence, fix })` for gate legs — `fix` built with `core.gateCmd(...)` when it names a command.
- User-facing copy for new verbs/advisories: en+zh locale keys (`bin/lib/core/locales/en.cjs`, `zh.cjs`) — zh is a translation layer; command tokens never embedded. Inline `console.log` strings already used by a function stay inline.
- Tests: bash sections `test/sections/T*.test.sh`, header `# gos-map:fn <file>#fn:<name>` / `# gos-map:cmd <verbs>`, helpers `assert_exit` / `assert_contains` / `assert_eq` from the runner, sandboxes under `$TESTBASE`, `trap '<teardown>' EXIT`. Run one section: `bash test/run-sections.sh <name-filter>`. Sections that must see a variable the runner exports use `env -u <VAR>`.
- Sandbox any global-file test with a fake HOME (`HOME=$T_DIR/home`) — never touch the real `~/.config`.
- No decision anchors, spec-section citations or task narrative in code comments; describe what the code does.

## Execution Waves

### Wave 1 (no dependencies, parallel)

#### T1: dig-closure forged leg exempts decisions born after the freeze
- **Covers**: D-141, R-39, R-36
- **Files**: bin/lib/ops/gate.cjs, test/sections/T122-dig-closure-floor.test.sh
- **Read first**: bin/lib/ops/gate.cjs (`digClosureFailures`, lines 2067–2151), test/sections/T122-dig-closure-floor.test.sh (part 2 forged cases)
- **Approach**: inside the forged leg (`if (frozenAt && d.dug_at > frozenAt)`) skip the failure when ALL hold: `born_at` is a string AND `born_at > frozenAt` (strict `>`) AND `knowledge.digObjectSha(d.dig) === d.dug_sha`. Only inside that leg (dug_at postdates the freeze, no `born_at`) add a new failure code `dig-closure-born-at-missing` — rows whose dug_at predates the freeze are untouched, so the existing T122 fixtures stay green. Pre-freeze decisions keep the strict forged check; the stamp-missing leg (`>=`) is untouched.
- **Done when**: `grep -n "dig-closure-born-at-missing" bin/lib/ops/gate.cjs` matches AND `bash test/run-sections.sh T122` passes with new legs: (a) born-after row with dug_at > frozen_at → no `dig-closure-forged-anchor`; (b) born-after row with swapped dig → `dig-closure-evidence-tampered`; (c) pre-freeze row with post-freeze dug_at → still forged; (d) post-freeze dug_at without born_at → `dig-closure-born-at-missing`; (e) pre-freeze dug_at without born_at → not the new code
- **Depends on**: none

#### T2: shared glob matcher gains single-level brace expansion and directory-prefix matching
- **Covers**: D-143, R-39, R-36
- **Files**: bin/lib/core/fsio.cjs, test/sections/T140-glob-matcher.test.sh
- **Read first**: bin/lib/core/fsio.cjs (`globToRegex`, line 319), bin/lib/ops/gate.cjs (`loadSemanticAllowlist` veto, lines 90–109)
- **Approach**: new exported `expandGlobBraces(g)` → `string[]`: one brace level (`{a,b}` → `a`, `b`); a brace inside another brace throws `nested brace groups are not supported`; more than 64 expanded patterns throws `brace expansion overflow` — no `overflow` return field, no literal fallback. `globToRegex(g)` calls it and converts a throw into `core.die(message)` (every consumer — allowlist, protect, diff-hit — fails closed through the one matcher), compiles each pattern to an anchored regex and matches when any does. Trailing `/` on the WHOLE entry compiles to a prefix match (`^dir/`); bare names stay exact. Export both.
- **Done when**: `grep -n "function expandGlobBraces" bin/lib/core/fsio.cjs` matches AND `bash test/run-sections.sh T140` passes: `bin/lib/nav/{help,status}.cjs` matches `bin/lib/nav/help.cjs` and `bin/lib/nav/status.cjs` and rejects `bin/lib/nav/other.cjs`; `bin/lib/core/` matches `bin/lib/core/fsio.cjs` and `bin/lib/core/locales/en.cjs`; `bin/lib/core` (no slash) does NOT match `bin/lib/core/fsio.cjs`; `**` still matches across `/`; `globToRegex('a{b{c,d}}')` and a 65-way group exit 1 with the two messages; `*.lock` keeps its old meaning
- **Depends on**: none

#### T3: router matrix — structural Lv4 gate, risk floor, size ceiling, priority chain
- **Covers**: D-150, R-37
- **Files**: skills/gos-router/reference/complexity-matrix.md, skills/gos-router/SKILL.md
- **Read first**: skills/gos-router/reference/complexity-matrix.md, skills/gos-router/SKILL.md (lines 60–99: the level card contract and the example card)
- **Approach**: matrix: state the objective (minimum ceremony under acceptable quality risk); the band table tops out at `15+ → Lv3` (no `23+` row, no Lv4 band row); remove the brownfield `+1`; add RISK FLOOR (High design decisions counted as undecided design points, or a shared surface bounded by cross-module consumption → at least Lv3) and SIZE CEILING (score built only from files/time/scope with Low design decisions and a fix type → at most Lv2); gray-area wording aligned (`1-2 gray areas` → Lv2, a second gray area upgrades to Lv3); explicit priority chain: USER-EXPLICIT INTENT > RISK FLOOR > SIZE CEILING > raw score; a three-profile self-check example (mechanical migration → Lv2; shared-surface small gate change → Lv3; new feature across modules with undecided design → Lv3); one sentence that Lv4 is a kind of work (multi-phase delivery needing a project container), not a score band. SKILL.md: rewrite the example card so the shared-surface option recommends Lv3 and the `why-not:`/`recommendation:` lines agree; keep the five-column contract.
- **Done when**: `grep -cE '^\| [0-9+-]+ \| Lv4' skills/gos-router/reference/complexity-matrix.md` = 0 AND `grep -c '15+' skills/gos-router/reference/complexity-matrix.md` ≥ 1 AND `grep -c 'RISK FLOOR' skills/gos-router/reference/complexity-matrix.md` ≥ 2 AND `grep -n 'recommendation: Lv3' skills/gos-router/SKILL.md` matches AND `grep -c 'self-check' skills/gos-router/reference/complexity-matrix.md` ≥ 1
- **Depends on**: none

#### T4: `gos decision defer` verb (coverage-scope removal) with `--to`, `--undo`
- **Covers**: D-142, R-38
- **Files**: bin/lib/knowledge/decisions.cjs, bin/lib/core/state.cjs, bin/lib/core/locales/en.cjs, bin/lib/core/locales/zh.cjs, test/sections/T142-decision-defer.test.sh
- **Read first**: bin/lib/knowledge/decisions.cjs (`amend`/`cover` guards, lines 345–406; usage, 469–476), bin/lib/core/state.cjs (`DECISION_STATUS` line 27, `validateDecision` line 63, `COMMANDS.decision` line 1404)
- **Approach**: `DECISION_STATUS` gains `'deferred'` and the validation error text renders the set instead of the hard-coded `open|covered|superseded` (a write-class `readState()` is fail-closed, so the first defer would otherwise lock the CLI out of the task). `defer <id> --to "<target>"` sets `status: 'deferred', defer_to, deferred_at` on the row (state and project when both hold it; the stateless repo lane defers project-only rows under the same guard). Refusals: not found; superseded; covered (a plan task already declares its Covers — re-plan first); archived-phase project-only row (the amend/cover guard). `--undo` restores `status: 'open'` and deletes `defer_to`/`deferred_at`; `cover` refuses a deferred row (revive via `--undo`). `printDecisionRows` shows deferred rows in the default list with Status `deferred`. Usage line and `COMMANDS.decision.subs` gain `defer`. Copy keys in en and zh.
- **Done when**: `grep -n "sub === 'defer'" bin/lib/knowledge/decisions.cjs` matches AND `grep -n "'deferred'" bin/lib/core/state.cjs` matches AND `grep -q "decision.deferred" bin/lib/core/locales/en.cjs` AND `grep -q "decision.deferred" bin/lib/core/locales/zh.cjs` AND `bash test/run-sections.sh T142` passes the verb legs: defer writes the three fields; `decision list` shows `deferred`; `--undo` restores; defer refuses superseded and covered rows; `cover` refuses a deferred row; archived-phase refusal; stateless lane; a subsequent write-class command still runs (schema accepts the row)
- **Depends on**: none

#### T5: `gos push` scopes `GOS_ALLOW_MAIN_PUSH=1` to the aggregate push child env
- **Covers**: D-147, R-39, R-36
- **Files**: bin/lib/ops/push.cjs, test/sections/T76-aggregate-push.test.sh
- **Read first**: bin/lib/ops/push.cjs (`gitOut`/`gitTry`, lines 87–100; the push call, line 221), test/sections/T76-aggregate-push.test.sh (line 286 carries the env by hand), hooks/pre-push.sh (lines 66–75, read-only context — the hook master copy correction is the main session's wave-1 boundary step, Wave Protocol item 5; `hooks/pre-push` is the gitignored install copy)
- **Approach**: `gitOut(argv, extraEnv)` composes `Object.assign({}, process.env, { LC_ALL, LANG }, extraEnv)` — never mutates `process.env`; `gitTry(argv, extraEnv)` threads it through. The push call passes `{ GOS_ALLOW_MAIN_PUSH: '1' }` and prints one audit line `… aggregate channel: GOS_ALLOW_MAIN_PUSH scoped to this push child only`. Regression case in T76 under `env -u GOS_ALLOW_MAIN_PUSH`: `gos push` on a hooked repo (hook installed from the tracked master, as T60/T76 already do) succeeds with no exported env and prints the audit line; keep one explicit raw-push case carrying the env for the hook's own path.
- **Done when**: `grep -n "GOS_ALLOW_MAIN_PUSH" bin/lib/ops/push.cjs` matches AND `bash test/run-sections.sh T76` passes including a case labelled `gos push succeeds on a hooked repo without a manually exported env` and one asserting the aggregate-channel audit line AND `bash test/run-sections.sh T60` still passes
- **Depends on**: none

#### T6: truth replay materializes the cited zone artifact; manual verify refuses a missing artifact up front
- **Covers**: D-145, R-39, R-36
- **Files**: bin/lib/knowledge/truth.cjs, test/sections/T86-truth-replay-surface.test.sh
- **Read first**: bin/lib/knowledge/truth.cjs (replay branch 93–146, manual branch 148–156, usage 177–183), bin/lib/core/state.cjs (`ARTIFACT_LOCAL_ZONES` 1010 — note it includes `.gos/archive/`, a census-audited zone; `artifactPathError` 1039–1058)
- **Approach**: a local `MATERIALIZE_ZONES = ['.gos/cache/', '.gos/logs/']` (archive excluded). Replay: when `--artifact` is given and the path is absent after the run and starts with a MATERIALIZE_ZONES prefix, write the captured stdout atomically (temp file in the same directory + rename, `mkdir -p` parent, temp unlinked on failure); refuse when an lstat at the path exists and is not a regular file (directory/symlink). Non-zone paths keep the existing refuse-up-front semantics. Manual branch: new lstat probe — a cited artifact that does not exist dies before validation with the cure text (write the file, or cite a cache/logs path and use `--replay`). Usage lines describe the auto-write.
- **Done when**: `grep -n "MATERIALIZE_ZONES" bin/lib/knowledge/truth.cjs` matches AND `bash test/run-sections.sh T86` passes with new legs: replay with `--artifact .gos/cache/out.txt` creates the file byte-equal to stdout, leaves no `*.tmp` sibling, and `gate truths` stays green; a directory at the cited path refuses; a non-zone absent path still refuses up front; manual verify with an absent artifact (zone and non-zone) exits 1 naming the missing path
- **Depends on**: none

#### T7: model projection adapter registry (opencode v1) rendered by `gos setup`, with the projection test
- **Covers**: D-149, R-37
- **Files**: bin/lib/ops/model-projection.cjs, bin/lib/ops/setup.cjs, test/sections/T141-model-projection.test.sh
- **Read first**: bin/lib/ops/setup.cjs (`detectPlatforms` 14–24, the code-reviewer auto-link 101–111, `cmdTeardown` 392–396), bin/lib/ops/config.cjs (`MODEL_PROFILES` 11–18, `module.exports =` at 310 — a reassignment, so a cycle yields half-built exports), bin/lib/ops/auto/adapters/registry.cjs (adapter registry precedent), skills/gos-review/agents/code-reviewer.md
- **Approach**: new module requiring only core (never config.cjs — config will require it in T10): `PROJECTION_ADAPTERS` (`opencode` only: agents dir = `<OPENCODE_CONFIG_DIR or ~/.config/opencode>/agents`), `detectProjectionHosts({ home, env })` by config-dir existence (no spawn probes), `projectionReachable(host)`, and `project({ home, env, skillsSrc, resolveModel })` where `resolveModel(agent) → { model, tier }` is INJECTED by setup.cjs (which already holds `sibConfig`) — the module stays leaf-shaped. For the `code-reviewer` agent: render the shipped master with `model: <resolved>` and a `<!-- gos:managed -->` marker line. Target absent → write; target is a regular file carrying the marker → re-render, printing `stale model` when the previous `model:` line differed; target is a SYMLINK pointing at the shipped master (the pre-projection install shape) → unlink, then render (product-owned, not user-owned); target is a regular file without the marker → never written, one notice. `cmdSetup` replaces the auto-link block with `project(...)`; hosts without an adapter print the unreachable notice. `cmdTeardown` unlinks marker-bearing rendered agent files. claude is announced unreachable. Create T141 with the projection legs (fake HOME + `OPENCODE_CONFIG_DIR`).
- **Done when**: `grep -n "gos:managed" bin/lib/ops/model-projection.cjs` matches AND `! grep -q "symlinkOrJunction(agentSrc" bin/lib/ops/setup.cjs` AND `! grep -q "require('./config.cjs')" bin/lib/ops/model-projection.cjs` AND `node -e "process.exit(require('./bin/lib/ops/model-projection.cjs').projectionReachable('claude')===false?0:1)"` exits 0 AND `bash test/run-sections.sh T141` passes under `HOME=$T141_DIR/home`: `setup` renders `agents/code-reviewer.md` with the marker and the strong model; a legacy symlink to the shipped master is replaced by the rendered file; a user-owned file (no marker) is byte-identical after re-run; a managed file with a stale model is re-rendered with the `stale model` line; `teardown` removes the managed file
- **Depends on**: none

#### T19: auto wave driver resolves phase-claimed spec paths (first auto BUILD on a claimed phase)
- **Covers**: R-01
- **Files**: bin/lib/ops/auto/workers.cjs, test/sections/T108-auto-wave-contracts.test.sh, test/sections/T46-module-structure.test.sh
- **Read first**: bin/lib/ops/auto/workers.cjs (`readStateJson` 954, `specPathIn` 961–969, `frozenDrift` 1100–1112, `entryFrozenProblem` 1283–1291), bin/lib/core/state.cjs (`currentTaskId` 866–880, `specPathOf` 917–922), test/sections/T108-auto-wave-contracts.test.sh (case map)
- **Approach**: landed by the main session BEFORE wave 1 — the loop cannot enter BUILD without it (the first `auto run` paused at entry with `spec sha mismatch — the spec file changed under the frozen spec_sha256` while the spec was byte-identical to the frozen hash). Root cause: `phase claim` never writes `spec_path`/`task_id` (identity derives from `phase_name`), and `specPathIn` consulted only those two fields — so every phase-claimed task resolved to `null` and read as a mismatch. Fix: `specPathIn` mirrors `core.currentTaskId` in place — `spec_path` wins, else `task_id`/`task.id`, else the phase code from `phase_name` under the whitelist regex, else the `task_head` prefix — and the convention path is `<root>/.gos/task/<id>/spec.md` (the old `task/<id>` branch lacked the `.gos/` segment). Regression case in T108: a phase-claimed state with a matching `spec_sha256` → `frozenDrift` null; a tampered spec → the mismatch verdict; a `task_head`-only state resolves too. T46 EXPECT drift declared for the wave driver's function delta.
- **Done when**: `grep -n "phase_name" bin/lib/ops/auto/workers.cjs` matches inside `specPathIn` AND `bash test/run-sections.sh T108` passes with the phase-claimed case AND `bash test/run-sections.sh T46` passes
- **Depends on**: none

### Wave 2 (depends on Wave 1)

#### T8: veto-on-expanded patterns; brace-aware plan-Files splitting; consumer legs
- **Covers**: D-143, R-39, R-36
- **Files**: bin/lib/ops/gate.cjs, bin/lib/task/plansnap.cjs, test/sections/T140-glob-matcher.test.sh
- **Read first**: bin/lib/ops/gate.cjs (`loadSemanticAllowlist` 90–109, protect loop 1257–1260), bin/lib/task/plansnap.cjs (the two `split(',')` sites, lines 44 and 74), bin/lib/core/fsio.cjs (`expandGlobBraces`, `globToRegex`)
- **Approach**: veto predicate in `loadSemanticAllowlist`, evaluated on every expanded pattern: (i) the legacy exact literals `**`, `*`, `/*`; (ii) a probe-set catch-all test — a pattern whose regex matches `a`, `a/b` AND `a/b/c` is too broad. The die message names the offending expanded pattern. plansnap.cjs: plan `Files:` entries split on commas OUTSIDE braces only, so `{help,status}` groups survive into task.files (the plan-Files dialect matches the matcher's). Pin the incidental positive side effect: a protect rule matching a renamed porcelain line (`R  old -> new`) still matches.
- **Done when**: `grep -n "expandGlobBraces" bin/lib/ops/gate.cjs` matches AND `bash test/run-sections.sh T140` passes the consumer legs: allowlist entry `{*,**}` dies as too broad (expanded `**`); `src/{a,b}/**` passes; `backend/{a,b}/**` protect rule matches `backend/a/x.cjs`; `bin/lib/core/` plan Files entry declares `bin/lib/core/new.cjs`; a parsed plan task with Files `bin/lib/nav/{help,status}.cjs, bin/lib/core/` yields exactly two entries and diff-hit matches `bin/lib/nav/status.cjs`; rename porcelain leg
- **Depends on**: T2

#### T9: seed `cache/**` and `logs/**` into `.gos/.gitignore` (fresh init + brownfield append path)
- **Covers**: D-148, R-39, R-36
- **Files**: bin/lib/ops/gitseed.cjs, bin/lib/ops/brownfield.cjs, bin/lib/task/init.cjs, test/sections/T143-cache-zone-guard.test.sh
- **Read first**: bin/lib/ops/brownfield.cjs (`bfGitignoreHasLock` 220, classification 318, `.gos/.gitignore` block 478–512, `BF_GITIGNORE_TEXT` 105), bin/lib/ops/gitseed.cjs (already required by init.cjs — task→ops precedent), bin/lib/task/init.cjs (after `core.writeState(state)`, line 171)
- **Approach**: `GOSIGNORE_SEED_LINES = ['.lock', 'cache/**', 'logs/**']` (content-exclusion form, never a bare `cache/`) and `seedGitignoreLines(cur)` live in gitseed.cjs: append only missing lines, and skip `cache/**` / `logs/**` when any existing line touches that zone (negations included) so a later seed line can never flip a user negation. Fresh `init` writes the full text when `.gos/.gitignore` is absent. brownfield.cjs: `create` path writes the full text; the `has_lock` classification splits — file already carries both zone lines → `keptIdentical`; `.lock`-only → a new non-forced append via the helper (every existing repo gets the lines on its next brownfield run); the `no_lock + forced` repair path uses the helper. The advisory "cache zone not ignored" prints when the append was skipped.
- **Done when**: `grep -n "cache/\*\*" bin/lib/ops/gitseed.cjs` matches AND `bash test/run-sections.sh T143` passes the seed legs: fresh init writes the three lines; a `.lock`-only `.gos/.gitignore` gets `cache/**` and `logs/**` appended with `.lock` intact; a file carrying `!cache/keep.lock` keeps that line and gets no `cache/**`; brownfield `create` path writes all three lines
- **Depends on**: none

#### T10: `resolve-model` session dedup + unreachable-host warning; prompt and agent docs; resolve-model test legs
- **Covers**: D-149, R-37
- **Files**: bin/lib/ops/config.cjs, skills/gos-router/reference/tool-mapping.md, skills/gos-build/prompts/implementer.md, skills/gos-think/prompts/red-team-attacker.md, skills/gos-review/prompts/code-quality-reviewer.md, skills/gos-review/prompts/spec-reviewer.md, skills/gos-review/agents/code-reviewer.md, test/sections/T141-model-projection.test.sh
- **Read first**: bin/lib/ops/config.cjs (`probeModels` 163–183, `resolveSemanticTier`, `cmdResolveModel` 185–204), bin/lib/ops/model-projection.cjs, skills/gos-router/reference/tool-mapping.md (lines 20–23)
- **Approach**: `probeModels` reads the host default `model` field from the same opencode.json into `session` (replacing the hard-coded `null`), so the `different` tier excludes the session model. config.cjs requires model-projection.cjs at module top (one direction only). `cmdResolveModel` keeps the stdout JSON contract; when the resolved `model !== 'inherit'` and the tier is non-inherit and no projection adapter is reachable for the detected host, print one stderr line: `model routing unreachable on <host>: no projection adapter (opencode only) — in-session dispatch runs the session model`. tool-mapping.md and every resolve-model consumer prompt state that the `model:` line reaches dispatch only through the setup-rendered agent file; the shipped `code-reviewer.md` keeps `model: inherit` as the template default and its body says the installed copy is setup-rendered. Append the resolve-model legs to T141.
- **Done when**: `grep -n "raw.model" bin/lib/ops/config.cjs` matches AND `bash test/run-sections.sh T141` passes under `HOME=$T141_DIR/home`: with `model: prov/fast-1` in the fake opencode.json, `resolve-model checker` (team → different) returns a model ≠ `prov/fast-1`; with only `~/.claude` present, `resolve-model planner` prints the stderr warning and stdout stays valid JSON; on the opencode host the same command prints NO warning
- **Depends on**: T7

#### T11: `phase add/claim --level <0-3>` stored per phase; non-blocking advisory
- **Covers**: D-152, R-38
- **Files**: bin/lib/knowledge/phase.cjs, bin/lib/core/state.cjs, bin/lib/core/locales/en.cjs, bin/lib/core/locales/zh.cjs, skills/gos-project/SKILL.md, test/sections/T37-phase-ux.test.sh
- **Read first**: bin/lib/knowledge/phase.cjs (`add` 67–100, `claim` 183–285 — `extractRequirement(goal, 3)` at 258, usage 447–456), bin/lib/core/state.cjs (`COMMANDS.phase` flags 1418–1426)
- **Approach**: claim switches from `rest.find(a => !a.startsWith('--'))` to `decisions.decisionParseOpts(rest, ['--level'])` (today `--level 1 0` would read `1` as the phase index); `add` registers `--level` beside `--goal`. `--level` validates 0–3 independently of init's 0–4. `add` stores `level` on the phase row; `claim --level` overrides and persists the row's level; claim builds `core.defaultState(level ?? 3, goal)` and `extractRequirement(goal, level ?? 3)`. Without an explicit level anywhere, claim prints one advisory line (identical headless and interactive, print-only): default Lv3, override via `--level`, cites the router matrix path, names the Lv2 tradeoff (no PLAN/REVIEW; `decision add` refuses below Lv3). Locale keys in en and zh; `COMMANDS.phase` subs, `flags` (a `--level` entry beside `--force`/`--expect`) and the usage block gain `--level`; gos-project SKILL.md says the task runs at the phase's claimed depth.
- **Done when**: `grep -c "'--level'" bin/lib/knowledge/phase.cjs` ≥ 2 AND `grep -q "name: '--level'" bin/lib/core/state.cjs` AND `grep -q "phase.levelAdvisory" bin/lib/core/locales/en.cjs` AND `grep -q "phase.levelAdvisory" bin/lib/core/locales/zh.cjs` AND `bash test/run-sections.sh T37` passes: `phase add "P1: x" --goal g --level 1` persists `level: 1`; `phase claim 0` yields `state.level === 1` and `requirements[0].level === 1`; claim without a level prints the advisory and yields `state.level === 3`; `--level 4` exits 1; `phase claim --level 2 0` persists 2 on the row
- **Depends on**: none

### Wave 3 (depends on Wave 2)

#### T12: every coverage consumer and display skips deferred rows; defer-all floor
- **Covers**: D-142, R-38
- **Files**: bin/lib/ops/gate.cjs, bin/lib/nav/status.cjs, bin/lib/task/context.cjs, bin/lib/nav/cmds.cjs, test/sections/T142-decision-defer.test.sh
- **Read first**: bin/lib/ops/gate.cjs (`checkBidirectional` 44–88, coverage builtin 982–1008), bin/lib/nav/status.cjs (160, 176, 271 — the ✗uncovered renderings), bin/lib/task/context.cjs (113), bin/lib/nav/cmds.cjs (117, 194)
- **Approach**: `checkBidirectional` builds `decIds`/`uncovered` from non-deferred rows; the `decision-uncovered` evidence and its fix text (now also naming `gos decision defer <id> --to "..."`) exclude deferred; the ✓ line reports `covered/eligible`. The coverage builtin filters deferred rows before both the boolean and plan scans and fails with `coverage-all-deferred` when decisions exist but every row is deferred. The four display surfaces (status resume summary, status guidance, `context` JSON, instructions) count deferred rows as out of scope, not uncovered.
- **Done when**: `grep -n "coverage-all-deferred" bin/lib/ops/gate.cjs` matches AND `grep -c "deferred" bin/lib/nav/status.cjs` ≥ 1 AND `bash test/run-sections.sh T142` passes the consumer legs: one covered + one deferred → `gate coverage` exit 0; all rows deferred → exit 1 with `coverage-all-deferred`; `decision-uncovered` evidence no longer lists the deferred row and its fix names `decision defer`; `gate semantic` bidirectional line passes with a deferred row present; `gos resume` and `gos status` no longer render the deferred row as ✗uncovered
- **Depends on**: T4

#### T13: stage-advance add guard respects tracked-ness for the machine-local zones
- **Covers**: D-148, R-39, R-36
- **Files**: bin/lib/task/commit.cjs, test/sections/T143-cache-zone-guard.test.sh
- **Read first**: bin/lib/task/commit.cjs (`ADD_PATHS` sweep 760–794), bin/lib/core/state.cjs (`ARTIFACT_LOCAL_ZONES`, line 1010)
- **Approach**: the primary sweep appends `:(exclude).gos/cache/**` and `:(exclude).gos/logs/**` after the existing pathspecs (untracked zone files never enter the index through `.gos/`), then a tolerant `git add --update -- .gos/cache .gos/logs <baselineExcludes>` re-adds tracked modifications (tracked cache files keep flowing). The re-add carries the SAME spawn-baseline excludes as the primary sweep. The fallback branch (old gits rejecting exclusion pathspecs) keeps the per-path tolerant loop and then the update-tracked re-add.
- **Done when**: `grep -n "add', '--update'" bin/lib/task/commit.cjs` matches AND `bash test/run-sections.sh T143` passes the guard legs (each leg removes the seeded ignore lines first so the guard, not the seed, is under test): `.gos/cache/x.json` untracked + `node bin/gos.cjs commit intent` → `git ls-files .gos/cache` empty while `.gos/state.json` and `.gos/.gitignore` are committed; a pre-tracked `.gos/cache/keep.lock` with a modification → the modification lands in the advance commit; a foreign dirty tracked cache file named in `GOS_AUTO_DIRTY_BASELINE` stays out of the commit
- **Depends on**: T9

#### T14: init coding form registered in the help registry
- **Covers**: D-153, R-38
- **Files**: bin/lib/core/state.cjs, bin/lib/nav/help.cjs, test/sections/T100-navigator.test.sh
- **Read first**: bin/lib/core/state.cjs (`COMMANDS.init` 1270–1280), bin/lib/nav/help.cjs (init detail block 70–77), bin/lib/task/init.cjs (`coding` dispatch line 40)
- **Approach**: `COMMANDS.init.subs` gains `coding`; `usage` gains `| coding`; `desc` mentions the coding-standards seed; `cmdHelp` init block already prints a `git:` line — add a sibling `coding:   gos init coding seeds the coding-standards book set (no task state)`.
- **Done when**: `node bin/gos.cjs help init | grep -c "coding"` ≥ 3 AND `node bin/gos.cjs help --json | grep -c '"coding"'` ≥ 1 AND `bash test/run-sections.sh T100` passes with a case asserting dispatcher/registry agreement: `gos init coding` is in `COMMANDS.init.subs` and in the rendered help
- **Depends on**: none

#### T20: model-id heuristics, paused-run detail line, claimed-state path pinning
- **Covers**: R-01
- **Files**: bin/lib/ops/config.cjs, bin/lib/ops/auto/cli.cjs, bin/lib/knowledge/phase.cjs, test/sections/T141-model-projection.test.sh, test/sections/T123-auto-detach.test.sh, test/sections/T37-phase-ux.test.sh
- **Read first**: bin/lib/ops/config.cjs (`probeModels` heuristics, lines 178–181), bin/lib/ops/auto/cli.cjs (run report rendering, lines 578–593), bin/lib/knowledge/phase.cjs (claim write block, lines 249–273), bin/lib/core/state.cjs (`currentTaskId` 866–880, `pinTaskPaths`), test/sections/T123-auto-detach.test.sh (the injected-run harness)
- **Approach**: (a) `probeModels` applies the strong/fast heuristics to the MODEL ID only — the segment after the last `/` — never to the provider segment (today `pro` matches a provider named `prov`, so `prov/fast-1` resolves as the strong model); T141 gains a leg with provider `prov` resolving strong to `prov/strong-9.5`. (b) `auto run`'s report rendering prints `report.detail` as one bounded line (first line, at most 400 codepoints) beside the guidance block, so the matched deny pattern and the denied command reach `.gos/logs/auto-run-*.log` (today only the report JSON carries them); T123 injects a paused report carrying a `detail` and asserts the printed line. (c) `phase claim` calls `core.pinTaskPaths(fresh)` after `fresh.phase_name` is set, so a claimed state carries `spec_path`/`plan_path` like an init-created one (the root cause behind T19's consumer-side fix); T37 gains a leg asserting `spec_path` is `.gos/task/<phase-code>/spec.md` on a claimed state. The over-broad `rm -rf /` deny entry and the held-wave clear verb are NOT in this task (#99, #100).
- **Done when**: `bash test/run-sections.sh T141` passes the `prov` leg AND `grep -q "report.detail" bin/lib/ops/auto/cli.cjs` AND `bash test/run-sections.sh T123` passes the detail-line case AND `grep -q "pinTaskPaths(fresh)" bin/lib/knowledge/phase.cjs` AND `bash test/run-sections.sh T37` passes the `spec_path` leg AND `bash test/run-sections.sh T87` still passes
- **Depends on**: T10, T11

### Wave 4 (depends on Wave 3; main session lands the runner export before dispatch)

#### T15: forbid layer — store exclusion, exit-aware grep, ERE dialect tiers, separator ambiguity
- **Covers**: D-146, R-39, R-36
- **Files**: bin/lib/ops/gate.cjs, templates/gates/gates.json, test/sections/T67-gates-trust.test.sh
- **Read first**: bin/lib/ops/gate.cjs (forbid block 1271–1283), bin/lib/core/fsio.cjs (`safeGitArgv` 363 — the swallow-all helper this leg stops using)
- **Approach**: replace the forbid loop with a four-tier leg: (1) pathspec-level exclude of the rule store — `['grep','-l','-E',pat,'--',dir,':(exclude).gos/gates.json']`; (2) rule text with more than one ` in ` separator → gate failure `gates-forbid-ambiguous`; (3) dialect: `\d` or lookaround atoms → gate failure `gates-forbid-pcre-atom` listing POSIX translations (`\d`→`[0-9]`); `\w` `\s` `\b` → one-line portability warning (works on glibc, dead on busybox/musl); (4) exit-code-aware `spawnSync`: status 0 = matches, 1 = no match, any other non-zero → gate failure `gates-forbid-grep-error` (fail closed). Success line ends with `(POSIX ERE only)`. Seed `_comment` gains `POSIX ERE only — no \d \w \s \b, no lookaround`.
- **Done when**: `grep -c "gates-forbid-pcre-atom" bin/lib/ops/gate.cjs` ≥ 1 AND `grep -c "gates-forbid-grep-error" bin/lib/ops/gate.cjs` ≥ 1 AND `grep -c "gates-forbid-ambiguous" bin/lib/ops/gate.cjs` ≥ 1 AND `grep -q "POSIX ERE only" templates/gates/gates.json` AND `bash test/run-sections.sh T67` passes: a `**`-scoped rule no longer flags `.gos/gates.json`; `\d` rule → exit 1 with `[0-9]` in the verdict; `\w` rule → exit 0 with the warning; a rule with two ` in ` → exit 1 ambiguous; an unbalanced `[` in the pattern (grep exits 2, not 1) → exit 1 fail-closed; a clean POSIX rule stays green
- **Depends on**: none

#### T16: headless init lands unconfirmed; advance gate; opt-in env; copy sites; product section runner
- **Covers**: D-151, R-38
- **Files**: bin/lib/task/init.cjs, bin/lib/task/commit.cjs, bin/lib/nav/help.cjs, bin/lib/nav/status.cjs, bin/lib/ops/section.cjs, bin/lib/core/locales/en.cjs, bin/lib/core/locales/zh.cjs, skills/gos-project/reference/new-project.md, test/sections/T35-u-init.test.sh, test/sections/T35-u-status.test.sh
- **Read first**: bin/lib/task/init.cjs (confirm-only path 48–62, the `--confirm` die 137–144, headless branch 146–153), bin/lib/task/commit.cjs (generator guards 404–520), bin/lib/nav/status.cjs (33, 148–152, 264 — the `'headless-auto'` literal), bin/lib/nav/help.cjs (25–30, 72–73), bin/lib/ops/section.cjs (`sectionChildEnv` 190 — injects `GOS_HEADLESS: '1'`), skills/gos-project/reference/new-project.md (line 29), test/sections/T35-u-init.test.sh (U1/U2/U12/U20)
- **Approach**: default: headless init writes `intent.confirmed = false` and `intent.confirmation = { mode: 'headless-unconfirmed', ts }`; the explicit opt-in env `GOS_HEADLESS_CONFIRM` ∈ {1,true,yes,on} writes `confirmed = true` with `mode: 'headless-auto-optin'`; the confirm-only path writes `mode: 'interactive'` plus `channel: core.detectActivationSource()` (the audit shows the transport without claiming who spoke). Advance gate in commit.cjs before any state mutation: while `current_stage === 'INTENT'` and `intent.confirmed` is false, every commit verb refuses (exit 1) with `intent not confirmed — run \`gos init --confirm\` after the user's yes`; `--force` does not bypass. This covers interactive unconfirmed states too — by design. Copy sites: init.cjs die text (no "confirms automatically"), `helpEnvelope().headless_mode.effect` + the `gos help init` headless line, status.cjs line 33 → `Confirm intent with the user, then bare \`gos init --confirm\``, the status `'headless-auto'` literal → the new mode names, `guidance.intent.confirm*` keys where they name the wrong command. Product runners: `sectionChildEnv` injects `GOS_HEADLESS_CONFIRM: '1'` beside its `GOS_HEADLESS` anchor; new-project.md step 6 reads `On approval: gos init --confirm, then gos commit intent`. U1 rewritten: headless WITHOUT opt-in (`env -u GOS_HEADLESS_CONFIRM`) → `confirmed=False`, mode `headless-unconfirmed`, `commit intent` exits 1 (also with `--force`); with opt-in → `confirmed=True`, mode `headless-auto-optin`; confirm-only path records `interactive`; T35-u-status `headless_mode.effect` updated.
- **Done when**: `grep -q "GOS_HEADLESS_CONFIRM" bin/lib/task/init.cjs` AND `grep -q "GOS_HEADLESS_CONFIRM" bin/lib/ops/section.cjs` AND `grep -c "env -u GOS_HEADLESS_CONFIRM" test/sections/T35-u-init.test.sh` ≥ 1 AND `[ "$(grep -rn "'headless-auto'" bin/ test/ skills/ | wc -l)" = 0 ]` AND `grep -q "headless-auto-optin" bin/lib/nav/status.cjs` AND `grep -q "intent-unconfirmed" bin/lib/core/locales/en.cjs` AND `grep -q "intent-unconfirmed" bin/lib/core/locales/zh.cjs` AND `! grep -q "confirms automatically" bin/lib/task/init.cjs` AND `! grep -q "confirms automatically" bin/lib/nav/help.cjs` AND `bash test/run-sections.sh T35` passes
- **Depends on**: none

### Wave 5 (depends on Wave 4)

#### T17: requirement claim mirrors project-only rows; commit-plan-time Covers↔requirements leg
- **Covers**: D-144, R-39, R-36
- **Files**: bin/lib/knowledge/requirements.cjs, bin/lib/ops/gate.cjs, bin/lib/task/commit.cjs, test/sections/T4-requirement.test.sh, test/sections/T61-gate-wiring.test.sh
- **Read first**: bin/lib/knowledge/requirements.cjs (claim branch 120–134), bin/lib/ops/gate.cjs (`getSemanticPlanTasks` 31–42 — prefers the possibly stale `state.plan_snapshot`; `checkBidirectional` 44–88 — returns `gateFail` objects and also emits `decision-uncovered`), bin/lib/task/commit.cjs (PLAN validation 569–573 — a STRING `failures` list printed as `✗ ${f}`; snapshot refresh happens later at 637), bin/lib/task/plansnap.cjs (`parsePlanMd`, `buildPlanSnapshotTasks`)
- **Approach**: claim: when the row lives only in project.json, push a FULL copy of the project row (including `status`) into `state.requirements` with the claimed phase; rows already in state keep the set-phase-only behavior; the not-found die stays. New gate.cjs helper `checkPlanCoversRequirements(state, tasks) → string[]` (ghost `Covers: R-NN` only, rendered as `code: verdict` strings, fix text gaining `or claim it into this task (gos requirement claim <R-NN> --phase "<phase>")`); `checkBidirectional` keeps calling the shared leg for its object-shaped failure. commit.cjs: at `stage === 'PLAN' && lv >= 3`, parse the CURRENT plan with `task.parsePlanMd()` + `task.buildPlanSnapshotTasks(parsed)` (never `getSemanticPlanTasks` — a re-plan after `stage back` must validate the new Covers, and an empty parse skips the leg because the freeze step already refuses malformed plans) and push the returned strings into the pre-mutation `failures`.
- **Done when**: `grep -n "function checkPlanCoversRequirements" bin/lib/ops/gate.cjs` matches AND `grep -n "checkPlanCoversRequirements" bin/lib/task/commit.cjs` matches AND `bash test/run-sections.sh T4` passes: claim on a project-only row writes the row into state with the project status; a `dropped` project row mirrors as `dropped`; a row already in state gets phase-only (project status NOT copied over) AND `bash test/run-sections.sh T61` passes: a plan Covers citing a requirement absent from both stores refuses `commit plan` with `plan-covers-ghost-requirement`; after `requirement claim` the same plan commits; after `stage back plan` a NEW ghost Covers is caught (stale-snapshot regression); an uncovered decision does NOT block `commit plan` through this leg
- **Depends on**: none

#### T18: headless-gate section migrations, runner export and fixture updates
- **Covers**: D-151, R-38
- **Files**: test/run-sections.sh, test/sections/T63-cli-wiring.test.sh, test/sections/T36-callgraph.test.sh, test/sections/fixtures/dogfood/build.sh
- **Read first**: test/run-sections.sh (165–175 — the `GOS_HEADLESS=1` anchor and the opt-in export landed by the main session before wave 1), test/sections/T35-u-negative.test.sh (line 13 anchor assertion), test/sections/T63-cli-wiring.test.sh (inline headless init), test/sections/T36-callgraph.test.sh (line 224 comment), test/sections/fixtures/dogfood/build.sh (line 279 `headless-auto` fixture)
- **Approach**: verify the runner carries `export GOS_HEADLESS_CONFIRM=1` beside its `GOS_HEADLESS=1` anchor with a one-line comment (landed pre-wave-1 by the main session; this task owns the declaration and the check, never a concurrent edit of a script other workers execute). T63 inline headless init case asserts the opt-in mode name; T36 comment names the runner's opt-in export instead of "auto-confirms"; the dogfood fixture's `confirmation.mode` becomes `headless-auto-optin`. Section-scoped Done-when only — the full-suite sweep is the main session's post-wave-5 step (Wave Protocol item 4), which also exercises `gos section run` through `sectionChildEnv`.
- **Done when**: `grep -q "^export GOS_HEADLESS_CONFIRM=1" test/run-sections.sh` AND `[ "$(grep -rn "headless-auto\"" test/sections/fixtures | wc -l)" = 0 ]` AND `bash test/run-sections.sh T63` passes AND `bash test/run-sections.sh T36` passes AND `bash test/run-sections.sh T136` passes (the dogfood fixture consumer)
- **Depends on**: T16

## Observable Truths

### T-01: a decision recorded after the THINK freeze is not flagged forged
- **Expected**: `decision add` after `commit think` (born_at > frozen_at) passes the dig-closure check; a pre-freeze decision with a post-freeze dug_at still fails
- **Verify**: `bash test/run-sections.sh T122` → all ✓ (born-after legs present)

### T-02: `gos decision defer` moves a row out of coverage scope
- **Expected**: `gos decision defer D-02 --to "P29"` → `gate coverage` exit 0 with D-02 deferred; `--undo` restores; defer-all → exit 1
- **Verify**: `bash test/run-sections.sh T142` → all ✓

### T-03: brace groups and directory entries in plan Files match their descendants
- **Expected**: `bin/lib/nav/{help,status}.cjs` and `bin/lib/core/` declare their real files; nested braces and overflow die loudly
- **Verify**: `bash test/run-sections.sh T140` → all ✓

### T-04: claiming a project-only requirement makes it coverable in this task
- **Expected**: `requirement claim R-05 --phase "P28: x"` writes the row into state; a plan Covers for R-05 passes `commit plan` and `commit build`
- **Verify**: `bash test/run-sections.sh T4` and `bash test/run-sections.sh T61` → all ✓

### T-05: replay verification is one command (artifact materialized)
- **Expected**: `truth verify T1 --replay --command '[...]' --artifact .gos/cache/out.txt` creates the file; `gate truths` stays green; manual verify with a missing artifact refuses up front
- **Verify**: `bash test/run-sections.sh T86` → all ✓

### T-06: the forbid layer fails closed
- **Expected**: a `**` rule no longer self-matches `.gos/gates.json`; `\d` fails with POSIX translations; grep errors fail closed
- **Verify**: `bash test/run-sections.sh T67` → all ✓

### T-07: `gos push` works on a hooked repo without a manual env
- **Expected**: `gos push --message "..."` succeeds with the GOS pre-push hook installed and no `GOS_ALLOW_MAIN_PUSH` in the environment
- **Verify**: `bash test/run-sections.sh T76` → all ✓ (regression case name present)

### T-08: cache and logs zones stay machine-local from day one and on existing repos
- **Expected**: fresh `init` + one advance commit → `git ls-files .gos/cache .gos/logs` empty; `.gos/.gitignore` carries `cache/**` and `logs/**`; a `.lock`-only file gets the lines appended on brownfield; tracked cache files keep flowing
- **Verify**: `bash test/run-sections.sh T143` → all ✓

### T-09: model routing is honest and projected
- **Expected**: `resolve-model checker` (different tier) never returns the session model; `setup` renders a managed `code-reviewer.md` with the resolved model (legacy symlink migrated); unreachable hosts get a stderr warning
- **Verify**: `bash test/run-sections.sh T141` → all ✓ (fake HOME)

### T-10: the router matrix holds its own Lv3 profile
- **Expected**: the documented Lv3 profile scores into Lv3; no band row reaches Lv4; the example card recommends Lv3 for a shared-surface change
- **Verify**: `grep -cE '^\| [0-9+-]+ \| Lv4' skills/gos-router/reference/complexity-matrix.md` → 0 AND `grep -c '15+' skills/gos-router/reference/complexity-matrix.md` ≥ 1 AND `grep -n 'recommendation: Lv3' skills/gos-router/SKILL.md` → 1 line

### T-11: headless init never silently confirms intent
- **Expected**: `GOS_HEADLESS=1 gos init 3 "x"` → `confirmed=false`, `confirmation.mode=headless-unconfirmed`; `commit intent` exits 1 (also with `--force`); `GOS_HEADLESS_CONFIRM=1` → `headless-auto-optin`; bare `gos init --confirm` → `interactive`
- **Verify**: `bash test/run-sections.sh T35` → all ✓

### T-12: phase claim honors a per-phase level
- **Expected**: `phase add ... --level 1` → claim builds a Lv1 task; no level → advisory + Lv3; `--level 4` dies
- **Verify**: `bash test/run-sections.sh T37` → all ✓

### T-13: the init coding form is documented where it is dispatched
- **Expected**: `gos help init` and `gos help --json` both carry the `coding` form
- **Verify**: `node bin/gos.cjs help init | grep -c coding` ≥ 3 AND `node bin/gos.cjs help --json | grep -c '"coding"'` ≥ 1

## Risks

- [R1] Shared-file ownership: T46 EXPECT, `test/run-sections.sh` and `pack-check` are main-session boundary steps (Wave Protocol); a worker editing any of them breaks wave disjointness.
- [R2] The headless default flip (T16) breaks every section that relies on `commit intent` auto-confirming — mitigated by the runner export landed BEFORE wave 4 and `sectionChildEnv` injecting the opt-in in the same task; the post-wave-5 full suite catches residue from the persisted log.
- [R3] Brace expansion changes meaning for existing protect/allowlist entries carrying literal braces (near-zero usage) — the veto runs on expanded patterns (T8) so no group can assemble a catch-all.
- [R4] Hard-dying PCRE atoms reds any existing `\d` forbid rule at gate time by design; this repo's `.gos/gates.json` carries only `protect`, verified 2026-12-02.
- [R5] The projection renders into the user's config tree — tests run under `HOME`/`OPENCODE_CONFIG_DIR` overrides (T7/T10/T141); `project()` writes only absent, marker-bearing, or legacy-symlink targets.
- [R6] `git add --update` on a zone with no tracked files must stay a no-op — tolerant try/catch around the re-add; old gits rejecting `:(exclude)` keep the fallback loop (T13).
- [R7] The `has_lock`-without-cache append (T9) writes a user file on a non-forced brownfield run — the helper appends missing lines only and skips zones a user line already touches.
- [R8] Partial disposition recorded: a dedicated `intent-unconfirmed` pause class in the auto loop is NOT in this batch — the auto path never calls `init` (verified: no init call under bin/lib/ops/auto/), so an unconfirmed INTENT cannot arise inside an auto run; the loop's generic commit-failure classification handles the exit 1. Credential-class confirmation stays with the P24 consent-gate lane.
