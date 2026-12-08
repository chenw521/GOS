# Spec: ORCA-style release notes renderer (`gos changelog notes <tag>`)

> **Date**: 2026-12-08 | **Level**: Lv3 | **Status**: Draft (post-red-team)

## Goal

Add a read-only renderer subcommand `gos changelog notes <tag>` that turns a
promoted CHANGELOG version section into an ORCA-style release-notes manual top
region, consumed by the seeded release workflow and the self-repo release
workflow; GitHub auto notes (via `--generate-notes`) append the grouped PR
listing and the Full Changelog link below it.

## Motivation

User ruling recorded at `.gos/concerns.md:141`: release notes should follow the
ORCA style (stablyai/orca releases) — user-view headline, prose voice, emoji
section markers, curated highlights. The p23 spec missed this ruling: both
release workflows still slice the raw `## [tag]` section with awk and feed it
to `gh release create` unchanged. The cure is confined to the render layer;
the CHANGELOG single-track contract (add/lint/promote validators) stays
untouched.

## Requirements (R-NN)

- **R-01**: (intent, auto) ORCA-style release notes renderer (`gos changelog
  notes <tag>`) feeding the release template and self-repo workflow; render
  layer only, CHANGELOG single-track contract untouched.
- **R-02**: `gos changelog notes <tag>` renders the manual top region to
  stdout per the frozen layout: optional headline block, optional `⭐
  Highlights` (curated, plain bullets; picks REPEAT in the full lists below —
  highlights preview, never remove), `📝 Other changes` with `🐛 Bug fixes`
  and `🧰 Enhancements` full sub-lists (an empty sub-group renders no heading),
  and an `In case you missed it` prev-link line when a previous version
  section exists. Prev-link default shape is plain text with no URL (`**In
  case you missed it:** the previous release, vX.Y.Z.`); the optional
  `--prev-url-prefix <prefix>` flag turns it into a link
  (`prefix + v<tag>`) for workflows that know their repo URL. Prev = the
  section that follows the target in file order (no sorting, no guessing); no
  previous section → the line is omitted. Bullets keep their verb head, carry
  no per-bullet emoji, and a bullet whose first word is neither a category
  verb nor a conventional token falls verbatim under 🧰 Enhancements — never
  gated, never rewritten. On success stdout contains ONLY the rendered
  markdown (byte-exact); every diagnostic goes to stderr.
- **R-03**: Fail-closed named gates over section shape only: changelog-missing,
  no-header, invalid-tag (non-semver argument or uppercase `V` prefix),
  section-not-found, duplicate-tag (judged AFTER `^v` normalization),
  unreleased-request, nothing-to-render (section has zero bullets),
  headline-malformed, empty-flag-value, unknown-flag — each exits 1 with a
  named English reason and zero stdout. Gate reasons stay literal English
  strings (not locale keys). Entry validation and package-version checks stay
  out of scope; duplicate-tag detection lives in the renderer's own pass over
  `parseChangelog` output (no shared-surface change).
- **R-04**: An agent skill (`skills/release-notes/SKILL.md`) drafts headline
  candidates and highlights candidates from the full section content and PR
  summaries. Evidence protocol is a hard precondition inside the skill, not
  prose: every evidence quote must be an exact substring of the target
  section's ref-stripped bullet text, and every cited PR number must have been
  resolved via `gh` in the drafting session; unverifiable evidence disqualifies
  the candidate. The human selects.
- **R-05**: `--headline "<text>"` renders the chosen descriptive headline as
  the body-leading H2; the value must be a single line (internal newlines
  fold to spaces), must not start with `#`, is trimmed, and caps at 120
  codepoints — violations exit 1 as headline-malformed. `--highlights
  "<token>|<token>"` maps picks onto the target section's bullets by unique
  substring match on ref-stripped, whitespace-collapsed text (corpus is
  constant, independent of `--keep-refs`); the separator is `|` — a token
  containing `|`, or an empty/whitespace-only token, exits 1; a token matching
  zero or 2+ bullets exits 1 listing the candidates; duplicate tokens that
  resolve to the same bullet collapse silently. Absent flags omit their
  blocks; present-but-empty flag values exit 1 (distinct from absent).
  Unknown flags or extra positionals exit 1 (mirrors parsePromoteArgs).
- **R-06**: Both release workflows render notes via the subcommand and pass
  `--generate-notes` to `gh release create`. All workflow dispatch inputs
  (`tag`, `headline`, `highlights`, `prev-url-prefix`) reach the shell ONLY
  through `env:` indirection with quoted `"$VAR"` expansion — `${{ }}`
  interpolation inside `run:` bodies is banned and asserted by workflow lint.
  The self-repo promote stage fixes the pre-existing `--target "$GITHUB_SHA"`
  defect: the release tag points at the promote commit (`git rev-parse HEAD`
  after the changelog commit), matching the template's `promoted_sha` shape.
  The template npx pin rides the release commit that carries the notes
  subcommand; `test/workflow-lint.sh` pin-count and promote-job contracts
  update with the new step (2x npx becomes the new count or the fused form),
  and the env-indirection rule enters its assertions.
- **R-07**: `.github/release.yml` ships as a seeded asset backed by a new
  template master plus a gitseed manifest row (dest-to-master pairing),
  registered in the neverOverwrite lists at every seeding call site
  (bootstrap-if-missing: a pre-existing file is never overwritten), plus a
  self-repo copy. Default categories key on `enhancement` and `bug` labels
  with a `*` catch-all; repos reshape their own copy. The new files reconcile
  through pack-check/census (skill and template already ride the npm payload)
  and `.github/RELEASE.md`'s promote section updates to describe the notes
  step.
- **R-08**: CHANGELOG single-track contract unchanged: `changelog add`,
  `changelog lint`, `changelog promote` outputs and validators byte-compatible
  with the pre-task G-suite (the renderer consumes `parseChangelog` read-only;
  no shared validator or parser edits).
- **R-09**: Ledger and suite-surface drift lands with the waves, not after:
  gate codemap runs before dependent sections, and the T46 scan-set anchors,
  T29 command-registry three-way consistency (switch case / registry / docs
  scan — new `changelog notes` mentions stay in-registry), T52 gitseed-render
  fixtures, and `test/sections/baseline.json` floor all move in the same task.
  Locale entries for the new subcommand's help/usage lines land in en AND zh
  (gate reasons themselves stay literals). The ai-trace whitelist lands in the
  pinned order — all content commits finish, then content-sha re-pin, then
  emit-baseline, then the whitelist commit — and its growth (the `--keep-refs`
  golden fixture necessarily carries D-nn-shaped tokens) is a known delta
  against the shrink guard whose standing adjudication (fixture-heredoc
  exemption vs re-base per release, lesson 944e2a84) is still owned by the
  user.

## Approach

### Selected Approach

The renderer is a pure function over `changelog-core.parseChangelog` output:
read the changelog via the shared root-anchored resolver, locate the target
version section, classify bullets (Fix verb → 🐛; every other verb → 🧰),
transform and emit. No network, no lock (read-class, single pass), no new
state; the only environment reads are the changelog file itself. The agent
skill owns the only non-deterministic steps (headline and highlights
drafting) and hands finished strings to the human, who passes them through
workflow inputs or CLI flags. GitHub auto notes own the PR listing, the
contributors row, and the compare link.

### Alternatives (Rejected)

- ~~Renderer pulls PR entries via gh api~~: network + token surface inside a
  pure render; duplicates GitHub auto notes.
- ~~Mechanical count headline/prose lead~~: fake prose, retired by D-163.
- ~~gos invokes an LLM internally~~: breaks the deterministic-CLI philosophy.
- ~~Prev-link URL from git remote~~: adds an environment assumption (bare
  repos, non-GitHub origins, worktrees) to a pure render; the workflow knows
  its URL better and passes `--prev-url-prefix` explicitly.

## Design Decisions (D-NN)

### D-159: Notes render the manual top region; What's Changed comes from GitHub auto notes plus .github/release.yml grouping

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A manual top region + auto notes (chosen) | REST API: body is pre-pended to generated notes; categories live in .github/release.yml | ORCA-isomorphic layout; renderer stays network-free | PR grouping rides repo label habits; +1 seeded asset | both `gh release create` call sites; seeded `.github/release.yml` |
| B renderer pulls PRs | renderer gains network+token | single-file output | impure render, duplicate of auto notes, golden tests break | renderer network surface |
| C no What's Changed | — | smallest | drops the user-required PR section | — |

why-not: B renderer pulls PRs — duplicate machinery plus credentials in a
render path; C no What's Changed — cuts the requested PR listing.
recommendation: A — conditional: default categories ship in the seeded config.
deepen: closed (docs dig at `.gos/task/57786cbb/dig/d159-github-notes-api.md`).

### D-160: Headline drafting is an agent skill; --headline consumes the human pick

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A skill + flag (chosen) | model calls live in the agent layer only; skills are the agent entry point | ruling lands fully; renderer deterministic | +1 skill asset; dispatch input plumbing | skill file; workflow headline input; --headline |
| B README documentation | zero new asset type | thinnest | agents never load README prose; no structured contract | README section |
| C LLM inside gos | — | most automated | breaks deterministic CLI | — |

why-not: B README documentation — wrong discovery channel for agents; C LLM
inside gos — architecture break.
recommendation: A — conditional: skill stays out of the router table.
deepen: closed. (The original count-draft fallback was retired by D-163.
Protocol-landing checklist (lesson 871efddc) disposition: (1) routing row —
waived by ruling with the discovery channel named here; (2) CLI hard gate —
the renderer's fail-closed gates; (3) template/example fields — the workflow
dispatch inputs + skill argv emission; (4) executors know it — the release
guide README section and the template's step comments name the skill and its
trigger moment.)

### D-161: Layout: ⭐ Highlights (curated), 📝 Other changes with 🐛 Bug fixes and 🧰 Enhancements sub-groups; verb heads kept; emoji on headings only

Sample render over the 62 real [Unreleased] bullets (evidence:
`.gos/task/57786cbb/dig/ga2a-sample-render.md`) exposed that 58/62 entries are
Add verbs — a full three-group wall — and drove the user's re-cut: curated
highlights on top, full inventories below, emoji carried by headings, verb
heads kept in every bullet. Fix verbs land under 🐛 Bug fixes; every other
verb lands under 🧰 Enhancements. D-nn/R-nn trace groups are stripped by
default (`--keep-refs` retains); `(#N)` issue references stay. Red-team
amendments: highlights picks repeat in the full lists (preview, not removal);
an empty sub-group renders no heading; a bullet whose first word is not a
category verb or conventional token falls verbatim under 🧰 Enhancements; the
prev-link line is plain text by default with an optional `--prev-url-prefix`
link form; ref-stripped text gets whitespace-collapse + trim normalization
shared with validateEntry's summary computation.

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A curated + full sub-groups (chosen) | user ruling on the real-data sample | user-view shape without losing the full inventory | highlights need a selection channel (D-162) | renderer bullet layer; golden fixtures |
| B two hard groups | original sketch | fewer sections | Docs/Chore mislabeled as enhancements | — |
| C flat list, refs kept | raw fidelity | zero mapping | ORCA style abandoned | — |

why-not: B two hard groups — mislabels non-enhancement verbs; C flat list,
refs kept — drops the goal style.
recommendation: A — frozen seeded contract; emoji table changes go through
deprecation, never silent re-mapping.
deepen: closed (sample-render dig).

### D-162: Highlights picks come from the skill flow via --highlights unique-substring matching; the section is omitted when empty

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A skill + substring flag (chosen) | skill pass already reads everything; substrings are auditable in workflow logs | one human-review channel; fail-closed ambiguity | +1 flag contract | skill output; renderer matcher |
| B ordinal indexes | promote preserves order | shortest argv | human reviews the [Unreleased] view, ordinals drift | — |
| C mechanical default picks | zero interaction | — | truncation is not curation | — |

why-not: B ordinal indexes — view mismatch between human review and render;
C mechanical default picks — not curation.
recommendation: A — substring match runs on ref-stripped bullet text with `|`
as the token separator (commas saturate real bullets).
deepen: closed.

### D-163: Headline is a skill-drafted descriptive summary of the version; count drafts retire; absent flag omits the block

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A descriptive skill headline (chosen) | counts stopped being a headline once the skill flow exists; fake prose banned | honest, human-gated | no headline without the skill pass | body-leading H2 |
| B count draft fallback | CI safety | — | user ruling retires it | — |
| C required --headline | purity | — | breaks CI runs without the skill pass | — |

why-not: B count draft fallback — ruling retires counts; C required
--headline — headless runs die needlessly.
recommendation: A — absent `--headline` renders no headline block; the body
starts at Highlights.
deepen: closed.

### D-164: Notes gates fail closed with named reasons over section shape only

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A fail-closed named gates (chosen) | an empty/partial body fed to gh makes a broken release | promote-style named deaths; uniform failure mode | none in this chain | renderer gate layer; workflow `set -e` path |
| B degrade to empty + warning | CI continuity | — | broken releases | — |
| C reuse the full promote ladder | borrowed rigor | — | out-of-scope validation (lint/promote jobs) | — |

why-not: B degrade to empty + warning — a broken release costs more than a
failure; C reuse the full promote ladder — the renderer does not own entry
or package checks.
recommendation: A — gate set: changelog-missing, no-header, invalid-tag,
section-not-found, duplicate-tag, unreleased-request, nothing-to-render,
headline-malformed, empty-flag-value, unknown-flag.
deepen: closed.

### D-165: Notes go to stdout; workflows add --generate-notes; the pin rides the release carrying notes; .github/release.yml seeds

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A stdout + generate-notes + seed (chosen) | consumers are shells that redirect; pin discipline (D-157) demands the pinned version exist | zero new flags; gitseed manifest +1 row; default categories bootstrap-if-missing | pin bump must land with the release commit; unlabeled PRs fall to catch-all | renderer output; both workflows; gitseed manifest; seeded config |
| B add --out flag | file-first consumers | explicit | no current consumer; +1 test surface | — |
| C no seeded config | repo-owned | zero assets | scenario grouping stays theoretical | — |

why-not: B add --out flag — no consumer; C no seeded config — cuts the
grouping carrier.
recommendation: A — default categories key on enhancement/bug labels plus a
catch-all.
deepen: closed.

## Scope

### In Scope

- `gos changelog notes <tag> [--headline <text>] [--highlights "a|b"]
  [--keep-refs] [--prev-url-prefix <prefix>]` in `bin/lib/task/changelog.cjs`
  + a render module under `bin/lib/ops/`, command registry + usage strings,
  locale entries (en AND zh) for help/usage lines.
- New skill `skills/release-notes/SKILL.md` (headline + highlights drafting
  with the R-04 evidence protocol, selection protocol, argv emission).
- Template `templates/git/node/release.yml.tpl`: notes step + `--generate-notes`
  + optional headline/highlights/prev-url dispatch inputs, env-indirection
  form, promoted-sha target (already present); self-repo
  `.github/workflows/release.yml` same wiring plus the promoted-sha defect fix.
- New template master for `.github/release.yml` + gitseed manifest row +
  neverOverwrite registration at all seeding call sites + self-repo copy.
- `test/workflow-lint.sh` contract update (npx count, promote-job assertions,
  env-indirection assertions).
- Golden fixtures + G-suite tests: layout (headline/highlights/empty-group/
  keep-refs/prev-link variants), gates, substring matching, stdout byte
  purity, tag normalization equivalence.
- `.github/RELEASE.md` promote-section update; pack-check/census
  reconciliation for the new files (skill + template already npm-shipped).
- Ledger/suite-surface drift: T46 anchors, T29 registry consistency, T52
  gitseed fixtures, `test/sections/baseline.json` floor; gate codemap before
  dependent sections.
- ai-trace whitelist landing in pinned order (content commits → content-sha
  re-pin → emit-baseline → whitelist commit); the whitelist growth the
  `--keep-refs` fixture forces is a known delta pending the user's standing
  shrink-guard adjudication (lesson 944e2a84).
- A mechanical pin-freshness assertion: template npx pin == package.json
  version (new check in the G-suite or release-validate.sh).

### Out of Scope

- Any change to `changelog add` / `lint` / `promote` behavior or validators,
  or to any shared parser/validator surface.
- PR listing, contributors row, or the Full Changelog compare link produced by
  the renderer (all three are GitHub auto-notes output).
- Any LLM/model invocation inside gos itself.
- Localization of rendered notes content (English-only seeded output; gate
  reasons stay literal English, not locale keys).

## Deferred Ideas

- DI-1: zh locale coverage for the new skill prose (when zh skill packaging
  lands repo-wide).
- DI-2: `--prev-url-prefix` defaulting from git remote for local runs (only if
  a seeded repo asks).
- DI-3: shrink-guard fixture-heredoc exemption (standing adjudication,
  lesson 944e2a84 — owned by the user, not this task).

## Observable Truths (T-NN)

- **T1**: On a fixture changelog, `notes <tag>` prints the frozen layout —
  headline block only with `--headline`, ⭐ Highlights only with
  `--highlights` (picks repeat in the full lists), 📝 Other changes with
  🐛/🧰 sub-lists where an empty sub-group renders no heading, missed-it line
  only when a previous section exists (plain-text default, linked form under
  `--prev-url-prefix`); refs stripped, `(#N)` kept, verb heads kept;
  `--keep-refs` retains trace groups (own fixture); success stdout is
  byte-exact the rendered markdown.
- **T2**: `notes` on a tag with no section exits 1 printing a named reason and
  nothing on stdout; `notes vX` and `notes x` render identically; a
  non-semver argument or uppercase `V` dies invalid-tag; a duplicate-tag file
  dies duplicate-tag; a request for [Unreleased] dies unreleased-request.
- **T3**: `--highlights` with a zero-hit or ambiguous token exits 1 listing
  the candidates; a token containing `|` or an empty token exits 1; duplicate
  tokens resolving to one bullet render once; without the flag the Highlights
  section is omitted entirely; an empty-string flag value exits 1.
- **T4**: Without `--headline` the body starts at the first section heading;
  a multi-line, `#`-leading, or >120-codepoint headline value exits 1 as
  headline-malformed; unknown flags exit 1.
- **T5**: Both release workflows render notes through the subcommand and pass
  `--generate-notes`; every dispatch input reaches the shell via `env:`
  indirection with quoted expansion (asserted by workflow lint); the template
  npx pin equals the releasing package.json version (mechanical check).
  (The pin pointing at a PUBLISHED version is a release-time procedural check
  in the ship checklist, not a build-time truth.)
- **T6**: A seeded repo receives `.github/release.yml` with default
  categories; a pre-existing file survives every seeding path (registered in
  the neverOverwrite lists).
- **T7**: The changelog add/lint/promote G-suite passes unchanged against the
  pre-task suite; duplicate-tag detection adds nothing to shared surfaces.

## Red Team Record (Lv2+ mandatory before user approval)

| Round | Perspective | Findings | Dispositions (A/AP/R-with-facts/D) |
|:---|:---|:---|:---|
| 1 | misuse/safety | 11 (1 Critical, 7 Major, 3 Minor) | F1 A (env-indirection ban + lint assertion, R-06/T5); F2 A (headline-malformed gate, R-05/T4); F3 A (`\|` separator, R-05); F4 A (highlights dispatch input, R-06); F5 AP (plain-text default + `--prev-url-prefix`, R-02); F6 A (`^v` normalization + invalid-tag gate, R-03/T2); F7 AP (evidence protocol hard precondition in skill, R-04; PR resolution stays in-session); F8 A (neverOverwrite registration, R-07/T6); F9 A (mechanical pin check, In Scope/T5); F10 A (dedupe by resolved bullet, R-05/T3); F11 A (promoted-sha fix folded into R-06) |
| 2 | edge/exception | 11 (7 Major, 4 Minor) | F1 A (separator protocol, R-05); F2 A (tag matching five-point rule, R-03/T2); F3 A (picks repeat; user's `📝 Other changes` name kept); F4 A (non-verb fallback rule, R-02); F5 A (unknown-flag die, R-03/R-05); F6 A (stdout byte purity, R-02/T1); F7 A (prev-link contract + file-order prev, R-02); F8 A (headline folding/`#` rejection, R-05); F9 A (empty-value die, R-03/T3); F10 A (whitespace-collapse normalization, R-02/R-05); F11 A (corpus pinned to target section, R-05) |
| 3 | completeness | 14 (1 Critical, 8 Major, 5 Minor) | F1 AP (T1 gains `--keep-refs` + landing-order item; shrink-guard growth is a known delta deferred to the user's standing ruling, DI-3); F2 A (workflow-lint contract update, In Scope); F3 A (highlights dispatch input, R-06); F4 A (prev-link frozen contract, R-02); F5 A (template master + manifest pairing, R-07); F6 A (empty-group omit + T1 fixture); F7 AP (T5 split: build-verifiable vs release-procedural); F8 AP (871efddc four-item disposition table recorded under D-160; item 4 discharged via release guide + template comments); F9 A (ledger/suite-surface drift item, R-09); F10 A (gate reasons literal; locale limited to help/usage, en+zh); F11 A (pack-check note + npm-shipping statement, R-07); F12 A (RELEASE.md update, In Scope); F13 A (Out-of-Scope reworded to compare link); F14 A (duplicate-tag detection inside renderer pass, R-03/R-08/T7) |

> Disposition key: ACCEPT(design change landed) / ACCEPT-PARTIAL /
> REJECT(factual counter-evidence cited) / DEFER(to DI-n).
> Verdict: converged — no round escalated a finding to the user except the
> standing shrink-guard adjudication (pre-existing, DI-3).

## Risks

- Mechanical grouping mislabels a hand-written entry → mitigation: verb heads
  kept so readers see the original classification; non-verb bullets fall
  verbatim under Enhancements; mislabels are cosmetic, not destructive.
- Pin window (merged but unpublished) breaks fresh-seeded CI → mitigation: the
  pin bump rides the release commit (D-165) + mechanical pin==version check.
- Catch-all dilution of PR scenario grouping → mitigation: default categories
  shipped; repos reshape their own config (neverOverwrite, bootstrap-if-missing).
- Skill drift from renderer contract (candidates reference dropped bullets) →
  mitigation: unique-substring fail-closed matching rejects stale picks loudly;
  evidence protocol requires exact substrings of current section text.
- ai-trace whitelist grows from the `--keep-refs` fixture → mitigation: pinned
  landing order; growth is a conscious, surfaced delta pending DI-3.
