# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

- Add declared host-resource grants for auto BUILD waves so wave spawns bind declared sockets such as the docker daemon for testcontainers through the wave dispatch compose for the TopicWell field run (R-01) [2026-12-29]
- Fix the wave release check to honor directory and glob plan entries and to reconcile a landed wave whose tip already covers the declared scope, labelling runner-reconciled releases so re-dispatched waves stop holding as no-commit on evidence at the tip, from the TopicWell field run (R-01) [2026-12-29]
- Fix BUILD spawn env to point GIT_CONFIG_GLOBAL at /dev/null and to name the scratch path in the wave prompt noop line so noop evidence goes through the shell redirect instead of an authored scratch file, from the TopicWell field run (R-01) [2026-12-28]

- Drop the planned macOS port and the dormant benchmark track from the roadmap and docs (D-166/D-167) [2026-12-09]
- Fix Replace the racy exact-three-acks assertion in the T106 req/ack case with the stable ack invariants so the section stops racing on CI (R-01) [2026-12-09]
- Fix Skip the changelog task-refs filter when the task state is DONE so docs-only batches pass the obligation gate, and guard the T106 req/ack probe against truncated request files (R-01) [2026-12-09]
- Add the gos changelog notes renderer that renders a promoted section into the curated release top region with fail-closed flags, a drafting skill, and a seeded grouping config (D-159/D-160/D-161/D-162/D-163/D-164/D-165) [2026-12-08]
- Add Release path lands fully gated: changelog promote subcommand, seed TOCTOU hardening, release-day obligation, and an honest npm payload (D-154/D-156/D-157/D-158) [2026-12-08]
- Add the semantic allowlist veto rejects directory-prefix catch-alls like a lone double-star slash that match every nested repo path (D-143) [2026-12-07]
- Add replay artifact materialization validates the evidence path before any write, so a traversal or absolute artifact dies without leaving files behind (D-145) [2026-12-07]
- Add requirement claim mirrors a project-only row into task state with its status, and commit plan refuses a plan Covers row absent from both stores (D-144) [2026-12-07]
- Add headless init lands unconfirmed by default, the INTENT advance gate refuses unconfirmed commits, and GOS_HEADLESS_CONFIRM opts in (D-151) [2026-12-07]
- Add the forbid layer excludes its rule store, rejects PCRE atoms and ambiguous separators, and fails closed on grep errors (D-146) [2026-12-07]
- Add a claim in the project container pins spec and plan paths on the new task like an init-created one (R-01) [2026-12-07]
- Add auto run prints the paused report's detail as one bounded line beside the guidance block so the matched deny pattern reaches the run log (R-01) [2026-12-07]
- Add resolve-model applies the strong and fast heuristics to the model id only, never to the provider segment (R-01) [2026-12-07]
- Docs gos help init and the command registry document the init coding form (D-153) [2026-12-07]
- Add the stage-advance commit never adds untracked files under the cache and logs zones while tracked files there keep flowing, with the spawn-baseline excludes carried on the restage (D-148) [2026-12-07]
- Add gos resume, gos trace decisions and gos context derive decision coverage from one shared predicate that unions the stored flag with the plan Covers, so a plan-covered decision no longer renders as uncovered (D-142) [2026-12-07]
- Add deferred decisions leave coverage scope everywhere: gate coverage and the bidirectional check skip them, an all-deferred task fails as coverage-all-deferred, and resume, status, trace, context and instructions count them as out of scope (D-142) [2026-12-07]
- Docs the router matrix tops out at Lv3 with a risk floor, a size ceiling and an explicit priority chain, and the example card routes a shared-surface change to Lv3 (D-150) [2026-12-07]
- Add gos setup renders a managed code-reviewer agent file carrying the resolved model, replaces the legacy symlink, and leaves user-owned files untouched (D-149) [2026-12-07]
- Add gos push scopes the main-push exemption to its own push child and prints the aggregate-channel audit line, so a hooked repo needs no exported env (D-147) [2026-12-07]
- Add truth verify --replay writes the cited cache or logs artifact from captured stdout, and a manual verify refuses a missing artifact up front (D-145) [2026-12-07]
- Add gos decision defer <id> --to moves a decision out of coverage scope and --undo restores it (D-142) [2026-12-07]
- Change a decision recorded after the THINK freeze is no longer flagged forged when its evidence hash is intact, and a post-freeze dig without a birth stamp fails as dig-closure-born-at-missing (D-141) [2026-12-07]
- Add single-level brace groups and trailing-slash directory prefixes in glob patterns, with nested groups and expansions past 64 refused loudly (D-143) [2026-12-07]
- Add a catch-all veto on the semantic allowlist, evaluated on every brace-expanded pattern, and plan Files entries that split on commas outside brace groups only (D-143) [2026-12-07]
- Add resolve-model reads the host default model into the session slot so the different tier never returns it, and announces routing unreachable on hosts without a projection adapter (D-149) [2026-12-07]
- Add a machine-local ignore seed for .gos/.gitignore: the machine lock and the cache/** and logs/** zones are written from birth, and a brownfield run appends the missing lines without placing a seed line after a user negation (D-148) [2026-12-07]
- Add project phases can carry a --level <0-3> at add or claim time, stored on the row and honored by every later claim, and an unleveled claim prints a print-only advisory naming the override (D-152) [2026-12-07]
- Add the branch close loop: gos branch close retires landed task branches with dry run by default and a locked human-gated apply, the auto loop closes the branch on an archived DONE exit, the intent commit claims its landing branch and refuses landed ones, and gos auto on --base pins a developer base line (R-01) [2026-12-01]
- Split section CI into a PR tier running affected sections plus invariants plus the unmarked map:none floor, and a main-push closeout running the map:none complement plus the merge-diff blast closure plus invariants, via the runner --tier rosters with gos-tier:main markers (R-01) [2026-11-25]
- Add Truth-evidence logs travel with the clone under a tracked evidence directory (D-114) [2026-11-24]
- Add Auto loop survives a mid-VERIFY kill: a SIGTERM/SIGHUP runner now leaves a killed run record, takes its suite children down, and a restarted run heals the pin worktree and reaches a green record end to end (D-111/D-112/D-113/D-114) [2026-11-24]
- Add Floor the dig-closure section state-dependent advisory leg at its cross-state minimum so post-archive trees meet the baseline (R-01) [2026-11-20]
- Add Record the auto-loop dogfood cycle note as a machine-local cache artifact under .gos/cache with tracked evidence assertions. (R-01) [2026-11-20]
- Change Harden operator surfaces: gos auto run detaches by default with a lock-acquired sentinel and run-log rotation, gos branch reap classifies landed branches under GIT_NO_REPLACE_OBJECTS with refs/reaped revive refs, decision records stamp dug evidence under a dig-closure floor, the loop persists per-run records, and gos auto on re-enables only through run-record evidence with an explicit breaker reset (R-01) [2026-11-20]
- Add Make the sandboxed auto loop survivable end to end: an enumerated writable set with fail-closed compose, a GOS_AUTO env registry with source-side Class S whitelist, a pinned section worktree helper with the relocated run manifest, and command-kind-only deny scoring — the 95 sandbox section failures triage to a machine-checked zero with a baseline floor and manifest coverage gate (R-01) [2026-11-20]
- Add Introduce the explicit init birth marker for decision rows: writes stamp the constant, DECISIONS.md renders init with a header note, init rows survive milestone close, and a one-time migration rewrites legacy P0/legacy values (R-01/R-29) [2026-11-18]
- Add Anchor F-1 lesson/skip audit rows to the claiming task so archive no longer fails across UTC midnight (R-01) [2026-11-18]
- Add close the two stage-back gap mirrors of the archived map-ignore scan task with in-flow resolutions covering registry ID alignment and the en.cjs Files declaration (R-01) [2026-11-18]
- Add name map-ignore in both codemap fix hints and document the glob semantics layering in README en/zh (R-27, D-04) (D-04/R-27) [2026-11-17]
- Add attribute gate C4 missing-vs-peak fns through peak.owners x map-ignore with approve-gated baseline-reset guidance on full coverage (R-26, D-02) (D-02/R-26) [2026-11-17]
- Add rematerialize .gos/codebase/map-ignored.txt on every scan and consume it from cleanup-scan.sh and security.sh via grep -vxFf with a pinned exit-code contract (R-24/R-25, D-03) (D-03/R-24) [2026-11-17]
- Add filter the scan universe by .gos/map-ignore at the scanSources collection layer so vendored paths leave files/edges/semantic (R-01, D-01) (D-01/R-01) [2026-11-17]
- Add The v1.0.0-dev cycle closes with its history snapshotted to both channels and the publicize cycle opens: the roadmap queue carries the parked decision archival and adoption redesign entries plus the three pending hardening entries, done history lives in the dated snapshots, and fresh clones stay Lv4 through the tracked marker (R-81/D-67) [2026-11-16]
- Add Project identity derives from a tracked Lv4 marker so fresh clones stay project repos: the wrapper state class retires with a one-shot prompt, stateless resume composes the parent view behind a NO ACTIVE TASK banner with a clone warning, the roadmap queue gains a move verb, archive stamps per-entry task_ref and completed_at under schema v2, and the archive slug prefix follows the milestone name (D-66/D-69/D-70/R-74) [2026-11-16]
- Add Milestone lifecycle becomes a first-class verb family: gos milestone open and close own sanitized identity, dual-channel snapshots, the dry-run approval gate, and the exhaustive five-class close wipe that carries parked and pending queue entries verbatim while wiping done-owned, null-owner, and ghost rows with per-ID reporting (D-67/D-68/R-69/R-70) [2026-11-16]
- Add milestone lifecycle test surface: five new test sections for open/close disposition with crash windows, queue move, stateless resume, slug prefix rules, and the seeded close ceremony, with legacy sections realigned and stateless repos gaining decision import plus the DECISIONS index warning (R-01) [2026-11-16]
- Add Cure the live pain bugs and restore archive integrity: the changelog obligation becomes a structural batch delta immune to UTC midnight, closing keywords ride the PR body with the ceremony re-pointed, the commit-chain completed_at clobber is cured with disjunctive idle guards, a deficient archive payload is rebuilt with a retro-stamp, the help flag short-circuits before execution, entry renaming and census optional classes land (D-61/D-62/D-64/D-65) [2026-11-11]
- Add The card-preflight dig floor is mechanized: decisions carry evidence objects validated at add time and enforced at spec freeze with era grandfathering (D-63) [2026-11-11]
- Add stage advance commits now land past the committed stage: the destination derives from the committed stage with canonical completed backfill, multi-stage jumps are refused unless --force sanctions them, and out-of-flow stages warn while keeping the legacy destination, curing the headless INTENT-skip trap that left tasks half-advanced (R-01) [2026-11-10]
- Add the truth-verify evidence artifact path now holds to the fresh-clone contract at recording time: a non-zone path must be git-staged and a regular file, symlinks are refused, and the rejection text names both cures, while the shared validator predicate keeps gate and CLI from drifting apart (R-01) [2026-11-10]
- Add the artifact-path contract fix for truth-verify evidence, issue 57, enters build: the spec froze with a shared-validator predicate and the task state recovered after an advance commit landed without its stage flip, re-logged as a concern (R-01) [2026-11-09]
- Add gate wiring is now observed through audit output and the assertion-debt ledger entry is reclassified: the gate section fails a malformed-entry changelog carrying the lint verdict token and file:line locator, and the concern ledger records three shipped behavior rewrites plus five structural exemptions scoped to the named sites (R-01) [2026-11-09]
- Add Changelog-lint and archive sections assert observable behavior over source greps: the changelog G-suite runs a core-verdict equivalence harness over discriminating fixtures, and the archive fixtures consume the malformed quoted spec_path as a commit-think rejection assertion (R-01) [2026-11-09]
- Add Adapter streams closing at a bare step_finish now classify as truncated sessions unless the final model turn arrived, and wave prompts order the commit ahead of exploratory probes so a mid-probe session death cannot cost commit-ready work (R-01) [2026-11-09]
- Add Wave-dispatch spawns now carry the host execution surface in the sandbox frame: the exec-root ro-bind and adapter auth file binds reach the wave compose exactly as the agent-stage compose carries them, fixing execvp ENOENT on live hosts (R-01) [2026-11-06]
- Add Auto authoring-stage spawns now dispatch under a headless worker contract: canonical artifact path inlined per stage, explicit advance command, no-interactive preamble, fail-closed guard keeping state-derived strings out of prompt text (R-01) [2026-11-06]
- Add task commit now probes and drives git under neutralized global and system config with identity captured beforehand, so the sandboxed EACCES gitconfig fatal can no longer silently skip the advance commit, and stamp telemetry keeps the denyCommandHits classification field (R-01) [2026-11-05]
- Add deny escape detection now classifies hits by origin so echoed permission configs and skill docs can no longer veto a landed stage advance while real bash command attempts still hold waves and trips (R-01) [2026-11-04]
- Add the auto loop default spawn runner forwards the channel ackTick to spawnRun so live runs actually answer spawn write requests instead of timing out (R-01) [2026-11-04]
- Add the auto runner now answers spawn write-channel requests during spawn lifetime via a store serviceRequests sweep wired into the loop, wave driver and spawnrun tick, curing the ack-timeout that stranded every in-sandbox stage advance (R-01) [2026-11-04]
- Add auto work spawns at every stage now carry the registered scratch/ack write channel and the engine probe reads the numeric bwrap version, curing the no-entry advance refusal and the tmpfs sizing refusal on real hosts (R-01) [2026-11-04]
- Add Auto loop now dispatches per stage from a tracked table: script workers run mechanical stages with zero LLM spawns, BUILD drives wave-by-wave under three contracts, trust tiers split into mechanical clearance and human approval, and every spawn emits pinned-model telemetry (D-49/D-50/D-51/D-52/D-53/D-54/D-55/D-56/D-57/R-01) [2026-11-02]
- Change the READMEs around an SVG hero banner and a lean two-audience CLI shortlist: the full command surface now delegates to gos help and the COMMANDS registry, milestones carry dates reconstructed from the development ledger, and the positioning states GOS runs standalone with no interop with the tools it distilled from (R-01) [2026-10-31]

- Document the shipped v1.0.0 reality across the public docs: drop the stale pre-release notice and GitHub Packages plan from both READMEs, pin the evidence numbers — 106 sections, 3300+ live assertions, 70+ lessons — mark v1.0 shipped and the npm drop pending in the milestone tables, repair a truncated sentence in the release guide, and align the CI job roster in the contributor guide (R-01) [2026-10-30]
- Add spawned-session stage advances through a registered write channel: the auto runner registers each spawn with a window budget and a command whitelist covering the assigned commit plus verification verbs, holder identity binds by boot_id and /proc starttime, human gates refuse inside spawns, crashed advances roll back from a pre-advance snapshot, the sandbox seeds a sanitized host opencode config, and deny detection runs pre-truncation (R-01) [2026-10-30]

- Fix changelog lint to honor a same-day promote: the today-obligation check also accepts the newest version section when its heading date is today, so folding [Unreleased] on release day no longer trips the gate (R-08) [2026-10-30]

## [1.0.0] - 2026-10-30

- Change: pin the quick start to a GitHub-first install while the npm registry drop is pending — `npm i -g github:chenw521/GOS` becomes the primary install path with the scoped-package warning kept for the future registry release
- Change: harden auto supervision — spawned stage commits exclude the supervisor's pre-existing uncommitted files via a spawn-time dirty baseline, and the spawn runners go async with process-group kills — run-lock heartbeats stay live during waits, stalled streams die at the idle limit, and lock advice never suggests break-lock against a live pid (R-01)
- Fix Cure between-tasks gate false reds: with an archived task marked DONE plus completed_at left in state.json, gate all/coverage/semantic downgrade the coverage and diff-hit/manifest checks to advisory lines carrying the gos init hint instead of hard-failing on dead-task state, while bare DONE keeps task-level checks live and --audit output is unchanged (R-01)
- Secure full-auto spawned sessions against credential leakage: strip gh/git/ssh/aws credential variables while keeping model-provider keys, mask ~/.git-credentials, ~/.aws and ~/.gnupg in every capability profile, bind the repo .git read-write at the kernel tier so spawned sessions can commit, classify spawn-authored non-advancing commits as retryable failures instead of external mutations, and expose auto run --break-lock, auto on --allow-full and persisted timeout overrides (D-41/D-42/D-44/D-45/D-47/D-48/R-50/R-54/R-56/R-57/R-58)
- Add full-auto mode: gos auto on/off/status/run/disposition drives the active task through fresh spawned sessions to SHIP on an auto work branch with a machine-local trust store under XDG whose tracked state carries hash/count mirrors only, a three-layer breaker pausing on consecutive failures, stage revisits or spawn-budget exhaustion, bubblewrap-sandboxed capability profiles with an honest lexical degrade tier, runner-ratified delegated approvals requiring a second independent zero-findings review pass before delegation, and a probe-gated GitHub delivery adapter that pins the remote, renders worker strings as quoted labeled blocks, lints the squash subject pre-merge and routes CI-watch timeouts and red runs to human disposition (D-40/D-41/D-42/D-43/D-44/D-45/D-46/D-47/D-48/R-01)
- Add dialogue governance upgrade: decision cards become 5-column with an Activates column naming the consumer each option turns on, deep-dig exemplars land at skills/gos-think/examples/deep-dig-cases.md with a read-before-first-card pointer in gos instructions think, every card carries a standing deepen line under the new-facts contract, replies follow the plain-narration contract, spec thin-gate v3 adds the spec-gate-card-column and spec-gate-version-unknown failure codes with content-era stamping so in-flight v2 tasks stay unaffected as old specs keep their floor, gos commit think --refreeze recomputes the spec sha without advancing the stage behind a stage-regression-blocked guard, the GOS_SPEC_GATE_FLOOR_OVERRIDE=1 escape stays user-approved only, and the state schema bump to v5 makes older CLIs exit loudly on newer states so a one-time CLI upgrade is required (D-39/R-45)
- Fix archive orphan adoption to never touch git-tracked files via a two-tier orphan scan with registry-gap advisory, and cure the concerns sidecar corrosion chain after sidecar loss (R-01)
- Fix the sweep ledger extractor prefix-capture defect and rebuild its deleted-id records from repository history, clear anchor-strip punctuation shells across the product tree, close a whitelist ASCII fail-open gap and re-anchor the curated concern ledger after an unanchored write (D-24/D-28/R-43)
- Remove anchor fragments left behind by the early sweep batches with deleted ids reconciled into the tracked sweep ledger (D-24/R-43)
- Remove legacy anchor comments across the product docs, hooks, scripts and skills with example ids converted to placeholder spellings and deleted ids reconciled into the tracked sweep ledger (D-24/R-43)
- Remove legacy anchor comments across the section suite with deleted ids reconciled into the tracked sweep ledger (D-24/R-43)
- Remove legacy anchor comments across the test checks, fixtures and golden trees with deleted ids reconciled into the tracked sweep ledger (D-24/R-43)
- Remove legacy anchor comments across the bin ops, map, nav and render modules and the CLI entry with deleted ids reconciled into the tracked sweep ledger (D-24/R-43)
- Remove legacy anchor comments across the bin core, task and knowledge modules with deleted ids reconciled into the tracked sweep ledger and contract strings pinned as frozen surface (D-24/R-43)
- Fix gitprobe HEAD-negative stderr matrix now recognizes the git 2.55 phrasing so clean negatives stop poisoning the fail-closed cache on CI runners (D-12)
- Fix review fixes cure machine paths in tracked state by storing task spec and plan paths repo-relative with read-time normalization, and track rollback now sweeps the git index and surfaces incomplete rollbacks (D-12/D-15)
- Add self-repo gap migrate cured 88 auto mirrors into the ledger with two deferred anchors parked and full suite green (D-16/D-13)
- Add wiring docs and census lifecycle audit with gap-history GOS_PATHS registration and suffixed task-id plan parsing fix (D-14/R-01)
- Add self-repo guide trio refreshed to current tree truth with born-at stamps recorded in the evidence ledger (D-19/D-20)
- Add changelog validator accepts issue-ref tokens with commit-time neutralization of close-keyword triggers in both commit channels (R-01)
- Add navigator bundle renamed to unmapped-fns with generated-at provenance header and THINK context hint (D-19/D-20)
- Add gate flip-reconcile leg enforcing census and manifest agreement on tracked dot-gos files (D-15/D-14)
- Add gos track flip transaction with validation, census-aware surgery, rollback backups, manifest, adopt and knowledge preset (D-15/D-14)
- Add project_root consumers re-pointed to runtime-derived root with anchor fix re-deriving repo_id (D-12)
- Add gos gap migrate and history cure auto-mirror concerns lines into a local NDJSON ledger (D-16)
- Add repo_id lock guard with remote-set matching and linked-worktree detection (D-12/D-18)
- Add English-only language boundary at the write path of the three GOS text stores with gos gap rewrite (D-17)
- Add gitprobe fail-closed probe primitive plus schema v4 repo_id identity with lazy migration dropping version and project_root (D-12/D-18)
- Add claim-boundary output and seeded-intent status now carry the fresh-session handoff block (R-01)
- Add main becomes PR-only locally with GOS_ALLOW_MAIN_PUSH emergency escape plus a CI direct-push alarm job (R-01)
- Add census lifecycle entries fix the dead-task-dir false red on fresh checkouts (R-01)
- Add push aggregate subject-case parity and machine-local evidence zones fix the red CI commitlint and gate audit lines (R-01)
- Add P1 verify pass: all 13 observable truths replay-verified against the post-review tree with enriched receipts (R-01)
- Add P1 review fixes seal security tokenizer escapes with dotfile-glob and glued-separator rows plus fail-closed pin, and harden changelog lock, render backup, exemptions symlink guard and evidence veto sets (D-11/D-02)
- Add P1 stop-bleed batch: depth-aware security rm gate, widened truth replay evidence with --timeout cap, two-layer config with sentinel deletion, auto-rendered views with manifest reconciliation, changelog-path resolver, render-backup cache relocation, PROJECT.md archive gate, machine-local ledgers with gos logs, issue triage gate (D-11/D-09/D-03/D-02)
- Add Milestone trust-repair intake completed: 23 open issues triaged and labelled, 24 requirements mapped across three phases, seeded-asset lifecycle audit filed as issues 18 to 23, milestone archives documented (R-01)
- Change Milestone v1.0.0-dev closed with roadmap and requirements archived to milestones and an annotated tag cut, and the successor milestone initialized for the 17 open self-hosting issues across three phases (R-01)
- Add delta.md renders spec decision titles for decision-less Lv1/2 archives with provenance marker (R-01)
- Add P14 closeout — ascii filename guard wired into CI and gate all beside cjk-lint, plus release process docs at .github/RELEASE.md with dormant benchmark rule (R-01)
- Add gos brownfield unified adoption for existing repositories — safe-skip conflicts with tiered overwrite, dormant hooks, guidance-only AGENTS, single-object JSON report (D-88/D-89/D-90/D-91/D-92/D-93/D-94/D-95/D-96/D-97/D-98/D-99/D-100/R-01)
- feat: aggregate subjects carry a conventional-format contract enforced at three layers, and gos push converges local main onto the aggregate after success (R-01)
- Add gos push distinguishes content divergence from history-rebuild topology divergence via tree containment (R-01)
- Add gos push refuses diverged clones instead of silently dropping remote-only content, permission errors are locale-neutral, and the aggregate guard self-test now runs in CI (R-01)
- Add gos push aggregates the local atomic chain into one semantic remote commit on main, with a pre-push hook master and CI guard rejecting raw multi-commit, tree-empty, and advance-template pushes (R-01)
- Add publish the self-hosted codemap and map mechanism data (D-81): network.md swept and englishized, allowlist + baseline tracked, census split recorded (R-01)
- Change P13 complete: full-repo englishization landed and the public history rebuilt as 32 milestone snapshot commits - all seven observable truths replay green, remote force-pushed, benchmark synced (D-74/R-01)
- Change P13 waves 1-3: CJK boundary lint + whitelist wired into gate/CI, i18n inventory v2 line-level, CONTRACTS frozen strings migrated to English, all bin/ modules englishized per the audience split - product face bilingual via catalog, contributor face direct English (R-01)
- Fix P15 review findings across lessons disposal audit, content-id binding, blast vacuity refusal, and migration backup safety (D-62/D-63/D-64/D-65)
- Add P15 beta-feedback UX rebuild: lessons tracked JSON truth with five invariants and per-entry commands, gate failures as structured three-part blocks, zh-CN locale support, gos map blast pre-change impact reports, lessons attribution in status and instructions, decision-card contract in skills (D-62/D-63/D-64/D-65/D-66/D-67, R-01) (R-01)
- Add Product integrity batch P12 shipped (D-55/D-56/D-57/D-58/D-59/D-60/D-61)
- Add Product integrity batch P12 (D-55/R-48/R-56/R-57/D-56/R-51/D-57/R-52/D-58/R-53/D-59/R-55/D-60/D-61)
- Drop T2 nested-fn anchoring from active queue as data-backed YAGNI with boundary fixed in ADR-T2 (D-54)
- Add Switch distribution to GitHub Packages private beta as @chenw521/gos (D-50)
- Fix review findings across commit guard, changelog lock, semver compare, and archive transaction (D-51/D-53/R-05/R-10)
- Add git workflow template asset with seeding command, changelog single-track system, and repository governance foundation (R-01)
