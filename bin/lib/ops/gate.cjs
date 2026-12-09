// ops/gate — gate command: builtin checks (state, semantic engine, codemap, lessons) + gates.json + custom scripts
'use strict';

const core = require('../core/index.cjs');
const map = require('../map/index.cjs');
const knowledge = require('../knowledge/index.cjs');
const task = require('../task/plansnap.cjs');
const sibArchive = require('../task/archive.cjs');  // archived-tid idle predicate (single source with the archive idempotency check)
const sibConfig = require('./config.cjs');  // direct aspect require (acyclic)
const sibDoctor = require('./doctor.cjs');
const clcore = require('./changelog-core.cjs');  // changelog obligation leg feeds the shared structural-delta predicate
const sibTrack = require('./track.cjs');    // T8 flip-reconcile leg consumes the T7b exports (manifest read, never-zones/files, census key rule)
const render = require('../render/views.cjs');
const fs = require('fs');
const path = require('path');
const util = require('util');
const { execFileSync, spawnSync } = require('child_process');

const EXEMPT_LOG_REL = core.GOS_PATHS.exemptions.rel; // T16: logs/ via registry (relative read/write path join)

// semanticChecks: orchestrates ①bidirectional ②diff-hit ③artifact existence.
// Prints ✓/⚠ lines inline; returns {failures, passes} — caller (cmdGate / commit
// embed) maps failures → exit 1 and passes → semantic_checks.banner downgrade.

// ---------- setup/teardown : skills management

// ---------- doctor : installation diagnostics — read-only

// DOCTOR_FIXES single source lives in ops/doctor.cjs; gate consumes it via sibDoctor.

function getSemanticPlanTasks(state) {
  const snap = state.plan_snapshot;
  if (snap && Array.isArray(snap.tasks) && snap.tasks.length) {
    return {
      tasks: snap.tasks.map((t) => ({ id: t.id, covers: Array.isArray(t.covers) ? t.covers : [], files: Array.isArray(t.files) ? t.files : [] })),
      source: 'plan_snapshot',
    };
  }
  const parsed = task.parsePlanMd();
  if (!parsed || !parsed.length) return null;
  return { tasks: task.buildPlanSnapshotTasks(parsed), source: 'plan.md' };
}

// Splits the decision rows by coverage scope: rows with status 'deferred' are
// out of scope for every coverage consumer, every other row is eligible.
// `note` is the accounting line printed whenever deferred rows are present
// (empty when there are none).
function decisionScopeRows(state) {
  const rows = (state && Array.isArray(state.decisions)) ? state.decisions : [];
  const deferred = rows.filter((d) => d.status === 'deferred');
  const eligible = rows.filter((d) => d.status !== 'deferred');
  const note = deferred.length
    ? `⚠ decisions: ${deferred.length} deferred (out of scope) — ${deferred.slice(0, 8).map((d) => `${d.id} → ${d.defer_to || '(no target)'}`).join('; ')}${deferred.length > 8 ? ', …' : ''}`
    : '';
  return { eligible, deferred, note };
}

// Plan-time Covers↔requirements leg shared by checkBidirectional and the
// commit-side PLAN validation: every Covers id shaped R-NN must resolve to a
// requirement row in state. Returns `code: verdict` strings (the commit side
// prints them verbatim in its pre-mutation failures list); checkBidirectional
// unpacks them into its object-shaped failure so the gate renderer keeps its
// 3-part block.
function checkPlanCoversRequirements(state, tasks) {
  const reqIds = new Set(((state && state.requirements) || []).map((r) => r.id));
  const ghostR = [];
  for (const t of tasks) {
    for (const c of (t.covers || [])) {
      if (/^R-\d+$/i.test(c) && !reqIds.has(c)) ghostR.push(`${c} (task ${t.id})`);
    }
  }
  if (!ghostR.length) return [];
  const evidence = [...new Set(ghostR)];
  const fix = core.gateCmd('node bin/gos.cjs requirement list')
    + ' — align Covers ids with the real requirement set, or claim it into this task (gos requirement claim <R-NN> --phase "<phase>")';
  return [`plan-covers-ghost-requirement: plan Covers reference requirements that do not exist in state.requirements (${evidence.join('; ')}) — fix: ${fix}`];
}

// Bidirectional Covers check over the eligible decisions: every plan Covers
// id must resolve to an eligible decision or a known requirement, and every
// eligible decision must be named by some task. Deferred rows are skipped.
function checkBidirectional(state, tasks) {
  const failures = [];
  const scope = decisionScopeRows(state);
  const decIds = new Set(scope.eligible.map((d) => d.id));
  const deferredById = new Map(scope.deferred.map((d) => [d.id, d]));
  const covered = new Set();
  const ghostD = [];
  for (const t of tasks) {
    for (const c of (t.covers || [])) {
      if (!/^R-\d+$/i.test(c)) {
        covered.add(c);
        if (!decIds.has(c)) {
          const deferredRow = deferredById.get(c);
          ghostD.push(deferredRow ? `${c} (task ${t.id}; deferred to ${deferredRow.defer_to || '(no target)'})` : `${c} (task ${t.id})`);
        }
      }
    }
  }
  if (ghostD.length) failures.push(core.gateFail('plan-covers-ghost-decision', {
    verdict: 'plan Covers reference decisions that do not exist in state.decisions, or that are deferred out of this plan\'s scope',
    evidence: [...new Set(ghostD)],
    fix: core.gateCmd('node bin/gos.cjs decision list') + ' — align Covers ids with the real decision set (cross-phase needs --all / project DECISIONS.md); a deferred row returns to scope with ' + core.gateCmd('node bin/gos.cjs decision defer --undo', '<id>'),
  }));
  const uncovered = scope.eligible.filter((d) => !covered.has(d.id));
  if (uncovered.length) failures.push(core.gateFail('decision-uncovered', {
    verdict: 'decisions recorded in state but not covered by any plan task',
    evidence: uncovered.map((d) => `${d.id} (${d.title})`),
    fix: core.gateCmd('node bin/gos.cjs stage back', 'plan') + ' — add a task covering them, drop the decision, or move it out of scope: ' + core.gateCmd('node bin/gos.cjs decision defer', '<id>') + ' --to "<target>"',
  }));
  // Covers↔requirements leg (shared with commit-side PLAN validation): the
  // shared leg returns `code: verdict` strings — unpack each into the
  // object-shaped failure this renderer prints.
  const ghostLeg = checkPlanCoversRequirements(state, tasks);
  for (const s of ghostLeg) {
    const cut = s.indexOf(': ');
    const fixMark = ' — fix: ';
    const fixCut = s.lastIndexOf(fixMark);
    failures.push(core.gateFail(s.slice(0, cut), {
      verdict: s.slice(cut + 2, fixCut),
      evidence: [],
      fix: s.slice(fixCut + fixMark.length),
    }));
  }
  // [D-07] teaching line on every ghost-family failure — the graceland exits were never
  // spoken before U2 (commit plan --force only overrides snapshot monotonicity, NOT this
  // check; the real exits are Covers↔state alignment or a stage-back re-plan).
  if (ghostD.length || ghostLeg.length || uncovered.length) {
    failures.push(core.gateFail('covers-teaching', {
      verdict: core.CONTRACTS.command_contracts.ghostFixTeaching,
      evidence: [],
      fix: core.gateCmd('node bin/gos.cjs status'),
    }));
  }
  return { failures, coveredCount: scope.eligible.filter((d) => covered.has(d.id)).length, scope };
}

function loadSemanticAllowlist(state) {
  const patterns = ['.changes.md', 'CHANGELOG.md', 'commitlint.config.yaml', '*.lock', '.gos/**'];
  const hardExcl = ['.gos/gates.json', '.gos/gates/**'];
  const cfg = (state && state.semantic && Array.isArray(state.semantic.allowlist)) ? state.semantic.allowlist : [];
  for (const raw of cfg) {
    const p = String(raw == null ? '' : raw).trim();
    if (!p) continue;
    const broad = broadAllowlistPattern(p);
    if (broad != null) {
      core.die(`semantic allowlist: '${p}' ${sibConfig.SEMANTIC_RUNTIME.tooBroad} — expanded pattern '${broad}' rejected (fail-closed)`);
    }
    patterns.push(p);
  }
  const exemptExact = new Set();
  for (const t of ((state && state.observable_truths) || [])) {
    if (t && t.verified && t.evidence && typeof t.evidence.artifact_path === 'string' && t.evidence.artifact_path) {
      exemptExact.add(t.evidence.artifact_path);
    }
  }
  return { patterns, hardExcl, exemptExact };
}

// Catch-all veto over one allowlist entry, evaluated on every brace-expanded
// pattern: a depth probe set (a, a/b, a/b/c) that the matcher must not fully
// accept, a nested probe set (a/b, a/b/c, p/q/r) that catches the
// directory-prefix forms (`**/`, `*/`) which match every nested repo path
// while missing the bare `a` probe, and the bare ** / * / /* literals.
// Returns the offending expanded pattern, or null when every expansion is
// narrow. An expansion the matcher refuses (nested group, overflow) dies here
// with the matcher's own wording.
function broadAllowlistPattern(entry) {
  let expanded = null;
  try { expanded = core.expandGlobBraces(entry); }
  catch (e) { core.die(`semantic allowlist: '${entry}' — ${e.message} (fail-closed)`); }
  const probes = ['a', 'a/b', 'a/b/c'];
  const nested = ['a/b', 'a/b/c', 'p/q/r'];
  const catchAll = expanded.find((p) => {
    const re = core.globToRegex(p);
    return probes.every((probe) => re.test(probe)) || nested.every((probe) => re.test(probe));
  });
  if (catchAll != null) return catchAll;
  return expanded.find((p) => p === '**' || p === '*' || p === '/*') || null;
}

function semanticAllowlisted(file, allowlist) {
  if (allowlist.hardExcl.some((p) => core.globToRegex(p).test(file))) return false; // hardcoded exclusion wins
  if (allowlist.exemptExact.has(file)) return true;                            // truth artifact_path exempt
  return allowlist.patterns.some((p) => core.globToRegex(p).test(file));
}

function semanticBaselineShas(state) {
  const rows = Array.isArray(state.task_head_history) ? state.task_head_history : [];
  return [...new Set([state.task_head, ...rows.map((r) => (r && typeof r === 'object' ? r.sha : null))])]
    .filter((s) => typeof s === 'string' && s);
}

function diffHitCheck(diffFiles, planTasks, allowlist, closureFn = null) {
  const failures = [];
  const warnings = [];
  // Files may be globs (module-batch declarations like `bin/lib/nav/*.cjs`) —
  // a changed path is declared when it equals the entry OR matches it as a
  // glob (same matcher the semantic allowlist uses).
  const fileMatches = (f, decl) => decl === f || core.globToRegex(decl).test(f);
  const declares = (f) => planTasks.some((t) => (t.files || []).some((d) => fileMatches(f, d)));
  const directHit = (f, t) => (t.files || []).some((d) => fileMatches(f, d));
  const hitFn = closureFn || directHit;
  // ① every task with declared Files must have Files∩diff ≠ ∅ (zero-hit = work claimed but never done)
  for (const t of planTasks) {
    if (!t.files || !t.files.length) {
      warnings.push(`task ${t.id}: ${sibConfig.SEMANTIC_RUNTIME.noFilesWarn}`);
      continue;
    }
    let hit = false;
    for (const f of diffFiles) if (hitFn(f, t)) { hit = true; break; }
    if (!hit) failures.push(core.gateFail('diff-zero-hit', {
      verdict: `task ${t.id} declared Files but none of them appear in the diff since task_head — the plan claims work that never happened`,
      evidence: [t.id, ...t.files],
      fix: core.gateCmd('node bin/gos.cjs status') + ' — verify the task really landed; if plan drifted, stage back plan and refresh the snapshot',
    }));
  }
  // ② diff ⊆ ∪Files ∪ allowlist (undeclared modified file → fail)
  for (const f of diffFiles) {
    if (declares(f)) continue;
    if (semanticAllowlisted(f, allowlist)) continue;
    failures.push(core.gateFail('undeclared-diff-file', {
      verdict: `file changed in the diff but not declared in any plan task's Files and not allowlisted`,
      evidence: [f],
      fix: core.gateCmd('node bin/gos.cjs stage back', 'plan') + ' — declare it in plan Files, or extend state.semantic.allowlist when it is task-local noise',
    }));
  }
  return { failures, warnings };
}

function semanticDiffPhase(state, tasks) {
  const shas = semanticBaselineShas(state);
  if (!shas.length) {
    if (state.task_head_pending) {
      console.log(`⚠ ${sibConfig.SEMANTIC_RUNTIME.skipPending}`); // auto-anchor is T7's commit-embed job
      return { failures: [] };
    }
    return { failures: [core.gateFail('diff-baseline-lost', { verdict: `diff-hit: ${sibConfig.SEMANTIC_RUNTIME.noHeadFail}`, evidence: [], fix: core.gateCmd('node bin/gos.cjs init 3', '"<intent>"') + ' — re-init or re-claim the task to re-anchor the diff baseline' })] };
  }
  const shallow = core.safeGitArgv(['rev-parse', '--is-shallow-repository']).trim() === 'true';
  for (const sha of shas) {
    if (!core.shaReachable(sha)) {
      if (shallow) {
        console.log(`⚠ ${sibConfig.SEMANTIC_RUNTIME.skipShallow}`); // not exit 1 [B-4]
        return { failures: [] };
      }
      return { failures: [core.gateFail('diff-baseline-unreachable', { verdict: `task_head ${sha} unreachable in git repo — diff baseline lost`, evidence: [sha], fix: 'git unshallow, or re-init / re-claim the task to re-anchor' })] };
    }
  }
  // diff set = ∪ (git diff <sha> worktree-inclusive, two-dot-free form) + untracked
  const diff = new Set();
  for (const sha of shas) {
    const out = core.gitArgvBytes(['-c', 'core.quotepath=off', 'diff', '--name-only', '--no-renames', '-z', sha]);
    for (const f of core.nulNames(out)) diff.add(f);
  }
  const others = core.gitArgvBytes(['-c', 'core.quotepath=off', 'ls-files', '--others', '--exclude-standard', '-z']);
  for (const f of core.nulNames(others)) diff.add(f);
 // integrity FIRST: a corrupted/tampered/deleted edges anchor dies before
 // any other gate can green-light on silently-shrunk closure data ( pass-on-unknown).
  {
    const iv = map.checkEdgesIntegrity(core.mapRootDir());
    if (iv.status === 'die') return { failures: [core.gateFail('edges-integrity-die', { verdict: String(iv.msg).replace(/^✗ /, ''), evidence: [], fix: core.gateCmd('node bin/gos.cjs map scan') + ' — regenerate the edges anchor; if hand-edited, restore from git' })] };
    if (iv.status === 'advisory') console.log(iv.msg);
    const dead = map.deadEdgesIn(core.mapRootDir());   // [R1-C1 fix] five-state matrix: dead-edge state now gate-visible
    if (dead.length) return { failures: dead.map((d) => core.gateFail('dead-edge', { verdict: `dead edge ${d} — hand edge references an endpoint that no longer exists`, evidence: [d], fix: core.gateCmd('node bin/gos.cjs map scan') + ' — refresh the map, or fix the stale edge in .gos/codebase/edges.json' })) };
  }
  const hit = diffHitCheck(diff, tasks, loadSemanticAllowlist(state), null); // B-6 direct mode
  for (const w of hit.warnings) console.log(`⚠ ${w}`);
  if (hit.failures.length) return { failures: hit.failures };
  console.log(`✓ diff-hit: ${diff.size} changed file(s) — every Files-declaring task hit, diff ⊆ ∪Files+allowlist`);
  // ④ Phase 6 (T3) impactClosure advisory tail [D-36(amended)/D-38]: in-memory
  // recompute — NEVER reads/writes deps.json (cache-independent by construction);
  // exit-code neutral (prints only); runs only after diff-hit passed.
  impactClosurePhase(diff, tasks, state);
 // semantic closure tail : three-source merge, advisory, qualified
  // wording first line; runs after diff-hit passed so undeclared-change noise never
  // masks the closure report.
  const closure = map.printSemanticClosure(core.mapRootDir(), [...diff]);
 // run-manifest freshness: must-run sections exercised against THIS
  // content tree? (no manifest = advisory BUILD mode; stale/missing = FAIL — this is
  // the "declared-must-run actually ran" fact check, NOT closure exhaustiveness)
  const mf = checkManifest(core.mapRootDir(), [...closure.mustRun.keys()], loadSemanticAllowlist(state));
  for (const a of mf.advisories) console.log(`⚠ ${a}`);
  if (mf.failures.length) return { failures: mf.failures };
  return { failures: [], pass: true };
}

function readExemptions(root) {
 // line grammar: `<iso8601> <section> :: <reason>` — FIELD 2 is the
  // section (the reason rides along for the `gos logs` view). #-prefixed lines
  // are comments (filtered); a bare single-token legacy line has no field 2 and
  // yields nothing.
  try {
    return fs.readFileSync(path.join(root, '.gos', EXEMPT_LOG_REL), 'utf8').split('\n')
      .map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
      .map((l) => l.split(/\s+/)[1]).filter(Boolean);
  } catch { return []; }
}

function consumeExemptions(root) {   // called from cmdCommit — auto-expiry (R2-F11: auditable, machine-local per D-01)
  const p = path.join(root, '.gos', EXEMPT_LOG_REL);
  if (!fs.existsSync(p)) return;
  const lines = readExemptions(root);
  if (lines.length) console.log(`✓ ${core.CONTRACTS.semantic_checks.exemptCleared} (${lines.length} entr${lines.length === 1 ? 'y' : 'ies'})`);
  fs.rmSync(p, { force: true });   // D-01: consumed ledger leaves no unignored residue (dir may not be gitignored in foreign repos)
}

// ---------- [D-02/R-35] gos logs: runtime ledger view (READ-class, no lock) ----------
// Renders the machine-local logs trio as formatted tables. The ledgers
// are enriched at write time (receipts carry the truth text, exemptions carry
// the reason) so the view never needs to join task state — historical lines
// survive post-archive.

const LOGS_VIEWS = {
  receipts: { key: 'truth_receipts', title: 'logs.receipts.title' },
  exemptions: { key: 'exemptions', title: 'logs.exemptions.title' },
  audit: { key: 'edge_audit', title: 'logs.audit.title' },
};

function parseLogsLine(kind, line) {
  if (kind === 'receipts') {
    // enriched: `<iso8601> <id> replay-verified: <cmd> :: <truth text>`; legacy
    // `- [date] id replay-verified: <cmd>` lines render with the whole tail as cmd.
    const m = line.match(/^(\S+)\s+(\S+)\s+replay-verified:\s+(.*)$/);
    if (!m) return { a: '', b: '', c: line, d: '' };
    let cmd = m[3]; let truth = '';
    const idx = cmd.indexOf(' :: '); // writer emits cmd-then-separator: the FIRST boundary is authoritative
    if (idx >= 0) { truth = cmd.slice(idx + 4); cmd = cmd.slice(0, idx); }
    return { a: m[1], b: m[2], c: cmd, d: truth };
  }
  if (kind === 'exemptions') {
    const m = line.match(/^(\S+)\s+(\S+)\s+::\s+(.*)$/);
    if (!m) return { a: '', b: line, c: '' };
    return { a: m[1], b: m[2], c: m[3] };
  }
  // audit: `<iso8601> <action> <from> -> <to> <type>` (edges.cjs writer)
  const m = line.match(/^(\S+)\s+(.+)$/);
  if (!m) return { a: '', b: line };
  return { a: m[1], b: m[2] };
}

function clipCp(s, n) { return [...String(s)].slice(0, n).join(''); }

function padCp(s, w) {
  const s2 = String(s);
  const len = [...s2].length;
  return s2 + ' '.repeat(Math.max(0, w - len));
}

function cmdLogs(args) {
  const sub = (args[0] || '').toLowerCase();
  const view = LOGS_VIEWS[sub];
  const usage = 'Usage: gos logs <receipts|exemptions|audit> [--last N]';
  if (!view) core.die(`${usage}   (view the runtime audit ledgers — receipts carry truth text, exemptions carry the reason; default last 20)`);
  let last = 20;
  const rest = args.slice(1);
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--last') {
      const v = rest[++i];
      if (v === undefined || !/^\d+$/.test(v) || Number(v) < 1 || Number(v) > 10000) {
        core.die(`logs: --last must be an integer between 1 and 10000 (entries), e.g. --last 5\n${usage}`);
      }
      last = Number(v);
    } else core.die(`logs: unknown argument '${rest[i]}'\n${usage}`);
  }
  const root = core.mapRootDir();
  const entry = core.GOS_PATHS[view.key];
  const file = path.join(root, '.gos', entry.rel);
  let lines = [];
  try {
    lines = fs.readFileSync(file, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  } catch { /* absent ledger = empty (machine-local, may not exist yet) */ }
  const shown = lines.slice(-last);
  console.log(core.t(view.title, { path: entry.rel, n: String(shown.length), total: String(lines.length) }));
  if (!shown.length) { console.log(core.t('logs.empty')); return; }
  const rows = shown.map((l) => parseLogsLine(sub, l));
  if (sub === 'receipts') {
    const wB = Math.min(10, Math.max(...rows.map((r) => [...r.b].length), 2));
    const wC = Math.min(60, Math.max(...rows.map((r) => [...clipCp(r.c, 60)].length), 7));
    console.log(`  ${padCp('TIMESTAMP', 25)}${padCp('ID', wB + 2)}${padCp('COMMAND', wC + 2)}TRUTH`);
    for (const r of rows) console.log(`  ${padCp(r.a, 25)}${padCp(r.b, wB + 2)}${padCp(clipCp(r.c, 60), wC + 2)}${clipCp(r.d, 80)}`);
  } else if (sub === 'exemptions') {
    const wB = Math.min(28, Math.max(...rows.map((r) => [...r.b].length), 7));
    console.log(`  ${padCp('TIMESTAMP', 25)}${padCp('SECTION', wB + 2)}REASON`);
    for (const r of rows) console.log(`  ${padCp(r.a, 25)}${padCp(clipCp(r.b, 28), wB + 2)}${clipCp(r.c, 120)}`);
  } else {
    console.log(`  ${padCp('TIMESTAMP', 25)}ENTRY`);
    for (const r of rows) console.log(`  ${padCp(r.a, 25)}${clipCp(r.b, 160)}`);
  }
}

function checkManifest(root, mustRunSecs, allowlist) {   // → {advisories, failures} (empty failures = pass); advisory when no manifest
  const SC = core.CONTRACTS.semantic_checks;
  const p = path.join(root, '.gos', core.GOS_PATHS.run_manifest.rel);
  if (!fs.existsSync(p)) return { advisory: SC.manifestNone, advisories: [SC.manifestNone], failures: [] };
  let m = null;
  try { m = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return { advisory: null, advisories: [], failures: [core.gateFail('manifest-stale', { verdict: SC.manifestStale, evidence: [p], fix: core.gateCmd('bash test/run-sections.sh') + ' — re-run the section suite to rewrite the manifest' })] }; }
  if (m.schema_version !== 2) return { advisory: null, advisories: [], failures: [core.gateFail('manifest-stale', { verdict: SC.manifestStale + ' (old manifest schema — re-run the suite to rewrite)', evidence: [p], fix: core.gateCmd('bash test/run-sections.sh') })] };   // [m7] explicit, not misleading
  // filter audit: a partial run is legitimate (closure responsibility) but never silent
  const advisories = [];
  if (m.selector === 'affected') advisories.push('manifest: affected-sections run (map-blast closure + fail-safe set) — full suite remains the CI authority');
  if (m.selector === 'tier-pr') advisories.push('manifest: PR-tier sections run (affected subset + invariants + unmarked map:none floor) — the main closeout carries the complement');
  if (m.selector === 'tier-main') advisories.push('manifest: main-closeout sections run (map:none complement + merge-blast closure + invariants)');
  if (typeof m.filter === 'string' && m.filter) advisories.push(SC.manifestPartialRun.replace('<filter>', m.filter));
  const cur = core.worktreeContentHash(root);
  if (!cur || !m.head_tree || !m.patch_sha) return { advisory: null, advisories, failures: [core.gateFail('manifest-stale', { verdict: SC.manifestStale, evidence: [p], fix: core.gateCmd('bash test/run-sections.sh') })] };
  // commit-advance tolerance: a clean tree is FRESH if the manifest's head_tree is an
  // ANCESTOR of current HEAD (the tested content was committed verbatim); a dirty tree
  // must match exactly (tested content == current visible content).
  let fresh = false;
  let ancestorOk = false;
  if (cur.patch_sha === core.cryptoEmptySha()) {   // empty patch → clean tree
    try {
      const trees = execFileSync('git', ['-C', root, 'log', '--format=%T', '-n', '50'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').map((t) => t.trim());
      fresh = trees.includes(m.head_tree);
      ancestorOk = fresh;
    } catch { fresh = false; }
  } else {
    fresh = m.head_tree === cur.head_tree && m.patch_sha === cur.patch_sha;
    // [U2/D-04] ancestor tolerance also anchors the doc-only downgrade: doc edits may
    // ride on top of the tested tree, but never substitute for it.
    if (!fresh) {
      try {
        const trees = execFileSync('git', ['-C', root, 'log', '--format=%T', '-n', '50'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').map((t) => t.trim());
        ancestorOk = trees.includes(m.head_tree);
      } catch { ancestorOk = false; }
    }
  }
  if (!fresh) {
    // [U2/D-01~D-04] doc-only downgrade: dirty diff fully semantic-allowlisted AND the
    // tested tree is a HEAD ancestor → doc edits cannot invalidate code-face test
    // evidence; downgrade to a VISIBLE advisory (never silent). Any non-allowlisted
 // file keeps the fail-closed stale ( / .7); ancestor break also keeps FAIL.
    let docOnly = false;
    if (ancestorOk && allowlist) {
      try {
        const files = execFileSync('git', ['-C', root, '-c', 'core.quotepath=off', 'diff', '--name-only', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').map((s) => s.trim()).filter(Boolean);
        docOnly = files.length > 0 && files.every((f) => semanticAllowlisted(f, allowlist));
      } catch { docOnly = false; }
    }
    if (docOnly) return { advisory: SC.manifestDocOnly, advisories: [SC.manifestDocOnly], failures: [] };
    return { advisory: null, advisories, failures: [core.gateFail('manifest-stale', { verdict: SC.manifestStale, evidence: [p], fix: core.gateCmd('bash test/run-sections.sh') })] };
  }
  const exempt = new Set(readExemptions(root));
  const ranList = Array.isArray(m.sections_run) ? m.sections_run : [];
  // empty-run guard: a run that executed NO sections is never freshness
  // evidence (empty section set + empty closure must not pass as fresh)
  if (ranList.length === 0) return { advisory: null, advisories, failures: [core.gateFail('manifest-empty-run', { verdict: SC.manifestEmptyRun, evidence: [p], fix: core.gateCmd('bash test/run-sections.sh') })] };
  const ran = new Set(ranList);
  const missing = [...mustRunSecs].filter((s) => !ran.has(s) && !exempt.has(s));
  if (missing.length) return { advisory: null, advisories, failures: [core.gateFail('manifest-missing-sections', { verdict: SC.manifestMissingSecs.replace('<secs>', missing.join(', ')), evidence: missing, fix: core.gateCmd('bash test/run-sections.sh') + ' — run the missing sections (or gate --exempt <section> with a reason)' })] };
  if (!mustRunSecs.length) advisories.push(SC.manifestEmptyClosure);
  return { advisory: advisories[0] || null, advisories, failures: [] };
}

function impactClosurePhase(diffSet, planTasks, state) {
  const SC = core.CONTRACTS.semantic_checks;
  const allowlist = loadSemanticAllowlist(state);
  const root = core.mapRootDir();
  const scan = map.scanSources(root);                     // gate-time truth: current worktree
  const diffMinusAllow = [...diffSet].filter((f) => !semanticAllowlisted(f, allowlist));
  if (scan.files.length === 0 || diffMinusAllow.length === 0) {
    console.log(`⚠ ${SC.impactVacuous}`);
    return;
  }
  const closure = map.computeClosure(diffMinusAllow, scan, {});
  const unionFiles = new Set(planTasks.flatMap((t) => t.files || []));
  const uncovered = closure.filter((f) => !unionFiles.has(f));
  if (uncovered.length === 0) {
    console.log(`⚠ ${SC.impactClean}`);
    return;
  }
  let best = null, bestN = -1;
  for (const f of diffMinusAllow) {
    const n = map.computeClosure([f], scan, {}).filter((x) => x !== f).length;   // dependents count
    if (n > bestN || (n === bestN && best !== null && f < best)) { best = f; bestN = n; }
  }
  console.log(`⚠ ${SC.impactClosure.replace('<N>', String(uncovered.length))}`);
  console.log(`⚠ ${SC.impactHintRun.replace('<top-impact-file>', best || diffMinusAllow[0])}`);
}

function checkDeferredFindings(state) {
  // Review findings parked as "deferred" need a durable parking spot: either
  // fixed later (fixed: true) or registered in .gos/concerns.md (concern:
  // '<substring>'). A deferred finding without either is an orphan — it dies
  // with the task archive and nobody will remember it.
  const failures = [];
  const rf = state.review_findings;
  if (!rf || !Array.isArray(rf.minors_deferred)) return failures;
  let concernsText = '';
  try { concernsText = fs.readFileSync(core.CONCERNS_PATH || path.join(core.GOS_DIR, 'concerns.md'), 'utf8'); } catch { concernsText = ''; }
  rf.minors_deferred.forEach((item, i) => {
    const label = (item && (item.issue || item.id)) || `#${i + 1}`;
    if (item && item.fixed === true) return;
    if (item && typeof item.concern === 'string' && item.concern.length > 3 && concernsText.includes(item.concern)) return;
    failures.push(core.gateFail('orphan-deferred-finding', {
      verdict: `orphan deferred finding "${String(label).slice(0, 60)}" — it dies with the task archive and nobody will remember it`,
      evidence: [String(label)],
      fix: core.gateCmd('node bin/gos.cjs concerns add', '"<worry>"') + ' — then set review_findings.minors_deferred[].concern to a substring of that entry (or fixed: true once fixed)',
    }));
  });
  return failures;
}

// ---------------------------------------------------------------------------
// thin spec gate (structural card floor). Grandfathered by content era: a
// state with no stamp is lazily probed at gate time (pre-floor-era content
// passes with an advisory), stamps are written only at freeze time by the
// commit side, and every branch names the floor in force.
// ---------------------------------------------------------------------------

function projectDecisionIds() {
  try {
    const pj = core.loadProject();
    return (pj && Array.isArray(pj.decisions)) ? pj.decisions.map((d) => d && d.id).filter(Boolean) : [];
  } catch { return []; }
}

// Strip fenced blocks (``` / ~~~), inline code spans, and exempt-marked lines —
// the D-NN lower-bound scan never reads examples (N7).
function stripSpecForScan(text) {
  let t = String(text || '').replace(/```[\s\S]*?```/g, '').replace(/~~~[\s\S]*?~~~/g, '');
  t = t.replace(/`[^`\n]*`/g, '');
  t = t.split('\n').filter((l) => !l.includes('<!-- gos:spec-gate:exempt -->')).join('\n');
  return t;
}

function specDecisionRefFailures(specText, decisions, projectIds) {
  const failures = [];
  // lower bound: every referenced D-NN resolves (cross-phase refs legal)
  const known = new Set([...(decisions || []).map((d) => d && d.id).filter(Boolean), ...(projectIds || [])]);
  const scanned = stripSpecForScan(specText);
  for (const m of scanned.matchAll(/\bD-\d{2,3}\b/g)) {
    if (!known.has(m[0])) {
      failures.push(core.gateFail('spec-gate-unknown-decision', {
        verdict: `spec references ${m[0]} but it resolves to neither state.decisions nor the project DECISIONS index`,
        evidence: [m[0]],
        fix: 'register the decision (`gos decision add`) or fix the typo — unregistered ids are how decisions silently vanish',
      }));
    }
  }
  return failures;
}

// Per-decision card checks shared by every floor: an owning section with an
// options pipe table (≥2 distinct first-column tokens) and a why-not line
// naming a rejected token. extraChecks runs per owned body (floor add-ons).
function specCardCoreFailures(decisions, sections, ownsFn, headingRule, extraChecks) {
  const failures = [];
  for (const d of decisions || []) {
    if (!d || !d.id) continue;
    const own = sections.filter((s) => ownsFn(s.heading, d.id));
    if (!own.length) {
      failures.push(core.gateFail('spec-gate-card-missing', {
        verdict: `decision ${d.id} has no spec section — every decision must show its options card (a model preference without alternatives is not a decision)`,
        evidence: [d.id],
        fix: `add a section whose heading ${headingRule}, with an options table and a why-not line (skills/gos-think/reference/dialogue-protocol.md)`,
      }));
      continue;
    }
    const body = own.map((s) => s.lines.join('\n')).join('\n');
    const tokens = new Set();
    for (const row of body.split('\n')) {
      if (!/^\s*\|/.test(row)) continue;
      const first = row.trim().replace(/^\|/, '').split('|')[0].trim();
      if (!first || /^[-:\s]*$/.test(first) || /^option/i.test(first)) continue; // separator + header row
      tokens.add(first);
    }
    if (tokens.size < 2) {
      failures.push(core.gateFail('spec-gate-card-table', {
        verdict: `decision ${d.id} card lacks an options table with ≥2 distinct option rows`,
        evidence: [d.id],
        fix: 'add the option comparison table (first column = option token, ≥2 rows) — see dialogue-protocol.md card template',
      }));
    }
    const whyNot = body.split('\n').find((l) => /^\s*why-not\s*:/i.test(l));
    const tokenHit = whyNot && [...tokens].some((t) => {
      const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(esc, 'i').test(whyNot);
    });
    if (!tokenHit) {
      failures.push(core.gateFail('spec-gate-card-why-not', {
        verdict: `decision ${d.id} card lacks a why-not: line naming the rejected option(s)`,
        evidence: [d.id],
        fix: 'add `why-not: <option token> — <reason>` under the table; markers are English-canonical (why-not:)',
      }));
    }
    if (extraChecks) failures.push(...extraChecks(d.id, body));
  }
  return failures;
}

function specCardFloorFailures(specText, decisions, projectIds) {
  return [
    ...specDecisionRefFailures(specText, decisions, projectIds),
    ...specCardCoreFailures(decisions, specSections(specText), (heading, id) => String(heading).includes(id), 'contains the id', null),
  ];
}

function semanticChecks(opts = {}) {
  const state = opts.state || core.readState();
  const failures = [];
  let passes = 0;
  loadSemanticAllowlist(state); // load-time fail-closed strength check (B-5) — dies on broad patterns

  const deferred = checkDeferredFindings(state);
  if (deferred.length) failures.push(...deferred);
  else if (state.review_findings && Array.isArray(state.review_findings.minors_deferred) && state.review_findings.minors_deferred.length) {
    console.log(`✓ deferred findings: ${state.review_findings.minors_deferred.length} parked (concerns.md or fixed)`);
    passes++;
  }

  const tasksSrc = getSemanticPlanTasks(state);
  if (!tasksSrc) {
    console.log(`⚠ ${sibConfig.SEMANTIC_RUNTIME.skipNoPlan}`); // Lv0/1 or not yet planned
  } else {
    const bid = checkBidirectional(state, tasksSrc.tasks);
    if (bid.scope.note) console.log(bid.scope.note);
    if (bid.failures.length) failures.push(...bid.failures);
    else {
      console.log(`✓ bidirectional: ${bid.coveredCount}/${bid.scope.eligible.length} decisions covered exactly, Covers R-NN ⊆ requirements`);
      passes++;
    }
    if (!core.gitInWorkTree()) {
      console.log(`⚠ ${sibConfig.SEMANTIC_RUNTIME.skipNotGit}`); // non-git cwd → skip, not fail [B-4]
    } else {
      const res = semanticDiffPhase(state, tasksSrc.tasks);
      if (res.failures.length) failures.push(...res.failures);
      else if (res.pass) passes++;
    }
  }

  // ③ artifact existence (semantic view): verified truths' evidence.artifact_path
 // must exist on disk at gate time — gate truths keeps its own branch.
  const missing = [];
  let artCount = 0;
  for (const t of (state.observable_truths || [])) {
    if (!t || !t.verified || !t.evidence) continue;
    const ap = t.evidence.artifact_path;
    if (typeof ap !== 'string' || !ap) continue;
    artCount++;
    if (!fs.existsSync(path.resolve(ap))) missing.push(core.gateFail('truth-artifact-missing', { verdict: `${t.id}: artifact not found on disk (${core.CONTRACTS.semantic_checks.pathExists})`, evidence: [ap], fix: core.gateCmd('node bin/gos.cjs truth verify', t.id) + ' — re-verify with an existing artifact' }));
  }
  if (missing.length) failures.push(...missing);
  else {
    console.log(`✓ artifacts: ${artCount}/${artCount} verified-truth artifact(s) exist on disk`);
    passes++;
  }

  // B-22 [Phase-1 audit finding]: spec_sha256 consistency — frozen hash (THINK commit or
  // lazy-freeze) must match the CURRENT spec.md. Mismatch = spec tampered mid-task → fail.
  // Missing freeze (pre-lazy-freeze) → skip: not yet frozen, nothing to compare.
  if (state.spec_sha256) {
    const sp = core.specPathOf(state);
    if (fs.existsSync(sp)) {
      const cur = core.sha256FileSync(sp);
      if (cur !== state.spec_sha256) {
        failures.push(core.gateFail('spec-sha-mismatch', { verdict: 'spec.md hash ≠ frozen spec_sha256 (B-22) — spec changed after THINK commit', evidence: [sp], fix: core.gateCmd('node bin/gos.cjs commit think --refreeze') + ' — re-freeze after legitimate spec changes (sha recomputed, stage not advanced)' }));
      } else {
        console.log('✓ spec frozen: spec.md hash matches spec_sha256 (B-22)');
        passes++;
      }
    }
  }

  // thin spec gate: structural card floor, dispatched on the spec gate stamp.
  // A valid stamp runs its registry floor; a stamp outside the known domain
  // fails closed (one env escape, user-approved); no stamp at all lazily
  // probes the registry and enforces the highest passing floor for this
  // run, then names the flag that persists the probe result. The floors,
  // registry and dispatch helper live by the exports.
  {
    const stamped = specCardStampCheck(state);
    if (stamped.failures.length) {
      failures.push(...stamped.failures);
    } else if (stamped.pass) {
      passes++;
    }
  }

  // dig-closure floor: registry-external state read (the probe registry
  // returns the first passing floor, so this leg sits on the same side as
  // the freeze-time dig floor, never inside the sequence). dug_at must
  // predate the freeze stamp, dug_sha must still hash the dig object, and
  // a recorded deepen line must sit closed.
  {
    const closure = digClosureFailures(state);
    if (closure.failures.length) failures.push(...closure.failures);
    else {
      console.log(`✓ dig-closure floor: ${closure.stamped} stamped record(s) hold ordering + hash binding, ${closure.grandfathered} pre-era grandfathered`);
      passes++;
    }
  }

  return { failures, passes };
}

// ---------- custom-gate hash trust ----------
// Machine-local consent registry (.gos/cache/trust.json, untracked): a custom
// gate script only executes when its CURRENT sha256 matches the registered one.
// A missing file is a fresh install (empty store, ok); a present-but-unparseable
// file is corrupt (ok:false → every script treated as untrusted — never
// skip-and-green). confirmed_sections is reserved for the section-run
// first-use confirmation.
function loadTrustStore() {
  const p = path.join(core.GOS_DIR, core.GOS_PATHS.trust.rel);
  if (!fs.existsSync(p)) return { ok: true, store: { schema_version: 1, trusted_scripts: {}, confirmed_sections: '' } };
  let raw = null;
  try { raw = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return { ok: false, store: null }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, store: null };
  const ts = (raw.trusted_scripts && typeof raw.trusted_scripts === 'object' && !Array.isArray(raw.trusted_scripts)) ? raw.trusted_scripts : {};
  const cs = typeof raw.confirmed_sections === 'string' ? raw.confirmed_sections : '';
  return { ok: true, store: { schema_version: 1, trusted_scripts: ts, confirmed_sections: cs } };
}

// gos gate trust <name>: register the CURRENT sha256 of .gos/gates/<name> in the
// machine-local registry, then GC entries whose files no longer exist on disk.
// Stateless by design (setup seeding trusts before any `gos init`).
function cmdGateTrust(args) {
  const name = args[1];
  if (!name || /[\\/]/.test(name) || name === '.' || name === '..') {
    core.die('Usage: gos gate trust <name>   (name = a file in .gos/gates/, e.g. check.sh)');
  }
  const full = path.join(core.GOS_DIR, 'gates', name);
  let sha = null;
  try { sha = core.sha256FileSync(full); }
  catch (e) { core.die(`cannot hash .gos/gates/${name}: ${e.message} — check the file exists and is readable`); }
  const base = loadTrustStore();
  if (!base.ok) console.log('⚠ trust store was unreadable/corrupt — rebuilding it from this registration (other entries lost, re-trust as needed)');
  const store = base.ok ? base.store : { schema_version: 1, trusted_scripts: {}, confirmed_sections: '' };
  const prev = store.trusted_scripts[name];
  store.trusted_scripts[name] = sha;
  const gced = [];
  try {
    const present = new Set(fs.readdirSync(path.join(core.GOS_DIR, 'gates')));
    for (const k of Object.keys(store.trusted_scripts)) {
      if (!present.has(k)) { delete store.trusted_scripts[k]; gced.push(k); }
    }
  } catch { /* gates dir vanished mid-run — nothing to GC against */ }
  core.writeAtomicJson(path.join(core.GOS_DIR, core.GOS_PATHS.trust.rel), store);
  console.log(`${core.CONTRACTS.gate_verdicts.trustRegistered}${name} (sha256 ${sha.slice(0, 16)})`);
  if (prev === sha) console.log('(hash unchanged — was already trusted)');
  if (gced.length) console.log(`${core.CONTRACTS.gate_verdicts.trustGc}${gced.join(', ')}`);
}

// Changelog structural obligation (shared leg): did the base..head range add
// a changelog record? The verdict math lives in changelog-core
// (batchAddsChangelogRecord); this leg resolves WHICH snapshots to feed it
// and maps context edges to named verdicts:
//   exempt       unborn repo, zero-parent base (nothing exists before the
//                root commit), or no CHANGELOG.md on either side — each with
//                a loud line, never a silent skip
//   degraded     .gos/state.json absent or carrying no decision/requirement
//                ids → the refs filter drops with a loud line and the
//                predicate runs unconstrained (never silently narrowed)
//   done-skip    a DONE task owns no diff baseline → same unconstrained
//                predicate with its own loud line ('done' wins over
//                'degraded' when both could apply); both skip lines print
//                only at the two predicate-run sites — the exempt and
//                base-unresolved paths return earlier with their own loud
//                lines
//   fail-closed  deleted changelog, no-new-bullet, unmatched task refs,
//                unresolvable base (shallow clone or bad override), missing
//                task_head on a live task, unresolvable head ref
// ctx: { auditNoState, baseRef, headRef }. `gate all` passes the ambient
// audit scope; the `gate changelog-obligation` subcommand passes explicit
// refs (CI push: --base HEAD^1; CI pull_request: --base <merge-base>
// --head <pr head sha>, never the merge ref).
function changelogObligationLeg(ctx = {}) {
  const failures = [];
  const lines = [];
  const say = (s) => lines.push(s);
  const changelogAbs = clcore.resolveChangelogMd();

  // One lenient .gos/state.json read feeds both the refs filter and the
  // task-context default; absence or corruption never kills the leg.
  // Refs-scope policy: raw ids are collected from the state as-is, then one
  // skip cause decides everything — a DONE task no longer owns the diff, so
  // its stale ids never constrain the predicate ('done' outranks 'no-ids').
  let st = null;
  try {
    st = JSON.parse(fs.readFileSync(path.join(core.GOS_DIR, 'state.json'), 'utf8'));
  } catch { st = null; }
  const taskDone = !!st && st.current_stage === 'DONE';
  let taskRefs = [];
  if (st) {
    const ids = [];
    for (const d of (Array.isArray(st.decisions) ? st.decisions : [])) {
      if (d && /^[DR]-\d+$/.test(String(d.id))) ids.push(String(d.id));
    }
    for (const r of (Array.isArray(st.requirements) ? st.requirements : [])) {
      if (r && /^[DR]-\d+$/.test(String(r.id))) ids.push(String(r.id));
    }
    taskRefs = [...new Set(ids)];
  }
  const refsSkipCause = taskDone ? 'done' : (taskRefs.length === 0 ? 'no-ids' : null);
  const refsOpts = refsSkipCause === null ? { taskRefs } : {};
  const saySkipCause = () => {
    if (refsSkipCause === 'done') say('⚠ changelog obligation: refs filter skipped (task DONE — the record requirement itself stays)');
    else if (refsSkipCause === 'no-ids') say('⚠ changelog obligation: refs filter degraded (no task ids)');
  };

  const readWorktree = () => {
    try { return fs.readFileSync(changelogAbs, 'utf8'); } catch { return null; }
  };

  // Non-git tree: file-shape fallback — without git history no baseline
  // snapshot can exist, so the record check is "[Unreleased] non-empty"
  if (!core.gitInWorkTree()) {
    const headText = readWorktree();
    if (headText === null) {
      say('⚠ changelog obligation: exempt (no CHANGELOG.md yet — obligations start once the file exists)');
      return { failures, lines };
    }
    saySkipCause();
    const v = clcore.batchAddsChangelogRecord(headText, null, { ...refsOpts, today: clcore.utcToday() });
    if (v.ok) {
      say('✓ changelog obligation: [Unreleased] holds a bullet (file-shape fallback, non-git tree)');
      return { failures, lines };
    }
    failures.push(core.gateFail('changelog-obligation', {
      verdict: `no changelog record (${v.reason}) — non-git tree, CHANGELOG.md [Unreleased] must hold a bullet or the newest section must be dated today${v.sectionDate ? ` (section date seen: ${v.sectionDate})` : ''}`,
      evidence: [v.reason],
      fix: core.gateCmd('node bin/gos.cjs changelog add') + ' — write the batch record into CHANGELOG.md [Unreleased]',
    }));
    return { failures, lines };
  }

  const top = core.gitToplevelRealpath();
  const rel = top ? path.relative(top, changelogAbs).split(path.sep).join('/') : null;

  // Shared three-state snapshot helper (changelog-core): a git failure is
  // never conflated with absence — callers fail closed on {ok:false}
  const showPath = (ref) => clcore.showPathSnapshot(ref, rel);

  // Base selection: explicit ref > GOS_CHANGELOG_BASE env > context default
  // (task_head on a live task; HEAD^1 on the stateless push/audit context)
  let baseRef = null;
  const envBase = String(process.env.GOS_CHANGELOG_BASE || '').trim();
  if (ctx.baseRef) baseRef = String(ctx.baseRef);
  else if (envBase) baseRef = envBase;
  else {
    const liveTask = !!st && st.current_stage !== 'DONE' && !ctx.auditNoState;
    if (liveTask) {
      const th = typeof st.task_head === 'string' && /^[0-9a-f]{8,40}$/i.test(st.task_head) ? st.task_head : null;
      if (!th) {
        failures.push(core.gateFail('changelog-obligation-no-task-head', {
          verdict: 'the live task carries no task_head — the batch baseline is missing',
          evidence: ['state.json: task_head absent or malformed'],
          fix: 're-claim the task (gos init) or advance its first stage commit so task_head re-anchors the diff baseline, then re-run the gate',
        }));
        return { failures, lines };
      }
      baseRef = th;
    } else baseRef = 'HEAD^1';
  }

  const shallow = core.safeGitArgv(['rev-parse', '--is-shallow-repository']).trim() === 'true';
  const resolveBase = (ref) => {
    if (ref === 'HEAD^1') {
      const head = core.safeGitArgv(['rev-parse', '--verify', 'HEAD^{commit}']).trim();
      if (!head) return { kind: 'unborn' };
      const pl = core.safeGitArgv(['rev-list', '--parents', '-n', '1', 'HEAD']).trim();
      const parents = pl ? pl.split(/\s+/).slice(1).filter(Boolean) : [];
      if (parents.length === 0) return { kind: shallow ? 'shallow' : 'zero-parent' };
      if (!core.shaReachable(parents[0])) return { kind: 'shallow' };
      return { kind: 'sha', sha: parents[0] };
    }
    const sha = core.safeGitArgv(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).trim();
    if (!sha) return { kind: 'unresolved', ref };
    if (!core.shaReachable(sha)) return { kind: 'shallow', ref };
    return { kind: 'sha', sha };
  };

  const b = resolveBase(baseRef);
  if (b.kind === 'unborn') {
    say('⚠ changelog obligation: exempt (unborn base)');
    return { failures, lines };
  }
  if (b.kind === 'zero-parent') {
    say('⚠ changelog obligation: exempt (zero-parent base)');
    return { failures, lines };
  }
  if (b.kind === 'shallow' || b.kind === 'unresolved' || !rel) {
    failures.push(core.gateFail('changelog-obligation-base-unresolved', {
      verdict: b.kind === 'unresolved'
        ? `changelog obligation: base ${baseRef} does not resolve to a readable commit`
        : b.kind === 'shallow'
          ? `changelog obligation: base ${baseRef} unresolvable in a shallow clone — the baseline snapshot cannot be read`
          : 'changelog obligation: repo toplevel unresolvable — the baseline snapshot cannot be read',
      evidence: [String(baseRef), rel || changelogAbs],
      fix: 'fetch full history (git fetch --unshallow) or set GOS_CHANGELOG_BASE to a base commit this checkout can read',
    }));
    return { failures, lines };
  }

  const bs = showPath(b.sha);
  if (!bs.ok) {
    failures.push(core.gateFail('changelog-obligation-base-unresolved', {
      verdict: `changelog snapshot at base ${baseRef} unreadable`,
      evidence: [rel],
      fix: 'resolve the git failure above (shallow history / missing object), then re-run the check',
    }));
    return { failures, lines };
  }

  let headDesc = 'working tree';
  let headText = null;
  if (ctx.headRef) {
    const hsha = core.safeGitArgv(['rev-parse', '--verify', '--quiet', `${ctx.headRef}^{commit}`]).trim();
    if (!hsha || !core.shaReachable(hsha)) {
      failures.push(core.gateFail('changelog-obligation-head-unresolved', {
        verdict: `head ref ${ctx.headRef} does not resolve to a readable commit`,
        evidence: [String(ctx.headRef)],
        fix: 'point --head at a commit that exists in this checkout (fetch the PR head sha first), or leave it unset to check the working tree',
      }));
      return { failures, lines };
    }
    const hs = showPath(hsha);
    if (!hs.ok) {
      failures.push(core.gateFail('changelog-obligation-head-unresolved', {
        verdict: `changelog snapshot at head ${ctx.headRef} unreadable`,
        evidence: [rel],
        fix: 'resolve the git failure above (shallow history / missing object), then re-run the check',
      }));
      return { failures, lines };
    }
    headText = hs.text == null ? '' : hs.text;
    headDesc = String(ctx.headRef);
  } else {
    headText = readWorktree();
  }
  if (headText === null) {
    // working tree holds no changelog: either this batch deleted it (base
    // had one) or the file never existed (obligations start once it does)
    if (bs.text == null) {
      say('⚠ changelog obligation: exempt (no CHANGELOG.md yet — obligations start once the file exists)');
      return { failures, lines };
    }
    failures.push(core.gateFail('changelog-obligation-missing', {
      verdict: 'CHANGELOG.md is gone from the head but existed at the base — deleting it is not adding a record',
      evidence: [`${rel} present at base ${b.sha.slice(0, 10)}`, 'absent at head'],
      fix: 'restore CHANGELOG.md and record this batch with ' + core.gateCmd('node bin/gos.cjs changelog add'),
    }));
    return { failures, lines };
  }

  saySkipCause();
  const baseText = bs.text == null ? '' : bs.text;
  const v = clcore.batchAddsChangelogRecord(headText, baseText, refsOpts);
  if (v.ok) {
    say(`✓ changelog obligation: batch adds a changelog record (base ${b.sha.slice(0, 10)}, head ${headDesc})`);
    return { failures, lines };
  }
  failures.push(core.gateFail('changelog-obligation', {
    verdict: `this batch adds no changelog record (${v.reason}) — nothing new in CHANGELOG.md against base ${b.sha.slice(0, 10)}`,
    evidence: [v.reason, `base ${baseRef}`, `head ${headDesc}`],
    fix: core.gateCmd('node bin/gos.cjs changelog add') + ' — write the batch record into CHANGELOG.md [Unreleased]',
  }));
  return { failures, lines };
}

// Read-mode subcommand: the CI-thin face of the obligation leg. Push jobs
// run it with --base HEAD^1; pull_request jobs compute the merge-base and
// pass --head <pr head sha> so the check never reads the merge ref.
function cmdGateChangelogObligation(args) {
  let baseRef = null;
  let headRef = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a !== '--base' && a !== '--head') {
      core.die(`Usage: gos gate changelog-obligation [--base <ref>] [--head <ref>]   (did the base..head range add a changelog record?) — unknown argument '${a}'`);
    }
    const v = args[++i];
    if (v == null || v.startsWith('--')) {
      core.die(`gate changelog-obligation: ${a} requires a commit-ish value`);
    }
    if (a === '--base') baseRef = v;
    else headRef = v;
  }
  const leg = changelogObligationLeg({ baseRef, headRef });
  for (const l of leg.lines || []) console.log(l);
  if (leg.failures.length) {
    console.error(`\n${core.CONTRACTS.gate_verdicts.gateFailedPrefix} (${leg.failures.length}):`);
    console.error(renderGateFailures(leg.failures));
    process.exit(1);
  }
  console.log(`\n${core.CONTRACTS.gate_verdicts.allPass}`);
}

// Codemap polluted-peak attribution source: a fresh .gos/codebase/map-ignored.txt
// (provenance HEAD slice equals the current head, 'unborn' == 'unborn' included)
// yields a membership predicate; a stale or absent list falls back to the live
// .gos/map-ignore rule set (exact match or '*' glob). Absent rules exclude nothing.
function mapIgnoredPathsAt(cmRoot) {
  const h = core.gitHeadSha();
  const cur = h ? h.slice(0, 8) : 'unborn';
  try {
    const txt = fs.readFileSync(path.join(cmRoot, '.gos', 'codebase', 'map-ignored.txt'), 'utf8');
    const prov = (txt.split('\n')[0] || '').match(/^generated-at: .+ @ (\S+)/);
    if (prov && prov[1] === cur) {
      const excluded = new Set(txt.split('\n').slice(1).map((l) => l.trim()).filter(Boolean));
      return { fresh: true, isExcluded: (p) => excluded.has(p) };
    }
  } catch { /* absent or unreadable — live rules below */ }
  const rules = map.loadMapIgnore(cmRoot);
  if (!rules.size) return { fresh: false, isExcluded: () => false };
  const liveHit = map.mapIgnorePredicate(rules);   // same predicate the scan layer filters with
  return { fresh: false, isExcluded: liveHit };
}

// Programmatic verdict entry (auto-loop legs): runs every check the CLI
// gate runs and returns the verdict set as data — no process exit, no
// stdout bytes (per-check ✓/⚠ lines are captured into `lines`; the CLI
// renderer replays them). ctx mirrors the CLI surface: {which, auditMode,
// strictMode, state} (state defaults to the on-disk read). A precondition
// miss (no active task) comes back as `refused` message data — the CLI
// dies with the same bytes it always printed; red outcomes stay in
// `failures` (the red-hold surface: findings as data, never an exit).
function computeGateVerdicts(ctx = {}) {
  const which = String(ctx.which || 'all').toLowerCase();
  const auditMode = !!ctx.auditMode;
  const strictMode = !!ctx.strictMode;
  const state = Object.prototype.hasOwnProperty.call(ctx, 'state') ? ctx.state : core.readState();
  // Audit mode: a stateless tree (CI checkout, fresh clone) skips every
  // task-level check and runs the structural layer only. With a state present
  // --audit changes nothing — identical to a plain gate all.
  // Structural subcommand: gate codemap inspects map data only and never
  // consumes task state — it must run on stateless trees (CI checkouts),
  // same philosophy as `gate all --audit`. gate flip is the same shape:
  // the flip-reconcile leg reads census/git/manifest, never task state.
  const structuralOnly = which === 'codemap' || which === 'flip';
  if (!state && !(auditMode && which === 'all') && !structuralOnly) {
    return { ok: false, refused: `${core.CONTRACTS.state_semantics.noActiveTask} \`gos init\` first.`, failures: [], lines: [], checked: 0, semanticPass: 0, idleAdvisories: [], bareNameAdvisories: [], nothingToCheck: false };
  }
  const failures = [];
  const lines = [];
  const idleAdvisories = [];
  const bareNameAdvisories = [];
  let checked = 0;
  // B-3 [R1-F11+R3-F9]: ✓ lines from semantic_checks-table check types (coverage/
  // truths/lessons) arm the green-light downgrade banner — emitted as LAST line.
  let semanticPass = 0;
  let nothingToCheck = false;
  const realLog = console.log;
  console.log = (...a) => { lines.push(util.format(...a)); };
  try {
    // DONE is "no active task" for audit purposes: an archived task's plan is
    // gone from .gos/task/, so task-level checks cannot run against it.
    const auditNoState = !state || (state.current_stage === 'DONE' && auditMode);
    if (auditNoState) console.log('⚠ gate audit: no active task — task-level checks skipped, structural layer only');
   // Between-tasks idle: DONE + completed_at is the archive transaction's
   // "this task WAS archived" marker (the same discriminator the archive
   // idempotency path trusts), retained in state.json until the next init.
   // The disjunctive second arm covers the stamp-lost window: the tid lives
   // in an archive dest and the state's own paths resolve into it. In that
   // window the coverage and semantic branches downgrade to loud advisory
   // lines carrying the init hint — dead-task state must not feed live-task
   // checks. Paths still pointing at the live .gos/task/<tid>/ zone keep
   // every task-level check live (the state still needs the archive repair).
    const doneIdle = !!(state && state.current_stage === 'DONE'
      && (state.completed_at || sibArchive.archivedTidIdle(state)));
   // B-19 [R3-F4] lock reordering: builtin layer (incl. semantic engine + anchor
    // verification, which read project files) holds the lock; the gates.json lint and
    // custom-script layers run UNLOCKED (long user scripts must not block GOS).

  // ---- builtin layer (upgraded: check file contents, not just booleans) ----
  if (!auditNoState && (which === 'all' || which === 'coverage')) {
    checked++;
    if (doneIdle) {
      console.log(`⚠ ${sibConfig.SEMANTIC_RUNTIME.doneIdleCoverage}`);
      idleAdvisories.push(sibConfig.SEMANTIC_RUNTIME.doneIdleCoverage);
    } else {
      const scope = decisionScopeRows(state);
      if (scope.deferred.length && !scope.eligible.length) {
        failures.push(core.gateFail('coverage-all-deferred', {
          verdict: 'every decision in state is deferred — nothing is left in this plan\'s coverage scope',
          evidence: scope.deferred.map((d) => `${d.id} (${d.title}) → ${d.defer_to || '(no target)'}`),
          fix: core.gateCmd('node bin/gos.cjs decision defer --undo', '<id>') + ' — return a decision to scope, or close the task if nothing is left to deliver',
        }));
      } else {
        if (scope.note) console.log(scope.note);
        // First check state.json booleans (quick)
        const uncoveredState = scope.eligible.filter(d => !d.covered);
        // Then cross-check plan.md actual content (deep)
        const planTasks = task.parsePlanMd();
        let coveredInPlan = new Set();
        if (planTasks) {
          for (const t of planTasks) for (const c of t.covers) coveredInPlan.add(c);
        }
        const uncoveredDeep = scope.eligible.filter(d =>
          !d.covered && !coveredInPlan.has(d.id)
        );
        const uncovered = (planTasks && planTasks.length) ? uncoveredDeep : uncoveredState;
        if (uncovered.length) {
          failures.push(core.gateFail('coverage-uncovered', {
            verdict: 'decisions not covered by any task',
            evidence: uncovered.map((d) => `${d.id} (${d.title})`),
            fix: core.gateCmd('node bin/gos.cjs stage back', 'plan') + ' — add a covering task, drop the decision, or move it out of scope: ' + core.gateCmd('node bin/gos.cjs decision defer', '<id>') + ' --to "<target>"',
          }));
        } else {
          const viaPlan = planTasks ? ` (${coveredInPlan.size} via plan.md scan)` : '';
          console.log(`✓ coverage: ${scope.eligible.length}/${scope.eligible.length} decisions covered${viaPlan}`);
          semanticPass++;
        }
      }
    }
  }
  if (!auditNoState && (which === 'all' || which === 'truths')) {
    checked++;
    const unverified = state.observable_truths.filter(t => !t.verified && !t.waived);
    const waived = state.observable_truths.filter(t => t.waived);
    if (waived.length) console.log(`⚠ truths: ${waived.length} waived (external/blocked) — ${waived.map(t => `${t.id}: ${(t.waive_reason || '').slice(0, 50)}`).join('; ')}`);
 // REVIEW #7: legacy `evidence.length < 5` string check was dead code under the
    // object schema (.length on an object = undefined) — object-form validation only.
    const noEvidence = state.observable_truths.filter(t => t.verified && (!t.evidence || typeof t.evidence !== 'object'));
    if (unverified.length) {
      failures.push(core.gateFail('truths-unverified', { verdict: 'observable truths recorded but not yet verified', evidence: unverified.map((t) => `${t.id} (${t.description || ''})`), fix: core.gateCmd('node bin/gos.cjs truth verify', '<T-id>') + ' — verify each truth (manual or --replay)' }));
    } else if (noEvidence.length) {
      failures.push(core.gateFail('truths-evidence-shape', { verdict: 'verified truths whose evidence is not the {command, output_excerpt, artifact_path} object', evidence: noEvidence.map((t) => t.id), fix: core.gateCmd('node bin/gos.cjs truth verify', '<T-id>') + ' — re-record with the three-element evidence' }));
    } else {
      console.log(`✓ truths: ${state.observable_truths.length}/${state.observable_truths.length} verified with evidence`);
      semanticPass++;
    }
    // T4 [B-1]: manual evidence is tolerated but flagged — replay is the verification bar [R3-F8]
    const manualN = state.observable_truths.filter((t) => t && t.evidence && t.evidence.manual === true).length;
    if (manualN > 0) console.log(`⚠ ${core.CONTRACTS.semantic_checks.manualWarning.replace('N', String(manualN))}`);
  }
  if (!auditNoState && (which === 'all' || which === 'semantic')) {
    // T5+T7 [D-33] three-layer mount layer 2: gate all chains the semantic engine
    // (same semanticChecks(), never a copy). ✓ lines count toward the downgrade banner.
    checked++;
    if (doneIdle) {
      console.log(`⚠ ${sibConfig.SEMANTIC_RUNTIME.doneIdleSemantic}`);
      idleAdvisories.push(sibConfig.SEMANTIC_RUNTIME.doneIdleSemantic);
    } else {
      const res = semanticChecks({ state });
      if (res.failures.length) failures.push(...res.failures);
      semanticPass += res.passes;
    }
  }
  if (!auditNoState && (which === 'all' || which === 'requirements')) {
    const Lv4 = state.level >= 4;
    if (Lv4) {
      const unclaimed = state.requirements.filter(r => !r.phase);
      checked++;
      if (unclaimed.length) {
        failures.push(core.gateFail('requirements-unclaimed', { verdict: 'requirements not claimed by any phase', evidence: unclaimed.map((r) => `${r.id} (${r.text})`), fix: core.gateCmd('node bin/gos.cjs phase claim', '<n>') + ' — claim the phase that covers them' }));
      } else {
        console.log(`✓ requirements: ${state.requirements.length}/${state.requirements.length} claimed`);
      }
    } else {
      console.log(`- requirements: Lv${state.level} implicit (R-01 = intent), skip claim check`);
    }
  }

 // ---- lessons: json-truth integrity (five invariants) + dual-side expiry
 // REVIEW #8 lineage: runs INSIDE the locked builtin section . The gate
  // process holds .gos/.lock, so md render-hash regeneration degrades to an
  // advisory here (C8/N9 — regen joins the next mutation).
  if (!auditNoState && (which === 'all' || which === 'lessons')) {
    const LP = core.lessonsPaths('project');
    // (a) json truth integrity — same implementation as commit embed + lessons
    // family (single source, REVIEW #6): chain/ids/shapes + sidecar diff + git
    // out-of-band channel (the old md-diff auxiliary folded into the API)
    checked++;
    if (fs.existsSync(LP.truth)) {
      const lres = knowledge.loadStore(LP);
      if (lres.failures.length) {
        failures.push(...lres.failures);
      } else {
        console.log('✓ lessons: json truth intact (chain, ids, shapes, no undeleted deletions)');
        semanticPass++;
        // (b) md view freshness — advisory under the gate's lock
        knowledge.ensureLessonsMdFresh(LP, lres.store, { where: 'project' });
      }
    } else {
      console.log('- lessons: no lessons.json yet (pre-migration; first lessons command migrates)');
    }
    // (c) expiry — BOTH sides, display loads (advisory warn, never blocking; a
    // bad lessons file must not be amplified by gate — N9)
    const expired = [];
    let anyLessonsJson = false;
    for (const src of [{ label: 'project', P: core.lessonsPaths('project') }, { label: 'global', P: core.lessonsPaths('model') }]) {
      if (!fs.existsSync(src.P.truth)) continue; // pre-migration side = nothing to check
      const disp = knowledge.loadStoreDisplay(src.P);
      if (!disp.ok || !disp.store) continue;
      anyLessonsJson = true;
      for (const e of disp.store.entries) {
        if (e.expires && new Date(e.expires + 'T23:59:59') < new Date()) {
          expired.push(`[${src.label}] (${String(e.id).slice(0, 8)}) ${String(e.lesson || e.text || '').slice(0, 60)}`);
        }
      }
    }
    if (anyLessonsJson) {
      checked++;
      if (expired.length) {
        console.log(`⚠ lessons: ${expired.length} EXPIRED model-type lesson(s) — confirm still-valid or dispose:`);
        for (const e of expired) console.log(`    ${e}...  (gos lessons rm <id-prefix> --reason "...")`);
      } else {
        console.log('✓ lessons: no expired entries (dual-side)');
        semanticPass++;
      }
    }
  }

 // ---- gate codemap: map data health + fn-level closure advisory
  // FAIL items are "data deterministically broken" (fail-closed, dead-edge precedent) —
 // the advisory red line (closure quality) is NOT turned into a hard gate here.
  if (which === 'all' || which === 'codemap') {
    checked++;
    const cmRoot = core.mapRootDir();
    const deps = map.loadDeps(cmRoot);   // ② absent → single advisory line, never core.die (F7a)
    if (!deps) {
      console.log('⚠ codemap: no deps.json on disk — run: gos map scan first (advisory, not blocking)');
      checked--;   // capability not enabled — gate stays honest without blocking new clones
    } else {
      const sem = deps.semantic || {};
      // ---- require-direction assertion: cross-module require edges ⊆ require-allowlist.json (code-level, fail-closed) ----
      // v2 file = generic moduleRoots/directions (any repo layout); legacy v1 file kept
      // working only for bin/lib-shaped repos; absent file = advisory (capability off).
      const dirRes = map.directionAssertion(cmRoot, deps);
      for (const line of dirRes.lines) console.log(line);
      failures.push(...dirRes.failures);
      if (sem.acorn_missing) console.log('⚠ codemap: acorn not installed — fn-level data unavailable (see: core.CONTRACTS acornMissing); install acorn then re-run: gos map scan');   // ①' capability advisory, never FAIL
      const pf = sem.parse_failures || [];
      if (pf.length) failures.push(core.gateFail('codemap-parse-failures', { verdict: core.CONTRACTS.semantic_checks.parseFailures.replace('<N>', String(pf.length)).replace('<files>', pf.map((x) => x.file).join(', ')), evidence: pf.map((x) => x.file), fix: core.gateCmd('node bin/gos.cjs map scan') + ' — fix the parse errors, or exclude vendored paths via .gos/map-ignore then rescan' }));   // ① FAIL
      const deadAnn = sem.dead_fn_annotations || [];
      if (deadAnn.length) failures.push(core.gateFail('codemap-dead-annotation', { verdict: `${deadAnn.length} dead gos-map:fn annotation(s) — they point at fns that no longer exist`, evidence: deadAnn, fix: 'fix or remove the dead annotations (dead data misleads the codemap)' }));   // ⑤ FAIL
      // ---- repo-wide unique-name hard assertion (monolith semantic conservation; scan set includes files outside bin/, plugin exemptions noted in the allowlist) ----
      const dupNames = sem.dup_names || [];
      if (dupNames.length) for (const n of dupNames.slice(0, 5)) failures.push(core.gateFail('codemap-dup-fn-name', { verdict: `duplicate fn name across files: ${n} — global uniqueness required`, evidence: [n], fix: 'rename the fn or qualify the annotation; bare annotations are rejected at parse time; third-party code: exclude via .gos/map-ignore then rescan' }));
      else console.log('✓ codemap: repo-wide unique-name assertion green (dup_names = ∅)');
      // ③ self-consistency: acorn top-level count (deps.fn_count) vs cheap regex recount.
 // Missing fn_count family (schema-window between P- and P- commits) → advisory, not FAIL (F-M8).
      if (typeof sem.fn_count !== 'number') {
        console.log('⚠ codemap: no fn_count in cache (schema window) — self-consistency skipped (advisory)');
      } else {
        let reCount = 0;
        for (const f of deps.files || []) {
          if (!map.SEMANTIC_CODE_EXTS.has(path.extname(f))) continue;
          try { reCount += (fs.readFileSync(path.join(cmRoot, f), 'utf8').match(/^(async )?function \w+\(/gm) || []).length; } catch { /* file gone */ }
        }
        const drift = sem.fn_count === 0 ? (reCount === 0 ? 0 : 1) : Math.abs(reCount - sem.fn_count) / sem.fn_count;
        if (drift > 0.2) failures.push(core.gateFail('codemap-fn-drift', { verdict: `fn self-consistency drift ${(drift * 100).toFixed(0)}% (cache fn_count=${sem.fn_count} vs regex recount=${reCount})`, evidence: [`cache=${sem.fn_count}`, `regex=${reCount}`], fix: core.gateCmd('node bin/gos.cjs map scan') + ' — refresh the cached semantic data' }));   // FAIL
        else { console.log(`✓ codemap: fn self-consistency (${sem.fn_count} acorn ≈ ${reCount} regex)`); semanticPass++; }
      }
      // ④ cmd-entry fns present in this repo's callgraph but never covered by gos-map:fn (advisory — F3 boundary)
      const testedFns = new Set((sem.testof_fn || []).map((t) => `${t.file}#fn:${t.fn}`));
      const cmdFns = new Set(Object.keys(core.COMMANDS).map((c) => 'cmd' + c[0].toUpperCase() + c.slice(1)));
      const untestedCmdFns = [...new Set((sem.callgraph || []).map((e) => `${e.file}#fn:${e.from}`).concat(...(sem.callgraph || []).map((e) => `${e.file}#fn:${e.to}`)))].filter((k) => cmdFns.has(k.split('#fn:')[1])).filter((k) => !testedFns.has(k)).sort();
      if (untestedCmdFns.length) console.log(`⚠ codemap: ${untestedCmdFns.length} cmd-entry fn(s) without any gos-map:fn annotation — cmd-level drill-down relies on annotations: [${untestedCmdFns.slice(0, 8).join(', ')}${untestedCmdFns.length > 8 ? ', …' : ''}]`);
      else console.log('✓ codemap: all cmd-entry fns annotated');
 // ---- DI-5: fn test-coverage report (advisory; full list on disk)
 // byproduct renamed unmapped-fns.txt — the list is "callgraph fns the
      // test-annotation map does not cover", i.e. unmapped, not "untested".
      const cgFns = new Set();
      for (const e of (sem.callgraph || [])) { cgFns.add(`${e.file}#fn:${e.from}`); cgFns.add(`${e.file}#fn:${e.to}`); }
      const covFns = new Set((sem.testof_fn || []).map((t) => `${t.file}#fn:${t.fn}`));
      const unmappedFns = [...cgFns].filter((k) => !covFns.has(k)).sort();
      if (!cgFns.size) console.log('⚠ codemap: no callgraph fns — fn coverage report unavailable');
      else if (!unmappedFns.length) { console.log('✓ codemap: all fns test-covered'); semanticPass++; }
      else {
        const covPct = Math.round(((cgFns.size - unmappedFns.length) * 100) / cgFns.size);
 // provenance header: first line = generated-at + HEAD[0:8] anchor; unborn
        // repo degrades to the literal 'unborn' marker (mapGitInfo precedent).
        const headSha = core.gitHeadSha();
        const provHeader = `generated-at: ${new Date().toISOString().replace(/\.\d+Z$/, 'Z')} @ ${headSha ? headSha.slice(0, 8) : 'unborn'}`;
        try { fs.mkdirSync(path.join(cmRoot, '.gos', 'codebase'), { recursive: true }); fs.writeFileSync(path.join(cmRoot, '.gos', 'codebase', 'unmapped-fns.txt'), `${provHeader}\n${unmappedFns.join('\n')}\n`); } catch { /* list file is best-effort */ }
        console.log(`⚠ codemap: ${unmappedFns.length}/${cgFns.size} unmapped fn(s) without test annotation (${covPct}% coverage) — full list: .gos/codebase/unmapped-fns.txt: [${unmappedFns.slice(0, 8).join(', ')}${unmappedFns.length > 8 ? ', …' : ''}]`);
      }
      // ---- C4 baseline alerts (advisory): peak comparison + tiered missing list + fingerprint; all advisory ----
      const blPath = path.join(cmRoot, '.gos', 'codebase', 'edge-baseline.json');
      if (!fs.existsSync(blPath)) console.log('⚠ codemap: no edge baseline (.gos/codebase/edge-baseline.json) — run: gos map scan to establish (drop detection off)');
      else {
        try {
          const bl = JSON.parse(fs.readFileSync(blPath, 'utf8'));
          const peak = bl.peak || bl;   // legacy flat shape compat
          const cur = map.edgeStats(deps);
          const curFns = new Set(sem.fn_universe || []);
          const peakFns = Array.isArray(peak.fns) ? peak.fns : [];
          const missing = peakFns.filter((f) => !curFns.has(f));
          // polluted-peak attribution: missing fns whose owning file is map-ignored
          const ign = mapIgnoredPathsAt(cmRoot);
          const attrCount = missing.filter((f) => ign.isExcluded(String((peak.owners || {})[f] || f))).length;
          // ① total edge drop (>15% AND >10)
          if (typeof peak.total === 'number' && peak.total > 0) {
            const dropAbs = peak.total - cur.total, dropPct = dropAbs / peak.total;
            if (dropPct > 0.15 && dropAbs > 10) console.log(`⚠ codemap: edge count drop vs peak ${(dropPct * 100).toFixed(0)}% (${peak.total} → ${cur.total}) — extractor degradation suspected (thresholds: 15% / 10)`);
          }
          // ② fn_count drop >15% + tiered missing list (small repos: full list; large repos: per-dir aggregate)
          if (typeof peak.fn_count === 'number' && peak.fn_count > 0) {
            const fnDropPct = (peak.fn_count - cur.fn_count) / peak.fn_count;
            if (fnDropPct > 0.15 || missing.length) {
              // full-coverage reset guidance requires a fresh exclusion list —
              // stale data degrades to the plain advisory; partial attribution
              // (live-rule fallback) annotates in either freshness mode.
              // Guided rotation (peakFullyIgnored): gos approve baseline-reset
              // --reason "<why>" then gos map baseline reset --reason "<why>"
              // — approve-gated, never automatic.
              const SCC = core.CONTRACTS.semantic_checks;
              const fullyIgnored = missing.length > 0 && attrCount === missing.length;
              const partlyIgnored = attrCount > 0 && attrCount < missing.length;
              if (peak.fn_count <= 50) {
                console.log(`⚠ codemap: fn missing vs peak (${missing.length}): [${missing.join(', ')}]`);
                if (fullyIgnored && ign.fresh) console.log(`⚠ codemap: ${SCC.peakFullyIgnored.replace('<M>', String(missing.length))}`);
                else if (partlyIgnored) console.log(`⚠ codemap: ${SCC.peakPartiallyIgnored.replace('<N>', String(attrCount)).replace('<M>', String(missing.length))}`);
              } else {
                const byDir = {};
                const owners = peak.owners || {};
                for (const f of missing) { const d = String(owners[f] || f).split('/').slice(0, -1).join('/') || '(root)'; byDir[d] = (byDir[d] || 0) + 1; }
                const top = Object.entries(byDir).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([d, n]) => `${d}: ${n}`).join('; ');
                console.log(`⚠ codemap: fn missing vs peak ${missing.length}/${peak.fn_count} — by dir: ${top}`);
                if (fullyIgnored && ign.fresh) console.log(`⚠ codemap: ${SCC.peakFullyIgnored.replace('<M>', String(missing.length))}`);
                else if (partlyIgnored) console.log(`⚠ codemap: ${SCC.peakPartiallyIgnored.replace('<N>', String(attrCount)).replace('<M>', String(missing.length))}`);
              }
            }
          }
          // ③ set fingerprint change (catches ±1 swaps)
          if (peak.fp) {
            const fp = map.fnSetFingerprint(sem.fn_universe);
            if (fp !== peak.fp) console.log(`⚠ codemap: fn-set fingerprint changed (${peak.fp} → ${fp}) — any add/remove/swap triggers it`);
          }
        } catch { /* corrupt baseline — best-effort advisory layer */ }
      }
    }
  }

  // ---- [P4 T8 / D-15 / D-14] flip-reconcile leg: census/git/manifest
  // agreement on every tracked .gos file (structural — stateless-tree
  // capable, same registration shape as codemap above) ----
  if (which === 'all' || which === 'flip') {
    checked++;
    const flipRes = flipReconcileLeg();
    if (flipRes.skipped) checked--;   // not a git worktree: capability off, ⚠ printed
    else if (flipRes.failures.length) failures.push(...flipRes.failures);
  }

  // ---- B-19 [R3-F4]: builtin layer done → release lock before user-script layers ----
  core.releaseLock();

  // ---- config layer: .gos/gates.json ----
  let gatesJsonActive = false;   // any live protect/lint/forbid rule (drives the empty-layer hint)
  const gatesJsonPath = path.join(core.GOS_DIR, 'gates.json');
  if (fs.existsSync(gatesJsonPath)) {
    checked++;
    try {
      const rules = JSON.parse(fs.readFileSync(gatesJsonPath, 'utf8'));
      gatesJsonActive = !!(Array.isArray(rules.protect) && rules.protect.length)
        || !!(rules.lint && String(rules.lint).trim())
        || !!(Array.isArray(rules.forbid) && rules.forbid.length);
      // protect: path blacklist — fail if any listed path has uncommitted modifications or exists in staged diff
      if (Array.isArray(rules.protect) && rules.protect.length) {
        const changed = core.safeGitArgv(['status', '--porcelain']);
        const changedFiles = changed.split('\n').filter(Boolean).map(l => l.slice(3).trim());
        const hit = [];
        for (const pattern of rules.protect) {
          const re = core.globToRegex(pattern);
          for (const f of changedFiles) if (re.test(f)) hit.push(`${f} (protect: ${pattern})`);
        }
        if (hit.length) failures.push(core.gateFail('gates-protect-hit', { verdict: 'protected path rule matched — these paths must never be touched by this task', evidence: [...new Set(hit)], fix: 'revert the changes to the protected paths' }));
        else console.log(`✓ protect: ${rules.protect.length} rule(s), no violation`);
      }
      // lint: run user's lint command; non-zero exit = fail
      if (rules.lint) {
        const out = core.tryCmd(rules.lint);
        checked++;
        if (!out.ok) failures.push(core.gateFail('gates-lint-exit', { verdict: `lint rule "${rules.lint}" exited ${out.code}`, evidence: out.out.split('\n').slice(-5), fix: core.gateCmd('node bin/gos.cjs gate', 'all') + ' — fix the lint violations above' }));
        else console.log(`✓ lint: "${rules.lint}" passed`);
      }
      // forbid: pattern must not appear in tracked files (POSIX ERE only).
      // The rule store is excluded from every search so a **-scoped rule
      // never flags .gos/gates.json itself; grep runs exit-code-aware and
      // any exit besides 0 (match) / 1 (no match) fails the gate closed.
      if (Array.isArray(rules.forbid) && rules.forbid.length) {
        checked++;
        const violations = [];
        const tierFailures = [];
        for (const rule of rules.forbid) {
          const text = String(rule);
          const seps = text.match(/\s+in\s+/g) || [];
          if (seps.length > 1) {
            tierFailures.push(core.gateFail('gates-forbid-ambiguous', { verdict: `forbid rule "${text}" carries more than one " in " separator — pattern/path split is ambiguous`, evidence: [text], fix: 'keep exactly one " in " between the pattern and the path' }));
            continue;
          }
          const m = text.match(/^(.*?)\s+in\s+(.*)$/);
          const [pat, dir] = m ? [m[1], m[2]] : [text, '.'];
          const posixNotes = [];
          if (/\\d/.test(pat)) posixNotes.push('\\d → [0-9]');
          if (pat.includes('(?=') || pat.includes('(?!') || pat.includes('(?<')) posixNotes.push('lookaround → unsupported in POSIX ERE, restructure the pattern');
          if (posixNotes.length) {
            tierFailures.push(core.gateFail('gates-forbid-pcre-atom', { verdict: `forbid rule "${pat}" uses PCRE-only atoms that silently mis-match under grep -E (${posixNotes.join('; ')})`, evidence: [pat], fix: `translate to POSIX ERE: ${posixNotes.join('; ')}` }));
            continue;
          }
          if (/\\[wsb]/.test(pat)) console.log(`⚠ forbid: rule "${pat}" uses \\w/\\s/\\b — matches on glibc grep, silently dead on busybox/musl builds`);
          const res = spawnSync('git', ['grep', '-l', '-E', pat, '--', dir, ':(exclude).gos/gates.json'], { encoding: 'utf8' });
          if (res.status === 0) violations.push(`${pat} found in: ${res.stdout.trim().split('\n').filter(Boolean).slice(0, 3).join(', ')}`);
          else if (res.status !== 1) tierFailures.push(core.gateFail('gates-forbid-grep-error', { verdict: `forbid grep exited ${res.status == null ? 'without a status (spawn failure)' : res.status} on rule "${pat}" — the pattern cannot be verified`, evidence: String(res.stderr || '').trim().split('\n').filter(Boolean).slice(0, 3), fix: 'fix the regex in .gos/gates.json — unbalanced brackets/parens make grep refuse the pattern (fail closed)' }));
        }
        if (violations.length) tierFailures.push(core.gateFail('gates-forbid-pattern', { verdict: 'forbid-pattern rule matched — the matched text is banned in this repo', evidence: violations, fix: 'remove the banned text' }));
        failures.push(...tierFailures);
        if (!tierFailures.length) console.log(`✓ forbid: ${rules.forbid.length} rule(s), no violation (POSIX ERE only)`);
      }
    } catch (e) {
      gatesJsonActive = true;   // broken file is already a FAIL — never also hint "empty"
      failures.push(core.gateFail('gates-json-invalid', { verdict: `gates.json invalid: ${e.message}`, evidence: [gatesJsonPath], fix: 'fix the JSON syntax in .gos/gates.json (or remove the file)' }));
    }
  }

  // ---- discoverability: report user custom gates (helps users realize they exist) ----
  // (inside gate run; for doctor see below)

  // ---- custom layer: .gos/gates/*.sh|*.js|*.cjs — hash-trust verification ----
  // A script only executes when its CURRENT sha256 matches the machine-local
  // trust registry. Untrusted/drifted/unreadable scripts are skipped + FAIL
  // locally; CI/audit mode (GOS_CI / --audit) skips them with a loud advisory
  // so a fresh clone never fails structurally for lack of a trust store.
  const gatesDir = path.join(core.GOS_DIR, 'gates');
  const customScripts = fs.existsSync(gatesDir)
    ? fs.readdirSync(gatesDir).filter((f) => /\.(sh|js|cjs)$/.test(f)).sort()
    : [];
  const ciMode = auditMode || ['1', 'true', 'yes', 'on'].includes(String(process.env.GOS_CI || '').trim().toLowerCase());
  {
    const T = core.CONTRACTS.gate_verdicts;
    // (1) trust keys must never ride the TRACKED config.json — a PR carrying
    // hashes would re-arm execution on every clone. Independent of any script.
    const polluted = [];
    try {
      const rawCfg = JSON.parse(fs.readFileSync(core.resolvePath('config'), 'utf8'));
      for (const k of ['trusted_scripts', 'confirmed_sections']) {
        if (Object.prototype.hasOwnProperty.call(rawCfg, k)) polluted.push(k);
      }
    } catch { /* absent/invalid config — its own consumers report that */ }
    if (polluted.length) failures.push(core.gateFail('trust-config-polluted', { verdict: `${T.trustConfigPolluted} (found in config.json: ${polluted.join(', ')})`, evidence: polluted, fix: 'remove the trust block from .gos/config.json (trust lives in cache only)' }));
    // (2) trust store health: unreadable/corrupt → every script untrusted
    const trustRes = loadTrustStore();
    if (!trustRes.ok) {
      const line = T.trustStoreUnreadable;
      if (ciMode) console.log(`⚠ ${line}`);
      else failures.push(core.gateFail('trust-store-unreadable', { verdict: line, evidence: [], fix: 'restore .gos/cache/trust.json (or re-confirm sections via gate prompts) — corrupt store = every script untrusted' }));
    }
    // (3) verify + execute each script
    for (const s of customScripts) {
      checked++;
      const full = path.join(gatesDir, s);
      let sha = null;
      try { sha = core.sha256FileSync(full); } catch { sha = null; }
      const skip = (key) => {
        const line = ciMode ? T.trustCiAdvisory.replace(/<name>/g, s) : key.replace(/<name>/g, s);
        if (ciMode) console.log(`⚠ ${line}`);
        else failures.push(core.gateFail('gate-trust-skip', { verdict: line, evidence: [full], fix: core.gateCmd('node bin/gos.cjs gate', 'all') + ' — re-run and confirm the script hash when prompted (trust is opt-in, hash-pinned)' }));
      };
      if (sha == null) { skip(T.trustUnreadableScript); continue; }
      const trusted = trustRes.ok ? trustRes.store.trusted_scripts[s] : undefined;
      if (trusted === undefined) { skip(T.trustUntrusted); continue; }
      if (trusted !== sha) { skip(T.trustDrift); continue; }
      const cmd = s.endsWith('.sh') ? `bash ${core.shellQ(full)}` : `node ${core.shellQ(full)}`;
      const out = core.tryCmd(cmd);
      if (!out.ok) failures.push(core.gateFail('custom-gate-exit', { verdict: `custom gate ${s}: exit ${out.code}`, evidence: out.out.split('\n').slice(-3), fix: `fix the failing custom gate script (.gos/gates/${s})` }));
      else console.log(`✓ custom gate ${s}: passed (trusted)`);
    }
    // (4) empty-state hint: nothing custom configured yet — teach the capability
    if (which === 'all' && !customScripts.length && !gatesJsonActive) {
      console.log(`- ${T.customGateEmpty}`);
    }
  }

  // ---- Phase W: orphan detection + registry-gap advisory + README regen guard
  // advisory by default (BUILD-in-progress transient files never fail the gate);
  // --strict escalates orphans to FAIL (CI / one-shot audit semantics). The
  // registry-gap tier (tracked but unregistered files) stays advisory under
  // every mode — registration gaps prompt, they never block.
  {
    const tier = auditNoState ? { orphans: [], unregisteredTracked: [], probeFailure: null } : sibDoctor.detectOrphans(state);
    const orphans = tier.orphans;
    if (orphans.length) {
      checked++;
      const line = sibDoctor.orphanAdvisoryLine(orphans.length);
      if (strictMode) {
        failures.push(core.gateFail('orphan-unregistered', { verdict: line, evidence: orphans.slice(0, 10).concat(orphans.length > 10 ? [`…(+${orphans.length - 10} more)`] : []), fix: core.gateCmd('node bin/gos.cjs commit ship') + ' — adopt via the ship ritual, or remove the strays' }));
      } else {
        console.log(`⚠ ${line}`);
        console.log(`⚠ orphan files: ${orphans.slice(0, 10).join(', ')}${orphans.length > 10 ? `, …(+${orphans.length - 10})` : ''}`);
      }
    }
    if (tier.unregisteredTracked.length) {
      checked++;
      const gapN = tier.unregisteredTracked.length;
      console.log(`⚠ ${sibDoctor.registryGapAdvisoryLine(gapN)}`);
      console.log(`⚠ tracked files: ${tier.unregisteredTracked.slice(0, 10).join(', ')}${gapN > 10 ? `, …(+${gapN - 10})` : ''}`);
    }
    if (tier.probeFailure && tier.probeFailure !== 'no-git') {
      checked++;
      console.log(`⚠ orphan tier skipped — git probe unavailable: ${tier.probeFailure}`);
    }
 // README regen guard : hand edits to the generated README = drift → FAIL always.
    // gate all ONLY (sub-commands like `gate codemap` may run in clones without a README).
    if (which === 'all') {
      checked++;
      const readmePath = core.resolvePath('readme');
      const expected = render.renderPathsMarkdown();
      let actual = null;
      try { actual = fs.readFileSync(readmePath, 'utf8'); } catch { /* missing */ }
      if (actual !== expected) failures.push(core.gateFail('readme-drift', { verdict: core.CONTRACTS.gate_verdicts.readmeDrift, evidence: [core.resolvePath('readme')], fix: core.gateCmd('node bin/gos.cjs paths --markdown') + ' — restore the generated view (hand edits forbidden)' }));
      else console.log('✓ README regen guard: matches registry');
    }
    // changelog lint joins gate all's structural layer. The verdict logic lives
    // in the changelog lint command — the single implementation the standalone
    // `gos changelog lint` runs. It exits the process itself, so the only
    // drift-free integration is invoking the CLI as a subprocess. A missing
    // CHANGELOG.md stays advisory: lint exits 0 there (obligations start once
    // the file exists); lint violations hard-fail, matching the command's own
    // exit semantics.
    if (which === 'all') {
      checked++;
      let lintOut = '';
      let lintRc = 0;
      try {
        lintOut = execFileSync(process.execPath,
          [path.join(core.GOS_SELF_ROOT, 'bin', 'gos.cjs'), 'changelog', 'lint'],
          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000 });
      } catch (e) {
        lintRc = e.status == null ? 1 : e.status;
        lintOut = `${e.stdout || ''}${e.stderr || ''}`;
      }
      if (lintRc !== 0) {
        const tail = String(lintOut).trim().split('\n').filter(Boolean).slice(-3).join('\n');
        failures.push(core.gateFail('changelog-lint', { verdict: `changelog lint: ${tail || `exited ${lintRc}`}`, evidence: String(lintOut).trim().split('\n').slice(-3), fix: core.gateCmd('node bin/gos.cjs changelog', 'lint') + ' — see the lint report and fix CHANGELOG.md' }));
      } else {
        const last = String(lintOut).trim().split('\n').filter(Boolean).pop();
        console.log(last || '✓ changelog lint: CHANGELOG.md clean');
      }
    }
    // changelog structural obligation: beside the format lint, the base..head
    // range must ADD a changelog record (shared leg with the read-mode
    // subcommand; base = GOS_CHANGELOG_BASE env, else task_head on a live
    // task / HEAD^1 on the stateless audit context)
    if (which === 'all') {
      checked++;
      const obLeg = changelogObligationLeg({ auditNoState });
      failures.push(...obLeg.failures);
      lines.push(...(obLeg.lines || []));
    }
    // CJK boundary lint (repo Englishization): tracked files must be CJK-free
    // unless covered by .gos/cjk-whitelist.json. The lint is
    // fail-closed in every direction (unlisted hit / ghost whitelist entry /
    // drifted history pin / broken whitelist) and runs in task mode and
    // --audit mode alike — it is a repo-level structural check, independent
    // of task state. Self-repo only: the whitelist describes THIS repo, so
    // projects consuming the CLI skip silently (their cwd work tree is not
    // the CLI's own checkout).
    const selfRepo = (() => {
      try {
        const cwdRoot = execFileSync('git', ['rev-parse', '--show-toplevel'],
          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
        return cwdRoot !== '' && path.resolve(cwdRoot) === path.resolve(core.GOS_SELF_ROOT);
      } catch { return false; }
    })();
    if (which === 'all' && selfRepo) {
      checked++;
      let cjkOut = '';
      let cjkRc = 0;
      try {
        cjkOut = execFileSync('bash',
          [path.join(core.GOS_SELF_ROOT, 'test', 'checks', 'cjk-lint.sh')],
          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 });
      } catch (e) {
        cjkRc = e.status == null ? 1 : e.status;
        cjkOut = `${e.stdout || ''}${e.stderr || ''}`;
      }
      if (cjkRc !== 0) {
        const tail = String(cjkOut).trim().split('\n').filter(Boolean).slice(-3).join('\n');
        failures.push(core.gateFail('cjk-lint', { verdict: `cjk lint: ${tail || `exited ${cjkRc}`}`, evidence: String(cjkOut).trim().split('\n').filter(Boolean).slice(-3), fix: 'remove the CJK text or add a whitelisted entry with an English reason — see test/checks/cjk-lint.sh' }));
      } else {
        const last = String(cjkOut).trim().split('\n').filter(Boolean).pop();
        console.log(last || '✓ cjk lint: tracked tree clean');
      }
      // ascii-filenames: name discipline peer of cjk-lint (content) — all
      // tracked path segments pure ASCII; empty-track/not-a-repo refuse to
      // pass vacuously (exit 2). Same selfRepo scope: the naming rule is a
      // property of THIS repo's tracked tree.
      checked++;
      let ascOut = '';
      let ascRc = 0;
      try {
        ascOut = execFileSync('bash',
          [path.join(core.GOS_SELF_ROOT, 'test', 'checks', 'ascii-filenames.sh')],
          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 });
      } catch (e) {
        ascRc = e.status == null ? 1 : e.status;
        ascOut = `${e.stdout || ''}${e.stderr || ''}`;
      }
      if (ascRc !== 0) {
        const tailA = String(ascOut).trim().split('\n').filter(Boolean).slice(-3).join('\n');
        failures.push(core.gateFail('ascii-filenames', { verdict: `ascii filenames: ${tailA || `exited ${ascRc}`}`, evidence: String(ascOut).trim().split('\n').filter(Boolean).slice(-3), fix: 'rename the file to a pure-ASCII path or drop it from the tree — see test/checks/ascii-filenames.sh' }));
      } else {
        const lastA = String(ascOut).trim().split('\n').filter(Boolean).pop();
        console.log(`✓ ${lastA || 'ascii filenames: tracked names clean'}`);
      }
      // ai-trace lint (AI-process artifact boundary): content-lineage peer of
      // cjk-lint. Tracked files must describe WHAT the code does, never WHY a
      // task decided it — new lineage markers hard-fail; the legacy stock
      // rides the curated whitelist and shrinks via the sweep. Failure
      // evidence quotes counts only; anchor excerpts stay behind the lint's
      // --json machine view.
      checked++;
      let traceOut = '';
      let traceRc = 0;
      try {
        traceOut = execFileSync('bash',
          [path.join(core.GOS_SELF_ROOT, 'test', 'checks', 'ai-trace-lint.sh')],
          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 });
      } catch (e) {
        traceRc = e.status == null ? 1 : e.status;
        traceOut = `${e.stdout || ''}${e.stderr || ''}`;
      }
      const traceLines = String(traceOut)
        .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '') // ANSI CSI strip — evidence lines print clean
        .trim().split('\n').filter(Boolean);
      if (traceRc !== 0) {
        const countM = traceLines.join('\n').match(/(\d+) violation\(s\)/);
        const traceSummary = traceLines.filter((l) => l.includes('ai-trace lint:')).slice(-3);
        failures.push(core.gateFail('ai-trace-lint', {
          verdict: `ai-trace lint: ${countM ? `${countM[1]} violation(s)` : `exited ${traceRc}`} — machine view: bash test/checks/ai-trace-lint.sh --json`,
          evidence: traceSummary.length ? traceSummary : [`ai-trace lint: exited ${traceRc} without a summary`],
          fix: 'remove the anchor / rewrite the comment to WHAT — lineage belongs in the commit body or CHANGELOG.md',
        }));
      } else {
        const traceOk = traceLines.slice(-2).join('\n');
        console.log(traceOk || '✓ ai-trace lint: tracked tree clean');
      }
    }
  }

    if (!checked) { console.log('- nothing to check (no decisions/truths/rules)'); nothingToCheck = true; return { ok: true, refused: null, failures, lines, checked, semanticPass, idleAdvisories, bareNameAdvisories, nothingToCheck }; }
  // ---- bare-name gos-map:fn annotation advisory (multi-file byName first-win can silently mis-bind) ----
  // Inline block (no new top-level fn); new bare names yield an advisory line and a --json verdict entry.
    {
      const secDir = path.join(core.mapRootDir(), 'test', 'sections');   // USER project root — bare-name advisory covers product sections too
      let secFiles = [];
      try { secFiles = fs.readdirSync(secDir).filter((f) => /^T.*\.test\.sh$/.test(f)).sort(); } catch { secFiles = []; }
      for (const f of secFiles) {
        let head = [];
        try { head = fs.readFileSync(path.join(secDir, f), 'utf8').split('\n').slice(0, 5); } catch { head = []; }
        for (const l of head) {
          const m = l.match(/^#\s*gos-map:fn\s+(\S+)/);
          if (m && !m[1].includes('#')) bareNameAdvisories.push(`${f.replace(/\.test\.sh$/, '')}: gos-map:fn ${m[1]} — must be fully-qualified (path#fn:name); bare names silently mis-bind under multi-file byName first-win (D-17/DI-10)`);
        }
      }
    }
    return { ok: failures.length === 0, refused: null, failures, lines, checked, semanticPass, idleAdvisories, bareNameAdvisories, nothingToCheck };
  } finally {
    console.log = realLog;
  }
}

// CLI renderer: replays the captured stdout lines in compute order, then the
// verdict block — red renders the failure set on stderr exactly as the
// pre-split command did. Returns the exit code; the caller owns exiting.
function renderGateReport(v) {
  for (const line of v.lines) console.log(line);
  if (v.nothingToCheck) return 0;
  for (const a of v.bareNameAdvisories) console.log(`⚠ DI-10 bare-name annotation: ${a}`);
  // B-3 [R1-F11+R3-F9]: table-driven downgrade banner — LAST line whenever any
  // semantic_checks-table check emitted ✓ (even if other checks failed).
  const emitSemanticDowngradeBanner = () => {
    if (v.semanticPass > 0) console.log(`⚠ ${core.CONTRACTS.semantic_checks.banner}`);
  };
  if (v.failures.length) {
    console.error(`\n${core.CONTRACTS.gate_verdicts.gateFailedPrefix} (${v.failures.length}):`);
    console.error(renderGateFailures(v.failures));
    emitSemanticDowngradeBanner();
    return 1;
  }
  console.log(`\n${core.CONTRACTS.gate_verdicts.allPass}`);
  emitSemanticDowngradeBanner();
  return 0;
}

function cmdGate(args) {
  // gos gate trust <name>: hash registration must work on unmanaged trees too
  // (setup seeding runs before any `gos init`).
  if (args[0] === 'trust') { cmdGateTrust(args); return; }
  // gos gate changelog-obligation [--base <ref>] [--head <ref>]: read-mode
  // structural obligation check (CI face of the shared leg above).
  if (args[0] === 'changelog-obligation') { cmdGateChangelogObligation(args.slice(1)); return; }
 // gate --exempt <section> --reason "<why>": explicit,
  // machine-local, auto-expiring exemption. --reason is MANDATORY, >=10 codepoints
  // after sanitization (truth-waive precedent — an exemption must be auditable).
  // Line grammar pinned `<iso8601> <section> :: <reason>` (single line, no # — a
  // #-prefixed form would be filtered as a comment by the one-shot reader).
  if (args[0] === '--exempt') {
    const sec = args[1];
    if (!sec || sec.startsWith('--')) core.die('Usage: gos gate --exempt <section-name> --reason "<why>"   (--reason mandatory, >=10 codepoints)');
    if (/[\s#]/.test(sec)) core.die('gate --exempt: section name must be a single token without whitespace or # (line grammar: <iso8601> <section> :: <reason>)');
    const ri = args.indexOf('--reason');
    const rawReason = ri >= 0 ? args[ri + 1] : null;
    const reason = rawReason == null ? '' : String(rawReason).replace(/[\r\n#]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (rawReason == null || core.cpLen(reason) < 10) {
      core.die('gate --exempt: --reason is mandatory and must be at least 10 codepoints after sanitization (single line, no #) — one-shot exemptions must be auditable [R-35]');
    }
    const root = core.mapRootDir();
    core.acquireEdgeLock();
 // -class hardening (mirrors appendTruthReceipt): a planted symlink at
    // the ledger path must not redirect exemption content in cloned repos.
    const exemptPath = path.join(root, '.gos', EXEMPT_LOG_REL);
    if (fs.existsSync(exemptPath) && !fs.lstatSync(exemptPath).isFile()) {
      core.die(`gate exempt: ${exemptPath} is not a regular file (symlink?) — write refused (B-18)`);
    }
    try { fs.appendFileSync(exemptPath, `${new Date().toISOString()} ${sec} :: ${reason}\n`,
      { flag: fs.constants.O_APPEND | fs.constants.O_CREAT | fs.constants.O_WRONLY | fs.constants.O_NOFOLLOW }); } catch (e) { core.die(`cannot write exemptions.log: ${e.message}`); }
    console.log(`✓ exemption recorded: ${sec} — ${reason} (consumed + cleared at next gos commit — one-shot by design)`);
    return;
  }
  // Flag-tolerant positional parse: `gate --audit` and `gate all --audit` both
  // resolve the check set to `all`; flags never masquerade as check names.
  const auditMode = args.includes('--audit');
  const positional = args.filter((a) => !String(a).startsWith('--'));
  const which = (positional[0] || 'all').toLowerCase();
  const verdicts = computeGateVerdicts({ which, auditMode, strictMode: args.includes('--strict') });
  if (verdicts.refused != null) core.die(verdicts.refused);
  // Machine-readable verdict: failures are OBJECT-ONLY ({code, verdict, evidence[], fix});
  // machine consumers key by `code`, humans get the 3-part block below.
  if (args.includes('--json') && !verdicts.nothingToCheck) {
    for (const f of verdicts.failures) {
      if (typeof f === 'string') throw new Error(`gate --json: raw string failure post-switch (D-66): "${String(f).slice(0, 80)}" — wrap it with core.gateFail()`);
    }
    for (const line of verdicts.lines) console.log(line);
    console.log(JSON.stringify({ verdict: verdicts.ok ? 'pass' : 'fail', failures: verdicts.failures, advisories: [...verdicts.idleAdvisories, ...verdicts.bareNameAdvisories], checked: verdicts.checked }, null, 2));
    process.exit(verdicts.ok ? 0 : 1);
  }
  const rc = renderGateReport(verdicts);
  if (rc !== 0) process.exit(rc);
}

// ---------------------------------------------------------------------------
// [P4 T8 / D-15 / D-14] flip-reconcile leg — census/git/manifest agreement
// on every tracked .gos file at gate time. File-granular : the
// tracked set is enumerated under .gos via the gitprobe cache (trackedUnder
// — the same set a plain tracked listing of .gos returns); per file the
// expected value comes from the most-specific census key (census-if-present:
// no census.json → value checks skip, the manifest check stays); lifecycle
// keys are exempt from existence and value assertions (.gos/task is legally
// absent post-archive / fresh-clone); mismatch FAILs in BOTH directions
// (census git:true + nothing tracked; census git:false + tracked); every
// tracked non-zone .gos file carries either census git:true sanction or a
// flip-manifest record — manifest-less FAIL in census-less repos too (the
// manifest is product-shipped). Fail-closed on gitprobe failure .
// ---------------------------------------------------------------------------

// Flip-transaction artifacts exempt from the manifest-record requirement on
// top of TRACK_NEVER_FILES (the manifest itself is already a never-file):
// .gos/.gitignore is the surgery store every flip stages alongside its
// target — machine-managed by the transaction, never hand-flipped content.
const FLIP_TXN_STORES = ['.gos/.gitignore'];

function flipReconcileLeg() {
  const failures = [];
  if (!core.gitInWorkTree()) {
    console.log(`⚠ ${core.t('gate.flip.skipNoGit')}`);
    return { failures, skipped: true };
  }
  const tracked = core.trackedUnder('.gos/');
  if (tracked == null) {
    failures.push(core.gateFail('flip-git-probe-failed', {
      verdict: 'flip-reconcile: git truth unavailable (fail-closed) — tracked-set enumeration failed',
      evidence: [String(core.lastFailure() || 'git probe failed')],
      fix: 'resolve the git probe failure above (poisoned env, broken repo, spawn error) — the leg refuses to reconcile on unknown git truth',
    }));
    return { failures };
  }
  const top = core.gitToplevelRealpath();
  if (!top) {
    failures.push(core.gateFail('flip-git-probe-failed', {
      verdict: 'flip-reconcile: repository toplevel could not be resolved (fail-closed)',
      evidence: ['rev-parse --show-toplevel'],
      fix: 'run the gate from inside the git worktree — flip-reconcile refuses on an unknown repo root',
    }));
    return { failures };
  }
  // census-if-present; a corrupt census fails closed (it IS the ledger)
  let entries = null;
  const censusPath = path.join(top, 'census.json');
  if (fs.existsSync(censusPath)) {
    let census = null;
    try { census = JSON.parse(fs.readFileSync(censusPath, 'utf8')); }
    catch (e) {
      return { failures: [core.gateFail('flip-census-corrupt', {
        verdict: `census.json is corrupted: ${e.message}`,
        evidence: [censusPath],
        fix: 'fix census.json (parseable JSON with an entries object) — flip-reconcile fails closed on a broken ledger',
      })] };
    }
    if (census && typeof census.entries === 'object' && census.entries != null && !Array.isArray(census.entries)) entries = census.entries;
  }
  const manifestPaths = new Set(sibTrack.manifestRead(top).records.map((r) => r.path));
  const coverOf = (rel) => {
    if (!entries) return null;
    const key = sibTrack.mostSpecificCensusKey(entries, rel);
    if (key == null) return null;
    return { key, entry: (entries[key] && typeof entries[key] === 'object') ? entries[key] : {} };
  };
  // per tracked file: value agreement + manifest obligation
  for (const f of tracked) {
    if (sibTrack.TRACK_NEVER_ZONES.some((z) => f.startsWith(z))) continue;
    if (sibTrack.TRACK_NEVER_FILES.includes(f)) continue;   // manifest itself included
    if (FLIP_TXN_STORES.includes(f)) continue;              // flip-transaction surgery store
    const cover = coverOf(f);
    if (cover && cover.entry.lifecycle === true) continue;  // lifecycle zones exempt
    if (cover && cover.entry.git === false) {
      failures.push(core.gateFail('flip-census-contradicts', {
        verdict: `${f} is git-tracked but census entry ${cover.key} says git:false`,
        evidence: [f, cover.key],
        fix: core.gateCmd('node bin/gos.cjs track', f) + ' — re-run the flip so census and manifest agree, or untrack the file / fix the census entry (the ledger must describe reality)',
      }));
      continue;   // the contradiction is the repair surface for this file
    }
    const sanctioned = !!(cover && cover.entry.git === true);
    if (!sanctioned && !manifestPaths.has(f)) {
      failures.push(core.gateFail('flip-manifest-missing', {
        verdict: `${f} is git-tracked with neither census git:true sanction nor a flip-manifest record`,
        evidence: [f],
        fix: core.gateCmd('node bin/gos.cjs track', f) + ' — adopt the legacy-tracked file into .gos/track-manifest.json (manifest missing — re-run the flip)',
      }));
    }
  }
  // per census key under .gos: git:true (non-lifecycle) must match tracked reality
  if (entries) {
    for (const k of Object.keys(entries)) {
      const kk = k.endsWith('/') ? k.slice(0, -1) : k;
      if (!(kk === '.gos' || kk.startsWith('.gos/'))) continue;
      const entry = (entries[k] && typeof entries[k] === 'object') ? entries[k] : {};
      if (entry.git !== true || entry.lifecycle === true) continue;
      // existence = enumeration hit OR the isTracked probe (index ∪ HEAD —
      // a `git rm --cached` straggler stays tracked through the HEAD blob)
      const exists = tracked.some((f) => f === kk || f.startsWith(kk + '/'))
        || core.isTracked(path.join(top, kk));
      if (!exists) {
        failures.push(core.gateFail('flip-census-phantom', {
          verdict: `census entry ${k} says git:true but nothing under it is tracked`,
          evidence: [kk],
          fix: core.gateCmd('node bin/gos.cjs track', kk) + ' — flip the file into git, or fix the census entry (git:true zones must be tracked reality)',
        }));
      }
    }
  }
  if (!failures.length) console.log(core.t('gate.flip.pass', { n: String(tracked.length) }));
  return { failures };
}

// /N6 switch renderer: 3-part block, fail-closed on non-object failures
// a half-migrated site must crash loudly, never silently degrade (unit-tested
// by section : injecting a string failure throws).
// ↔ join (C4): verdict may localize via catalog key gate.<code>
// ({what,why}); evidence and fix NEVER pass through t() (locale-invariant).
function renderGateFailures(failures, opts = {}) {
  const out = [];
  for (const f of failures) {
    if (typeof f === 'string') {
      throw new Error(`gate renderer: raw string failure post-switch (D-66): "${String(f).slice(0, 80)}" — wrap it with core.gateFail()`);
    }
    let head = f.verdict;
    const parts = core.gateVerdictParts(f.verdictKey || f.code);
    if (parts) head = parts.why ? `${parts.what} — ${parts.why}` : parts.what;
    out.push(`  ${core.CONTRACTS.gate_verdicts.failPrefix}${f.code}: ${head}`);
    for (const e of f.evidence || []) out.push(`      evidence: ${e}`);
    out.push(`      fix: ${f.fix}`);
  }
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// spec card floor registry: the vocabulary of floors this CLI can enforce.
// Keys are the legal spec_gate_version stamps; v2 is the options-table +
// why-not floor above, v3 adds the Activates column contract with canonical
// table parsing and prefix-anchored section ownership.
// ---------------------------------------------------------------------------

function specSections(specText) {
  const sections = [];
  let cur = null;
  for (const line of String(specText || '').split('\n')) {
    const h = line.match(/^#{1,6}\s+(.*)$/);
    if (h) { cur = { heading: h[1], lines: [] }; sections.push(cur); }
    else if (cur) cur.lines.push(line);
  }
  return sections;
}

// Scannable spec text for the current-era floor: fenced code blocks and
// exempt-marked lines are excluded from the card scan (illustrative examples
// must never be enforced as real cards, nor satisfy the contract for a
// decision that lacks one).
function stripSpecFencesAndExempts(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/~~~[\s\S]*?~~~/g, '')
    .split('\n')
    .filter((l) => !l.includes('<!-- gos:spec-gate:exempt -->'))
    .join('\n');
}

// Section ownership for the v3 floor: the heading must START with the
// decision id at a word boundary, so a superseding heading that merely
// mentions another id mid-text cannot credit that id with the card.
function sectionOwnsDecisionId(heading, id) {
  const esc = String(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${esc}\\b`).test(String(heading || '').trim());
}

// Canonical pipe-row parse: split on unescaped pipes, unescape `\|` inside
// cells, trim each cell. Border pipes of the row produce no empty edge cells.
function pipeRowCells(line) {
  const s = String(line).trim();
  const cells = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue; }
    if (ch === '|') { cells.push(cur); cur = ''; continue; }
    cur += ch;
  }
  cells.push(cur);
  const out = cells.map((c) => c.trim());
  if (out.length > 1 && out[0] === '' && s.startsWith('|')) out.shift();
  if (out.length > 1 && out[out.length - 1] === '' && s.endsWith('|') && !s.endsWith('\\|')) out.pop();
  return out;
}

function isSeparatorCells(cells) {
  return cells.length >= 1 && cells.every((c) => /^:?-+:?$/.test(c));
}

// Card tables of a section body: consecutive pipe-row blocks whose normalized
// header first cell is Option and whose header spans at least three columns
// (two-column Option|Note logistics tables are not card tables). Bold and
// code-span markup in header cells is normalized away before matching.
function cardTablesIn(body) {
  const norm = (c) => String(c || '').replace(/\*\*/g, '').replace(/`/g, '').trim();
  const blocks = [];
  let block = null;
  for (const line of String(body || '').split('\n')) {
    if (/^\s*\|/.test(line)) { block = block || []; block.push(line); }
    else if (block) { blocks.push(block); block = null; }
  }
  if (block) blocks.push(block);
  const tables = [];
  for (const rows of blocks) {
    const header = pipeRowCells(rows[0]);
    if (!/^option/i.test(norm(header[0]))) continue;
    if (header.length < 3) continue;
    const dataRows = [];
    for (const row of rows.slice(1)) {
      const cells = pipeRowCells(row);
      if (isSeparatorCells(cells)) continue;
      dataRows.push({ line: row, cells });
    }
    tables.push({ header, dataRows });
  }
  return tables;
}

// Activates column contract: every card table carries the column header, and
// every option row fills it with a non-empty cell that is not a copy of the
// same row's Pros cell. Malformed rows (cell count ≠ their own header count)
// fail with no parse escape hatch.
function cardColumnFailures(decisionId, body) {
  const failures = [];
  const tables = cardTablesIn(body);
  if (!tables.length) {
    // a degenerate Option-headed table (e.g. two-column Option|Premise) is
    // logistics-shaped and exempt from the column contract — but it must not
    // stand in for the decision's real card
    const degenerate = String(body || '').split('\n').some((l) => /^\s*\|\s*\*{0,2}[Oo]ption\b/.test(l));
    if (degenerate) {
      failures.push(core.gateFail('spec-gate-card-column', {
        verdict: `decision ${decisionId} has no card table — an Option-headed logistics-shaped table cannot stand in for the 5-column card`,
        evidence: [decisionId],
        fix: 'add the 5-column card (Option | Premise | Pros | Cons | Activates) — see dialogue-protocol.md card template',
      }));
    }
    return failures;
  }
  for (const table of tables) {
    const aIdx = table.header.findIndex((c) => /^activates/i.test(c));
    if (aIdx === -1) {
      failures.push(core.gateFail('spec-gate-card-column', {
        verdict: `decision ${decisionId} card table lacks the Activates column (header: ${table.header.join(' | ')})`,
        evidence: [decisionId, table.header.join(' | ')],
        fix: 'add the Activates column to the card header and fill every option row (5-column card in skills/gos-think/reference/dialogue-protocol.md)',
      }));
      continue;
    }
    const pIdx = table.header.findIndex((c) => /^pros/i.test(c));
    for (const row of table.dataRows) {
      const cells = row.cells;
      if (cells.length !== table.header.length) {
        failures.push(core.gateFail('spec-gate-card-column', {
          verdict: `decision ${decisionId} card row has ${cells.length} cell(s) but its table header has ${table.header.length} column(s)`,
          evidence: [decisionId, cells[0] || row.line.trim().slice(0, 60)],
          fix: 'make every option row match its own table header column count (escape literal pipes in cells as \\|)',
        }));
        continue;
      }
      const activates = cells[aIdx];
      if (!activates) {
        failures.push(core.gateFail('spec-gate-card-column', {
          verdict: `decision ${decisionId} option "${cells[0]}" has an empty Activates cell`,
          evidence: [decisionId, cells[0]],
          fix: 'name the consumer surface the option activates — an empty value-essence cell is decoration, not a decision',
        }));
        continue;
      }
      if (pIdx !== -1 && activates === cells[pIdx]) {
        failures.push(core.gateFail('spec-gate-card-column', {
          verdict: `decision ${decisionId} option "${cells[0]}" copies the Pros cell into the Activates column`,
          evidence: [decisionId, cells[0]],
          fix: 'the Activates cell must name a consumer surface, not repeat the Pros text',
        }));
      }
    }
  }
  return failures;
}

// v3 floor: the shared card checks under prefix-anchored section ownership on
// fence-stripped scannable text, plus the Activates column contract on every
// card table of each owned section. Floors are cumulative: anything passing
// v3 also passes v2 (v3 ownership is stricter, its checks are supersets).
function specCardFloorV3(specText, decisions, projectIds) {
  const scannable = stripSpecFencesAndExempts(specText);
  return [
    ...specDecisionRefFailures(specText, decisions, projectIds),
    ...specCardCoreFailures(decisions, specSections(scannable), sectionOwnsDecisionId, 'starts with the id', cardColumnFailures),
  ];
}

// Single source for the unknown-stamp-domain failure: the gate dispatch and
// the commit-side freezer render the same verdict, fix text and escape note.
function specGateVersionUnknownFailure(stamp) {
  return core.gateFail('spec-gate-version-unknown', {
    verdict: `spec_gate_version=${JSON.stringify(stamp)} is outside the floor domain this CLI knows (2..${CLI_MAX})`,
    evidence: [`.gos/state.json: spec_gate_version=${JSON.stringify(stamp)}`],
    fix: 'upgrade the CLI (or return to the branch that froze this spec) until the stamp is known — escape, user-approved only: rerun with GOS_SPEC_GATE_FLOOR_OVERRIDE=1',
  });
}

const SPEC_CARD_FLOORS = { 2: specCardFloorFailures, 3: specCardFloorV3 };
const CLI_MAX = Math.max(...Object.keys(SPEC_CARD_FLOORS).map(Number));

// Registry probe shared by the gate's lazy path and the commit-side freezer:
// run floors highest-first and report the highest floor the content passes.
// A null stamp means the content passes no floor; failures then carries the
// lowest floor's verdict — the base floor every fix must satisfy.
function probeSpecFloor(specText, decisions, projectIds) {
  const versions = Object.keys(SPEC_CARD_FLOORS).map(Number).sort((a, b) => b - a);
  let lowestFails = null;
  for (const v of versions) {
    const f = SPEC_CARD_FLOORS[v](specText, decisions, projectIds);
    if (!f.length) return { stamp: v, failures: [] };
    if (v === versions[versions.length - 1]) lowestFails = f;
  }
  return { stamp: null, failures: lowestFails };
}

// Spec gate dispatch for semanticChecks: (1) a stamp outside {2..CLI_MAX}
// fails closed unless GOS_SPEC_GATE_FLOOR_OVERRIDE downgrades it to a loud
// advisory that skips the floor; (2) a valid stamp runs its registry floor;
// (3) an absent stamp is probed through the same registry, the highest
// passing floor is enforced for this run, and an advisory names the flag
// that persists the probe. Every outcome line names the floor in force.
function specCardStampCheck(state) {
  const result = { failures: [], pass: false };
  const sp = core.specPathOf(state);
  if (!fs.existsSync(sp)) return result;
  const specText = fs.readFileSync(sp, 'utf8');
  const decisions = state.decisions || [];
  const projectIds = projectDecisionIds();
  const stamp = state.spec_gate_version;
  const stampPresent = stamp !== null && stamp !== undefined;
  const override = /^(1|true)$/i.test(String(process.env.GOS_SPEC_GATE_FLOOR_OVERRIDE || ''));
  const passLine = (v) => {
    console.log(`✓ spec cards (floor v${v}): ${decisions.length} decision card(s) with options table + why-not line${v >= 3 ? ' + Activates column' : ''}`);
    result.pass = true;
  };
  const failLine = (v, n) => console.log(`✗ spec cards (floor v${v}): ${n} card failure(s)`);
  if (stampPresent && !(Number.isInteger(stamp) && stamp >= 2 && stamp <= CLI_MAX)) {
    if (override) {
      console.log(`⚠ spec gate floor override: spec_gate_version=${JSON.stringify(stamp)} is outside the known domain (2..${CLI_MAX}) — card floor SKIPPED under GOS_SPEC_GATE_FLOOR_OVERRIDE (user-approved only)`);
      result.pass = true;
      return result;
    }
    result.failures.push(specGateVersionUnknownFailure(stamp));
    console.log(`✗ spec cards: stamp ${JSON.stringify(stamp)} outside known floor domain (2..${CLI_MAX})`);
    return result;
  }
  if (stampPresent) {
    const cardFails = SPEC_CARD_FLOORS[stamp](specText, decisions, projectIds);
    if (cardFails.length) {
      result.failures.push(...cardFails);
      failLine(stamp, cardFails.length);
    } else passLine(stamp);
    return result;
  }
  const probed = probeSpecFloor(specText, decisions, projectIds);
  if (probed.stamp !== null) {
    passLine(probed.stamp);
    console.log(`⚠ spec gate: no stamp — probed floor v${probed.stamp} enforced for this run; persist via gos commit think --refreeze`);
  } else {
    // Pre-floor-era content: it predates every registry floor, so no stamp in
    // the {2..CLI_MAX} domain can represent it — grandfather instead of
    // prosecuting content that never promised any floor.
    result.pass = true;
    console.log('⚠ spec cards: no stamp and no floor passes — pre-floor-era content, card floors grandfathered (floor version: none)');
  }
  return result;
}

// ---------------------------------------------------------------------------
// Card-preflight dig floor (freeze-time). Deliberately OUTSIDE the floor
// registry: the probe returns the first passing floor, so a dig leg inside
// the sequence could never block — this check reads state directly instead.
// Era semantics: a decision stamped with a born_at after the floor era must
// carry dig evidence; records without born_at (or born before the era)
// grandfather with a loud advisory so legacy content never deadlocks. Spec
// headings that own a decision id absent from state surface as prose-era
// advisories, not refusals.
// ---------------------------------------------------------------------------

function digFloorFreezeCheck(state, specText) {
  // dig-closure leg: forged or tampered anchors refuse the freeze before
  // the era loop's evidence messaging runs.
  const closure = digClosureFailures(state);
  if (closure.failures.length) {
    console.error(`${core.CONTRACTS.state_semantics.commitBlocked} (dig-closure floor):`);
    for (const f of closure.failures) {
      console.error(`  ✗ ${f.code}: ${f.verdict}`);
      console.error(`  fix: ${f.fix}`);
    }
    process.exit(1);
  }
  // Freeze instant for the closure ordering: stamped here (the caller
  // persists state only on a passing freeze) and compared on every later
  // run - a dug_at newer than this stamp is a forged-post-freeze anchor.
  // Store stamps are deliberately not consulted: their spawnId-keyed
  // telemetry shape (with bounded eviction) is not decision anchoring
  // material.
  state.dig_closure_frozen_at = new Date().toISOString();
  const era = knowledge.DIG_FLOOR_ERA;
  const decisions = Array.isArray(state.decisions) ? state.decisions : [];
  const known = new Set([...decisions.map((d) => d && d.id).filter(Boolean), ...projectDecisionIds()]);
  const missing = [];
  let dug = 0;
  let grandfathered = 0;
  for (const d of decisions) {
    if (!d || !d.id) continue;
    if (d.dig !== undefined) dug++;
    const post = typeof d.born_at === 'string' && d.born_at > era;
    if (!post) {
      if (d.dig === undefined) {
        grandfathered++;
        console.log(`⚠ dig floor: grandfathered ${d.id} — pre-era decision`);
      }
      continue;
    }
    if (d.dig === undefined) {
      missing.push(`decision ${d.id} (born_at ${d.born_at}) is post-era (floor era ${era}) and carries no dig evidence`);
    } else {
      const err = knowledge.digEvidenceErr(d.dig);
      if (err) missing.push(`decision ${d.id} (born_at ${d.born_at}) dig evidence rejected: ${err}`);
    }
  }
  const scannable = stripSpecFencesAndExempts(specText);
  for (const sec of specSections(scannable)) {
    const m = /^D-\d{2,3}\b/.exec(String(sec.heading || '').trim());
    if (m && !known.has(m[0])) console.log(`⚠ dig floor: ${m[0]} lives in spec prose only — no state record to check`);
  }
  if (missing.length) {
    console.error(`${core.CONTRACTS.state_semantics.commitBlocked} (dig floor):`);
    for (const x of missing) console.error(`  ✗ dig-floor-evidence-missing: ${x}`);
    console.error(`  fix: re-record each named decision with dig evidence — ${knowledge.digShapesHint()}`);
    process.exit(1);
  }
  console.log(`✓ dig floor: ${dug} decision(s) carry dig evidence, ${grandfathered} grandfathered`);
}

// ---------------------------------------------------------------------------
// Dig-closure floor (registry-external, beside the dig floor above): every
// closure-era record carries dug_at + dug_sha stamps from decision add.
// dug_at must predate the freeze stamp - a newer dug_at is a
// forged-post-freeze anchor; dug_sha must still hash the record's dig
// object - a mismatch is evidence swapped after recording; a recorded
// deepen line must sit in its closed state. Records without dug_at
// predate the closure era and grandfather with a loud advisory, never
// silently. A post-freeze dug_at is legitimate when the record itself was
// born after the freeze (born_at > freeze) and its evidence hash is
// intact; a post-freeze dug_at without a born_at stamp cannot prove
// closure-era birth and fails as born-at-missing.
// ---------------------------------------------------------------------------

function digClosureFailures(state) {
  const failures = [];
  const decisions = Array.isArray(state.decisions) ? state.decisions : [];
  const frozenAt = typeof state.dig_closure_frozen_at === 'string' ? state.dig_closure_frozen_at : null;
  let stamped = 0;
  let grandfathered = 0;
  for (const d of decisions) {
    if (!d || !d.id) continue;
    if (d.dug_at === undefined) {
      if (d.dig !== undefined) {
        const closureEra = frozenAt && typeof d.born_at === 'string' && d.born_at >= frozenAt;
        if (closureEra) {
          failures.push(core.gateFail('dig-closure-stamp-missing', {
            verdict: `decision ${d.id} was born inside the closure era (born_at ${d.born_at} >= freeze ${frozenAt}) but carries no dug_at stamp - stamps are not deletable`,
            evidence: [`.gos/state.json: decision ${d.id} born_at=${d.born_at}`],
            fix: 're-record the decision through decision add so the stamp pair is written by the CLI',
          }));
        } else {
          grandfathered++;
          console.log(`⚠ dig-closure: grandfathered ${d.id} - dig evidence predates the closure era (no dug_at stamp)`);
        }
      }
      continue;
    }
    if (typeof d.dug_at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(d.dug_at)) {
      failures.push(core.gateFail('dig-closure-dug-at-malformed', {
        verdict: `decision ${d.id} dug_at is not an ISO timestamp (${JSON.stringify(d.dug_at)})`,
        evidence: [`.gos/state.json: decision ${d.id} dug_at`],
        fix: 're-record the decision through decision add so the stamp is written by the CLI',
      }));
      continue;
    }
    stamped++;
    if (frozenAt && d.dug_at > frozenAt) {
      const bornAfterFreeze = typeof d.born_at === 'string' && d.born_at > frozenAt;
      const evidenceIntact = d.dig !== undefined && typeof d.dug_sha === 'string' && d.dug_sha === knowledge.digObjectSha(d.dig);
      if (!bornAfterFreeze && typeof d.born_at !== 'string') {
        failures.push(core.gateFail('dig-closure-born-at-missing', {
          verdict: `decision ${d.id} dug_at ${d.dug_at} postdates the freeze ${frozenAt} but carries no born_at - a post-freeze record must prove it was born inside the closure era`,
          evidence: [`.gos/state.json: decision ${d.id} dug_at=${d.dug_at}`],
          fix: 're-record the decision with a fresh dig before the next freeze - the stamp pair is not back-fillable by hand',
        }));
      } else if (!(bornAfterFreeze && evidenceIntact)) {
        failures.push(core.gateFail('dig-closure-forged-anchor', {
          verdict: `decision ${d.id} dug_at ${d.dug_at} postdates the freeze ${frozenAt} - forged-post-freeze anchor`,
          evidence: [`.gos/state.json: decision ${d.id} dug_at=${d.dug_at}`],
          fix: 're-record the decision with a fresh dig before the next freeze - dug_at is not back-fillable by hand',
        }));
      }
    }
    if (d.dug_sha === undefined) {
      if (d.dig !== undefined) {
        failures.push(core.gateFail('dig-closure-stamp-incomplete', {
          verdict: `decision ${d.id} carries a dug_at stamp and dig evidence but no dug_sha - the hash binding half of the stamp pair is not deletable`,
          evidence: [`.gos/state.json: decision ${d.id} dug_at=${d.dug_at}`],
          fix: 're-record the decision through decision add so the stamp pair travels together',
        }));
      }
    }
    if (d.dug_sha !== undefined) {
      if (d.dig === undefined) {
        failures.push(core.gateFail('dig-closure-evidence-tampered', {
          verdict: `decision ${d.id} carries dug_sha but no dig object - evidence removed after stamping`,
          evidence: [`.gos/state.json: decision ${d.id}`],
          fix: 're-record the decision through decision add (dig evidence and stamp travel together)',
        }));
      } else if (typeof d.dug_sha !== 'string' || d.dug_sha !== knowledge.digObjectSha(d.dig)) {
        failures.push(core.gateFail('dig-closure-evidence-tampered', {
          verdict: `decision ${d.id} dig object does not hash to its dug_sha stamp - evidence swapped after recording`,
          evidence: [`.gos/state.json: decision ${d.id} dug_sha=${JSON.stringify(d.dug_sha)}`],
          fix: 're-record the decision through decision add so evidence and stamp agree',
        }));
      }
    }
    if (d.deepen !== undefined && !knowledge.deepenClosed(d.deepen)) {
      failures.push(core.gateFail('dig-closure-open-deepen', {
        verdict: `decision ${d.id} deepen line is not closed (${JSON.stringify(String(d.deepen).slice(0, 60))}) - an open deepen line asks for another dig round`,
        evidence: [`.gos/state.json: decision ${d.id} deepen`],
        fix: 'finish the dig round, then re-record with --deepen "closed - <what was dug>"',
      }));
    }
  }
  return { failures, stamped, grandfathered };
}

module.exports = { getSemanticPlanTasks, checkBidirectional, checkPlanCoversRequirements, loadSemanticAllowlist, semanticAllowlisted, semanticBaselineShas, diffHitCheck, semanticDiffPhase, readExemptions, consumeExemptions, checkManifest, impactClosurePhase, semanticChecks, loadTrustStore, cmdGateTrust, cmdGate, computeGateVerdicts, renderGateReport, cmdLogs, specCardFloorFailures, projectDecisionIds, stripSpecForScan, flipReconcileLeg, renderGateFailures, SPEC_CARD_FLOORS, CLI_MAX, probeSpecFloor, specGateVersionUnknownFailure, digFloorFreezeCheck, digClosureFailures };
