# Plan: ORCA-style release notes renderer (`gos changelog notes <tag>`)

> **Date**: 2026-12-08 | **Based on spec**: `.gos/task/57786cbb/spec.md`

## Decision Inventory

- [x] D-159: manual top region + GitHub auto notes via --generate-notes → T147, T150
- [x] D-160: headline drafting as agent skill; --headline consumes the pick → T149, T148
- [x] D-161: ⭐ Highlights / 📝 Other changes {🐛 Bug fixes, 🧰 Enhancements} layout; verb heads kept; emoji on headings → T147
- [x] D-162: highlights via skill flow + --highlights `|`-token unique-substring matching → T147, T149
- [x] D-163: descriptive skill headline; absent --headline omits the block → T147, T149
- [x] D-164: fail-closed named gates over section shape → T147, T148
- [x] D-165: stdout-only; workflows --generate-notes; pin rides release; .github/release.yml seeds → T148, T150, T151, T152

## Requirement Claims

- [x] R-01: intent (renderer feeding template + self workflow; render layer only) → T147, T148, T150
- [x] R-47: frozen layout contract (spec R-02) → T147
- [x] R-48: fail-closed named gate set (spec R-03) → T147, T148
- [x] R-49: flag contract (spec R-05) → T147, T148
- [x] R-50: skill evidence protocol (spec R-04) → T149
- [x] R-51: workflow wiring + env indirection + promoted-sha fix + workflow-lint update (spec R-06) → T150
- [x] R-52: seed asset master + manifest + neverOverwrite + RELEASE.md (spec R-07) → T151
- [x] R-53: single-track contract untouched (spec R-08) → T147, T152 full-suite leg
- [x] R-54: ledger/suite-surface drift + pin-freshness check + ai-trace landing order (spec R-09) → T152

## Patterns to Follow

- Command family: `bin/lib/task/changelog.cjs` (dispatch + die ladder), pure
  primitives in `bin/lib/ops/changelog-core.cjs` — the renderer follows the
  same split: pure render module in `bin/lib/ops/changelog-notes.cjs`, thin
  dispatch shell in task/changelog.cjs.
- Registry: command entries live in `bin/lib/core/state.cjs` (COMMANDS,
  changelog family entry); `bin/lib/nav/registry-consts.cjs` is only for
  dispatch-class overrides — `changelog.notes` is read-class and inherits, no
  override row needed. The changelog family's help/usage text is literal
  English in state.cjs + task/changelog.cjs with NO locale consumption path
  (verified: en.cjs/zh.cjs carry no `changelog.*` help keys) — the new sub
  follows family precedent; locale keys defer to DI-4.
- Test sections: `test/sections/Tnnn-<slug>.test.sh` with self-bootstrap block
  (copy T144's harness), `gos-map:fn` annotations, sandbox repos under
  TESTBASE; register in `test/sections/baseline.json`. T147/T148 harnesses
  SPLIT the streams: `OUT=$(node "$GOS" ... 2>"$dir/err")` — stdout asserts
  read OUT, stderr asserts read the err file (T144's `2>&1` conflation cannot
  express byte-exact stdout or zero-stdout gates).
- Workflow lint lives at `test/workflow-lint.sh` (NOT test/checks/); checks
  scripts under `test/checks/` are invoked individually by
  `.github/workflows/ci.yml` — a new checks script needs a ci.yml line to run.
- Workflows: inputs reach shells ONLY via `env:` indirection + quoted
  `"$VAR"` expansion (no `${{ }}` inside run: bodies).

## Execution Waves

### Wave 1 (no deps — pure render core)

#### T147: changelog-notes render module + golden section
- **Covers**: D-159, D-161, D-162, D-163, D-164, R-47, R-48, R-49, R-53
- **Files**: bin/lib/ops/changelog-notes.cjs, test/sections/T147-changelog-notes.test.sh, test/sections/baseline.json
- **Read first**: bin/lib/ops/changelog-core.cjs (parseChangelog, resolver,
  validateEntry summary normalization), test/sections/T144-changelog-promote.test.sh
  (harness), .gos/task/57786cbb/dig/ga2a-sample-render.md (layout reference)
- **Approach**: pure module over clcore.parseChangelog — gates first
  (changelog-missing, no-header, invalid-tag, section-not-found,
  duplicate-tag, unreleased-request, nothing-to-render, headline-malformed,
  empty-flag-value; tag normalized by single lowercase `^v` strip, uppercase
  V and non-semver die invalid-tag; duplicate-tag judged post-normalization);
  classification (Fix verb → bugfix group; any other verb or conventional
  token → enhancement; non-verb-led bullet → enhancement verbatim, never
  gated); transform (strip D/R paren groups incl. doubles, keep (#N),
  whitespace-collapse + trim sharing validateEntry's normalization; verb head
  kept; no per-bullet emoji); emit (optional headline H2 with grammar gate —
  single line folded, no leading `#`, trimmed, ≤120 codepoints; optional ⭐
  Highlights with `|`-token unique-substring matcher on ref-stripped
  collapsed text, zero/2+ hits die listing candidates, same-bullet duplicates
  collapse, empty sub-group renders no heading; 📝 Other changes with 🐛/🧰
  full sub-lists; prev = file-order section after target, plain-text line
  default, --prev-url-prefix turns it into a link, omitted when no prev);
  render function returns the string; stdout purity owned by dispatch.
- **Done when**: T147 section passes — layout golden (headline/highlights/
  empty-group/keep-refs/prev-link variants), each gate rejection named with
  exit 1 + zero stdout (split-stream capture), `notes vX` ≡ `notes x`,
  matcher failure modes, and R-53 guard: changelog add/lint/promote section
  outputs unchanged
- **Depends on**: none

### Wave 2 (depends on Wave 1 — CLI face + consumers + seed)

#### T148: dispatch wiring + registry entry
- **Covers**: D-160, D-164, D-165, R-01, R-48, R-49
- **Files**: bin/lib/task/changelog.cjs, bin/lib/core/state.cjs
- **Read first**: bin/lib/task/changelog.cjs (cmdChangelogPromote arg
  parsing), bin/lib/core/state.cjs COMMANDS changelog family entry (help/
  usage text), bin/lib/ops/changelog-notes.cjs (from T147)
- **Approach**: `notes` sub dispatches with parseNotesArgs mirroring
  parsePromoteArgs fail-closed shape (unknown flag die, extra positional die,
  present-but-empty value die); success path prints ONLY the rendered string
  (no ✓ banner — stdout is the product); diagnostics via core.die to stderr;
  COMMANDS registry entry for the sub (literal-English usage per family
  precedent — no locale consumption path exists, DI-4).
- **Done when**: sandbox smoke prints the golden layout byte-exact on stdout
  (split-stream capture); `--headline ""` and unknown flags die named;
  `gos help` lists the sub; T29 registry consistency stays green
- **Depends on**: T147

#### T149: release-notes agent skill
- **Covers**: D-160, D-162, D-163, R-50
- **Files**: skills/release-notes/SKILL.md
- **Read first**: skills/gos-ship/SKILL.md (structure), spec R-04 evidence
  protocol, .gos/task/57786cbb/dig/ga2a-sample-render.md
- **Approach**: trigger (release prep, before workflow dispatch); inputs (the
  promoted tag, `gh pr list`/compare scope, CHANGELOG section); hard
  evidence protocol — every quote is an exact substring of the target
  section's ref-stripped bullet text and every cited PR resolved via gh in
  the drafting session, unverifiable evidence disqualifies the candidate;
  selection protocol — ≥2 headline candidates + ≥2 highlights sets, each
  with objective evidence, presented one question at a time; output protocol
  — emit the exact argv string
  (`--headline "..." --highlights "tok|tok" [--prev-url-prefix ...]`) for the
  human to paste into dispatch inputs or the CLI. No anchor-shaped tokens
  anywhere in the file.
- **Done when**: SKILL.md carries trigger/evidence/selection/output sections;
  `bash test/checks/ai-trace-lint.sh` stays clean on the new file; a dry
  walkthrough (documented example inside the skill) shows the argv emission
- **Depends on**: T147 (final flag surface)

#### T151: seed asset .github/release.yml
- **Covers**: D-165, R-52
- **Files**: templates/git/node/github-release-notes.yml.tpl, bin/lib/ops/gitseed.cjs, bin/lib/task/init.cjs, .github/release.yml, .github/RELEASE.md, test/sections/T52-gitseed-render.test.sh, test/sections/T56-init-git.test.sh, test/sections/baseline.json
- **Read first**: bin/lib/ops/gitseed.cjs (manifest + neverOverwrite lists +
  SELF_BOOTSTRAP_ONLY), bin/lib/task/init.cjs git-seed call site,
  test/sections/T52-gitseed-render.test.sh, test/sections/T56-init-git.test.sh
- **Approach**: new master `templates/git/node/github-release-notes.yml.tpl`
  lands in the node layer (renderSelf touches the
  universal layer, so a node-layer master is naturally exempt from
  render-self and the self copy stays a plain repo file — no
  SELF_BOOTSTRAP_ONLY row needed); default categories — `🧰 Enhancements` on
  `enhancement` label, `🐛 Bug fixes` on `bug` label, `*` catch-all; master
  resolves from GOS_SELF_ROOT; the init-git seed call registers the dest in
  neverOverwrite so a pre-existing repo file survives interactive overwrite
  and `--overwrite`; the T56 seeded-count assertions move with the new file
  (+1 where the sandbox carries a package.json).
- **Done when**: T52 + T56 fixtures assert a fresh repo receives the file and
  a pre-existing file survives every seeding path (init-git interactive
  overwrite, --overwrite, brownfield); self-repo copy matches the master;
  RELEASE.md promote section names the notes step and the skill + trigger
- **Depends on**: none (gitseed/init surface only)

### Wave 3 (depends on Wave 2 — workflow wiring + ledgers)

#### T150: workflow wiring (template + self) + workflow-lint contract
- **Covers**: D-159, D-165, R-01, R-51
- **Files**: templates/git/node/release.yml.tpl, .github/workflows/release.yml, test/workflow-lint.sh
- **Read first**: templates/git/node/release.yml.tpl (promoted_sha block),
  .github/workflows/release.yml (awk step being replaced),
  test/workflow-lint.sh (pin-count + promote-job contracts; its contract
  updates in this task)
- **Approach**: replace the awk extraction with
  `gos changelog notes "$GOS_RELEASE_TAG" > release-notes.md` (template via
  npx pin; self via node bin/gos.cjs), dispatch inputs headline/highlights/
  prev-url-prefix (optional strings) flowing through `env:` ONLY and
  assembled CONDITIONALLY — `[ -n "$VAR" ]` gates each flag so an unfilled
  optional input omits the whole flag (an empty string must never reach the
  empty-flag-value die on the default release path); add `--generate-notes`
  to both `gh release create` calls; the notes step comments in both
  workflows name skills/release-notes and its pre-dispatch trigger moment
  (protocol-landing item 4); self promote stage fixes --target to the promote
  commit (`git rev-parse HEAD` after the changelog commit — mirror the
  template's promoted_sha); workflow-lint: npx count 2→3 (or fused form),
  promote-job assertions gain the notes step + --generate-notes +
  env-indirection grep that bans `${{ inputs.` inside run: bodies.
- **Done when**: workflow-lint passes; grep proves zero `${{ inputs.* }}`
  inside run: bodies of both workflows; both workflows carry --generate-notes
  and the notes step; self --target names the promote commit; a fixture
  dispatch with all three optional inputs empty renders successfully
  (headline/highlights blocks omitted)
- **Depends on**: T148 (final CLI argv; .github/release.yml lands in T151 as
  a runtime companion, not a build dependency)

#### T152: pin-freshness check + ledger drift close-out
- **Covers**: D-165, R-54
- **Files**: test/checks/release-notes-pin.sh, .github/workflows/ci.yml, test/sections/baseline.json, test/sections/T46-module-structure.test.sh, test/sections/T29-command-registry.test.sh, test/sections/T25-map-selfcheck.test.sh, .gitignore
- **Read first**: test/checks/ai-trace-lint.sh, .github/workflows/ci.yml
  (checks job roster), test/sections/baseline.json,
  test/sections/T46-module-structure.test.sh, T29 anchors
- **Approach**: new checks script `test/checks/release-notes-pin.sh` carries
  the mechanical assertion that the template's
  `@chenw521/gos@<pin>` equals package.json version (fail with fix guidance);
  CI wiring so the check actually runs; ledger drift lands in the same wave
  per the pinned order — gate codemap re-scan FIRST (the new ops module and
  gitseed/changelog edits move T46/T47 anchors), then all content commits
  finish (T147-T151 including the skill file), then content-sha re-pin, then
  emit-baseline, then the changelog add record, then the whitelist commit
  (ai-trace growth from the T147 keep-refs fixture is the conscious delta;
  shrink-guard adjudication stays with the user, DI-3); full suite LAST
  before gate all.
- **Done when**: pin check exits 0 on the release commit shape and fails
  loudly on a mismatch fixture; the check runs in CI; full suite green with
  the new sections registered in baseline.json; ai-trace whitelist landed in
  pinned order with the changelog record ahead of it
- **Depends on**: T147, T148, T149, T150, T151

## Delivery discipline

- Feature branch only (main is PR-only): all waves land on
  `feat/orca-release-notes`; one plan, one branch.
- Stage commits run with a CLEAN index: wave files are staged only after
  `gos commit <stage>` (or the stage commit sweeps them under the advance
  label).
- Closeout order: full suite → `gos changelog add --summary "..." --refs
  "D-159,D-160,D-161,D-162,D-163,D-164,D-165"` → gate all → approve/commit →
  PR.
- R-09 deviation note: spec wording promised en+zh locale entries for the
  subcommand's help lines, but the changelog family has no locale consumption
  path (en.cjs/zh.cjs carry no changelog.* help keys — verified during
  plan-attack round 4). The registry entry lands literal-English per family
  precedent; locale keys defer to DI-4. Surfaced for user awareness at plan
  approval.

## Deferred Ideas (plan-level)

- DI-4: locale consumption path for changelog family help/usage text (en+zh
  pairs) — prerequisite for localizing the notes sub's usage lines.

## Observable Truths

### T-01: frozen layout render (spec T1)
- **Expected**: golden fixture renders headline-optional / highlights-optional
  / empty-group-omit / keep-refs / prev-link variants; refs stripped, (#N)
  kept, verb heads kept; stdout byte-exact
- **Verify**: `bash test/sections/T147-changelog-notes.test.sh` → 0 failed

### T-02: fail-closed gates (spec T2)
- **Expected**: each named rejection exits 1 with zero stdout; vX≡x;
  non-semver/uppercase-V die invalid-tag; duplicate-tag; unreleased-request
- **Verify**: T147 gate assertions → 0 failed

### T-03: highlights matcher contract (spec T3)
- **Expected**: zero-hit/ambiguous die listing candidates; `|`-in-token and
  empty token die; same-bullet duplicates collapse; absent flag omits section
- **Verify**: T147 matcher assertions → 0 failed

### T-04: headline grammar (spec T4)
- **Expected**: absent → body starts at first heading; multi-line/#-leading/
  >120cp die headline-malformed; unknown flags die
- **Verify**: T147 + T148 assertions → 0 failed

### T-05: workflow wiring + env indirection + pin (spec T5)
- **Expected**: both workflows use the subcommand + --generate-notes; inputs
  env-indirect only; template pin == package.json version
- **Verify**: `bash test/workflow-lint.sh` → pass AND
  `bash test/checks/release-notes-pin.sh` → pass (release-time published-pin
  check stays in the ship checklist, not a build truth)

### T-06: seed asset semantics (spec T6)
- **Expected**: fresh repo receives .github/release.yml; pre-existing file
  survives every seeding path
- **Verify**: T52-style gitseed fixture assertions → 0 failed

### T-07: single-track contract untouched (spec T7/R-53)
- **Expected**: add/lint/promote sections pass unchanged
- **Verify**: full suite run (`.gos/cache/section-runs/<ts>.log`) —
  T109/T144/T145/T146 sections 0 failed

## Risks

- ai-trace whitelist grows from the keep-refs fixture → pinned landing order
  in T152; growth surfaced to the user (DI-3 adjudication pending)
- workflow-lint contract change can red unrelated fixtures → update the
  contract and its fixtures in the same commit (T150)
- Registry insertion displaces frozen-string pins → content-sha re-pin flow
  in T152, never --emit-baseline alone
