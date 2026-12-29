// core/locales/en.cjs — en canonical catalog (P15 )
// Existing frozen copy = REFERENCES into core.CONTRACTS (single source; copies
// forbidden). New P15+ strings live here as the en canonical home. Structured
// {what, why, fix?} entries are for actionable surfaces (3-part rendered by
// code); non-actionable strings stay plain.
'use strict';

const { CONTRACTS } = require('../state.cjs');

module.exports = {
 // ---- gate-family actionable entries, keyed by failure code
  'gate.coverage-uncovered': {
    what: 'decisions recorded in state but not covered by any plan task',
    why: 'a decision without a covering task is a decision that will never land',
  },
  'gate.decision-uncovered': {
    what: 'decisions recorded in state but not covered by any plan task',
    why: 'a decision without a covering task is a decision that will never land',
  },
  'gate.truths-unverified': {
    what: 'observable truths recorded but not yet verified',
    why: 'an unverified truth is a claim — the gate cannot green-light claims',
  },
  'gate.diff-zero-hit': {
    what: 'a task declared Files but none of them appear in the diff',
    why: 'the plan claims work that never happened — a no-op masquerading as progress',
  },
  'gate.undeclared-diff-file': {
    what: 'a changed file is declared by no plan task and not allowlisted',
    why: 'undeclared changes are how side effects slip past review',
  },
  'gate.spec-gate-card-missing': {
    what: 'a decision has no options card in the spec',
    why: 'a decision without shown alternatives is a model preference, not a decision',
  },
  'gate.lessons-deletion-audit': {
    what: 'a lessons entry was deleted with no disposal audit row (B-8 pure-deletion)',
    why: 'unlogged deletions are how inconvenient lessons silently vanish',
  },
  'gate.orphan-deferred-finding': {
    what: 'a deferred review finding has no parking spot',
    why: 'it dies with the task archive and nobody will remember it',
  },
  'gate.changelog-lint': {
    what: 'CHANGELOG.md failed the changelog lint',
    why: 'the change record is part of the delivery, not an afterthought',
  },
  'gate.gates-lint-exit': {
    what: 'a configured lint rule failed',
    why: 'repo-level lint rules are hard gates, not suggestions',
  },
  'gate.registry-gap-advisory': '[registry-gap] {n} tracked file(s) under .gos/ lack GOS_PATHS registry entries — tracked files are never adopted; register them to silence this. Advisory only (never fails, also under --strict).',

  // ---- status / guidance surfaces (first-user high-frequency, FB-1) ----
  'status.localeLine': 'locale: {locale} (source: {source}) — change via GOS_LANG or `gos setup --lang <en|zh-CN>`',
  'status.noActiveTask.next': 'Next: `gos init <level> "<intent>"` to start one',
  'status.headlessAutoConfirm': '📍 task auto-confirmed in headless mode (audited)',
  'status.aiChatStart': '→ Or in AI chat: "use GOS ..."',
  'status.aiChatContinue': '→ In AI chat: "continue with GOS"',
  'guidance.intent.confirm1': '→ Confirm intent with user. Present 2-3 design options with trade-offs.',
  'guidance.intent.confirm2': '→ Show all levels (Lv0-Lv4) with recommendation highlighted.',
  'guidance.intent.confirm3': '→ After user confirms: bare `gos init --confirm`',
  'guidance.build.core': '→ Pre-change habit: `gos map blast <paths>` before editing shared files — it lists what else must be checked and why.',
  'guidance.build.aggregate': '→ After each parallel wave: run the aggregation script (one command = conflict scan + docking + unified build).',
  'guidance.build.commit': '→ All tasks done + tests green: `gos commit build` then load `gos-review`.',

  // ---- setup surfaces ----
  'setup.lang.prompt': 'Language [1] English  [2] 中文 (zh-CN) — Enter = keep current: ',
  'setup.lang.saved': 'language saved: {locale} ({source})',
  'help.contractKeysHeader': '  contract keys (not commands — used by test assertions):',

 // ---- logs view surfaces ( / : runtime ledger rendering; paths/counts
  // interpolate — the ledgers themselves are locale-invariant machine files) ----
  'logs.receipts.title': 'truth receipts — {path} (showing last {n} of {total})',
  'logs.exemptions.title': 'gate exemptions — {path} (showing last {n} of {total})',
  'logs.audit.title': 'edge audit — {path} (showing last {n} of {total})',
  'logs.empty': 'no entries yet — the ledger fills as the corresponding commands run',

 // ---- lessons attribution ( ; CONSOLE-only localization — the md view
  // stays locale-invariant en by design, F8) ----
  'lessons.attribution': 'lessons: {projN} project + {globN} global loaded (project: {projPath}; global: {globPath}) — expiring soon: {expiring}',
  'lessons.unavailable': 'lessons: unavailable ({reason}) — the most-run command must never be bricked; fix: `gos lessons list` shows the failure detail',
  'lessons.stageSubsetHeader': 'lessons tagged #{stage} (stage-relevant subset):',
  'lessons.remainderPointer': '… +{n} more lessons (repo memory beyond this stage) — full list: `gos lessons list`',
  'lessons.projectLabel': 'repo knowledge · never expires',
  'lessons.modelLabel': 'cross-repo behavior · expires on date',

 // ---- / language boundary (tracked stores are English-only)
  'langBoundary.trackedStore': 'language boundary: {file} is git-tracked — tracked GOS stores are English-only; rewrite the content in English before saving (untracked stores accept any language)',

 // ---- / gap migrate/history + concerns anchor bootstrap predicate
  'gap.migrate.removed': '✓ migrated {n} stage-back mirror line(s) from concerns.md to the gap-history ledger — state.gaps stays the single source',
  'gap.migrate.none': 'no (auto) mirror lines in concerns.md — nothing to migrate',
  'gap.migrate.dupes': '⚠ {n} mirror line(s) already in the ledger (deduped by text) — cured from concerns.md without re-appending',
  'gap.history.empty': '(no gap history — stage-back mirrors land here via {cmd:gap} migrate)',
  'gap.history.skipped': '⚠ skipped {n} malformed ledger line(s) (.gos/logs/gap-history.ndjson)',
  'concerns.err.anchorMissingDirty': 'concerns.md is git-tracked but .concerns-anchors.json is missing and the file differs from the HEAD blob — hand edit suspected; restore via git checkout, or commit the change first (bootstrap forbidden, no laundering)',

 // ---- T7a/ gos track — validated ignored→tracked flip (validation dies,
  // pre-scan reports, surgery verify, success lines) ----
  'track.err.notRepo': 'track: not a git repository — gos track flips files inside a git worktree only',
  'track.err.notFound': 'track: {path} cannot be resolved to a regular file inside this repository (missing, a directory, or outside the worktree)',
  'track.err.scope': 'track: {path} is outside the .gos/ scope — gos track flips ignored files under .gos/ only',
  'track.err.symlink': 'track: {path} does not resolve to itself (symlinked or traversed argv; canonical: {canon}) — tracked GOS stores must be regular files; point at the real file',
  'track.err.caseArg': 'track: case mismatch — argv says {arg}, the canonical path is {canon}; re-run with the canonical spelling (case-insensitive clones would fork the two)',
  'track.err.caseDisk': 'track: case collision on disk — {other} differs from {path} only by letter case; a case-insensitive clone would clobber one of them, rename one file first',
  'track.err.zone': 'track: {path} is inside the never-track zone {zone} — machine-local by design, nothing there may ever be flipped',
  'track.err.env': 'track: {path} is a secrets file (.env family) — secrets must never be git-tracked',
  'track.err.unborn': 'track: this repository has no commits yet (unborn HEAD) — the flip reconciles against the HEAD blob; make the first commit, then re-run',
  'track.err.tracked': 'track: {path} is already tracked — nothing to flip (re-runs on tracked targets become a verified no-op, and legacy-tracked files get adopt bookkeeping, once the flip manifest transaction lands)',
  'track.err.gitignoreUnsafe': 'track: {path} contains a path component gitignore patterns cannot express verbatim (leading ! or #, trailing space) — rename the file first',
  'track.err.gitAdd': 'track: git add failed for {path}: {err} — the flip was rolled back: worktree files restored byte-identical and the git index swept clean; resolve the git error and re-run',
  'track.err.rollbackIncomplete': 'track: rollback incomplete — {items}; pre-transaction bytes are kept under {dir} (rename them back manually before re-running)',
  'track.prescan.storeCjk': 'track: language pre-scan — tracked store {file} carries CJK at {where}: {text} — tracked GOS stores are English-only; rewrite the content first (the flip touches nothing until every store is clean)',
  'track.prescan.targetCjk': 'track: target {path} carries CJK at line {line}: {text} — tracked stores are English-only; write the file in English, then re-run',
  'track.prescan.sanitize': 'track: sanitize pre-scan hit in {path} at line {line} ({pattern}): {text} — machine-local data must not travel with the repo; remove the leak, then re-run',
  'track.surgery.verifyFail': 'track: gitignore surgery failed verification — the ignored-set diff was [{diff}], expected exactly the target; rolled back, nothing was changed',
  'track.done.surgery': '✓ tracked {path} — .gos/.gitignore negation {negation} verified (ignored-set diff == target), {census}, staged via git add',
  'track.done.noSurgery': '✓ tracked {path} — target not ignored (no gitignore surgery needed), {census}, staged via git add',
 // ---- T7b/ flip transaction: manifest, adopt/no-op , preset
  'track.done.manifest': '  flip manifest: {path} recorded at HEAD {head} (staged with the flip)',
  'track.adopt.done': '✓ adopted {path} — already git-tracked without a manifest record; adopt record appended to .gos/track-manifest.json ({census}), staged via git add',
  'track.noop.done': '✓ {path} already tracked — manifest record present, {census}; verified no-op, zero mutations',
  'track.err.censusContradiction': 'track: {path} is git-tracked but census entry {key} says git:false — contradiction needs human eyes: fix census.json (or untrack the file), then re-run',
  'track.preset.err.missing': 'track --knowledge: {path} is missing — the preset requires all three guide-trio files (.gos/codebase/structure.md, conventions.md, concerns.md)',
  'track.knowledge.done': '✓ knowledge preset complete: {n} file(s) stamped born-at: {head}',

 // ---- / gate flip-reconcile leg (census/git/manifest agreement on
 // tracked .gos files; failure codes join the locale renderer)
  'gate.flip-git-probe-failed': {
    what: 'git truth could not be established for the flip-reconcile leg',
    why: 'fail-closed: with no probe truth the gate refuses to reconcile rather than guess',
  },
  'gate.flip-census-corrupt': {
    what: 'census.json is not parseable JSON at gate time',
    why: 'the disposition ledger is the reconciliation source — a broken ledger fails closed',
  },
  'gate.flip-census-contradicts': {
    what: 'a tracked .gos file is covered by a census entry saying git:false',
    why: 'census and git disagree about the tracked set — one of them no longer describes reality',
  },
  'gate.flip-census-phantom': {
    what: 'a census .gos entry declares git:true but nothing under it is tracked',
    why: 'a declared-tracked zone with no tracked files is ledger drift',
  },
  'gate.flip-manifest-missing': {
    what: 'a tracked .gos file has neither census git:true sanction nor a flip-manifest record',
    why: 'obligations attach to tracked files — a tracked file with no ledger trail is an unaccounted flip',
  },
  'gate.flip.pass': '✓ flip-reconcile: {n} tracked .gos file(s) — census/git values agree, manifest obligations met',
  'gate.flip.skipNoGit': 'flip-reconcile: not a git worktree — no tracked-set truth to reconcile, leg skipped',

  // ---- CONTRACTS aliases (frozen strings — reference, never copy) ----
  'contract.gateFailedPrefix': CONTRACTS.gate_verdicts.gateFailedPrefix,
  'contract.allPass': CONTRACTS.gate_verdicts.allPass,
  'contract.noActiveTask': CONTRACTS.state_semantics.noActiveTask,
  'contract.commitBlocked': CONTRACTS.state_semantics.commitBlocked,
  'contract.globalWriteHint': CONTRACTS.semantic_checks.globalWriteHint,
  'contract.mapIgnoreExcluded': CONTRACTS.semantic_checks.mapIgnoreExcluded,
  'contract.mapIgnoreDeadRule': CONTRACTS.semantic_checks.mapIgnoreDeadRule,
  'contract.peakFullyIgnored': CONTRACTS.semantic_checks.peakFullyIgnored,
  'contract.peakPartiallyIgnored': CONTRACTS.semantic_checks.peakPartiallyIgnored,
  "setup.onboard.agentsDesc1": "┃ AGENTS.md injection: add a \"run /gos first for dev tasks\" pointer to ./AGENTS.md,",
  "setup.onboard.agentsDesc2": "┃ so new AI sessions proactively use GOS (creates the file if absent; skips if a GOS block exists).",
  "setup.onboard.agentsPrompt": "    Write the AGENTS.md pointer? [Y/n]: ",
  "setup.onboard.agentsSkip": "┃ ✓ AGENTS.md already has the GOS block — skipped",
  "setup.onboard.agentsWritten": "┃ ✓ wrote {path}",
  "setup.onboard.checkerDesc": "┃  checker (reviewer, the soul of the team profile): cross-validate with a model different from your main one",
  "setup.onboard.checkerPrompt": "    checker model [Enter={suggestion}]: ",
  "setup.onboard.codingHint": "┃ Seed the coding-standards book set into this repo: gos init coding",
  "setup.onboard.doneRestart": "│ Restart your AI assistant, then:                             │",
  "setup.onboard.doneStart": "│   Start: say \"help me with GOS ...\" or type /gos             │",
  "setup.onboard.doneTitle": "╭─ Done ───────────────────────────────────────────────────────╮",
  "setup.onboard.doneVerify": "│   Verify: ask it \"list your gos skills\" (should list 8)      │",
  "setup.onboard.eliteDesc": "┃  3) elite      strong models across the board. Quality first for critical projects, highest cost",
  "setup.onboard.implementerPrompt": "    implementer model [Enter={def}]: ",
  "setup.onboard.langKept": "┃ kept current",
  "setup.onboard.leanDesc": "┃  4) lean       cost first: fast models for execution/research, strong for design. Best for small batch tasks",
  "setup.onboard.otherRoles": "┃ (other roles keep the probed mapping; adjust anytime with gos config models set <agent> <model>)",
  "setup.onboard.pinRoles": "┃ Semantic tiers map automatically, but you can pin key roles (Enter = accept the probed value):",
  "setup.onboard.probeFailed": "┃ Could not auto-probe your model list (no provider config found in opencode.json).",
  "setup.onboard.probeResult": "┃ Probed model pool (strong guess = {strong}, fast guess = {fast}).",
  "setup.onboard.profilePrompt": "Choose [1-4] (Enter = 1 team, current: {current}): ",
  "setup.onboard.profileSaved": "┃ ✓ profile = {profile}",
  "setup.onboard.selfCheck": "┃ Self-check: run `gos doctor` for the full diagnostic (skill links / platforms / staffing).",
  "setup.onboard.skipRefine": "┃ Skipping refinement; everything stays inherit for now — pin roles manually later with:",
  "setup.onboard.soloChangeLater": "┃ (change later: gos config models profile <name>)",
  "setup.onboard.soloDesc": "┃  2) solo       everyone follows the current session model. Simplest, zero extra cost, but no cross-validation",
  "setup.onboard.soloNoRefine": "┃ solo needs no refinement: every subagent directly inherits your session model.",
  "setup.onboard.step1Desc": "┃ Language for GOS output text (commands, code paths, ✓/✗ symbols stay the same in every locale).",
  "setup.onboard.step1Options": "┃  1) English  2) 中文 (zh-CN)",
  "setup.onboard.step1Title": "┏━ [1/4] Language",
  "setup.onboard.step2Desc1": "┃ This decides which model tier GOS dispatches subtasks with (implementation / review / red-team).",
  "setup.onboard.step2Desc2": "┃ It affects cost, speed, and — most importantly — whether the reviewer cross-checks your main model from a different perspective.",
  "setup.onboard.step2Title": "┏━ [2/4] Team staffing (who does the work for you)",
  "setup.onboard.step3Title": "┏━ [3/4] Tier refinement (semantic tier → your concrete model)",
  "setup.onboard.subtitle": "│ 4 steps · Enter = recommended · Ctrl+C keeps defaults        │",
  "setup.onboard.teamDesc": "┃  1) team ★recommended  strong model for design/review, executor follows current; the reviewer cross-checks with a heterogeneous model",
  "setup.onboard.teamWhy": "┃                        (why: the blind spots of your main model are exactly what a different model sees)",
  "setup.onboard.title": "╭─ GOS Onboarding Wizard ──────────────────────────────────────╮",
  "map.net.intro": "Nodes = path anchors (human and machine share the same key); edges = semantic dependencies (five extracted families + hand edges). Usage: change any node → inspect its closure and check the must-check files alongside.",
  "map.net.autoSection": "Auto section (data-derived — do not edit; regenerated by every scan)",
  "map.net.familyStats": "Edge family counts",
  "map.family.calls": "calls (② call sites → cmd anchors)",
  "map.family.contracts": "contracts (③ contract-string consumers)",
  "map.family.testof": "testof (⑤ section annotations → cmd)",
  "map.family.hand": "hand (hand edges from edges.json)",
  "map.family.testof_fn": "testof_fn (⑦ section annotations → fn)",
  "map.net.handDetail": "Hand-edge detail (edges.json)",
  "map.net.closureQuickRef": "Closure quick reference (cmd → must-run sections)",
  "map.net.fnQuickRef": "fn quick reference (fn → sections testing it)",
  "map.net.fullGraph": "Full graph (mermaid)",
  "map.closure.summaryHit": "Summary: this change touches {files} file(s) and {sections} test section(s) — checklist above; self-check and run must-run sections before committing",
  "map.closure.summaryNone": "Summary: the edge net does not cover this change (no known impact — not a safety proof)",
  "map.allowlist.v1Green": "require direction assertion green (lib↔lib edges ⊆ allowlist v1, {n} directions)",
  "map.allowlist.v2Green": "require direction assertion green (v2: {modules} modules, {dirs} directions, {edges} edges)",
  "map.allowlist.dirViolation": "require direction violation: {from} → {to} (module direction {fr}→{tr} not in the allowlist{drift})",
  "map.allowlist.moduleDrift": "; module drift — endpoint not under any registered moduleRoot",

 // ---- brownfield adoption surfaces (status/
  // state-flag/exit tokens and JSON field names stay locale-invariant) ----
  'brownfield.fatal.line': '✗ {msg}',
  'brownfield.title': 'brownfield adoption report — {root}',
  'brownfield.hooksClass.unset': 'core.hooksPath: unset — seeded hooks are dormant (git reads .git/hooks/; GOS never writes .git/hooks/ or git config)',
  'brownfield.hooksClass.gosHooksDir': 'core.hooksPath: resolves to <top>/hooks — a live gos hooks dir; nothing is seeded into it',
  'brownfield.hooksClass.foreign': 'core.hooksPath: foreign hooks manager in charge — GOS never touches git config or its hooks dir',
  'brownfield.assetsHeader': 'assets:',
  'brownfield.reasonLine': 'reason: {reason}',
  'brownfield.rem.header': 'remediation steps:',
  'brownfield.rem.step': '{n}. {asset}: run {command}',
  'brownfield.ovr.header': 'override (destructive — read the consequence before running anything):',
  'brownfield.ovr.step': '{n}. adopt {asset}: run {command}',
  'brownfield.ovr.consequence': 'consequence: {text}',
  'brownfield.err.notGit': 'not a git repository — {cmd:brownfield} adopts an existing repository (exit 4)',
  'brownfield.err.cwd': 'cwd is not the repository toplevel — run from {top} (exit 4; the CLI resolves .gos/ relative to cwd)',
  'brownfield.err.self': 'this is the GOS repository itself — self-adoption is a dev action, refused (exit 5)',
  'brownfield.err.corruptState': 'corrupt hooks state file (not parseable JSON): {path} — fix or remove it, then re-run; it drives teardown restore and is never rewritten (exit 1)',
  'brownfield.err.unknownFlag': 'unknown flag for brownfield: {flag} (known: --json, --overwrite [<asset>], --print-agents-skeleton)',
  'brownfield.err.unexpectedArg': 'unexpected argument for brownfield: {arg}',
  'brownfield.err.doubleOverwrite': 'pass the overwrite flag once — either bare or with a single asset name',
  "brownfield.err.unknownAsset": "unknown asset name for --overwrite: '{name}' (probed assets: {known})",
  'brownfield.err.lockedOverwrite': '--overwrite refused for {asset}: {why}',
  'brownfield.err.skeletonCombo': 'pass --print-agents-skeleton alone — it prints a starter skeleton to stdout and exits (no repo work happens)',
  'brownfield.why.neverConfig': 'core.hooksPath is probed read-only — never modified by GOS',
  'brownfield.why.agent': 'AGENTS.md / CLAUDE.md / GEMINI.md are user-owned guidance files — never written by GOS (print a skeleton instead)',
  'brownfield.why.userHook': 'user-owned hook file (locked_user_owned) — GOS never replaces user hooks; review and chain manually',
  'brownfield.why.foreignHooks': 'foreign hooks manager owns core.hooksPath (locked_user_owned) — never modified by GOS; review chaining manually',
  'brownfield.why.liveDir': 'core.hooksPath already resolves to <top>/hooks — seeding would instantly activate the hooks; the activation command owns that dir',
  'brownfield.why.blocked': 'path is not adoptable ({reason})',
  'brownfield.why.userHookRow': 'user-owned hook (locked_user_owned) — manual review only; never auto-replaced',
  'brownfield.why.driftedHookRow': 'GOS-lineage hook with local edits — kept as-is',
  'brownfield.why.foreignRow': 'foreign hooks manager owns core.hooksPath ({raw}) — chaining requires manual review; GOS never modifies it',
  'brownfield.why.liveDirRow': 'core.hooksPath resolves to <top>/hooks — seeding would instantly activate; the activation path owns this directory',
  'brownfield.why.hooksPathRow.unset': 'unset — hooks seeded dormant; GOS never writes .git/hooks/ or git config',
  'brownfield.why.hooksPathRow.gosHooksDir': 'resolves to <top>/hooks — already the activation layout',
  'brownfield.why.hooksPathRow.foreign': 'foreign value — probed read-only, never modified',
  'brownfield.why.detected': 'existing commitlint config detected ({names}) — not shadowed by a seeded yaml',
  'brownfield.why.divergedYamlRow': 'commitlint.config.yaml diverges from the GOS master — kept as-is',
  'brownfield.why.divergedGateRow': 'file diverges from the GOS-seeded content — kept as-is',
  'brownfield.why.noLock': '`.lock` not ignored — machine lock may be committed',
  'brownfield.note.appended': 'missing ignore lines appended (`.lock`, `cache/**`, `logs/**`)',
  'brownfield.why.agentAbsent': 'absent — a starter skeleton can be printed via {cmd:brownfield} --print-agents-skeleton (stdout only, never written); "brownfield" here means adopting an existing repo, not the D-22 decision-import',
  'brownfield.why.agentPresent': 'present — user-owned file, never touched',
  'brownfield.why.agentIrregular': 'path occupied by a non-regular entry — review manually',
  'brownfield.why.writeFailed': 'write failed: {message}',
  'brownfield.why.engineSkip': 'not adoptable this run — engine skip reason: {outcome}; clear the entry at the path (directory or unreadable file) manually, then re-run',
  'brownfield.cons.replace': 'replaces your file; backup at {path}',
  "brownfield.cons.createBeside": "creates 'commitlint.config.yaml' — it takes precedence over your existing config ({names})",
  'brownfield.cons.append': 'appends the missing ignore lines (`.lock`, `cache/**`, `logs/**`) to your file; backup at {path}',
  'brownfield.handoff.header': 'next steps:',
  'brownfield.handoff.mapPreview': 'codebase map: not run here — the single trigger is {cmd:init} <level> (Lv3 recommends, Lv4 auto-generates)',
  'brownfield.handoff.platformsHeader': 'AI-platform skills links (read-only probe):',
  'brownfield.handoff.platformRow': '{name}: {status}',
  'brownfield.handoff.platformFix': 'fix missing links: run {cmd:setup} --no-onboard',
  'brownfield.handoff.noPlatform': 'none detected — run {cmd:setup} --no-onboard to link GOS skills',
  'brownfield.skeleton.body': '# AGENTS.md — starter skeleton\n# (fill in each section, then delete these comment lines)\n\nIntroduction: what this repository is and who uses it (one short paragraph).\n\n## Build\n\nHow to build or compile this project — commands and what a successful build looks like.\n\n## Test\n\nHow to run the test suite — the command and how to read the results.\n\n## Conventions\n\nThe conventions contributors must follow (code style, commit messages, review flow).\n',
  'brownfield.skeleton.note': 'printed to stdout only — GOS never writes AGENTS.md/CLAUDE.md/GEMINI.md; save it yourself with a redirect if you want the file',

  // ---- spec gate floors (card column contract, stamp domain) ----
  'gate.spec-gate-card-column': {
    what: 'a decision card table violates the column contract',
    why: 'the Activates column is missing, a cell is empty, or a cell copies the Pros column — a value-essence cell that names no consumer is decoration, not a decision',
  },
  'gate.spec-gate-version-unknown': {
    what: 'the spec gate stamp is outside the floor domain this CLI knows',
    why: 'an unknown stamp fails closed so a newer state can never vacuous-pass under an older CLI',
  },

  // ---- commit-side guards (stage monotonicity, intent confirmation) ----
  'commit.intent-unconfirmed': 'intent not confirmed — run `gos init --confirm` after the user\'s yes',
  'commit.stage-regression-blocked': {
    what: 'requested stage {stage} is behind the current stage {current}',
    why: 'an already-passed stage cannot re-advance — the commit would write an advance label history already moved past',
    fix: 're-run the current stage commit if idempotent redelivery is intended; to re-freeze a frozen spec use gos commit think --refreeze (state-only, no stage advance)',
  },

  // ---- auto mode: runner trust store (machine-local) ----
  'auto.store.missing': {
    what: 'auto runtime store not found at {path}',
    why: 'a missing store is treated like a corrupt one — never a silent fresh start',
    fix: 'run `gos auto on` to create it (tracked counters warn over implied prior history)',
  },
  'auto.store.corrupt': {
    what: 'auto runtime store at {path} is corrupt or failed schema validation',
    why: 'runner trust state (counters, breaker, lock, approvals) cannot be verified from a damaged store',
    fix: 'inspect the file; if unrecoverable run `gos auto off --purge` then `gos auto on` — cost history survives via tracked mirror counters',
  },
  'auto.store.versionMismatch': {
    what: 'store schema v{found} is not known to this CLI (knows v{known})',
    why: 'a future-shaped store may contain records this version would misread',
    fix: 'upgrade GOS to the version that wrote the store; never hand-edit store_schema_version',
  },
  'auto.store.unwritable': {
    what: 'auto runtime store directory {path} is not writable',
    why: 'the auto loop cannot persist counters, breaker state, or the run lock without it',
    fix: 'check ownership/permissions (and the XDG_DATA_HOME override), then re-run `gos auto on`',
  },
  'auto.store.lockHeld': {
    what: 'an auto run is already active (pid {pid}, since {since})',
    why: 'the run lock is exclusive per machine and repository',
    fix: 'wait for it to finish; if it is genuinely stuck, wait for heartbeat staleness or remove it deliberately only after verifying no gos process runs',
  },
  'auto.store.lockHeartbeatStale': {
    what: 'auto run lock held by pid {pid} but its heartbeat is stale',
    why: 'pid reuse can fake liveness; the stale heartbeat is the second signal',
    fix: 're-run with --break-lock once the holder is confirmed dead',
  },
  'auto.store.lockCrossHost': {
    what: 'auto run lock held by another machine ({hostname}, clone {clone})',
    why: 'this machine-local store cannot judge a remote pid — cross-host staleness is unverifiable from here',
    fix: 'confirm no runner is live on that host, then re-run with --break-lock (recorded as a takeover event)',
  },
  'auto.store.lockBreakRefused': {
    what: '--break-lock refused: pid {pid} is alive on {hostname}',
    why: 'a live pid with a fresh heartbeat owns the lock; breaking it would corrupt a running loop (attempt recorded as a takeover event)',
    fix: 'wait for the run to finish; only break after the holder process is dead',
  },
  'auto.store.recreatedOverHistory': {
    what: 'creating a fresh store while tracked counters imply prior history (spawns {spawnCount}, trips {tripCount})',
    why: 'cost history must not silently reset when the store is lost',
    fix: 'confirm this is intended — counters carry over from the tracked mirrors',
  },

  // ---- auto mode: host adapters / capability negotiation ----
  'auto.host.unknown': {
    what: 'host has no registry.json matrix row',
    why: 'fail-closed on unknown hosts',
    fix: 'install a supported host or add a registry.json row',
  },
  'auto.host.probeVersion': {
    what: 'binary version missing/unparsable',
    why: 'spawn-time capability check failed',
    fix: 'update the host binary; matrix entries named in message',
  },
  'auto.host.probeNoMatch': {
    what: 'installed version satisfies no matrix entry',
    why: 'version skew',
    fix: 'update the host or add a registry.json row',
  },
  'auto.host.probeHelpFlags': {
    what: 'help output lacks required flags',
    why: 'CLI contract changed',
    fix: 'update the host or the row\u0027s required_flags',
  },
  'auto.host.probeConfig': {
    what: 'host config root unresolvable',
    why: 'adapter needs a config root',
    fix: 'create the host config dir or set OPENCODE_CONFIG_DIR',
  },
  'auto.host.invalidRow': {
    what: 'matrix row has invalid version_range',
    why: 'identity pins are forbidden policy',
    fix: 'use semantic predicates (>=, <) in registry.json',
  },
  'auto.host.registryUnreadable': {
    what: 'registry.json missing/corrupt',
    why: 'negotiation data unavailable',
    fix: 'reinstall GOS or repair registry.json',
  },
  'auto.host.statusNotSelectable': {
    what: 'matrix status is not verified',
    why: 'fixture-tested/probe-pending are display-only',
    fix: 'host becomes selectable after dogfood verification flips the row',
  },
  'auto.host.streamMalformed': {
    what: 'event stream contained malformed JSON',
    why: 'stream contract broken',
    fix: 'classified failure — counts into the breaker, never crashes',
  },
  'auto.host.streamNoTerminal': {
    what: 'stream ended without a terminal event',
    why: 'no verifiable outcome',
    fix: 'counts as failure; re-probe the host version',
  },
  'auto.host.displayOnly': {
    what: 'spawn attempted on a display-only host',
    why: 'adapter has no live path',
    fix: 'use a verified host',
  },
  'auto.host.spawnError': {
    what: 'host process failed to spawn/timeout',
    why: 'environment failure',
    fix: 'counts as env-class failure into the breaker',
  },

  // ---- auto mode: capability launcher (profiles + sandbox engine) ----
  'auto.launcher.unknown-profile': {
    what: "auto profile '{name}' is not one of: {known}",
    why: 'an unknown profile must never fall back silently — the mask and deny posture would be a guess',
    fix: 'pass one of {known} (default: restricted); full additionally requires an explicit allowFull flag',
  },
  'auto.launcher.full-flag-required': {
    what: 'the full capability profile was requested without an explicit upgrade flag',
    why: 'full lowers the deny baseline, so it must be a deliberate choice rather than a default drift',
    fix: 're-run with the explicit allowFull option, or keep restricted/workspace',
  },
  'auto.launcher.missing-mandatory-mask': {
    what: "profile '{profile}' is missing mandatory masks: {missing}",
    why: 'the trust store, delivery credentials, and host state dirs must stay masked in every profile — dropping one reopens a bypass',
    fix: 'restore the mask entries in the profile file or update the CLI so profiles stay complete',
  },
  'auto.launcher.profile-corrupt': {
    what: "auto profile '{name}' failed validation: {detail}",
    why: 'a malformed capability profile cannot be composed safely',
    fix: 'fix the JSON in {file} or reinstall the templates',
  },
  'auto.launcher.profile-unreadable': {
    what: "auto profile '{name}' could not be read ({detail})",
    why: 'the launcher refuses to spawn without a verified profile',
    fix: 'restore {file} or reinstall the CLI package',
  },
  'auto.launcher.escape-detected': {
    what: "spawned stream matched deny pattern '{pattern}': {line}",
    why: 'the lexical layer is depth, not redundancy — a deny hit in the captured stream means the injected config was bypassed or ignored',
    fix: 'review the spawn record in the store; the breaker counts this as a failure',
  },
  'auto.launcher.tier-lexical': 'hardening tier: lexical — no sandbox engine (bwrap) on PATH; deny is enforced by the injected config and the escape detector only (network stays open; model-provider auth readable by design)',

  // ---- auto mode: breaker (three-layer pause guard) ----
  'auto.breaker.invalidLimits': {
    what: 'breaker limits rejected: {detail}',
    why: 'N/K/B are floors-guaranteed guards — clamping or filling in values silently would run the loop with weaker protection than configured',
    fix: 'pass integers >= 1 for all of N (consecutive failures), K (stage visits), B (spawn budget)',
  },
  'auto.breaker.tripped': {
    what: 'auto loop paused: breaker layer {layer} tripped — {reason}',
    why: 'a tripped breaker never auto-resumes; the paused configuration is kept so explicit re-enable restores it',
    fix: 'inspect `gos auto status` for the trip record, address the failure class, then re-enable with `gos auto on`',
  },
  'auto.breaker.invalidTimeout': {
    what: 'invalid value for {name}: {value}',
    why: 'per-spawn timeouts are safety bounds — a malformed override must not silently fall back to the default',
    fix: 'set it to a whole number of seconds >= 1 or unset it to use the defaults (wall 3600s, idle 600s)',
  },
  'auto.breaker.advanceCheckFailed': {
    what: 'stage-advance attribution failed: git reachability could not be established',
    why: 'advance is scored by commit reachability, never timestamps — without git truth the outcome cannot be judged',
    fix: 'check repository health (the pre-spawn HEAD oid and current HEAD must both resolve), then resume the auto loop',
  },

  // ---- auto mode: loop runner ----
  'auto.loop.markerActive': {
    what: 'the auto family refuses to run inside a runner-spawned session',
    why: 'a spawned stage session must never own loop control (the marker is the boundary)',
    fix: 'run `gos auto` commands from a regular terminal',
  },
  'auto.loop.modeOff': {
    what: 'auto mode is off',
    why: 'resume never auto-spawns; an off store is configuration only',
    fix: 're-enable with `gos auto on`, then run',
  },
  'auto.loop.hostResourceUnavailable': {
    what: 'a declared host resource is unavailable on this host ({detail})',
    why: 'a declared grant the runner cannot honor must pause before spending spawn budget, never spawn a session that flounders looking for the facility',
    fix: 'start the facility (for docker: the daemon, rootless or system) and re-run, or re-enable without it: `gos auto on ... ` without the matching --host-resource flag (known: {known})',
  },
  'auto.loop.noTask': {
    what: 'no active GOS task — the auto loop has nothing to drive',
    why: 'the loop advances one active task stage by stage',
    fix: 'start a task with `gos init` first, then re-run',
  },
  'auto.loop.taskAtEndDelivered': {
    what: 'task is at stage {stage} — the auto loop ends here (the delivery leg landed the work)',
    why: 'the merge is a human gate the tool never crosses; a branch whose tip the base contains can retire',
    fix: 'close the branch with `gos branch close --apply --base {base}`, or start the next task',
  },
  'auto.loop.taskAtEndOpen': {
    what: 'task is at stage {stage} — the auto loop ends here',
    why: 'archive and delivery are human gates; the loop terminates cleanly with no delivery adapter',
    fix: 'land the work first (finish the archive, push and merge the pull request), or start the next task',
  },
  'auto.loop.doneNotLanded': {
    what: 'task is done — the branch underfoot is not closed',
    why: 'the close retires only a branch whose tip the base line already contains; closing earlier would drop unmerged work',
    fix: 'after the work lands, close the branch with `gos branch close --apply --base {base}`',
  },
  'auto.loop.hostNotSelectable': {
    what: "host '{host}' is not selectable for real runs",
    why: 'only verified hosts may spawn sessions; other statuses are display-only',
    fix: 'check the host matrix and pick a verified host (auto status)',
  },
  'auto.loop.detachedHead': {
    what: 'repository is on a detached HEAD',
    why: 'stage commits could not be attributed to a branch',
    fix: 'check out the task work branch and re-run',
  },
  'auto.loop.workBranchFailed': {
    what: "could not leave trunk branch '{branch}' for the work branch '{work}'",
    why: 'the loop never develops on the trunk (PR-only ruling)',
    fix: 'resolve the checkout blocker (commit or stash), then re-run',
  },
  'auto.loop.externalMutation': {
    what: 'task state changed outside the auto loop: {detail}',
    why: 'external mutations pause with a report — they never count into the consecutive-failure layer',
    fix: 'review the change; if intended, resume the loop deliberately',
  },
  'auto.loop.stateCorrupt': {
    what: 'task state could not be read',
    why: 'the loop cannot revalidate task identity without a readable state',
    fix: 'repair .gos/state.json, then resume the auto loop',
  },
  'auto.loop.spawnComposeFailed': {
    what: 'launcher profile composition failed: {detail}',
    why: 'no spawn leaves the runner without a composed capability profile',
    fix: 'check the profile templates and engine probe, then resume',
  },
  'auto.loop.stampFailed': {
    what: 'stream stamp write refused: {detail}',
    why: 'the spawn-to-stream pairing must be verifiable before any consumer reads it',
    fix: 'inspect the store; if unrecoverable run `gos auto off --purge` then `gos auto on`',
  },
  'auto.loop.iterationCap': {
    what: 'iteration ceiling of {max} reached',
    why: 'an explicit safety bound stopped the loop before the breaker layers fired',
    fix: 'raise the ceiling or start a fresh run',
  },
  'auto.loop.delegationHeld': {
    what: 'delegated stage {stage} held for human review: {detail}',
    why: 'red-team findings and failed review rounds never auto-clear — in auto mode dispositions are never written for the working stage',
    fix: 'review the red-team evidence, then either fix the stage work and start a fresh auto run or approve the stage yourself as the human gate',
  },
  'auto.loop.recoveryLiveHolder': {
    what: 'run-start recovery paused: the broken lock holder (pid {pid}) still looks alive on this host',
    why: 'a live-looking holder may still be running — its strays are not ours to judge, and sweeping could destroy another runner in flight',
    fix: 'wait for pid {pid} to exit (or verify it is dead), then re-run',
  },
  'auto.loop.recoveryDrained': 'auto recovery: drained {drained} dropped run record(s), quarantined {corrupt} bad line(s), recycled {pins} pin(s), swept {spawns} stray spawn entr(y|ies), removed {seeds} auto-seed director(y|ies)',
  'auto.loop.branchLeftover': {
    what: "run refused at start: branch '{branch}' is a leftover of another task",
    why: 'committing onto a landed or unowned branch would break the close loop; commits already on the branch are never moved',
    fix: 'close it with `gos branch close --apply --base {base}` when landed, or switch with `git checkout {base}`, or claim it with --keep-branch',
  },
  'auto.loop.branchUnknown': {
    what: "branch '{branch}' could not be judged at loop start (unknown)",
    why: 'the start guard passes unknown only for the recorded work branch and the base line; any other branch is handled like a trunk checkout',
    fix: 'check the base line and the fetch, then re-run, or claim the branch with --keep-branch',
  },

  // ---- auto mode: ratification boundary (delegated approvals) ----
  'auto.ratify.pendingRecorded': 'stage {stage} approval recorded as PENDING (auto): structural checks only — the runner ratifies it from the captured-stream stamp after this session exits',
  'auto.ratify.pendingBlocks': {
    what: 'stage {stage} has an unratified PENDING auto-approval',
    why: 'a delegated commit advanced a stage without its runner ratification landing — evidence was never verified against the external store',
    fix: 'resume the auto loop so the runner ratifies from the store stamp (`gos auto run`), or inspect the stamp records via `gos auto status`; never hand-edit the approval record',
  },
  'auto.ratify.stampMissing': {
    what: 'no stream stamp for spawn {spawnId} in the runner store',
    why: 'ratification pairs a spawn with its captured-stream hash — without the stamp the pairing cannot be verified',
    fix: 'the runner stamps every spawn at exit; a missing stamp means the spawn never completed or the store was reset — re-run the stage',
  },
  'auto.ratify.stageMismatch': {
    what: 'stream stamp for spawn {spawnId} belongs to a different stage than {stage}',
    why: 'ratification is scoped per stage — a stamp from another stage must not satisfy this boundary',
    fix: 'ratify with the stage the spawn actually worked, or re-run the stage spawn',
  },
  'auto.ratify.hashMismatch': {
    what: 'captured-stream hash for spawn {spawnId} does not match the store stamp',
    why: 'the stream observed by the runner differs from the stamped one — the pairing may have been tampered with',
    fix: 'treat the stage output as unverified; inspect the store record and re-run the stage spawn',
  },
  'auto.ratify.noTask': {
    what: 'no readable task state for ratification',
    why: 'the ratified approval is written into the task state file',
    fix: 'run from the repository root with an active task, then re-run the auto loop',
  },
  'auto.store.mutateBusy': {
    what: 'store busy: another writer (pid {pid}) holds the mutation mutex past the bounded wait',
    why: 'the store mutation path serializes writers — it never resolves a race by last-writer-wins',
    fix: 'retry the command shortly; a busy that never clears means a stuck holder — inspect the mutex file in the store dir',
  },

  // ---- auto mode: red-team orchestration ----
  'auto.redteam.promptDrift': {
    what: 'the stored red-team prompt template hash does not match the runner template',
    why: 'red-team evidence pairs only against the runner-held prompt — a drifted hash breaks the pairing',
    fix: 'if the drift is expected, run `gos auto off --purge` then `gos auto on` to re-seed the store',
  },
  'auto.redteam.composeFailed': {
    what: 'composing the red-team review spawn failed ({detail})',
    why: 'the review spawn must be composed under a capability profile with the workspace read-only',
    fix: 'check profile data and engine availability, then retry the round',
  },
  'auto.redteam.stampFailed': {
    what: 'stamping the red-team round into the store was refused: {detail}',
    why: 'the round-to-stream pairing must be verifiable before any consumer reads it',
    fix: 'inspect the store; if unrecoverable run `gos auto off --purge` then `gos auto on`',
  },
  'auto.redteam.findingsUnparsable': {
    what: 'a red-team round ended without a recognizable findings verdict',
    why: 'garbage output is classified as a failed round — it never counts as a zero finding',
    fix: 're-run the round; persistent failures hold the delegation gate for human review',
  },
  'auto.redteam.roundFailed': {
    what: 'a red-team round spawn failed before producing a verdict',
    why: 'a failed spawn is no scrutiny evidence and never counts as a zero',
    fix: 're-run the round after checking the spawn failure detail in the local store',
  },
  'auto.redteam.hostUnavailable': {
    what: 'no spawn adapter is available for host {host}',
    why: 'a red-team round needs a real host command line composed by the host adapter',
    fix: 'select a host with an adapter (opencode) or register one, then retry the round',
  },
  'auto.redteam.lexicalTier': 'read-only workspace enforced at the lexical tier only (no sandbox engine): the reviewer is denied writes by the injected config and the escape detector, not by the kernel',

  // ---- auto mode: delivery probe + privileged git ----
  'auto.delivery.probeAdvisory': {
    what: 'delivery probe: GitHub auth works but no CI workflows are visible',
    why: 'the repository may genuinely have none, or a fine-grained PAT without the workflows read scope cannot see them (false negative)',
    fix: 'if CI exists, re-auth with a PAT that includes the Actions/workflows read scope, or confirm workflows are present under .github/workflows',
  },
  'auto.delivery.probeAbsent': {
    what: 'delivery probe: delivery is not active ({reason})',
    why: 'publish guards bind only to actions that exist — the loop ends at SHIP with zero delivery burden',
    fix: 'to enable PR delivery add an origin remote and authenticate the gh CLI; otherwise no action is needed',
  },
  'auto.delivery.driftDetected': {
    what: 'repo git metadata drifted from the pinned delivery baseline ({detail})',
    why: 'the delivery adapter treats repo git metadata as untrusted — a changed remote URL or a planted hook must never ride a privileged git call',
    fix: 'inspect the drift, then re-run `gos auto on` to re-pin the baseline once the repository is trusted again',
  },
  'auto.delivery.baselineFailed': {
    what: 'capturing the delivery baseline failed: {detail}',
    why: 'privileged git refuses to run without a pinned remote/hooks snapshot to verify against',
    fix: 'check that the repository has an origin remote and a readable .git directory, then re-run',
  },
  'auto.delivery.fetchPinFailed': {
    what: 'capturing the fetch pin for the trunk-return close verb failed: {detail}',
    why: 'the close verb refuses without a pin of the remote, base, config-key set and hooks fingerprint',
    fix: 'check the repository remote and .git directory, then re-run `gos auto on` to pin',
  },

  // ---- auto mode: publish leg (PR delivery + CI closure) ----
  'auto.publish.branchRequired': {
    what: 'publish needs the work branch to push (taskId or branch)',
    why: 'the adapter pushes exactly the per-task work branch — the PR-only ruling forbids trunk pushes',
    fix: 'pass the task id or an explicit branch name',
  },
  'auto.publish.subjectRequired': {
    what: 'publish needs a squash-subject candidate',
    why: 'the pre-merge subject lint and the merge commit title both consume it',
    fix: 'provide an imperative verb-object subject, e.g. "add probe-gated delivery publish leg"',
  },
  'auto.publish.branchPushFailed': {
    what: 'pushing the work branch {branch} failed',
    why: 'the branch push is a privileged git call against the pinned remote; drift or git errors abort it',
    fix: 'inspect the step detail; on drift re-run `gos auto on` to re-pin the baseline once the repository is trusted',
  },
  'auto.publish.prCreateFailed': {
    what: 'opening the pull request failed: {detail}',
    why: 'without a PR number the squash merge and CI watch cannot proceed',
    fix: 'check gh auth and the head/base branches, then re-run publish',
  },
  'auto.publish.subjectLintHeld': {
    what: 'squash subject held by the pre-merge lint: {subject}',
    why: 'the platform builds the squash commit server-side where no local hook can intercept — a bad subject lands on main unchecked',
    fix: 'rewrite the subject as an imperative verb-object clause and re-run publish',
  },
  'auto.publish.mergeFailed': {
    what: 'squash-merging pull request #{prNumber} failed',
    why: 'the merge is the point of no return for CI on main',
    fix: 'check the PR mergeability (conflicts, reviews), then re-run publish',
  },
  'auto.publish.watchFailed': {
    what: 'watching CI on the base branch failed: {detail}',
    why: 'CI closure requires a readable status source',
    fix: 'check gh auth and Actions visibility, then re-run publish',
  },
  'auto.publish.redRun': {
    what: 'CI run {runId} on main is red — the loop is held for a human disposition',
    why: 'a red run is never auto-dismissed; dispositions are human-written by design',
    fix: 'inspect the run, then record `gos auto disposition {runId} --reason "<why this is acceptable>"`',
  },
  'auto.publish.ciUnknown': {
    what: 'CI did not reach a verdict within {minutes} minutes — run state unknown',
    why: 'a queued green at minute {minutes}+1 is not bad work, so this never counts into the breaker',
    fix: 'check the run state, then record `gos auto disposition <runId> --reason "<state>"` once known',
  },
  'auto.publish.dispositionRecorded': 'disposition for run {runId} recorded in the local store; the repo ledger mirrors its hash only',
  'auto.publish.purged': 'auto runtime store removed ({path}) — cost history survives only in tracked mirror counters',
  // ---- auto mode: CLI surface ----
  'auto.cli.usage': 'Usage: {cmd:auto} <on|off|status|run|disposition> [args] — full-auto runner (machine-local store; ends at SHIP)',
  'auto.cli.subs': 'on [--profile restricted|workspace|full] [--allow-full] [--host-resource <name>] [--base <branch>] [--max-retries N] [--max-visits K] [--max-sessions B] [--timeout-wall sec] [--timeout-idle sec] | off [--purge] | status | run [--detach] [--break-lock] | disposition <runId> --reason "<text>" [--by <name>]',
  'auto.cli.on.usage': 'Usage: {cmd:auto} on [--profile restricted|workspace|full] [--allow-full] [--host-resource <name>] [--base <branch>] [--max-retries N] [--max-visits K] [--max-sessions B] [--timeout-wall sec] [--timeout-idle sec]',
  'auto.cli.on.nfsAdvisory': 'store path sits on a network filesystem ({fstype}, mount {mount}): a shared home lets same-path clones on different machines collide (cross-host lock staleness is hostname-guarded, but that guard cannot see a second machine running against this store) — prefer a machine-local store (point XDG_DATA_HOME at local disk)',
  'auto.cli.on.fetchPinSkipped': 'fetch pin not written ({reason}) — the trunk-return close verb stays unavailable until `{cmd:auto} on` pins it',
  'auto.cli.on.allowFullWithoutFull': {
    what: '--allow-full only applies to the full profile (requested {profile})',
    why: 'the capability-upgrade gate exists so raising the sandbox ceiling is always a deliberate act',
    fix: 'pass --profile full together with --allow-full, or drop the flag',
  },
  'auto.cli.on.badHostResource': {
    what: '--host-resource refused ({detail})',
    why: 'a host resource grant attaches a real host facility to spawned sessions; only a known, explicitly named resource may be declared',
    fix: 'pass a known resource name (known: {known}); the flag is repeatable and accepts comma lists',
  },
  'auto.cli.run.lockBroken': 'stale run lock broken ({broke}) — recorded as a takeover event',
  'auto.cli.on.created': 'auto store created at {path}',
  'auto.cli.on.reconfigured': 'existing auto store reconfigured at {path}',
  'auto.cli.on.done': 'auto mode ON — profile {profile}, limits N={n}/K={k}/B={b}',
  'auto.cli.on.reenable.refused': {
    what: 'auto on refused: breaker layers TRIPPED ({layers}) and the latest run record ({runId}) does not read green (end state: {end})',
    why: '{why} — the run ended {end} ({reason}); a tripped breaker re-enables only on green run evidence',
    fix: 'land a green run (INTENT to SHIP advanced, sandboxed VERIFY steps passed, end state ok), or clear the breaker state explicitly with `{cmd:auto} on --reset-breakers` (records an operator disposition)',
  },
  'auto.cli.on.reenable.coldStart': 'disposition: cold-start-no-run-records — breaker layers read TRIPPED ({layers}) but this store has no run records yet; re-enable proceeds ungated',
  'auto.cli.on.reenable.greenEvidence': 'disposition: reenable-evidence-green — latest run record ({runId}) reads green (end state {end}); re-enable proceeds past TRIPPED layers',
  'auto.cli.on.reenable.breakersReset': 'breakers reset: trip layers cleared ({layers}), counters zeroed (spawns {spawns} -> 0, trips {trips} -> 0) — disposition recorded',
  'auto.cli.on.reenable.resetRefusedLive': 'reset refused: a run-lock holder that may still be alive owns the store (pid {pid} on {host}) — stop the runner or break its lock first',
  'auto.cli.probe.header': 'advisories (none of these block `auto on`; only an unusable store does):',
  'auto.cli.probe.store': 'store',
  'auto.cli.probe.host': 'host',
  'auto.cli.probe.delivery': 'delivery',
  'auto.cli.probe.engine': 'sandbox engine',
  'auto.cli.probe.hint': 'run `{cmd:auto} status` for the full host matrix and the failing step',
  'auto.cli.timeoutPolicy': 'spawn timeouts: wall {wall}s · idle {idle}s (env override: GOS_AUTO_TIMEOUT_WALL_SEC / GOS_AUTO_TIMEOUT_IDLE_SEC)',
  'auto.cli.off.already': 'auto mode is already off (no store exists for this repository)',
  'auto.cli.off.done': 'auto mode OFF — store kept at {path} (configuration and history preserved)',
  'auto.cli.off.purgeHint': 'to also remove the store and its history: `{cmd:auto} off --purge`',
  'auto.cli.status.head': 'auto: mode {mode} · profile {profile}{full} · limits N={n}/K={k}/B={b}',
  'auto.cli.status.allowFullTag': ' · allow-full (explicit upgrade)',
  'auto.cli.status.hostResources': 'host resources',
  'auto.cli.status.hostResourcesNone': 'none declared (--host-resource on `auto on`)',
  'auto.cli.status.resourceAvailable': 'available',
  'auto.cli.status.resourceUnavailable': 'unavailable',
  'auto.cli.status.absent': 'auto: no store at {path} — auto was never enabled for this repository (`{cmd:auto} on` creates it)',
  'auto.cli.status.paused': 'auto: store paused ({reason}) — the loop refuses to run until it is inspected',
  'auto.cli.status.hostMatrix': 'host matrix ({n} rows; fixture rows appear only under the test env gate):',
  'auto.cli.status.counters': 'counters: spawns {spawns} · trips {trips}',
  'auto.cli.status.heldRound': 'held {stage} review round {id}: findings {findings} ({cls})',
  'auto.cli.status.heldWhere': 'full round texts: reviewRounds in the machine-local auto store (auto status never prints them)',
  'auto.cli.status.countersAbsent': 'counters: — (no store)',
  'auto.cli.status.breakerClean': 'breaker: clean ({n} non-trip record(s))',
  'auto.cli.status.breakerTripped': 'breaker: TRIPPED layer {layer} ({cls}) at {ts}{detail} — paused; explicit re-enable via `{cmd:auto} on`',
  'auto.cli.status.latestRun': 'latest run: {status} · dropped records: {dropped} · pin heals: {heals}',
  'auto.cli.status.closedRun': 'branches the latest run retired: {names}',
  'auto.cli.status.closedRunPending': 'still open after the close: {pending}',
  'auto.cli.status.lock': 'run lock: held by pid {pid} on {host}',
  'auto.cli.run.detached': 'auto runner detached (pid {pid}) — follow progress with `{cmd:auto} status`; run log: {log}',
  'auto.cli.run.report': 'auto run: {status} ({reason})',
  'auto.cli.run.iterations': 'iterations: {n}',
  'autoDetach.completed': 'detached runner finished (exit {code}) — run log: {log}',
  'autoDetach.waitTimeout': 'detached runner did not confirm the run lock within {sec}s — run log: {log}',
  'autoDetach.exitedUnproven': 'detached runner exited before confirming the run lock — run log: {log}',
  'auto.cli.disposition.usage': 'Usage: {cmd:auto} disposition <runId> --reason "<text>" [--by <name>]',
  'auto.cli.disposition.recorded': 'disposition recorded for run {runId} (by {by})',
  'auto.cli.disposition.mirror': 'ledger mirror (hash only): {path}',
  'auto.cli.unknownArg': 'auto {sub}: unknown argument \'{arg}\'',
  'auto.cli.resume.auto': 'Auto: {mode} (profile {profile}) — breaker clean; resume never auto-spawns, `{cmd:auto} run` drives the loop',
  'auto.cli.resume.tripped': 'Auto: {mode} (profile {profile}) — breaker TRIPPED {layer}/{cls} {ts}; paused, re-enable explicitly with `{cmd:auto} on`',
  'auto.cli.resume.paused': 'Auto: store paused ({reason}) — see `{cmd:auto} status`',

  // ---- milestone lifecycle + init --project bootstrap lane
  'milestone.opened': '✓ Milestone opened: {name}',
  'milestone.openSanitized': "identity is the sanitized slug — stored as '{name}' (input was '{raw}')",
  'milestone.openRefusesOpen': "milestone '{name}' is open — close it before opening another: {cmd:milestone} close",
  'milestone.badName': 'milestone name must resolve to a non-empty slug (lowercase [0-9a-z-], 1-40 codepoints); bare version numbers like v12 are reserved — got \'{raw}\'',
  'milestone.nextAfterOpen': 'Next: add the first phase — `gos phase add "P1: <title>" --goal "<goal>"`, then `gos phase claim 0`',
  'milestone.closed': '✓ Milestone closed: {name} (closed_at {ts})',
  'milestone.nextAfterClose': 'Next: open the next cycle — `{cmd:milestone} open <name>` (carried phases and rows wait in place)',
  'milestone.closeReadyHint': 'milestone ready — every phase is done; history stays in project.json until you close it: `{cmd:milestone} close` (dry run) → `{cmd:milestone} close --yes` (approval-gated)',
  'milestone.closeNoProject': 'no .gos/project/project.json — nothing to close; bootstrap an Lv4 container first (`{cmd:init} --project`)',
  'milestone.closeNoMilestone': 'project.json has no milestone object — open one first: `{cmd:milestone} open <name>`',
  'milestone.closeAlreadyClosed': "milestone '{name}' already closed at {ts} — open the next cycle: `{cmd:milestone} open <name>`",
  'milestone.closeRefusesActive': 'refused: active phase(s) block the close (in-flight work): {phases} — mark them done or park them first',
  'milestone.closeRefusesParked': 'refused: parked phase(s) present without --carry-parked (they would be carried verbatim): {phases}',
  'milestone.closeRefusesVacuum': 'refused: no done phases (vacuum close) — pass --empty to close an empty milestone',
  'milestone.closeDryRunBanner': 'dry run (no --yes): nothing is written; project.json stays byte-identical',
  'milestone.closeDryRunNext': 'inspect the disposition, record the MILESTONE-CLOSE approval, then re-run: `{cmd:milestone} close --yes`',
  'milestone.closeReportTitle': 'per-ID disposition:',
  'milestone.closeRowsDecisions': 'decisions: {n} row(s)',
  'milestone.closeRowsRequirements': 'requirements: {n} row(s)',
  'milestone.closeRowsPhases': 'phases: {n} entry(ies)',
  'milestone.closeClassDoneOwned': 'done-owned — wiped with history',
  'milestone.closeClassNullPhase': 'null-phase — wiped with history',
  'milestone.closeClassGhost': 'ghost phase ref — wiped with history',
  'milestone.closeClassDropped': 'dropped — wiped with history',
  'decision.deferred': '✓ {id} deferred → {to} — coverage consumers skip it (revoke: `{cmd:decision} defer {id} --undo`)',
  'decision.undone': '✓ {id} restored to open (defer_to / deferred_at removed)',
  'milestone.closeClassParkedOwned': 'parked-owned — carried verbatim',
  'milestone.closeClassPendingOwned': 'pending-owned — carried verbatim',
  'milestone.closeClassInitOwned': 'init-owned — born at project init, carried verbatim',
  'milestone.closeNone': '(none)',
  'milestone.closePhasesWiped': 'done, wiped with history ({n})',
  'milestone.closePhasesCarriedParked': 'parked, carried verbatim ({n})',
  'milestone.closePhasesCarriedPending': 'pending, carried verbatim ({n})',
  'milestone.closeApproveMissing': 'refused: --yes requires a recorded MILESTONE-CLOSE approval (single-use, fresh within 24h) — get explicit user sign-off first',
  'milestone.closeApproveStale': 'refused: the MILESTONE-CLOSE approval is stale or malformed (older than 24h) — record a fresh one',
  'milestone.closeApprovalConsumed': '✓ approval consumed (single-use): MILESTONE-CLOSE',
  'milestone.closeSnapshotLine': 'snapshot: {src} → {dst}',
  'milestone.closeSnapshotsDone': '✓ {n} snapshot file(s) stat-verified (size > 0) across both channels',
  'milestone.closeSnapshotExists': 'refused: snapshot target already exists (dated names never overwrite): {path}',
  'milestone.closeSnapshotVerifyFail': 'snapshot verification failed (missing or empty): {path} — aborted before the wipe',
  'milestone.closeSnapshotSourceMissing': 'refused: snapshot source missing on disk: {path}',
  'milestone.closeUnknownRow': 'row classification refused: malformed row — unknown classification',
  'milestone.closeUnknownRowId': "row classification refused: unrecognized row id '{id}' (decision and requirement prefixes only)",
  'milestone.closeUnknownPhaseStatus': "row classification refused: phase '{name}' has unrecognized status '{status}'",
  'milestone.closeInvariantActive': 'wipe refused: row {id} is owned by an active phase (validation should have refused earlier)',
  'milestone.closeInvariantPhase': "wipe refused: phase '{name}' has status '{status}' (only done/parked/pending reach the wipe)",
  'init.projectBootstrapped': '✓ Lv4 project container bootstrapped (truth source: .gos/project/project.json; no task state is written here)',
  'init.projectTraceRefusal': 'Lv4 trace already present ({trace}) — re-bootstrap requires --fresh (resets the existing container to an empty skeleton with a fresh open milestone)',
  'init.projectFreshReset': '⚠ --fresh resets the existing Lv4 container (project.json back to an empty skeleton with a fresh open milestone)',

 // ---- phase queue move (array-order rewrite, status untouched)
  'phase.moveDone': '✓ Phase moved: {name} (index {from} → {to})',
  'phase.moveRefuseActive': 'refused — phase is active (claimed by in-flight state; its roadmap position is pinned until the task closes)',
  'phase.moveExpectMismatch': 'refused --expect guard: phase sits at index {actual}, advice said {expect} — the queue changed since; re-check with `{cmd:phase} list`',

  // ---- phase task depth (add/claim level flag; stored per phase row)
  'phase.levelAdvisory': '⚠ no level set for this phase — the task defaults to Lv3 (THINK → PLAN → BUILD → REVIEW → SHIP); pick the depth with {flag} <0-3> on {cmd:phase} add or claim (router matrix: {matrix}); Lv2 skips PLAN/REVIEW and {cmd:decision} add refuses below Lv3',
  'phase.levelOutOfRange': "{where} wants a task level 0-3 — got '{got}' (Lv4 is the project container, never a task depth)",

 // ---- wrapper zombie retirement (legacy project-container state; dispatch-entry check)
  'retire.notice': '⚠ legacy wrapper state.json detected (Lv4 project container, no claimed phase) — non-interactive run left it in place; retire via GOS_RETIRE_WRAPPER=1 or an interactive re-run',
  'retire.prompt': '⚠ legacy wrapper state.json detected (Lv4 project container, no claimed phase). Delete it now? (y/N) ',
  'retire.done': '✓ wrapper state.json retired — the repo-level project view takes over (gos status)',

 // ---- stateless Lv4 resume composition (fresh-clone shape: tracked trace,
 // no machine-local task state). The banner is a machine-greppable contract
 // literal — byte-identical ASCII in EVERY locale; a locale may append an
 // explanation line AFTER it, never localize the banner itself ----
  'resume.noTask.banner': 'NO ACTIVE TASK',
  'resume.noTask.milestoneNone': 'Milestone: none open',
  'resume.noTask.milestoneOpen': 'Milestone: {name} (opened {ts})',
  'resume.noTask.milestoneClosed': 'Milestone: {name} (closed {ts})',
  'resume.noTask.queueEmpty': 'Phases: none yet — the queue is empty',
  'resume.noTask.queueLine': 'Phases: {counts}',
  'resume.noTask.queueNames': '  {label}: {names}',
  'resume.noTask.stDone': '{n} done',
  'resume.noTask.stActive': '{n} active',
  'resume.noTask.stPending': '{n} pending',
  'resume.noTask.stParked': '{n} parked',
  'resume.noTask.labelPending': 'pending',
  'resume.noTask.labelParked': 'parked',
  'resume.noTask.cloneWarning': '⚠ no local state.json — task state is machine-local (never committed); an in-flight task may live on another machine',

 // ---- branch reap (content-landed local branch retirement; verdict JSON on
 // stdout, these surfaces cover the refusal/die paths and apply failures) ----
  'branchReap.err.unknownSub': 'branch: unknown subcommand \'{sub}\' — {usage}',
  'branchReap.err.unknownArg': 'branch reap: unknown argument \'{arg}\' — {usage}',
  'branchReap.err.baseRequired': 'branch reap: --base <ref> is required — {usage}',
  'branchReap.err.modeExclusive': 'branch reap: --dry-run and --apply are mutually exclusive — {usage}',
  'branchReap.err.baseValue': 'branch reap: --base needs a value (got none or a flag) — {usage}',
  'branchReap.err.noRepo': 'branch reap: not a git work tree — run from inside the repository being reaped',
  'branchReap.err.baseMissing': 'branch reap: base ref \'{base}\' does not resolve to a commit — fetch first or point --base at an existing ref',
  'branchReap.err.baseNotBranch': 'branch reap: --base \'{base}\' must name a branch — only refs/heads/<name> or refs/remotes/<remote>/<name> resolve; tags and commit ids are refused',
  'branchReap.err.baseDash': 'branch reap: --base needs a branch name — a value starting with a dash (\'{base}\') is refused',
  'branchReap.err.replaceRefs': 'branch reap: refusing — refs/replace/* is non-empty ({n} ref(s)): replace refs rewrite history and could fake the content-landed verdict; remove them and re-run',
  'branchReap.err.grafts': 'branch reap: refusing — info/grafts is non-empty: grafts rewrite history and could fake the content-landed verdict; remove the grafts file and re-run',
  'branchReap.err.runLockLive': 'branch reap --apply: refusing — a live auto run lock is held by pid {pid} on {host}: reaping mid-run would delete branches out from under the runner (dry-run needs no lock)',
  'branchReap.apply.errors': 'branch reap --apply: {n} deletion(s) failed — see the applied:false rows in the JSON output',

 // ---- branch ownership check (which task does the branch underfoot belong
 // to; the caller renders guidanceKey with interpolateOnce and sanitized
 // params) ----
  'branchOwnership.baseLine': 'standing on the base line \'{base}\' — nothing to claim or close here',
  'branchOwnership.claimed': 'branch \'{branch}\' is not recorded for this task — claiming it as the work branch at tip {tip} against base \'{base}\'',
  'branchOwnership.kept': 'branch \'{branch}\' claimed with --keep-branch (mode kept) at tip {tip} against base \'{base}\'',
  'branchOwnership.leftoverLanded': 'branch \'{branch}\' has already landed in \'{base}\' — close it before committing: `gos branch close --apply --base {base}`',
  'branchOwnership.leftoverUnmerged': 'branch \'{branch}\' belongs to another task and is not merged — switch first with `git checkout {base}`, or claim it with --keep-branch',
  'branchOwnership.unknownBase': 'the base line could not be resolved (looked for \'{base}\') — refusing to judge against an unreadable base; fetch or name a readable base, or claim the branch with --keep-branch',
  'branchOwnership.unknownFetch': 'the fetch of \'{remote}/{base}\' failed or drifted — refusing to judge against a stale base; retry the fetch, or claim the branch with --keep-branch',

 // ---- commit landed guard refusals, one wording row per stage: ship at
 // Lv3 and above, verify below Lv3, DONE without completed_at, DONE with
 // completed_at, and the unknown warning ----
  'commitLanded.ship': 'branch \'{branch}\' has landed in \'{base}\' — ship refused: a commit created after the merge would make the branch unretirable; archive the task first with `gos archive`',
  'commitLanded.verify': 'branch \'{branch}\' has landed in \'{base}\' — verify refused: a commit created after the merge would make the branch unretirable; archive the task first with `gos archive`',
  'commitLanded.done': 'branch \'{branch}\' has landed in \'{base}\' and the task is at DONE without completed_at — archive the task first with `gos archive`',
  'commitLanded.doneArchived': 'branch \'{branch}\' has landed in \'{base}\' and the task is archived — close it with `gos branch close --apply --base {base}`',
  'commitLanded.unknown': 'the landed guard could not read the base \'{base}\' — the commit proceeds with this warning',

 // ---- landing/close hint outlets: the archive-time hint and the
 // archived-DONE nav lines (the caller renders with interpolateOnce over
 // sanitized params) ----
  'archiveHint.noRemote': 'Next: land the work — merge this branch into the base branch locally (plain git), then close it: `gos branch close --base {base}`',
  'archiveHint.remote': 'Next: branch → pull request → squash-merge — guard the subject with push-lint-squash.sh (`--subject "<candidate>"`) before merging; refer with refs #N unless the PR must close it — closing keywords belong in the PR body; after the merge close the branch: `gos branch close --base {base}`',
  'doneHint.landing': 'branch {branch} still has commits not in {base} — land it first (merge into {base}, push when a remote exists)',
  'doneHint.closeBranch': 'branch {branch} still exists — retire it after landing: `gos branch close --apply --base {base}`',

 // ---- branch close routine row notes (the shared close routine behind the
 // close verb and the loop-side triggers; callers render the keys with
 // interpolateOnce over sanitized params) ----
  'branchClose.stateUnreadable': 'the task state at this root is unreadable — the close reads unknown and changes nothing ({reason})',
  'branchClose.noBranchUnderfoot': 'no branch underfoot to close (detached HEAD)',
  'branchClose.baseMissing': 'the local base \'{base}\' is missing — it would be created from {ref}',
  'branchClose.baseCreated': 'the local base \'{base}\' was created from {ref}',
  'branchClose.ffSkipped': 'the base \'{base}\' is checked out in a linked worktree — the fast-forward is skipped',
  'branchClose.ffDiverged': 'the base \'{base}\' diverged from {ref}: {n} local-only commit(s) — the deletions proceed',
  'branchClose.ffDirty': 'the fast-forward of \'{base}\' was refused by dirty paths: {paths}',
  'branchClose.ffUnknown': 'the fast-forward of \'{base}\' was refused: {reason}',
  'branchClose.switchDirty': 'the switch to \'{base}\' was refused — dirty paths intersect the branch change set: {paths}',
  'branchClose.switchRefused': 'the switch to \'{base}\' was refused: {reason}',
  'branchClose.tipMoved': '\'{branch}\' moved while the close ran — its row reads unknown and nothing is deleted',
  'branchClose.headMoved': 'HEAD moved while the close ran — the branch underfoot reads unknown',
  'branchClose.deleteFailed': 'the deletion of \'{branch}\' failed at {stage}: {reason}',
  'branchClose.fetchFailed': 'the fetch of {remote}/{base} failed — the close reads unknown and changes nothing: {reason}',
  'branchClose.intentCorrupt': 'the branch-close intent record is unreadable and is ignored: {path}',

 // ---- branch close command-level refusals (the close verb's own argv and
 // environment checks; core.die prints them before any closeBranches call) ----
  'branchClose.err.unknownArg': 'branch close: unknown argument \'{arg}\' — {usage}',
  'branchClose.err.modeExclusive': 'branch close: --dry-run and --apply are mutually exclusive — {usage}',
  'branchClose.err.baseRequired': 'branch close: --base <branch> is required — {usage}',
  'branchClose.err.baseValue': 'branch close: --base needs a value — {usage}',
  'branchClose.err.baseDash': 'branch close: --base needs a branch name — a value starting with a dash (\'{base}\') is refused',
  'branchClose.err.linkedWorktree': 'branch close --apply: refusing — this checkout sits in a linked git worktree (worktrees share one .gos state and one object store): run the close from the main checkout',

 // ---- branch close routine refusals (closeBranches result.reason, rendered
 // by the close verb; the loop-side triggers carry the reason only) ----
  'branchClose.refusal.base': 'branch close: the base \'{base}\' names no local branch and no remote-tracking branch — tags, commit ids and unresolvable refs are refused',
  'branchClose.refusal.worktreeList': 'branch close: the worktree listing is unreadable — every close verdict keys on it, so nothing is judged',
  'branchClose.refusal.inProgress': 'branch close: a merge, rebase or cherry-pick is in progress — no verdict is trustworthy mid-operation; finish it and re-run',
  'branchClose.refusal.ambiguousRemote': 'branch close: remotes disagree on the tip of \'{base}\' — pass the remote explicitly as <remote>/<base>',
  'branchClose.refusal.lockHeld': 'branch close --apply: refusing — the GOS lock is held by a live process: wait for it to finish (a dry run needs no lock)',
};
