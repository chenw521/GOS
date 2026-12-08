// knowledge/decisions.cjs — knowledge module aspect: decision lifecycle + supersede chain.
// Sibling requires are free; cross-directory requires go to core only.
'use strict';


const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const core = require('../core/index.cjs');

// mutation commands auto-render the project views inline — an
// in-process call inside the already-held .gos lock critical section (lesson
// c7a4be64: never a nested CLI call). Null project (Lv3 task) = nothing to render.
// Dependency inversion: knowledge stays render-agnostic; the task layer (the
// composition root — task→knowledge and task→render are both allowlisted)
// installs the render hook at load time.
let _autoRender = null;

function setAutoRender(fn) {
  _autoRender = typeof fn === 'function' ? fn : null;
}

function autoRenderViews(project) {
  if (!project || !_autoRender) return;
  _autoRender(project);
}

// Dig-floor era: decisions recorded after this instant must carry dig
// evidence. Single home — the add path and the spec-freeze check both read
// this constant, never a second copy. Records without a born_at stamp
// predate the era and grandfather.
const DIG_FLOOR_ERA = '2026-11-11T09:20:50.980Z';

// Accepted dig-evidence grammar (an evidence OBJECT, never free text):
//   {command, output_excerpt, anchor} — a ran command, the output it
//                                     produced, and a resolvable file:line
//                                     anchor into the inspected source
//   {ruling: "<date + ruling source>"} — explicit user-ruling citation
//   {waiver: "<reason>"}                — explicit waiver
function digShapesHint() {
  return 'accepted shapes: --dig \'{"command":"<command you ran>","output_excerpt":"<output you observed>","anchor":"<file>:<line>"}\' (a command/output pair plus a resolvable file:line anchor) | --dig-ruling "<date + ruling source>" | --dig-waiver "<reason>"';
}

// A file:line anchor resolves when the file exists (relative to the CLI's
// cwd) and the line number falls inside the file.
function digAnchorErr(anchor, rootDir) {
  const m = /^(.+):(\d+)$/.exec(String(anchor));
  if (!m) return `anchor: expected file:line, got "${anchor}"`;
  const full = path.resolve(rootDir || process.cwd(), m[1]);
  if (!fs.existsSync(full)) return `anchor: file not found: ${m[1]}`;
  if (fs.statSync(full).isDirectory()) return `anchor: not a file: ${m[1]}`;
  let lines = 0;
  try { lines = fs.readFileSync(full, 'utf8').split('\n').length; } catch { return `anchor: unreadable file: ${m[1]}`; }
  const ln = parseInt(m[2], 10);
  if (ln < 1 || ln > lines) return `anchor: line ${ln} outside 1..${lines} for ${m[1]}`;
  return null;
}

// Validate a dig evidence object; null = acceptable. Ruling and waiver are
// single-field objects; the full shape needs the command/output pair plus
// at least one resolvable anchor (all anchors must resolve when a list is
// given — a claimed-but-dead anchor is not evidence).
function digEvidenceErr(dig, rootDir) {
  if (dig === null || typeof dig !== 'object' || Array.isArray(dig)) {
    return 'evidence must be an object — a free-text sentence is not evidence';
  }
  const keys = Object.keys(dig);
  if (typeof dig.ruling === 'string') {
    if (!dig.ruling.trim()) return 'ruling: non-empty "<date + ruling source>" required';
    if (keys.length !== 1) return 'ruling: must be the only field of the evidence object';
    return null;
  }
  if (typeof dig.waiver === 'string') {
    if (!dig.waiver.trim()) return 'waiver: non-empty "<reason>" required';
    if (keys.length !== 1) return 'waiver: must be the only field of the evidence object';
    return null;
  }
  if (typeof dig.command !== 'string' || !dig.command.trim()) return 'command: non-empty string required (the command you ran)';
  if (typeof dig.output_excerpt !== 'string' || !dig.output_excerpt.trim()) return 'output_excerpt: non-empty string required (the output you observed)';
  const anchors = Array.isArray(dig.anchor) ? dig.anchor : [dig.anchor];
  if (!anchors.length) return 'anchor: at least one resolvable file:line anchor required';
  for (const a of anchors) {
    if (typeof a !== 'string') return 'anchor: file:line string required';
    const err = digAnchorErr(a, rootDir);
    if (err) return err;
  }
  return null;
}

// Deepen-line closure grammar: the dialogue card's deepen tail line records
// in one of two states - "closed - <what was dug>" (the dig enumerated its
// points and finished) or the open closer "any option - ask for another
// dig round". A decision records only in the closed state.
function deepenClosed(line) {
  if (typeof line !== 'string') return false;
  const t = line.trim().replace(/^deepen:\s*/i, '');
  return /^closed\b/.test(t);
}

// Dig-object hash: sha256 over the dig object with recursively sorted keys,
// stamped as dug_sha at record time. The freeze-side closure check
// recomputes it - a dig object that no longer matches its stamp was
// swapped after recording.
function digObjectSha(dig) {
  const canonical = (v) => {
    if (Array.isArray(v)) return v.map(canonical);
    if (v && typeof v === 'object') {
      const o = {};
      for (const k of Object.keys(v).sort()) o[k] = canonical(v[k]);
      return o;
    }
    return v;
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical(dig)), 'utf8').digest('hex');
}

function decisionParseOpts(rest, valueFlags) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (valueFlags.includes(a)) { opt[a] = (i + 1 < rest.length) ? rest[i + 1] : null; i++; }
    else if (a.startsWith('--')) opt[a] = true;
    else pos.push(a);
  }
  return { pos, opt };
}

function decisionFind(state, project, id) {
  const sd = (state && Array.isArray(state.decisions)) ? (state.decisions.find((d) => d && d.id === id) || null) : null;
  const pd = (project && Array.isArray(project.decisions)) ? (project.decisions.find((d) => d && d.id === id) || null) : null;
  return { sd, pd };
}

function decisionTitleErr(t) {
  if (typeof t !== 'string' || core.cpLen(t) < 1) return 'title: required (1-120 codepoints)';
  if (core.cpLen(t) > 120) return 'title: >120 codepoints';
  const bt = core.badText(t);
  return bt ? `title: rejected (${bt})` : null;
}

function decisionRationaleErr(r) {
  if (r === undefined || r === null) return null;
  if (core.cpLen(r) > 200) return 'rationale: >200 codepoints';
  const bt = core.badText(r);
  return bt ? `rationale: rejected (${bt})` : null;
}

function decisionNextId(state, project) {
  let max = 0;
  const all = [...((state && Array.isArray(state.decisions)) ? state.decisions : []), ...((project && project.decisions) || [])];
  for (const d of all) {
    const m = /^D-(\d{2,3})$/.exec((d && d.id) || '');
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  const n = max + 1;
  if (n > 999) core.die('id space exhausted (D-999 max)');
  return `D-${String(n).padStart(2, '0')}`;
}

function decisionChainReaches(state, project, targetId, newId) {
  let cur = targetId;
  for (let i = 0; i < 50; i++) {
    if (cur === newId) return true;
    const { sd, pd } = decisionFind(state, project, cur);
    const d = sd || pd;
    if (!d || !d.supersedes) return false;
    cur = d.supersedes;
  }
  return true;
}

// Dual-store routing is repo-level: an Lv4 repo keeps project.json as the
// decision truth store; the claimed task's state mirrors rows for its
// phase-local view. Stateless repo-lane adds are project-only.
function decisionDualStore() {
  return core.isLv4Repo();
}

function decisionPlanTasks(state) {
  const planPath = core.planPathOf(state);
  if (!fs.existsSync(planPath)) return null;
  const nums = new Set();
  for (const line of fs.readFileSync(planPath, 'utf8').split('\n')) {
    const m = line.match(/^####\s+T-?(\d+)\s*:/);
    if (m) nums.add(parseInt(m[1], 10));
  }
  return { nums, planPath };
}

function projectDecisionRows(proj) {
  return ((proj && Array.isArray(proj.decisions)) ? proj.decisions : []).filter((d) => d && d.id);
}

function printDecisionRows(rows, { includeSuperseded = false } = {}) {
  const sorted = [...rows].sort((a, b) => {
    const na = parseInt((/^D-(\d+)/.exec(a.id || '') || [0, 0])[1], 10) || 0;
    const nb = parseInt((/^D-(\d+)/.exec(b.id || '') || [0, 0])[1], 10) || 0;
    return na - nb;
  });
  console.log('| ID | Title | Status | Phase |');
  console.log('|:---|:---|:---|:---|');
  let shown = 0;
  for (const d of sorted) {
    if (d.status === 'superseded' && !includeSuperseded) continue;
    const esc = String(d.title || '').replace(/\|/g, '\\|');
    console.log(`| ${d.id} | ${esc} | ${d.status || 'open'} | ${d.birth_phase || core.INIT_PHASE} |`);
    shown++;
  }
  if (!shown) console.log('(no decisions)');
}

function cmdDecision(args) {
  const sub = (args[0] || '').toLowerCase();
  const project = fs.existsSync(path.join(core.PROJECT_DIR, 'project.json')) ? core.loadProject() : null;
  // `list --all` is the audit view — usable WITHOUT an active task
  const isListAll = sub === 'list' && args.includes('--all');
  const state = core.readState();
  // stateless repo lane: with a project.json truth store, add/list/import work
  // without a claimed task (writes land project-only); every other verb
  // keeps the active-task die. import is in the lane because bootstrap's
  // brownfield warning suggests it in the very stateless shape it creates.
  if (!state && !(project && ['', 'add', 'list', 'import', 'defer'].includes(sub))) {
    if (isListAll && project) { printDecisionRows(projectDecisionRows(project), { includeSuperseded: true }); return; }
    if (isListAll) core.die(core.CONTRACTS.command_contracts.listNoSources);
    core.die(`${core.CONTRACTS.state_semantics.noActiveTask} \`gos init\` first.`);
  }

  if (sub === 'add') {
    if (state && state.level !== null && state.level < 3) core.die('decision add requires Lv3/Lv4 (Lv1-2 decisions live in spec.md prose).');
    const { pos, opt } = decisionParseOpts(args.slice(1), ['--rationale', '--supersedes', '--anchor', '--phase', '--dig', '--dig-ruling', '--dig-waiver', '--deepen']);
    let id = null;
    let title = null;
    if (pos.length >= 2) { id = pos[0]; title = pos.slice(1).join(' '); }
    else if (pos.length === 1) {
      if (/^[DR]-\d{2,3}$/.test(pos[0])) { id = pos[0]; title = ''; }
      else title = pos[0];
    }
    if (title === null) core.die('Usage: gos decision add [id] "title" --rationale "..." [--supersedes D-XX] [--anchor spec.md#sec] [--phase "P1: name"] [--dig \'<json>\' | --dig-ruling "<date + ruling source>" | --dig-waiver "<reason>"] [--deepen "closed - <what was dug>"]');
    if (id !== null && !/^D-\d{2,3}$/.test(id)) core.die(`bad id "${id}" — decision ids must be D-prefixed: ^D-\\d{2,3}$ (D-01..D-999)`);
    if (id === null) id = decisionNextId(state, project);
    const { sd: dupS, pd: dupP } = decisionFind(state, project, id);
    // Project-only IDs are invisible in the default (state-only) list — pointing
    // the model at an entity it cannot see is a trap; teach the auditable path instead.
    if (dupS) core.die(`${id} already exists, use: gos decision amend ${id}`);
    if (dupP) core.die(`${id} ${core.CONTRACTS.command_contracts.dupArchivedTeaching}`);
    const rationale = opt['--rationale'] ?? '';
    const anchor = opt['--anchor'] ?? null;
    const phaseL = opt['--phase'] ?? null;
    const supersedes = opt['--supersedes'] ?? null;
    const err = decisionTitleErr(title) || decisionRationaleErr(rationale);
    if (err) core.die(err);
    if (phaseL && core.badText(phaseL)) core.die(`phase: rejected (${core.badText(phaseL)})`);
    if (anchor && core.badAnchor(anchor)) core.die(`anchor: ${core.badAnchor(anchor)}`);
    if (supersedes) {
      if (supersedes === id) core.die('supersedes: cannot supersede itself');
      const { sd: tS, pd: tP } = decisionFind(state, project, supersedes);
      if (!tS && !tP) core.die(`supersedes target ${supersedes} not found`);
      if (decisionChainReaches(state, project, supersedes, id)) core.die(`supersedes: cycle detected — ${id} is already in the chain from ${supersedes}`);
    }
    // dig floor: decisions born after the floor era carry evidence-object
    // dig at write time. Exactly one source is accepted; free text in any
    // spelling is refused. Field checks above stay first so malformed
    // titles keep their original teaching messages.
    const bornAt = new Date().toISOString();
    let dig = null;
    const digSources = [];
    if (opt['--dig'] !== undefined) digSources.push('--dig');
    if (opt['--dig-ruling'] !== undefined) digSources.push('--dig-ruling');
    if (opt['--dig-waiver'] !== undefined) digSources.push('--dig-waiver');
    if (digSources.length > 1) core.die(`dig: pass exactly one evidence source (${digSources.join(' + ')} given) — ${digShapesHint()}`);
    if (digSources.length === 1) {
      const flag = digSources[0];
      const val = opt[flag];
      if (val === null) core.die(`dig: ${flag} requires its value — ${digShapesHint()}`);
      if (flag === '--dig') {
        let parsed = null;
        try { parsed = JSON.parse(val); } catch (e) {
          core.die(`dig: --dig value is not valid JSON (${String(e.message).split('\n')[0]}) — ${digShapesHint()}`);
        }
        const perr = digEvidenceErr(parsed);
        if (perr) core.die(`dig: ${perr} — ${digShapesHint()}`);
        dig = parsed;
      } else {
        const shape = flag === '--dig-ruling' ? { ruling: val } : { waiver: val };
        const serr = digEvidenceErr(shape);
        if (serr) core.die(`dig: ${serr} — ${digShapesHint()}`);
        dig = shape;
      }
    } else if (bornAt > DIG_FLOOR_ERA) {
      core.die(`dig floor: decisions born after ${DIG_FLOOR_ERA} require dig evidence at add — ${digShapesHint()}`);
    }
    // waiver is a human-channel only shape: inside a marker session (the
    // auto-spawn env, same literal as the loop's SPAWN_MARKER_ENV) a waiver
    // cannot be granted, so the shape is refused outright - the spawned
    // session must dig or cite a ruling instead.
    const markerSession = /^(1|true)$/i.test(String(process.env.GOS_AUTO_SPAWNED || ''));
    if (dig && dig.waiver !== undefined && markerSession) {
      core.die('dig: waiver evidence is refused inside a marker session (GOS_AUTO_SPAWNED) - waiver is a human-channel only shape, rerun outside the spawned session or supply --dig/--dig-ruling');
    }
    // dig-closure: the deepen tail line must record in its closed state - an
    // open deepen line is still asking for another dig round, and a decision
    // may not record while its line is asking.
    let deepenLine = null;
    if (opt['--deepen'] !== undefined) {
      const raw = opt['--deepen'];
      if (raw === null) core.die('deepen: --deepen requires its value - "closed - <what was dug>" (the card deepen tail line in its closed state)');
      const t = String(raw).trim();
      if (core.cpLen(t) > 240) core.die('deepen: >240 codepoints');
      const bt = core.badText(t);
      if (bt) core.die(`deepen: rejected (${bt})`);
      if (!deepenClosed(t)) core.die(`deepen: line not closed - a decision records only after its deepen line closes (got "${t.slice(0, 60)}${t.length > 60 ? '...' : ''}") - closed form: closed - <what was dug>`);
      deepenLine = t;
    }
    const d = { id, title, rationale, birth_phase: phaseL || (state && state.phase_name) || core.INIT_PHASE, status: 'open', anchor, covered: false, covered_by: null, born_at: bornAt };
    if (dig) {
      d.dig = dig;
      // closure stamps: the dig instant plus the dig-object hash - the
      // freeze check orders dug_at against the spec freeze and dug_sha
      // catches evidence swapped after recording.
      d.dug_at = bornAt;
      d.dug_sha = digObjectSha(dig);
    }
    if (deepenLine) d.deepen = deepenLine;
    if (supersedes) d.supersedes = supersedes;
    let touchedProject = false;
    if (decisionDualStore() && project) {
      project.decisions.push(d);   // project.json is the Lv4 truth source
      touchedProject = true;
    }
    if (state) state.decisions.push(d); // claimed task mirrors the row; stateless repo lane is project-only
    if (supersedes) {
      const { sd: tS, pd: tP } = decisionFind(state, project, supersedes);
      if (tS) tS.status = 'superseded';
      if (tP) { tP.status = 'superseded'; touchedProject = true; } // target lives in whichever store
    }
    if (touchedProject && project) core.saveProject(project);
    if (state) core.writeState(state);
    console.log(`${core.CONTRACTS.command_contracts.decisionAdded}${id.slice(2)} added: ${title}`);
    console.log('Next: gos decision list');
    if (touchedProject && project) autoRenderViews(project); // D-03: views stay fresh after the mutation
    return;
  }

  if (sub === 'amend') {
    const rest = args.slice(1);
    for (const bad of ['--id', '--birth-phase', '--birth_phase', '--anchor', '--phase', '--supersedes']) {
      if (rest.includes(bad)) core.die(`amend cannot change ${bad} — amend only takes --title/--rationale`);
    }
    const { pos, opt } = decisionParseOpts(rest, ['--title', '--rationale']);
    const id = pos[0];
    if (!id) core.die('Usage: gos decision amend <id> --title "..." [--rationale "..."]');
    const { sd, pd } = decisionFind(state, project, id);
    if (!sd && !pd) core.die(`${id} not found (state ∪ project)`);
    const target = sd || pd;
    // Project-only entries frozen by a done phase are history — rewriting them
    // via amend would silently mutate the audit record.
    if (!sd && pd && (!state.phase_name || pd.birth_phase !== state.phase_name)) core.die(`${id} ${core.CONTRACTS.command_contracts.archivedRefusedTeaching}`);
    if (target.status === 'superseded') core.die(`cannot amend superseded decision (${id})`);
    const title = opt['--title'] ?? null;
    const rationale = opt['--rationale'] ?? null;
    if (title === null && rationale === null) core.die('nothing to amend — pass --title and/or --rationale');
    const err = (title !== null ? decisionTitleErr(title) : null) || (rationale !== null ? decisionRationaleErr(rationale) : null);
    if (err) core.die(err);
    if (title !== null) { if (sd) sd.title = title; if (pd) pd.title = title; }
    if (rationale !== null) { if (sd) sd.rationale = rationale; if (pd) pd.rationale = rationale; }
    if (pd) core.saveProject(project);
    core.writeState(state);
    console.log(`${core.CONTRACTS.command_contracts.decisionAmended}${id.slice(2)} amended`);
    if (pd) autoRenderViews(project); // D-03: views stay fresh after the mutation
    return;
  }

  if (sub === 'defer') {
    const rest = args.slice(1);
    const undo = rest.includes('--undo');
    const { pos, opt } = decisionParseOpts(rest, ['--to']);
    const id = pos[0];
    if (!id || (!undo && opt['--to'] === undefined)) core.die('Usage: gos decision defer <id> --to "<target>"   |   gos decision defer <id> --undo');
    if (!/^D-\d{2,3}$/.test(id)) core.die(`bad id "${id}" — decision ids must be D-prefixed: ^D-\\d{2,3}$ (D-01..D-999)`);
    const { sd, pd } = decisionFind(state, project, id);
    if (!sd && !pd) core.die(`${id} not found (state ∪ project)`);
    // Same archived-entity guard as amend/cover — a project-only row from an
    // archived phase is history; deferring it would rewrite the audit record.
    // The claimed-task lane compares against the claimed phase; the stateless
    // repo lane refuses rows whose owning phase is done in project.json.
    if (!sd && pd) {
      const archivedRow = state
        ? (!state.phase_name || pd.birth_phase !== state.phase_name)
        : !!(project && Array.isArray(project.phases) && project.phases.some((ph) => ph && ph.name === pd.birth_phase && ph.status === 'done'));
      if (archivedRow) core.die(`${id} ${core.CONTRACTS.command_contracts.archivedRefusedTeaching}`);
    }
    const targets = [sd, pd].filter(Boolean);
    if (undo) {
      for (const t of targets) {
        if (t.status !== 'deferred') core.die(`${id} is not deferred — --undo only revokes a deferred row`);
        t.status = 'open';
        delete t.defer_to;
        delete t.deferred_at;
      }
      if (pd) core.saveProject(project);
      if (state) core.writeState(state);
      console.log(core.t('decision.undone', { id }));
      if (pd) autoRenderViews(project);
      return;
    }
    const to = opt['--to'];
    if (to == null || !String(to).trim()) core.die('defer --to requires its value — where the decision moves to, e.g. --to "P29: structural phases"');
    if (core.badText(to)) core.die(`defer --to: rejected (${core.badText(to)})`);
    for (const t of targets) {
      if (t.status === 'superseded') core.die(`cannot defer superseded decision (${id})`);
      if (t.status === 'covered') core.die(`cannot defer covered decision (${id}) — a plan task already declares its Covers; re-plan first`);
    }
    for (const t of targets) {
      t.status = 'deferred';
      t.defer_to = String(to).trim();
      t.deferred_at = new Date().toISOString();
    }
    if (pd) core.saveProject(project);
    if (state) core.writeState(state);
    console.log(core.t('decision.deferred', { id, to: String(to).trim() }));
    if (pd) autoRenderViews(project);
    return;
  }

  if (sub === 'cover') {
    const { pos, opt } = decisionParseOpts(args.slice(1), ['--task']);
    const id = pos[0];
    const taskArg = opt['--task'];
    if (!id || !taskArg) core.die('Usage: gos decision cover <id> --task T-NN');
    const { sd, pd } = decisionFind(state, project, id);
    if (!sd && !pd) core.die(`${id} not found (state ∪ project)`);
    // Same archived-entity guard as amend — covering a done-phase decision from
    // this phase's plan would falsify the historical coverage record.
    if (!sd && pd && (!state.phase_name || pd.birth_phase !== state.phase_name)) core.die(`${id} ${core.CONTRACTS.command_contracts.archivedRefusedTeaching}`);
    if ((sd && sd.status === 'deferred') || (pd && pd.status === 'deferred')) core.die(`cannot cover a deferred decision (${id}) — revive it first with \`gos decision defer ${id} --undo\``);
    const tm = /^T-?(\d+)$/.exec(taskArg);
    if (!tm) core.die(`bad --task "${taskArg}" — use T1 or T-01 style`);
    const num = parseInt(tm[1], 10);
    const plan = decisionPlanTasks(state);
    if (!plan || !plan.nums.has(num)) core.die(`task not found in current plan (T${num} not in ${plan ? plan.planPath : core.planPathOf(core.readState())})`);
    let seq = 0; // phase-seq: index of state.phase_name in project.phases, 0 if unknown
    if (project && Array.isArray(project.phases) && state.phase_name) {
      const idx = project.phases.findIndex((ph) => ph && ph.name === state.phase_name);
      if (idx > -1) seq = idx;
    }
    const coveredBy = `P${seq}:T${num}`;
    for (const t of [sd, pd]) {
      if (!t) continue;
      t.status = 'covered';
      t.covered = true; // derived from status
      t.covered_by = coveredBy;
    }
    if (pd) core.saveProject(project);
    core.writeState(state);
    console.log(`${core.CONTRACTS.command_contracts.decisionAmended}${id.slice(2)} ${core.CONTRACTS.command_contracts.decisionCovered}${coveredBy.slice(1)}`);
    if (pd) autoRenderViews(project); // D-03: views stay fresh after the mutation
    return;
  }

  if (sub === 'list') {
    // default = STATE-ONLY (current phase decisions); `--all` = merged
    // state∪project view INCLUDING superseded — usage states this dual semantics.
    const all = args.includes('--all');
    let rows;
    if (all) {
      const merged = new Map();
      for (const d of ((state && Array.isArray(state.decisions)) ? state.decisions : [])) if (d && d.id) merged.set(d.id, d);
      if (project && Array.isArray(project.decisions)) for (const d of project.decisions) if (d && d.id) merged.set(d.id, d); // project wins on conflict
      rows = [...merged.values()];
      // a task with no claimed phase is not project-bound — its --all view is a foreign project
      if (project && state && !state.phase_name) console.log(core.CONTRACTS.command_contracts.listForeignProject);
    } else if (state) {
      rows = (Array.isArray(state.decisions) ? state.decisions : []).filter((d) => d && d.id);
    } else {
      rows = projectDecisionRows(project); // stateless repo lane composes from project.json
    }
    printDecisionRows(rows, { includeSuperseded: all });
    return;
  }

  if (sub === 'import') {
    const decPath = path.join(core.PROJECT_DIR, 'DECISIONS.md');
    if (!fs.existsSync(decPath)) core.die('no .gos/project/DECISIONS.md found — nothing to import (D-22)');
    const entries = [];
    for (const line of fs.readFileSync(decPath, 'utf8').split('\n')) {
      const m = line.match(/^\|\s*(D-\d{2,3})\s*\|([^|]*)/);
      if (m) entries.push({ id: m[1], title: m[2].trim() });
    }
    const doAll = args.includes('--all');
    const doDiscard = args.includes('--discard');
    console.log(`✓ import preview: ${entries.length} entries`);
    for (const e of entries) console.log(`  ${e.id}: ${e.title}`);
    if (doDiscard) { console.log('Discarded — nothing written.'); return; }
    if (!doAll) {
      console.log('Re-run with --all to import these entries, or --discard to drop them (non-interactive-safe).');
      return;
    }
    let added = 0;
    let skipped = 0;
    const dual = decisionDualStore() && project;
    if (doAll && !state && !dual) core.die('decision import --all: no truth store to land rows — bootstrap the container first (`gos init --project`)');
    for (const e of entries) {
      const { sd, pd } = decisionFind(state, project, e.id);
      if (sd || pd) { console.log(`⚠ ${e.id} already exists — skipped`); skipped++; continue; }
      const terr = decisionTitleErr(e.title);
      if (terr) { console.log(`⚠ ${e.id} skipped: ${terr}`); skipped++; continue; }
      const d = { id: e.id, title: e.title, rationale: '', birth_phase: (state && state.phase_name) || core.INIT_PHASE, status: 'open', anchor: null, covered: false, covered_by: null };
      if (state) state.decisions.push(d);
      if (dual) project.decisions.push(d);
      console.log(`${core.CONTRACTS.command_contracts.decisionAdded}${e.id.slice(2)} added: ${e.title}`);
      added++;
    }
    if (added) {
      if (dual) core.saveProject(project);
      if (state) core.writeState(state);
    }
    console.log(`✓ import: ${added} added, ${skipped} skipped`);
    return;
  }

  console.log('Usage: gos decision <add|amend|cover|defer|list|import> ...');
  console.log('  add [id] "title" --rationale "..." [--supersedes D-XX] [--anchor spec.md#sec] [--phase "P1: name"] [--dig \'<json>\' | --dig-ruling "<...>" | --dig-waiver "<...>"] [--deepen "closed - <what was dug>"]');
  console.log('    dig evidence: {"command":"<cmd>","output_excerpt":"<output>","anchor":"<file>:<line>"} — or a ruling/waiver citation');
  console.log('    deepen line: records only in the closed state — open lines ("any option") ask for another dig round');
  console.log('  amend <id> --title "..." [--rationale "..."]');
  console.log('  cover <id> --task T-NN');
  console.log('  defer <id> --to "<target>"    move a decision out of this task\'s coverage scope (coverage consumers skip deferred rows)');
  console.log('  defer <id> --undo             restore a deferred decision to open');
  console.log('  list [--all]    current-phase decisions; --all = merged cross-phase audit incl. superseded (row status is write-time snapshot)');
  console.log('  import [--all|--discard]');
}

Object.assign(module.exports, {
  DIG_FLOOR_ERA,
  digShapesHint,
  digAnchorErr,
  digEvidenceErr,
  deepenClosed,
  digObjectSha,
  decisionParseOpts,
  decisionFind,
  decisionTitleErr,
  decisionRationaleErr,
  decisionNextId,
  decisionChainReaches,
  decisionDualStore,
  decisionPlanTasks,
  projectDecisionRows,
  printDecisionRows,
  setAutoRender,
  autoRenderViews,
  cmdDecision,
});   // assignment (not reassignment): sibling modules hold live references to this export
