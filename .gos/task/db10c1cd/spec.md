# Spec: Cure the two CI false reds (changelog DONE-state refs filter + T106 C7 probe race)

> **Date**: 2026-12-09 | **Level**: Lv2 | **Status**: Draft (rev 3 — rounds 1-4 absorbed)

## Goal

Two CI red runs share one root cause family — false reds, not product bugs: (1) the
changelog obligation leg narrows its predicate by a DONE task's stale D/R ids, red
on docs-only batches; (2) the T106 C7 probe parses a racy file unguarded, crashing
the section job. Cure both at the confirmed scope.

## Motivation

- PR 107 (docs-only: RELEASE.md/CHANGELOG.md/README.md/README.zh-CN.md) went red on
  Gate (audit mode), run 172, verdict `task-refs-unmatched` — the PR adds a changelog
  record, so the red is false. The CI checkout carried the tracked `.gos/state.json`
  of the last task (`current_stage: DONE`, D-159..165, R-01..R-54 on
  `chore/roadmap-trim`), and the leg fed those ids into the refs filter.
- Reproduced locally (2026-12-09, throwaway clone at PR 107 head b04791f5):
  `gate changelog-obligation --base db10c1cd --head b04791f5` → RC=1
  `task-refs-unmatched`; moving `.gos/state.json` aside → the same command passes
  with the `refs filter degraded` loud line (RC=0).
- Main closeout run 171 went red on the Node 20 sections job after the PR 106 squash
  merge; the failure line showed only `Node.js v20.20.2` — the invocation's
  `tail -n 1` reduced a crash dump to its version footer. The crash itself is T106
  case C7's probe: it parses `.req.json` files inside a `setInterval` callback with
  no guard, while the producer (`spawnreg.cjs:436`) writes them with a plain
  `writeFileSync` — a reader can observe a truncated file. The production reader
  (`store.serviceRequests`, bin/lib/ops/auto/store.cjs:1648) already guards the
  identical read with `try { JSON.parse(...) } catch { continue; }`. This is a test
  race, not a product bug.

## Requirements (R-NN)

- **R-01**: Cure the two CI false reds: DONE-state ref filtering in the changelog
  obligation leg and the req/ack probe race (intent summary).
- **R-02**: When the resolved `.gos/state.json` carries `current_stage === 'DONE'`,
  the changelog obligation leg runs the record predicate unconstrained (no task-refs
  filter) and says a loud, truthful line about the skip. Both entry surfaces inherit
  the fix — the read-mode `gate changelog-obligation` subcommand and the `gate all`
  audit leg share `changelogObligationLeg` (gate.cjs:763).
- **R-03**: The T106 C7 probe (`run-c7.cjs`) guards its request-file parse with the
  same shape as the production reader — one `try` around the read+parse,
  `catch { continue; }` — and the probe invocation lines keep the probes' full
  output: drop `| tail -n 1` from ALL FIVE invocation lines in the section
  (C7:502, C7b:574, C8:658, C10:776, C9:854 — the four siblings promoted into
  scope by user ruling at THINK approval 2026-12-09 after a zero-cost dig: every
  OK token prints only on the final verdict line, so the red/green semantics are
  unchanged while crashes become diagnosable), so a failure surfaces its problems
  list instead of a version footer.

## Approach

### Selected Approach

Fix 1 (gate.cjs): in `changelogObligationLeg`, compute a single skip cause from the
NEVER-pre-cleared raw id collection and the already-read state:

```
rawIds        — collected exactly as today (decisions + requirements, D/R-id regex)
taskDone      = !!st && st.current_stage === 'DONE'     (same canonical expression
                                                         the liveTask check uses)
refsSkipCause = taskDone ? 'done' : (rawIds.length === 0 ? 'no-ids' : null)
refsOpts      = refsSkipCause === null ? { taskRefs: rawIds } : {}
```

The two loud-line sites (gate.cjs:801 non-git fallback, gate.cjs:934 main path)
dispatch on the cause — at those two predicate-run sites exactly one line prints,
never two, never zero, and the `done` cause wins when both could apply. The cause
dispatch governs ONLY those two sites: the exempt paths (unborn/zero-parent/no
CHANGELOG) and the base-unresolved path return earlier with their own loud lines
and never print a skip line; the header comment contract states this scope
qualifier alongside the new DONE cause:

- `'done'`  → `⚠ changelog obligation: refs filter skipped (task DONE — the record requirement itself stays)`
- `'no-ids'` → `⚠ changelog obligation: refs filter degraded (no task ids)` (unchanged)

The message names the boundary: only the refs narrowing is skipped; the record
requirement itself (`no-new-bullet`, changelog-core.cjs:477) still fires before any
refs check. The header comment block above the function (gate.cjs:748-762) documents
the degraded contract and gains the DONE cause. No change to `changelog-core.cjs` —
it stays a pure predicate; refs-scope policy stays in the leg.

Fix 2 (T106): in the `run-c7.cjs` timer callback, wrap the request read+parse in one
try/catch and `continue` on failure (this also absorbs the readdir→read ENOENT
window), mirroring `store.serviceRequests` (bin/lib/ops/auto/store.cjs:1648).
Regression pin, seeded
inside the async IIFE after `registerSpawn('sp-build')` returns ok and before the
first `waitAck` (the scratch dir only exists once the spawned side first writes —
spawnreg.cjs:435 — so the seed must `fs.mkdirSync(sr.scratchPath(root, 'sp-build'),
{ recursive: true })` first, the same shape C7b's sp-tick2 case already uses):

- seed file `<scratch>/zz-race.req.json` with the EXACT truncated bytes
  `{"request_id":"zz-race","cmd":"checkpoint","stage":"sav` (cut mid-token,
  unparseable, no closing brace — if anyone ever "fixes" the bytes into valid JSON
  the probe would admit it and burn sp-build's budget, which the `uses === 3`
  assertion catches loudly)
- after the three sp-build round trips: assert `zz-race.req.json` still exists
  (survival — a scratch-cleanup change must not silently unpin the anchor) and
  sp-build's acks dir holds EXACTLY the three admit acks and none named
  `zz-race.ack.json` (skip-path proof that also pins dir liveness and the exact
  admit count — a missing/corrupt acks dir can no longer make the absence check
  pass vacuously)
- on the invocation line (T106:502), drop `| tail -n 1` — and, per the approval
  ruling that promoted DI-2 into scope, from the four sibling invocation lines
  too (C7b:574, C8:658, C10:776, C9:854); each probe's OK token prints only on
  its final verdict line (verified per heredoc), so no assertion semantics change

Gate-side regression pins (T55 O-suite is the leg's existing anchor home — O1 pins
the degraded line, O8 pins the armed filter; no DONE case exists today; O11 is the
last taken number). Every DONE case runs a NEGATIVE-CONTROL pass on the same
fixture BEFORE the stage rewrite, so a mis-built fixture cannot let the anchor
pass vacuously — the control must show the armed behavior first:

- **O12**: `t55_new` fixture, bullet missing the state's refs. Control (live
  stage): RC=1 `task-refs-unmatched` (premise: ids collected, filter armed).
  Then rewrite `.gos/state.json` to `current_stage: DONE` keeping ids, rerun:
  RC=0, output contains `refs filter skipped (task DONE`, does NOT contain
  `refs filter degraded`
- **O13**: fixture with no new bullet. Control (live stage): RC=1 with the
  no-new-bullet verdict. Then rewrite to DONE, rerun: RC=1 `no-new-bullet`
  (pins the R1 mitigation: the record requirement survives the skip — the
  no-new-bullet check precedes any refs logic)
- **O14**: fixture with EMPTY decisions/requirements arrays. Control (live
  stage): the `refs filter degraded (no task ids)` line prints (premise:
  no-ids cause active). Then rewrite to DONE, rerun: the DONE line prints, NOT
  the degraded line (pins the cause priority)
- **O15**: corrupt `.gos/state.json` (garbage bytes) → the leg still exits on
  the record verdict with the degraded line (pins the `!!st` null-guard: a
  missing guard would crash on corrupt state instead)

Frozen-string pins: `bin/lib/ops/gate.cjs` carries 20 frozen-string pins in
`.gos/ai-trace-whitelist.json`, 9 of them below line 763 — the edits shift them.
After the gate.cjs edit lands on disk, re-pin every displaced pin by content-sha
relocation (search the pinned line's sha content at its new position, iterate to
fixpoint — never `--emit-baseline` alone, per lessons 3a6efaca/2a9d9e34); the wave
regression set must include T102 (ai-trace lint), T55, and T106.

### Alternatives (Rejected)

- ~~Fix the producer with an atomic write (tmp + rename)~~: a product behavior
  change in spawnreg; the production reader already tolerates the race, and the
  user ruling bounds this task to the two false-red cures.
- ~~Skip refs filtering in audit mode generally (`auditNoState`)~~: wider than the
  ruling; a live-task audit run still wants the refs filter as an obligation backstop.
- ~~Fold the DONE skip into the existing degraded message~~: the degraded line says
  `(no task ids)`; on a DONE state ids exist and the line would lie in the audit log.
- ~~Two naive DONE message shapes~~: pre-clearing ids then testing `refsDegraded`
  prints the lying `(no task ids)` line; testing degraded first and never checking
  DONE prints NO line (silent skip, violating the leg's never-silent contract).
  Both are killed by the single three-state cause computed from raw ids.

## Design Decisions (D-NN)

### D-01: DONE state drops the task-refs filter in the changelog obligation leg

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| skip-on-DONE in the leg (loud line) | state.json is tracked and rides CI checkouts; a DONE task owns no diff baseline | one-line behavior fix; loud line keeps audit honesty; no predicate drift | two degradation causes to document | CI pull_request/push jobs, `gate all` audit, local read-mode runs |
| make CI strip state.json | CI could preprocess the checkout | no product code change | every workflow edits around the product; fresh clones diverge; CI parity lost | none |
| unconstrain all audit runs | refs filter seen as task-only | one flag change | removes a live-task backstop; un-ruled scope growth | audit mode only |

why-not: make CI strip state.json — workflows papering over product semantics is the
pattern the leg exists to prevent; unconstrain all audit runs — the user ruling
names DONE only and the live-task filter is defense, not noise
recommendation: skip-on-DONE — conditional: if a future ruling extends to other
stages (the live-stage residue class in R5), widen the cause list then
deepen: any option — ask for another dig round

### D-02: Probe guards its read like the production reader and keeps full output

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| try/catch continue + no tail -n 1 | the producer's plain writeFileSync is a given; reader-side tolerance is the established pattern (bin/lib/ops/auto/store.cjs:1648) | mirrors production shape; crash class impossible; failures stay diagnosable | a truncated request is silently skipped (same as production) | every C7 timer tick reading a `.req.json` |
| atomic producer write | the race could be closed at the source | removes the race for all readers | product change in spawnreg, out of ruled scope; older readers still unguarded | spawnreg writes |
| keep tail -n 1, guard only | output shape is cosmetic | smaller diff | next crash regresses to a one-line footer; run 171 showed the cost | none |

why-not: atomic producer write — product scope the ruling excludes; keep tail -n 1 —
diagnosis blindness is the second half of the same incident
recommendation: try/catch continue + no tail -n 1 — unconditional for the C7 probe
deepen: any option — ask for another dig round

## Scope

### In Scope

- `bin/lib/ops/gate.cjs`: `changelogObligationLeg` DONE-state refs-skip (single
  three-state cause) + its two loud-line sites + the header comment contract line.
- `test/sections/T106-auto-spawn-channel.test.sh`: `run-c7.cjs` parse guard, all
  five probe invocation lines (drop `| tail -n 1` — C7 plus the four DI-2
  siblings), the seeded truncated-request regression
  pin (mkdir + exact bytes + survival + exact-acks assertions).
- `test/sections/T55-changelog-lint.test.sh`: O12/O13/O14/O15 regression pins for
  the DONE skip (behavior, record-requirement survival, cause priority, corrupt
  state null-guard) — each DONE case behind its live-stage negative control.
- `.gos/ai-trace-whitelist.json`: content-sha re-pin of the gate.cjs pins displaced
  by the edit, iterated to fixpoint.

### Out of Scope

- The coverage and diff-hit gate legs (concern dffa50f0) — user ruling 2026-12-09.
- `spawnreg.cjs` producer write semantics (atomic rename).
- Productizing the content-sha relocate script as an `ai-trace-lint` subcommand
  (concern 382e5c73) — parked as DI-3.
- Any change to `changelog-core.cjs` predicate math.

## Deferred Ideas

- DI-1: Atomic request-file writes in spawnreg (tmp + rename) — closes the race at
  the source for every reader; needs its own ruling (next spawnreg touch).
- DI-3: Ship the content-sha relocate script as the `ai-trace-lint` subcommand
  (concern 382e5c73) — this task uses the inline relocate pattern, not the
  productization.
- DI-2 (RESOLVED at THINK approval 2026-12-09): the four sibling `tail -n 1`
  removals were promoted into scope by user ruling after the zero-cost dig
  (token-collision-free, no pin/census impact) — they are now part of R-03/Scope,
  no longer deferred.

## Observable Truths

- T-01: On a synthetic DONE-state fixture (T55 O12: `t55_new` + state rewritten to
  `current_stage: DONE` with ids kept), `gate changelog-obligation` for a fresh
  bullet missing those refs exits 0 and prints
  `refs filter skipped (task DONE` — and never the degraded line. O12's live-stage
  control pass must first show `task-refs-unmatched` on the same fixture, so the
  anchor cannot pass vacuously. VERIFY evidence =
  the T55 section-run log (read-mode subcommand is lock-free, replay-safe). The
  real PR 107 range command (db10c1cd..b04791f5) is a one-time manual sanity only —
  those shas may rot after PR 107 squash/gc and are NOT the VERIFY anchor.
- T-02: With `.gos/state.json` absent (T55 O1) or corrupt (T55 O15, garbage bytes),
  the leg still exits on the record verdict with the existing
  `refs filter degraded (no task ids)` line — the no-ids cause and the `!!st`
  null-guard are pinned.
- T-03: With a live task (`current_stage` not DONE) whose refs do not intersect the
  new bullet, the leg still reds `task-refs-unmatched` (T55 O8 keeps pinning the
  armed filter; O12/O13/O14 control passes re-show it) — the skip does not leak to
  in-flight tasks.
- T-04: T106 case C7 completes `REQACK-OK` with the truncated `zz-race.req.json`
  seeded in sp-build's scratch; `zz-race.req.json` still exists at case end;
  sp-build's acks dir holds exactly the three admit acks and none named
  `zz-race.ack.json`; and no probe invocation line in the section carries a pipe
  filter (VERIFY greps
  `grep -n '| tail' test/sections/T106-auto-spawn-channel.test.sh` → zero
  matches on the five `run-c*.cjs` invocation lines).

## Red Team Record (Lv2+ mandatory before user approval)

| Round | Perspective | Findings | Dispositions (A/AP/R-with-facts/D) |
|:---|:---|:---|:---|
| 1 | misuse/safety | 6 | F1 cure-window/merge-order → A (R5 + T-01 synthetic-fixture note). F2 no Fix-1 regression anchor → A (T55 O12-O14 in scope). F3 DONE+zero-ids line priority → A (single three-state cause, done wins). F4 seed timing/bytes/survival → A (registerSpawn-first, exact bytes, survival assertion). F5 loud-line boundary wording → A (`— the record requirement itself stays`). F6 DI-2 enumeration → A/D (DI-2 now enumerates; verified 5 tail sites — R1's list missed C7b:574) |
| 2 | edge/exception | 4 | F1 message-selection underspecified (lie or silent skip) → A (three-state refsSkipCause from raw ids; same canonical DONE expression as liveTask). F2 seed needs mkdirSync → A (pinned in Approach, C7b sp-tick2 precedent cited). F3 seed bytes + ack-absence proof → A (exact truncated bytes + no zz-race.ack.json assertion). F4 live-stage residue risk → A (R5) |
| 3 | completeness | 6 | F1 T-01 unanchored + sha rot → A (T55 O12 is the anchor; real-range command demoted to one-time sanity). F2 9 frozen-string pins below 763 shift → A (content-sha re-pin to fixpoint + T102 in wave; productization → D as DI-3). F3 DI-2 enumeration (claimed 4 sites) → D (verified count is 5; all siblings enumerated in DI-2, opt-in at approval). F4 T-04 unverifiable half → A (rewritten structural/grep-verifiable). F5 non-DONE stale-state residue → A (R5). F6 seed mkdir design-level → A (same as R2-F2) |
| 4 | re-attack of dispositions | 16 verdicts + 5 new | 16/16 dispositions CONFIRMED-ACCEPTED (all design changes verified landed in spec text; cited code facts re-verified — one stale pin store.cjs:1651→1648 fixed). New: F1 O12-O14 vacuous-pass hole → A (negative-control pass on the same fixture before each stage rewrite; O13 control re-shaped). F2 stale store.cjs pin ×3 → A (all three refs corrected to bin/lib/ops/auto/store.cjs:1648). F3 T-02 corrupt half unanchored → A (O15 garbage-bytes case added). F4 ack-absence vacuous when acks dir absent → A (exact-three-acks + none-named-zz-race assertion). F5 "exactly one line" overpromise on early-return paths → A (header comment gains the two-sites-only scope qualifier) |

> Disposition key: ACCEPT(design change landed) / ACCEPT-PARTIAL /
> REJECT(factual counter-evidence cited) / DEFER(to DI-n).
> Verdict line: converged (a zero-finding round) or escalated-to-user.
> Round 4 re-attacked the rev-2 dispositions: 16/16 CONFIRMED-ACCEPTED, and its
> five new findings are absorbed in rev 3 (negative-control fixtures, O15,
> exact-acks assertion, pin correction, scope qualifier). Post-round-4 user
> rulings (2026-12-09, THINK approval dialogue): spec APPROVED; DI-2 promoted
> into scope after a zero-cost dig — the four sibling tail removals are part of
> R-03, and R3F3's DEFER is superseded by that promotion.

## Risks

- R1: The DONE skip could mask a genuinely mismatched batch on a DONE-state
  checkout → accepted by ruling: a DONE task owns no refs; the record predicate
  still requires a fresh bullet (`no-new-bullet` still fires, pinned by O13), so
  the obligation survives.
- R2: Loud-line wording drift → the two message sites stay distinct and truthful
  (DONE line names the boundary; degraded line unchanged); pinned by O12/O14.
- R3: The seeded truncated file could trip other C7 assertions (scratch
  cleanliness, ack counts) → seed in `sp-build`'s scratch only; the ack/silent
  assertions target `sp-silent`'s scratch and stay untouched; full T106 replay
  before stage commit.
- R4: Test-section edits must keep the full suite green (ai-trace pins, census) →
  same-wave full-suite run before `gate all`; no new anchor-shaped tokens.
- R5: Live-stage residue — any squash that lands a non-DONE tracked state.json
  (mid-task stages, or a merge that precedes archive) re-exposes the identical
  `task-refs-unmatched` false red on docs-only PRs; the 2026-12-09 ruling covers
  DONE only. Cure-window consequence: until THIS task's own DONE closeout lands on
  main, HEAD's tracked state is THINK — PR 107 (and any docs-only PR) reds with the
  same signature if CI re-runs before it; merge PR 107 after this task's closeout,
  or accept one explained red. Next widening extends the cause list per D-01's
  conditional line.
- R6: Frozen-string pin displacement in gate.cjs (9 of 20 pins below line 763) →
  content-sha re-pin iterated to fixpoint immediately after the edit lands; T102 in
  the wave regression set; a missed re-pin surfaces as a mid-wave T102 red, not a
  silent drift.
