# P28 — quick-fix batch 2: thirteen daily-friction papercuts

Level 3 task under phase `P28: quick-fix batch 2`. Same rationale as P25:
clear the friction class before the structural phases begin. Three classes:
gate/commit (7 fixes), routing (2), UX/workflow (4). Issue refs are the
13 forge issues named in the intent.

Requirements: R-01 (intent), R-39 (gate/commit class, T1 + T3-T8), R-37
(routing class, T9-T10), R-38 (UX/workflow class, T11-T13 plus T2).

Observable truths T1-T13 are registered in task state (one per issue).

## D-141 Post-freeze decisions are legitimate (born-after exemption)

Issue #86. `digClosureFailures` flags `dug_at > frozen_at` as a forged
anchor without consulting `born_at`, but `decision add` stamps
`dug_at = born_at`, so any decision recorded after the THINK freeze (for
example a REVIEW Phase 1 ruling, which the gos-review skill prescribes)
is flagged forged by construction. No CLI verb can clear it: the freeze
stamp is only written by a passing freeze check, `commit think
--refreeze` runs the same check, `stage back` never reopens the closure,
and there is no `decision rm`.

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| born-after exemption | a decision that did not exist at freeze time cannot forge a pre-freeze dig | aligns the forged leg with the era test the stamp-missing leg already uses; tamper detection for pre-freeze decisions unchanged; zero new verbs | one more branch in the check; born-after gate cases to add | `digClosureFailures` forged leg; the REVIEW Return-to-BUILD disposition flow becomes usable again |
| defer as the exit | "born after freeze" and "out of task scope" are one concern | a single verb covers both | semantic conflation: defer's job is coverage removal, not innocence proofs; welding them makes any later tightening of one break the other | decision defer verb plus coverage gate |
| unconditional refreeze | a stale freeze stamp should just be restamped | shortest diff | unconditional restamping whitewashes real tampering (swapped evidence with a fresh stamp) — the exact attack the forged check exists to catch | the dig-closure check's credibility as a whole |

why-not: defer — carries an innocence proof on a scoping verb; unconditional refreeze — abandons tamper detection, a security-semantics regression.
recommendation: born-after exemption — conditional: the exemption requires
born_at present AND strictly greater than frozen_at (strict `>`, matching
the forged leg; the stamp-missing leg's `>=` is a different question and
stays as-is) AND the dug_sha hash passing; pre-freeze decisions keep the
strict forged check. A born_at missing on a dug_at-bearing row fails
closed (no legitimate producer of that shape exists).
Trust boundary (red-team finding, recorded): dug_sha binds against
post-recording swaps in the git-visible history, not against hand-edits
of state.json itself; ruling/waiver shape validation (who may claim a
ruling) is the P24 consent-gate lane and is deferred there.
deepen: closed - verified the era-semantics precedent (stamp-missing leg),
the single freeze-stamp writer, and the absence of a decision rm verb.

## D-142 Decision defer verb (coverage scope removal)

Issue #97. Re-scoping an approved task needs a state.json edit today: both
coverage consumers (`checkBidirectional` and the `gate coverage` builtin
layer) require every `state.decisions` row to be covered by the plan,
superseded rows included, and no verb removes or defers a row.

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|:--|
| dedicated defer verb | re-scoping is a real recurring flow; "parked out of this task" deserves its own status | precise semantics: status=deferred plus defer_to/deferred_at recorded; row preserved (append-only); both coverage consumers skip deferred rows | new verb surface; two gate branches; list display carries the deferred state | `gos decision defer D-NN --to "<target>"`; checkBidirectional; gate coverage builtin layer; decision list status column |
| reuse supersede | "superseded" is close enough to "out of scope" | no new verb | wrong semantics (supersede means replaced by another decision, requires a supersedes target) and skipping all superseded rows is a broader change than the defect needs | existing supersede flow plus a status filter in coverage |
| concerns.md parking only | the curated list is the parking spot | zero code | the blocker is the state row itself; a concerns note never unblocks the gate, and hand-editing state.json is banned | .gos/concerns.md (symptom relief only) |

why-not: reuse supersede — replaces one decision with another, not parks it, and opens every superseded row at once; concerns.md parking only — the parked note does not lift the coverage gate.
recommendation: dedicated defer verb — conditional: the skip lands on both
coverage consumers; the coverage gate additionally fails when decisions
exist but every one of them is deferred (defer-all must not read as full
coverage); defer refuses superseded rows (aligned with amend's refusal)
AND covered rows (a plan task already declares their Covers — dangling
references must be resolved by re-planning first); `cover` refuses to
revive a deferred row; revival goes through `gos decision defer D-NN
--undo`; the archived-phase guard follows the amend/cover pattern (not
supersede's unguarded dual-store flip), so DONE-phase rows are never
re-scoped retroactively; stateless-repo lanes defer project-only rows
under the same guard. All new user-facing copy lands as en+zh locale keys
(i18n contracts discipline).
deepen: closed - verified both coverage consumers lack status filtering,
cover writes status unconditionally, and the amend/cover archived guards
are the right precedent.

## D-143 Glob matcher: brace expansion and directory prefix

Issue #84. `globToRegex` escapes braces and commas as literals, and a
directory entry (`dir/`) compiles to an anchored regex that matches no
descendant. The issue corpus: 57 declared files reported undeclared
across five brace/directory shapes. The matcher is shared by three
consumers: plan Files matching (diffHitCheck), gates.json protect rules,
and the semantic allowlist.

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|:--|
| shared matcher upgrade | brace groups and directory prefixes are what the syntax means; authors of all three consumers write by that intuition | one implementation; plan Files, protect and allowlist stay in one dialect; `backend/{a,b}/**`-style protect rules benefit too | allowlist/protect entries carrying literal braces change meaning (near-zero real usage); needs bounds: single-level expansion, trailing slash only for prefix, expansion count capped | `globToRegex` plus diffHitCheck, protect-rule matching and the semantic allowlist |
| expand only on the plan-Files side | the defect was reported on plan Files only | smallest blast radius | two glob dialects in one codebase; protect and allowlist authors hit the same wall next | a plan-Files-only matching layer (dialect fork point) |
| document full globs only | train the authors, not the tool | zero code | fights author intuition; the 27-task plan wrote braces naturally and would again | every future plan and allowlist author's discipline |

why-not: expand only on the plan-Files side — dialect forking is chronic debt; document full globs only — the 57-file false-positive count proves author intuition is already brace semantics.
recommendation: shared matcher upgrade — conditional: single-level expansion
only; NESTED braces die loudly (v1 unsupported — a literal fallback would
reimport the silent never-match class this fix kills); expansion result
count overflow dies loudly (a warn-and-continue fallback leaves protect
rules silently unmatched — fail-open, contradicting D-146's stance); the
over-broad veto (`**`) is evaluated on the EXPANDED patterns so a brace
group cannot assemble a catch-all allowlist entry past the veto; trailing
slash triggers prefix matching (bare names stay exact-match); the
incidental positive side effect on protect-rename porcelain lines is
pinned by a test so a future cleanup cannot silently drop it.
deepen: closed - counted the issue corpus across five shapes, confirmed
the matcher is shared by three consumers, and verified the over-broad
veto reads raw strings before expansion.

## D-144 Requirement claim mirrors project-only rows

Issue #83. `requirement claim` performs a dual-store lookup (state union
project, same as drop) but writes one-sided: for a row living only in
project.json it prints success and saves the project, never touching task
state. `checkBidirectional` builds its requirement set from state only, so
plan Covers referencing such rows pass `commit plan` and then block
`commit build` — the most expensive rework point. The add branch's own
comment declares the mirror design ("claimed task's state mirrors the row
for its phase-local view"); add mirrors on creation, claim does not.

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| claim completes the mirror | the dual-store design is documented in the add branch; claim is the "claim into this task" verb, so mirroring is its job | fixes the design gap instead of routing around it; checkBidirectional untouched; `requirement list` state view and the gate finally agree; aligns with add | the mirrored row is a copy of project data and can drift from the project row later — the same cost the add mirror already carries | requirements.cjs claim branch; state.requirements (plan Covers pass, commit build unblocked) |
| gate unions the project store | project.json is the truth source; let the gate read both | no new writes | the phase-local view design is gutted: state.requirements stays permanently incomplete, the state-only list view and the gate keep disagreeing, and the semantic commit reads two stores | checkBidirectional (read surface grows, write surface untouched) |
| document: do not cover project rows | task plans should not reference project requirements | zero code | fights the roadmap flow where phases carry project requirements into tasks; failure surfaces at BUILD end, the costliest rework point (the issue's own words) | every Lv4 task plan author |

why-not: gate unions the project store — bypassing the write leaves the mirror half-built and the state view lying; document: do not cover project rows — pushes the failure to the worst moment.
recommendation: claim completes the mirror — conditional: the mirror copies
the FULL project row including status (a dropped row must not render as
active in the state view); rows already in state keep the set-phase-only
behavior; the not-found-in-either-store die stays. Detection timing also
moves earlier per the issue's core complaint: the Covers↔requirements
validation gains a commit-plan-time leg so ghost references surface at
re-plan cost, not at BUILD end. Stale-copy fix lines (the
plan-covers-ghost-requirement fix text) are updated in the same change.
deepen: closed - verified claim's dual-store lookup with one-sided writes,
that add auto-assigns ids so it cannot backfill an existing R-NN, and
that checkBidirectional never runs at commit plan today.

## D-145 Replay materializes the cited artifact

Issue #77. `truth verify --replay` writes the receipt from captured stdout
and stores `artifact_path` in evidence, but nothing writes the file — the
design expects the replay command itself to produce it. A command that
does not tee leaves the ✓-then-✗ class: verify passes, `gate truths` reds
on the missing file, and the user hand-materializes the artifact from the
same stdout the replay already captured.

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| replay auto-materializes | with --artifact given and the file still absent after the run, the captured stdout IS the evidence; writing it once more keeps one source | one command, one state; receipt and artifact share provenance; path policy reuses the existing validators | a command that already tees gets its file rewritten (harmless duplicate); the auto-write semantics need help text | the replay write side; gate truths read side stays untouched; the manual branch gains a refuse-up-front |
| refuse up front only | do not write for the user, just fail earlier | no file written by the tool | the friction survives: the user still goes back, adds a tee, reruns — the surprise moves from the gate to verify, two steps remain | the verify error-message surface |
| excerpt becomes the artifact | the pasted excerpt is the evidence, write it | the manual path also becomes one-step | manufactures a file whose provenance is the excerpt itself — weak evidence dressed as a disk artifact, contradicting the replay-is-the-bar evidence grading | the manual verify write side (grading flattened) |

why-not: refuse up front only — relocates the surprise without removing the two-step; excerpt becomes the artifact — contradicts the recorded evidence grading (manual is tolerated but flagged; replay is the bar).
recommendation: replay auto-materializes — conditional: auto-write applies
ONLY to machine-local-zone artifact paths (non-zone tracked paths keep the
refuse-up-front semantics — the existing zone validators skip existence
checks, so a non-zone path can never satisfy write-then-validate and
validate-then-write in one command); the write is atomic and refuses
when the path exists as a non-regular file (directory/symlink at the
cited path); the manual branch refuses up front when a cited artifact
is missing, including zone paths (a new lstat probe — the existing
validators do not probe zone existence, so "reuse the validators" alone
cannot deliver the refuse); the gate side stays untouched. Forgery-margin
note (red-team finding, recorded): replay executes arbitrary argv by
design and the receipt records the command for audit — auto-write adds no
new capability a tee did not already have; the evidence-grading trust
model is unchanged.
deepen: closed - verified the receipt excerpt and the disk artifact are
separate artifacts today, that zone validators skip filesystem probes,
and that non-zone validation requires an in-index regular file.

## D-146 Forbid layer: store exclusion plus ERE dialect hard-fail

Issue #74. Two independent defects in the forbid scan (`git grep -l -E`):
(1) a `**`-scoped rule matches its own text inside the tracked rule store
`.gos/gates.json` — permanently red; (2) PCRE atoms (`\d`, `\w`, `\s`,
`\b`, lookaheads) are not POSIX ERE classes, so a security-flavored rule
silently never fires — fail-open, the worst failure mode for a ban.

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| store exclusion + dialect hard-fail | the self-match is structural (exclude by default); a silently dead security rule must fail closed per the standing hook-classification discipline | both failure modes close at once; a `\d` rule dies at gate time listing POSIX translations (`\d`→`[0-9]`, `\w`→`[[:alnum:]_]`); the exclusion rides pathspec so no scope can self-injure | a hard die adds friction for authors used to PCRE — but silent non-enforcement is worse; docs quoting rule text still need scoped paths | the forbid scan; gates.json rule authors |
| exclusion only, dialect in docs | the structural fix matters, the dialect is a docs note | smallest diff | the `\d` trap stays fail-open — documentation cannot save an unread doc on a security gate | the forbid scan plus gates.json docs |
| auto-translate PCRE to POSIX | users should write anything that works | friendly | regex translation is a minefield: lookaheads have no ERE equivalent and a wrong translation shifts semantics silently — worse than a loud die | a translation layer (a new silent-failure surface) |

why-not: exclusion only, dialect in docs — leaves a fail-open security gate standing; auto-translate PCRE to POSIX — silent semantic drift beats loud refusal for danger.
recommendation: store exclusion + dialect hard-fail — conditional, in four
tiers: (1) the store exclusion is a pathspec-level exclude of the rule
store; (2) atoms dead or harmful under ERE everywhere (`\d`,
lookahead/lookbehind class) hard-die with POSIX translations listed; (3)
GNU-only extensions (`\w`, `\s`, `\b`) that WORK on glibc but fail on
busybox/musl warn as portability advisories instead of dying — hard-dying
them would permanently red working rules (the same defect class this fix
exists to kill); (4) the grep invocation becomes exit-code-aware (exit 1
= no match, exit 2 = error) — any error fails closed instead of rendering
as "no violation" through the swallow-all argv helper. A rule whose
pattern contains more than one ` in ` separator dies as ambiguous (the
lazy first-match split silently re-scopes such rules today). Boundaries
recorded: the excluded store is a tracked, PR-reviewed file (the human
channel guards it); a rule explicitly scoped to the store itself becomes
dead — acceptable, documented. Seed gates.json examples and help state
"POSIX ERE only".
deepen: closed - verified the store self-match, the GNU-only status of
w/s/b, the swallow-all helper hiding grep errors, and the lazy ` in `
split re-scoping patterns containing the separator.

## D-147 gos push composes with its own pre-push guard

Issue #73. The hook rejects any main push without GOS_ALLOW_MAIN_PUSH=1,
and its failure text recommends `gos push` — which issues a bare
`git push` without the env — a circular deadlock between two components of
the same product. The hook's own copy names the exemption as auditable and
notes the aggregate discipline still applies; the push-range checks run on
the allowed path.

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| scoped exemption env in push | the aggregate single commit is exactly the release path the hook text whitelists as auditable | product self-composition; push-range checks (subject lint) still execute; no new escape surface for hand-typed pushes | the env name carries emergency connotations while used routinely — the push output should say "aggregate channel" once for audit clarity | the push child-process env (single call) plus the hook copy fix |
| hook recognizes the aggregate shape | the hook could detect aggregate commits from the two shas | zero env | unreliable: single-commit single-parent describes every normal push; weak discriminators misfire open | a new heuristic judgment surface in the hook |
| --no-verify on the push call | skipping the hook is simplest | one line | skips ALL pre-push hooks including third-party ones and bypasses the range lint — a component disabling its own guard sets the worst precedent | the git invocation (guard surface disabled wholesale) |

why-not: hook recognizes the aggregate shape — sha pairs carry no reliable discriminator and a permissive misfire is worse than an explicit env; --no-verify on the push call — silently dismantles the audit line the hook exists to keep.
recommendation: scoped exemption env — conditional: the env is set strictly
in the aggregate push's child env, never exported (implementation note:
the git helper composes env internally, so the injection is a scoped env
object, not a process.env mutation); the hook's "CI gates the merge"
overstatement is corrected in the same change; a regression test lands
for "gos push succeeds on a hooked repo without a manually exported env"
(the existing T76 case carries the env manually and masks exactly this
defect); the AGENTS.md ruling that agents never self-serve
GOS_ALLOW_MAIN_PUSH governs hand-typed pushes and is unchanged — the bare
emergency path remains by design with hook shape checks, and hardening it
further is deferred to the consent-gate lane.
deepen: closed - verified the range checks execute on the allowed path so
the exemption does not bypass subject lint, that hook-side shape
detection has no reliable discriminator, and that the hook copy is pinned
only by env-name fragments so the correction breaks no test.

## D-148 Machine-local cache zone: seed plus tracked-ness-respecting guard

Issue #72. The seeded `.gos/.gitignore` contains only `.lock`
(brownfield.cjs BF_GITIGNORE_TEXT), so a fresh repo's stage-advance sweep
(`git add .gos/`, which respects ignore rules and nothing else) captures
`.gos/cache/**`, `state.json` and `task/` the moment someone advances a
stage. The issue's own note draws the line: cache/ is unambiguously
machine-local; state.json/task are per-project policy (this repo tracks
its state.json by ruling; `gos track` is the designed flip mechanism).

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| seed cache/ + tracked-ness-respecting add guard | ignore lines get deleted in merges, so a single-layer defense is not enough; the guard must respect tracked files (a blanket exclude would strand deliberately tracked files such as edges.lock-class cache artifacts) | the seed fixes day one, the guard fixes regression; exclude-untracked plus update-tracked keeps tracked cache files flowing; state/task stay per-project via gos track | one more leg in the commit add flow; brownfield's has_lock-style check gains a cache-line advisory | BF_GITIGNORE_TEXT; the ADD_PATHS sweep in commit.cjs (the single add mouth for all stage advances); the brownfield advisory |
| seed everything machine-local | privacy first, new repos all-local | one constant | fresh repos' advance commits go --allow-empty (the ruling behind tracked state/task exists to prevent exactly that); the state/task tradeoff is project policy the product must not pre-answer | BF_GITIGNORE_TEXT with a larger seed |
| add guard only, no seed change | the code defense suffices | no seed semantics touched | the observed burn is precisely fresh repos missing the line; the brownfield adoption path keeps its gap | commit.cjs (seedless repos stay exposed) |

why-not: seed everything machine-local — pre-answers a per-project policy question and breaks the lifecycle-diff ruling; add guard only, no seed change — leaves the original observed burn site unrepaired.
recommendation: seed cache zone + tracked-ness-respecting guard —
conditional, with five red-team corrections folded in: (1) the seed line
uses the CONTENT-exclusion form `cache/**` (never a bare `cache/`
directory exclusion — a parent-dir exclude permanently kills every
negation beneath it, which would structurally dead-end the `gos track`
flip mechanism for cache files, the very mechanism this design relies
on); (2) the brownfield append path becomes semantic skip-if-present
(blind appending would let a later `cache/**` line flip an existing
user negation — "writes only missing lines" must hold under append
order too); (3) the update-tracked re-add leg carries the SAME
spawn-baseline excludes as the primary sweep, so a foreign dirty tracked
cache file cannot re-enter the advance commit through the re-add;
(4) the FRESH-INIT path gains the seeding write (today only brownfield
writes .gos/.gitignore — init never has; T8's subject is fresh init, so
the init/bootstrap seeding point is in scope); (5) the seed also gains
`logs/**` on the same reasoning (runtime audit ledgers are machine-local
by the D-01 ruling; this repo's own root .gitignore already ignores
.gos/logs/ wholesale — receipts evidence transport is a separate
deferred question). The guard pathspec-excludes untracked additions and
re-adds tracked modifications via update-tracked. state/task stay
per-project policy via gos track. Defending against deliberate
`git add -f` or pre-staged files is the ignore-rule + review layer's
job, not the sweep guard's (documented boundary). Migration note:
pre-fix repos whose cache files were already tracked keep flowing by
design (update-tracked); untracking them is a per-repo decision.
deepen: closed - verified the gitignore parent-exclude negation rule
against the track surgery's ignored-diff assertion, the brownfield
append order, the missing init seeding point, and the baseline-exclude
interaction.

## D-149 Model routing honesty: resolve-side fix plus platform-decoupled projection

Issue #85. `gos resolve-model` returns non-inherit models the skills tell
orchestrators to apply, but OpenCode's task tool has no model parameter —
in-session dispatch silently runs the session model. Deeper dig moved the
defect to the resolve side too: `probeModels` hardcodes `session: null`,
so the different-tier dedup (`m !== session`) never fires and the
"different" tier can return the session's own model. The host's default
model sits one field away in opencode.json. The installed
agent-definition channel works today (an agent file's `model:` line is
honored by subagent_type dispatch) — the installed copy just carries
`model: inherit` and drifts from profile changes.

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|:--|
| config as source + adapter projection family (I4-prime) | the models map in config.json is already the single platform-neutral source; what is missing is the projection to host agent definitions, and the auto/adapters registry proves the adapter architecture | resolve-model stays read-class (projection lives in setup); managed marker (`gos:managed`) lets users adopt any rendered file (marker absent = user-owned, never overwritten); hosts without an adapter (codex — and claude in v1, see the conditional below) degrade to the stderr announce; session dedup comes alive; stdout JSON contract preserved for the auto-loop consumer | one setup leg plus a marker convention; the projection is a setup-time snapshot refreshed by rerunning setup | probeModels session detection; cmdResolveModel stderr warning (tier non-inherit and projection unreachable); the projection adapter registry (opencode only in v1); tool-mapping.md plus the three prompt templates and the shipped agents/code-reviewer.md disposition |
| announce only (I1) | the platform gap is not the CLI's to fix; honesty at the decision point is | smallest | heterogeneity stays hand-edited frontmatter with unmanaged drift; the usage text keeps describing a parameter that does not exist | resolve-model stderr plus docs |
| render command per slot (I2) / setup rewrites shipped skill files (I3) | rendering on demand or syncing in place | real in-session routing (I2) | I2 writes outside the repo with per-platform template families; I3 machine-edits tracked assets and churns git; both drift with profile changes | a new out-of-repo write surface / tracked skill assets |

why-not: announce only (I1) — leaves the working channel manual and unmanaged; render command per slot (I2) / setup rewrites shipped skill files (I3) — out-of-repo template families and machine-edited tracked assets carry drift costs beyond a quick-fix batch.
recommendation: config as source + adapter projection family — conditional:
projection runs only in setup (resolve-model keeps its registry read
class); v1 ships the opencode adapter only — claude waits for a model-id
translation layer and is announced as unreachable until then (honest
degradation, not a silently-ignored foreign id); host detection is
config-dir existence (detectPlatforms style), not spawn probes; the
stderr warning fires only when tier is non-inherit AND no projection is
reachable for the detected host; managed files are seed-if-missing and
re-rendered on setup with a stale-model warning, user-owned files are
never touched; the OPENCODE_CONFIG_DIR override remains the operator's
trusted config surface (documented trust boundary); verification of the
projection runs under a HOME/XDG override in the test sandbox so no
test writes the real user config tree.
deepen: closed - verified the session dedup dead code, the two resolve-
model consumers (skills orchestrators and the auto loop on stdout JSON),
the installed agent-definition channel working today, the auto/adapters
registry precedent, and the opencode-shaped id space mismatch that
defers the claude adapter.

## D-150 Router matrix: structural Lv4 gate plus risk-primacy banding

Issue #82. The documented Lv3 profile (new feature, several files, more
than one module, undecided design points) scores 18 + 4 + 1 (brownfield) =
23, landing in the Lv4 band (23+) — the matrix cannot hold its own
definition. History dig: the matrix is untouched since the public-history
genesis commit, no decision or lesson ever calibrated the bands, zero
level-4 task states exist across 71 archive directories and 34 phases
(all phase claims run at the hard-coded Lv3), and the gray-area wording
conflict ("1-2 gray areas" vs "second gray area upgrades to Lv3") was
born inside a single PR. Owner rulings re-anchor the mis-escalation cost
to the token dimension, not pass rates. Arithmetic also shows the
mixed signals draw the quality-cost boundary wrong in both directions: a
large mechanical migration reaches Lv3 on size alone with zero High
design decisions (over-ceremony, no quality gain), while a small risky
gate change can land in Lv2 (a shared-surface change with no REVIEW).

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| structural gate + risk-primacy rules (J1-plus) | Lv4 is a kind of work (multi-phase delivery needing a project container), not a score band; the quality-cost boundary wants risk signals to set floors and size signals to stay within bands | score route caps at Lv3 (overflow impossible); brownfield +1 dropped (zero discrimination); risk floor (High design decisions or shared-surface touch floors at Lv3) and size ceiling (pure-size scores cap at Lv2); gray-area wording aligned; the matrix states its objective: minimum ceremony under acceptable quality risk | in-band double counting remains (low stakes, deferred); doc-only fix with no machine gate — but the router is a skill and the matrix is its mechanism | complexity-matrix.md bands and rules; SKILL.md:82/87 wording |
| re-band only (J2) | moving one boundary fits the profile | smallest | the dead Lv4 band, the brownfield bonus and the wording conflict all survive; a heavier profile hits the wall again | one band-table row |
| full re-weight (J3) | double counting is the root disease | theoretically cleanest | the matrix has never been calibrated — a blind rewrite produces the next unvalidated band set; after Lv4 leaves the score route the in-band stakes are low | the whole weights table (all examples recalibrated) |

why-not: re-band only (J2) — treats the symptom and postpones the collision; full re-weight (J3) — disproportionate cost for low-stakes in-band effects, and uncalibrated.
recommendation: structural gate + risk-primacy rules — conditional: the
rule wording lands on observable facts (High decisions counted as undecided
design points; shared surface bounded by cross-module consumption); a
priority chain is explicit because the new rules collide with the existing
adjustment rules: USER-EXPLICIT INTENT outranks everything ("just fix" on
a risky task is honored, with the risk named aloud in the output —
preserving the b4f15761 no-excess-process semantics), then the RISK FLOOR,
then the SIZE CEILING, then the raw score; the SKILL.md example card that
currently recommends Lv2 for a shared-surface change is added to the
rewrite surface (it becomes illegal under the risk floor); the bands
carry a three-profile self-check example; no level presets and no
benchmark pass-rate numbers appear (the empirical anchor is cost).
deepen: closed - verified the never-recalibrated history, the single-PR
birth of the wording conflict, the zero level-4 corpus, the owner-ruled
cost-dimension re-anchor, and the adjustment-rule collisions.

## D-151 Headless intent gate: default unconfirmed, advance-verb enforcement

Issue #76. Headless init one-shots `intent.confirmed=true` (audited), so
an AI session can init and advance INTENT without the user ever seeing the
restated intent — the observed failure ("why did every stage advance
without a human?"). The two-step machinery already exists: the confirm-only
path (`gos init --confirm`) predates this task and works headless; the
one-shot `init ... --confirm` hole was closed deliberately in both
environments. What is missing is (1) a non-confirming default and (2) any
machine enforcement — no gate reads `intent.confirmed` on advance today.

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| default flip + advance enforcement + explicit opt-in | the silent auto-confirm is the defect; harnesses need non-interactive runs, but "skip the human gate" must be an explicit, audited decision | headless init lands unconfirmed and stops; `commit intent` hard-refuses unconfirmed states pointing at `gos init --confirm`; an explicit opt-in env serves runners and CI with three audited modes (interactive / headless-auto-optin / headless-unconfirmed); the existing two-step machinery is reused as-is | the section runner exports the opt-in env (one line); the U1 section case is rewritten; the auto adapter needs the env if it inits | init.cjs default; the commit-intent advance gate; the section runner env; the audit mode field |
| banner only | a hard gate is too heavy; remind instead | zero behavior change | the observed failure survives: agents do not read banners, and the audit keeps recording that nobody was asked | the existing structured status guidance (delta about zero) |
| one-shot credential token | a gate needs a user-side credential to be real | strongest enforcement | overlaps P24's consent-gate family (issue #90) — building it here duplicates a neighboring phase's lane | P24's credential infrastructure |

why-not: banner only — the mechanism that already exists and already fails; one-shot credential token — P24's lane; duplicating it in a quick-fix batch invites boundary conflicts.
recommendation: default flip + advance enforcement + explicit opt-in —
conditional: the opt-in env is explicitly named, avoids the `GOS_AUTO_*`
prefix (the launcher strips that namespace from spawned sessions), and is
audited; the audit modes are three-valued (interactive /
headless-auto-optin / headless-unconfirmed) and the confirm-only path
WRITES the audit record too (today it touches only the boolean — an agent
and a human confirming would be indistinguishable); the refusal copy
points at the user's half-step (`gos init --confirm`); the refusal is NOT
bypassable by --force (declared explicitly — --force's contract is
plan-snapshot monotonicity only); three stale copy sites update in the
same change (init.cjs:142's "confirms automatically" die text, help.cjs's
headless lines, status.cjs:33's pointer to the wrong command); tasks
already past INTENT at flip time stay unconfirmed-audited (acceptable,
recorded); the opt-in env is an honesty boundary, not an enforcement
boundary — an agent can set envs, and the audit records that it did
(credential-class enforcement stays with P24); phase claim keeps its
auto-confirm (roadmap goals are pre-approved at phase add — a conscious
boundary recorded here).
deepen: closed - verified the two-step machinery predates this fix, that
the confirm-only path writes no audit record today, that the launcher
strips GOS_AUTO_* from spawned envs, and that no gate reads
intent.confirmed on advance.

## D-152 Phase claim gains per-phase level storage and advisory

Issue #75. `phase claim` hard-codes `defaultState(3, goal)` — thin phases
pay full Lv3 ceremony (the reported case: a repo-infrastructure phase ran
spec, three red-team rounds and PLAN scaffolding). Claim also auto-
confirms the intent (kept: roadmap goals are pre-approved at phase add,
per D-151's boundary).

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| per-phase level + flag + non-blocking advisory | level is a property of the phase (thin phases exist objectively), not an improvised judgment at claim time; headless and the auto loop must work without prompts | `phase add/claim` accept `--level <0-3>`, stored per-phase in project.json (default 3, backward compatible); claim builds the task at the phase's level; without an explicit level an advisory line prints (override via --level, matrix referenced by path) — print-only, never blocking, headless/auto safe | a prose goal cannot be mechanically scored by the matrix (it scores task profiles, not one-liners) — the advisory points at the matrix instead of running it | project.json phases[].level; phase.cjs add/claim; gos-project docs wording ("at the phase's claimed depth") |
| interactive confirmation at claim | the issue's literal proposal: require the claimant to confirm a suggested level before state creation | human-confirming the level is most accurate | a prompt in a non-TTY hangs or auto-answers — the same silent-bypass class D-151 just closed; the auto loop claims phases (feral-spawn lesson family) | a new blocking surface on the claim path |
| post-hoc `init <level> --force` | already works today | zero new code | discards task state and needs the spec rescued — a recovery path, not a design (the issue's own rejection) | nothing (status-quo workaround) |

why-not: interactive confirmation at claim — reopens the headless prompt trap; post-hoc `init <level> --force` — an accident-recovery flow impersonating a product mechanism.
recommendation: per-phase level + flag + non-blocking advisory —
conditional: default 3 preserved for existing phases without a level
field; `--level` registers as a value-flag in the phase option parser (an
unregistered flag drops its value into the phase name) and validates the
0-3 range independently (init accepts 0-4; a phase may not); the advisory
prints identically in headless and interactive; locale keys for the
advisory land in BOTH en and zh tables (a missing key prints the key name
itself); the advisory and docs name the Lv2 audit tradeoff (a Lv2 flow
has no PLAN/REVIEW and `decision add` refuses below Lv3 — a thin phase
that needs one recorded decision should claim Lv3); `init --force` stays
as the recovery lane; the advisory cites the router matrix path and
invents no scoring of its own; explicit `--level` overrides are recorded
in project.json by the write itself — agent self-serving of low levels is
the P24 consent-gate class, deferred.
deepen: closed - verified the hard-coded default, the value-flag parsing
surface, the locale fallback printing key names, and the decision-add
level floor.

## D-153 The init coding form joins the help registry

Issue #89. The dispatcher accepts `gos init coding` (init.cjs:40) and the
onboarding hint names it, but the help registry omits the form — help and
the registry disagree on a shipped surface.

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| register the form | a dispatched form missing from help is a registry drift defect, however small | help, registry and dispatcher agree; onboarding hint stops referencing an undocumented form | none beyond the entry itself | the help registry init section; `gos help init` output |
| remove the hint | the form is niche; drop it from onboarding instead | no registry change | the form works and is referenced — removing the hint hides a live surface | the onboarding hint consumers |
| leave as-is | the dispatcher is discoverable in code | zero work | help keeps lying about the surface set | nobody |

why-not: remove the hint — hides a working surface instead of documenting it; leave as-is — the mismatch is the defect.
recommendation: register the form — conditional: the entry lands in both
the registry constants and the rendered help so the three surfaces
(dispatcher, registry, help) stay in lockstep (T13).
deepen: closed - verified the dispatcher, registry and help surfaces
disagree today.

## Coverage map

R-39 ← D-141, D-143, D-144, D-145, D-146, D-147, D-148 (T1, T3-T8)
R-37 ← D-149, D-150 (T9-T10)
R-38 ← D-151, D-152, D-142, D-153 (T11, T12, T13, plus T2 under D-142)

## Deferred Ideas

- Per-slot agent-render command variants of the projection (I2/I3 shapes)
  beyond the setup-family adapter of D-149.
- Claude projection adapter for D-149: needs a model-id translation layer
  between the opencode-shaped models map and claude-native model names.
- Matrix signal merging / re-weighting if in-band misjudgments resurface
  (D-150 left the five signals intact by design).
- Credential-bearing confirmation for gate verbs (#76's proposal 2),
  ruling/waiver shape validation, hook-side emergency-push hardening, and
  agent self-serving of low phase levels — the P24 consent-gate lane (#90
  family), not this batch.
- Receipts evidence transport: with logs/ machine-local (D-148), how
  verify evidence reaches a fresh checkout without leaking command
  strings (P22 ledger-hygiene adjacency).
- convergeLocalMain's reset window (edits between the dirty check and the
  hard reset are lost on a long push) — pre-existing, narrow, parked.
- Machine-local seeding for zones beyond cache and logs.
- #73's hook message audit-line naming the aggregate channel (beyond the
  CI-overstatement correction).

## Test-surface inventory (from the completeness round)

Sections asserting the CURRENT behaviors this batch flips, all needing
migration or extension: T35-u-init (U1/U2/U12/U20 headless oneshot
cases), T35-u-status (headless_mode help field), T63-cli-wiring (inline
headless init), T122-dig-closure-floor (forged cases — born-after legs
added), T86-truth-replay-surface (manual branch becomes refuse),
T60-commitlint-hook and T76-aggregate-push (push composition
regression), T4-requirement (claim mirror), T37-phase-ux (claim advisory
output), T67-gates-trust (forbid layers); globToRegex has no existing
test file and gains one. About 20 sections call `commit intent` under
the runner's GOS_HEADLESS=1 anchor and rely on the runner's opt-in
export. All new user-facing copy lands as en+zh locale keys (i18n
contracts discipline; zh is a translation layer over the frozen en
contracts).

## Red Team

Three attacker rounds (misuse / edge / completeness) ran against this
spec as separate read-only subagents (homogeneous same-model fresh
context, announced per D-149's honesty semantics); the git index was
checked clean after each run. 46 findings; every finding took a
disposition:

- ACCEPTED into the decisions above: the cache/** seed form (a bare
  directory exclusion would dead-end gos track negations — critical),
  the brownfield append-order fix, update-tracked baseline excludes, the
  fresh-init seeding point, the logs/ seed; the four-tier forbid design
  (store exclude, hard-die atoms, GNU-only portability warns,
  exit-code-aware grep) plus the ` in ` ambiguity die; glob
  veto-on-expanded patterns, nested-brace and overflow dies; the defer
  state-machine guards (zero-coverage floor, covered refusal, cover
  refusal, --undo, amend-pattern archived guard); the full-row claim
  mirror plus the commit-plan-time Covers leg; zones-only auto-write
  with the zone lstat probe; the opencode-only v1 projection with the
  claude id-space deferral and stale-model warnings; the priority chain
  and example-card rewrite in the matrix; the confirm-only audit record,
  the env naming, the stale copy sites and the --force declaration; the
  value-flag and locale-key corrections; the D-153 card for #89; the
  R-36 text fix (now R-39).
- PARTIAL, boundary recorded in-place: dug_sha trust boundary (state
  hand-edit is outside the gate's threat model; git history is the
  audit), gates.json as PR-reviewed exclusion surface, the replay
  forgery-margin (a tee already had the capability), the runner opt-in
  env as an honesty boundary.
- DEFERRED (recorded in Deferred Ideas): consent-gate items to P24;
  receipts transport (P22 adjacency); the convergeLocalMain window; the
  claude adapter; render-command variants; signal re-weighting.
- REJECTED-with-facts: manual `git add -f` / pre-staged leakage as a
  sweep-guard duty (that is the ignore + review layer's job; the guard
  defends the product's own sweep surface); a separate agents.json truth
  source (double-source drift); auto-translating PCRE to POSIX (silent
  semantic drift is worse than loud refusal).
