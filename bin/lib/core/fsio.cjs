// core/fsio.cjs — primitives layer: filesystem/git/hash/path helpers (30 fns + GOS_PATHS)
// Require rule: sibling requires only — zero cross-directory dependencies.
'use strict';


const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const GOS_SELF_ROOT = path.dirname(path.dirname(path.dirname(path.dirname(path.resolve(__filename)))));   // CLI's own repo root (sec: validator; ×4 = bin/lib/core/fsio.cjs → repo)

const GOS_DIR = path.resolve('.gos');

const STATE_PATH = path.join(GOS_DIR, 'state.json');

// Crash-window rollback copy of state.json (machine-local cache area —
// orphan scans and adoption never touch it).
const SNAPSHOT_PATH = path.join(GOS_DIR, 'cache', 'state.snapshot');

const PROJECT_DIR = path.join(GOS_DIR, 'project');

const ARCHIVE_DIR = path.join(GOS_DIR, 'archive');

const SKILLS_DIR = path.resolve(GOS_SELF_ROOT, 'skills');

const CODING_STANDARDS_TEMPLATE_DIR = path.join(GOS_SELF_ROOT, 'templates', 'coding-standards');

// Repo-relative destination for `gos init coding` — a USER-repo docs path,
// deliberately NOT a GOS_PATHS key (resolvePath guards stay scoped to .gos/).
const CODING_STANDARDS_DEST_DIR = path.join('docs', 'coding-standards');
const PKG = require('../../../package.json');   // version/metadata shared across modules (bin/lib/core → repo/package.json)

function die(msg, code = 1) {
  console.error(`✗ ${msg}`);
  process.exit(code);
}

function writeAtomicJson(file, obj) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(file)}.tmp${process.pid}-${Date.now()}`);
  const data = JSON.stringify(obj, null, 2) + '\n';
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeFileSync(fd, data, { flag: 'w' });
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

const GOS_PATHS = {
  // --- root: global truth sources ---
  state:            { rel: 'state.json', producer: 'cli', readers: 'all commands', purge: 'never (task lifecycle)', tracked: false, granularity: 'file' },
  config:           { rel: 'config.json', producer: 'cli', readers: 'all commands', purge: 'never', tracked: true, granularity: 'file' },
  gates_json:       { rel: 'gates.json', producer: 'cli', readers: 'gate', purge: 'never', tracked: true, granularity: 'file' },
  concerns:         { rel: 'concerns.md', producer: 'cli', readers: 'concerns/status/red-team', purge: 'never', tracked: true, granularity: 'file' },
  cjk_whitelist:    { rel: 'cjk-whitelist.json', producer: 'cli (promoted from task dir 2026-09-30)', readers: 'gate cjk-lint', purge: 'never', tracked: true, granularity: 'file' },
  ai_trace_whitelist: { rel: 'ai-trace-whitelist.json', producer: 'cli (ai-trace lint baseline)', readers: 'gate ai-trace lint', purge: 'never', tracked: true, granularity: 'file' },
  ai_trace_sweep_ledger: { rel: 'ai-trace-sweep-ledger.ndjson', producer: 'cli (ai-trace sweep reconciliation)', readers: 'changelog validator / audit', purge: 'never (deleted-anchor reconciliation lives here)', tracked: true, granularity: 'file' },
  lessons:          { rel: 'lessons.md', producer: 'cli (regenerated view of lessons.json)', readers: 'lessons/status/red-team', purge: 'regen any time (json is truth)', tracked: true, granularity: 'file' },
  lessons_json:     { rel: 'lessons.json', producer: 'cli (lessons family)', readers: 'lessons/gate/commit/archive', purge: 'never (audit chain lives here)', tracked: true, granularity: 'file' },
  lessons_backup:   { rel: 'lessons-migration-backup-<ymd>.md', producer: 'cli (lessons migrate)', readers: 'migration rollback runbook', purge: 'latest generation only', tracked: true, granularity: 'file' },
  // [P4 T7b/D-15] flip transaction zones (spec §3.4): the tracked NDJSON flip
  // ledger ({ts,path,head} per line, GOS_PATHS key track_manifest) and the
  // rename-style backup staging dir (key track_backup — exists only inside a
  // transaction window; rollback = rename back, ENOSPC-safe).
  track_manifest:   { rel: 'track-manifest.json', producer: 'cli (gos track flip transaction)', readers: 'gate flip-reconcile leg + adopt/no-op resolver', purge: 'never (flip audit ledger)', tracked: true, granularity: 'file' },
  map_ignore:       { rel: 'map-ignore', producer: 'cli', readers: 'map', purge: 'never', tracked: true, granularity: 'file' },
  gitignore:        { rel: '.gitignore', producer: 'cli (brownfield adoption)', readers: 'git', purge: 'never', tracked: true, granularity: 'file' },
  readme:           { rel: 'README.md', producer: 'cli (gos paths --markdown)', readers: 'human+agent navigation', purge: 'regen any time', tracked: true, granularity: 'file' },
  feedback_ledger:   { rel: 'FEEDBACK.md', producer: 'cli (feedback push backfill)', readers: 'paths render + humans', purge: 'regen any time (rendered)', tracked: true, granularity: 'file' },
  // --- root: CLI directories ---
  gates_dir:        { rel: 'gates', producer: 'cli', readers: 'gate', purge: 'never', tracked: true, granularity: 'dir' },
  project:          { rel: 'project', producer: 'cli', readers: 'phase/decision/requirement cmds', purge: 'never', tracked: true, granularity: 'dir' },
  feedback:         { rel: 'project/feedback', producer: 'user (gos feedback add)', readers: 'feedback list + phase planning', purge: 'never (feedstock)', tracked: false, granularity: 'dir' },
  codebase:         { rel: 'codebase', producer: 'cli (gos map)', readers: 'context/map', purge: 'regen on map refresh', tracked: true, granularity: 'dir' },
  archive:          { rel: 'archive', producer: 'cli (commit ship)', readers: 'human audit', purge: 'batch-prune after milestone (git history is the net)', tracked: true, granularity: 'dir' },
  renderers:        { rel: 'renderers', producer: 'user', readers: 'map graph --renderer', purge: 'user-managed free-zone', tracked: true, granularity: 'dir' },
  // --- cache/: machine caches, ALL ignored, safe to delete any time ---
  deps:             { rel: 'cache/deps.json', producer: 'cli (map extract)', readers: 'map/gate advisory', purge: 'regen (map refresh)', tracked: false, granularity: 'file' },
  run_manifest:     { rel: 'cache/run-manifest.json', producer: 'cli (sections runner)', readers: 'checkManifest gate', purge: 'regen each run', tracked: false, granularity: 'file' },
  trust:            { rel: 'cache/trust.json', producer: 'cli (gate trust)', readers: 'gate/section run', purge: 'never (user consent registry)', tracked: false, granularity: 'file' },
  edges_lock:       { rel: 'cache/edges.lock', producer: 'cli (commit)', readers: 'commit gate', purge: 'regen each commit', tracked: false, granularity: 'file' },
  edges:            { rel: 'cache/edges.json', producer: 'cli', readers: 'map', purge: 'regen', tracked: false, granularity: 'file' },
  backups_dir:      { rel: 'cache/backups', producer: 'cli (network.md refresh)', readers: 'none (rolling keep-5 recovery)', purge: 'rolling', tracked: false, granularity: 'dir' },
  render_backup:    { rel: 'cache/render-backup', producer: 'cli (render)', readers: 'recovery (pre-write view snapshots)', purge: 'rolling (14d expiry, full history)', tracked: false, granularity: 'dir' },
  track_backup:     { rel: 'cache/track-backup', producer: 'cli (gos track flip transaction)', readers: 'transaction rollback only (rename-back staging)', purge: 'regen each transaction (deleted on success, renamed back on failure)', tracked: false, granularity: 'dir' },
  concerns_anchors: { rel: 'cache/.concerns-anchors.json', producer: 'cli', readers: 'concerns anchor guard', purge: 'regen', tracked: false, granularity: 'file' },
  concerns_anchors_bak: { rel: 'cache/.concerns-anchors.bak', producer: 'cli', readers: 'recovery shadow', purge: 'regen', tracked: false, granularity: 'file' },
  lessons_anchors:  { rel: 'cache/.lessons-anchors.json', producer: 'cli', readers: 'lessons derived cache (live_ids; rebuildable via lessons anchor-rebuild)', purge: 'regen', tracked: false, granularity: 'file' },
 // --- logs/: runtime audit ledgers, machine-local by design (durable audit = archive/ + CHANGELOG + commits)
  truth_receipts:   { rel: 'logs/truth-receipts.md', producer: 'cli (truth verify)', readers: 'verify/audit', purge: 'runtime state, machine-local', tracked: false, granularity: 'file' },
  exemptions:       { rel: 'logs/exemptions.log', producer: 'cli (gate --exempt)', readers: 'exempt audit', purge: 'runtime state, machine-local', tracked: false, granularity: 'file' },
  edge_audit:       { rel: 'logs/edge-audit.log', producer: 'cli (commit gate)', readers: 'edge audit', purge: 'runtime state, machine-local', tracked: false, granularity: 'file' },
  gap_history:      { rel: 'logs/gap-history.ndjson', producer: 'cli (gap migrate)', readers: 'gap history audit', purge: 'runtime state, machine-local', tracked: false, granularity: 'file' },
  // --- task/<id>/: per-phase in-flight artifacts (dynamic) ---
  spec:             { rel: 'task/<task_id>/spec.md', producer: 'agent (THINK)', readers: 'plan/review/verify', purge: 'archived at commit ship', tracked: true, granularity: 'file' },
  plan:             { rel: 'task/<task_id>/plan.md', producer: 'agent (PLAN)', readers: 'build/review', purge: 'archived at commit ship', tracked: true, granularity: 'file' },
  task_evidence:    { rel: 'task/<task_id>/evidence', producer: 'agent (BUILD/VERIFY)', readers: 'verify/ship adoption', purge: 'archived at commit ship (dir-level ignored)', tracked: false, granularity: 'dir' },
  // --- transient: staging zone (orphan-scan excluded, T8a) ---
  ship_staging:     { rel: '.ship-staging', producer: 'cli (commit ship two-phase)', readers: 'ship transaction only', purge: 'rollback/rename on completion', tracked: false, granularity: 'dir' },
};

function resolvePath(key, subst) {
  const e = GOS_PATHS[key];
  if (!e) throw new Error(`GOS_PATHS: unknown key '${key}'`);
  let rel = e.rel;
  const m = rel.match(/<[a-z_]+>/g) || [];
  for (const ph of m) {
    const v = subst && subst[ph.slice(1, -1)];
    if (v == null || String(v) === '') throw new Error(`GOS_PATHS: placeholder '${ph}' unresolvable for key '${key}' (no active task?)`);
    rel = rel.split(ph).join(String(v));
  }
  const out = path.join(GOS_DIR, rel);
 // escape guard: resolved path must stay inside GOS_DIR (fail-fast, never guess)
  if (path.relative(GOS_DIR, out).startsWith('..')) throw new Error(`GOS_PATHS: resolved path escapes .gos/ for key '${key}'`);
  return out;
}

function sanitizeSingleLine(s) {
  return String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').trim();
}

function escCell(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\|/g, '\\|');
}

function sha256FileSync(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

function gitToplevelRealpath() {
  try {
    const out = require('child_process').execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return fs.realpathSync(out);
  } catch { return null; }
}

function gitInWorkTree() {
  try { execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { stdio: 'pipe' }); return true; } catch { return false; }
}

function gitHeadSha() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch { return null; }
}

function detectActivationSource() {
  const envHl = ['1', 'true', 'yes', 'on'].includes(String(process.env.GOS_HEADLESS || '').trim().toLowerCase());
  const inTty = process.stdin.isTTY === true;
  const outTty = process.stdout.isTTY === true;
  if (envHl || (!inTty && !outTty)) return 'headless';
  return (inTty && outTty) ? 'interactive-tty' : 'interactive-nontty';
}

function isHeadlessEnv() { return detectActivationSource() === 'headless'; }

function sanitizeEcho(s) {
  let t = String(s == null ? '' : s)
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x20-\x7e\n\t\r\u00a0-\u{ffff}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length > 200) t = t.slice(0, 200) + '…';
  return t;
}

// Display-text choke point for untrusted strings headed to render surfaces:
// strips OSC sequences (ESC ] ... BEL or ESC \), CSI sequences, residual
// escape bytes and bare ESC, every C0/C1 control character (a newline becomes
// a space) and the bidi marks that enable text-direction spoofing, then
// collapses whitespace runs and cuts to maxCp codepoints with a trailing
// ellipsis. The cut counts codepoints (Array.from), not UTF-16 units.
function sanitizeDisplayText(text, maxCp = 200) {
  let t = String(text == null ? '' : text)
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\][^\x07\x1b]*$/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[[\x30-\x3f]*[\x20-\x2f]*[\x40-\x7e]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b[\x20-\x2f]*[\x30-\x7e]|\x1b/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, (ch) => (ch === '\n' ? ' ' : ''))
    .replace(/\s+/g, ' ')
    .trim();
  const cps = Array.from(t);
  if (cps.length > maxCp) t = cps.slice(0, maxCp).join('') + '…';
  return t;
}

function sha16(s) {
  return crypto.createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);
}

// [T5/D-17] wide CJK class — the repo's established detection range (mirrors
// test/checks/cjk-lint.sh and test/checks/i18n-inventory.sh): CJK radicals
// through unified ideographs, fullwidth forms, CJK punctuation.
const CJK_RE = /[\u2e80-\u9fff\uff00-\uffef\u3000-\u303f]/;

function hasCJK(s) {
  return typeof s === 'string' && CJK_RE.test(s);
}

function globMatch(pattern, p) {   // minimal fnmatch: '*' wildcard only
  const parts = pattern.split('*');
  if (parts.length === 1) return p === pattern;
  let idx = 0;
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i];
    if (i === 0) { if (!p.startsWith(seg)) return false; idx = seg.length; continue; }
    if (i === parts.length - 1) { if (!p.endsWith(seg) || idx > p.length - seg.length) return false; continue; }
    const at = p.indexOf(seg, idx);
    if (at < 0) return false;
    idx = at + seg.length;
  }
  return true;
}

// GOS_SELF_ROOT is defined at the top of this file — guards against TDZ use-before-def.

let _trackedCache = null;

function trackedFiles(root) {
  if (_trackedCache && _trackedCache.root === root) return _trackedCache;
  const exact = new Set(), norm = new Map();   // norm(lowercased) → original tracked path
  try {
    const txt = execFileSync('git', ['-C', root, '-c', 'core.quotepath=off', 'ls-files'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    for (const l of txt.split('\n')) {
      const p = l.trim();
      if (!p) continue;
      exact.add(p);
      const nl = p.toLowerCase();
      if (!norm.has(nl)) norm.set(nl, p);
    }
  } catch { /* not a git repo — universe shrinks to scan set/fs */ }
  _trackedCache = { root, exact, norm };
  return _trackedCache;
}

function diskHasCaseVariant(root, rel) {   // case-insensitive filesystem honesty (R2-F9):
  const nl = rel.toLowerCase();            // a tracked match only counts if SOME case variant
  const dir = path.dirname(path.join(root, rel));   // actually exists on disk (deleted≠alive)
  try {
    for (const f of fs.readdirSync(dir)) {
      if (path.join(path.dirname(rel), f).toLowerCase() === nl) {
        try { if (fs.statSync(path.join(dir, f)).isFile()) return true; } catch { /* raced */ }
      }
    }
  } catch { /* dir gone */ }
  return false;
}

function writeAtomicText(file, text) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(file)}.tmp${process.pid}-${Date.now()}`);
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, text, 'utf8'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

// exclusive-create text write: opens the dest directly with 'wx' (no temp
// file, no rename) so creation is the atomic step; EEXIST and any other
// open error propagate to the caller. If write or fsync fails after a
// successful open, the fd is closed and the partial file removed.
function writeExclusiveText(file, text) {
  const fd = fs.openSync(file, 'wx');
  try {
    fs.writeFileSync(fd, text, 'utf8');
    fs.fsyncSync(fd);
  } catch (e) {
    try { fs.closeSync(fd); } catch { /* fd already unusable */ }
    try { fs.unlinkSync(file); } catch { /* nothing to clean */ }
    throw e;
  }
  fs.closeSync(fd);
}

function pidAlive(pid) {
  if (!pid || typeof pid !== 'number') return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } // EPERM = exists but not ours
}

function ask(promptText) {
  process.stdout.write(promptText);
  return new Promise((resolve) => {
    let data = '';
    const stdin = process.stdin;
    if (!stdin.isTTY) { resolve(null); return; }  // non-interactive: fall to defaults
    stdin.setEncoding('utf8');
    stdin.resume();
    stdin.once('data', (d) => { stdin.pause(); resolve(d.trim()); });
  });
}

function gitArgvBytes(args) {
  try { return execFileSync('git', args, { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }); }
  catch { return null; }
}

function nulNames(buf) {
  if (!buf || !buf.length) return [];
  return buf.toString('utf8').split('\0').filter(Boolean);
}

function shaReachable(sha) {
  try { execFileSync('git', ['cat-file', '-e', `${sha}^{commit}`], { stdio: 'ignore' }); return true; }
  catch { return false; }
}

function pathOf(anchorSpec) { const i = String(anchorSpec).lastIndexOf('#'); return i === -1 ? String(anchorSpec) : String(anchorSpec).slice(0, i); }

function escCellMd(t) { return String(t).replace(/\|/g, '\\|').replace(/\n/g, ' '); }

function cryptoEmptySha() {
  return require('crypto').createHash('sha256').update('').digest('hex');
}

function worktreeContentHash(root) {
  // [T10 fix] stable content hash: sha256(HEAD tree + full diff-HEAD patch). git stash
  // create proved NON-deterministic across processes on identical visible state
  // (3-fail rule → swapped); diff-HEAD captures staged+worktree, verified byte-stable.
  try {
    const head = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD^{tree}'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const patch = execFileSync('git', ['-C', root, '-c', 'core.quotepath=off', 'diff', '--no-color', '--no-ext-diff', '--no-textconv', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 32 * 1024 * 1024 });
    const crypto = require('crypto');
    const patchSha = crypto.createHash('sha256').update(patch).digest('hex');
    return { head_tree: head, patch_sha: patchSha };   // component form: commit-advance tolerant
  } catch { return null; }
}

// Brace expansion for glob entries: a single top-level {...,} group fans out
// to one pattern per alternative; sibling groups chain through the recursion.
// A brace inside a group body and an expansion past the 64-pattern cap are
// refused loudly — no literal fallback.
function expandGlobBraces(g) {
  const s = String(g);
  const start = s.indexOf('{');
  if (start === -1) return [s];
  let depth = 0;
  let end = -1;
  for (let i = start; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  if (end === -1) return [s];
  const body = s.slice(start + 1, end);
  if (body.includes('{')) throw new Error('nested brace groups are not supported');
  const out = [];
  for (const alt of body.split(',')) {
    out.push(...expandGlobBraces(s.slice(0, start) + alt + s.slice(end + 1)));
    if (out.length > 64) throw new Error('brace expansion overflow');
  }
  return out;
}

// glob matcher: brace-expanded entries, each compiled to an anchored regex.
// A trailing slash on the WHOLE entry means "this directory and everything
// under it" (prefix match); a bare name stays exact. A throw from expansion
// dies — every consumer (allowlist, protect, diff-hit) fails closed through
// this one matcher.
function globToRegex(g) {
  let expanded;
  try { expanded = expandGlobBraces(String(g)); }
  catch (e) { die(e.message); }
  const regexes = expanded.map((p) => {
    let body = p;
    let tail = '$';
    if (body.endsWith('/')) { body = body.replace(/\/+$/, ''); tail = '/'; }
    const esc = body.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*').replace(/\?/g, '[^/]');
    return new RegExp(`^${esc}${tail}`);
  });
  return { test: (f) => regexes.some((re) => re.test(String(f))) };
}

function shellQ(s) { return `'${String(s).replace(/'/g, `'\\''`)}'`; }

// gate-evidence command-builder: the ONE sanctioned way to build fix lines
// containing dynamic values. Flags/subcommands live in `prog`; every value arg
// is shell-quoted, and `--` is inserted before the first value that looks like
// a path or starts with '-' (argv injection guard — adversarial filenames
// yield single-command-safe lines under `sh -c`).
function gateCmd(prog, ...values) {
  const parts = [String(prog)];
  let guard = false;
  for (const v of values) {
    const s = String(v == null ? '' : v);
    if (!guard && (s.startsWith('-') || s.includes('/') || s.startsWith('.') || (/^\.{0,2}$/.test(s)))) {
      parts.push('--');
      guard = true;
    }
    parts.push(shellQ(s));
  }
  return parts.join(' ');
}

// single failure constructor: {code, verdict, evidence[], fix}. Throws on
// missing mandatory fields (3-part discipline enforced by construction, F11).
// Locale invariants : code/evidence/fix NEVER pass through t(); verdict
// may resolve from the i18n catalog by code (wave 3) — this is the only field.
function gateFail(code, fields) {
  const f = fields || {};
  const verdict = f.verdict != null ? f.verdict : f.verdictKey;
  if (!code || typeof code !== 'string') throw new Error('gateFail: code is required (stable machine id)');
  if (verdict == null || String(verdict).trim() === '') throw new Error(`gateFail(${code}): verdict is required`);
  if (f.fix == null || String(f.fix).trim() === '') throw new Error(`gateFail(${code}): fix is required (what/why/fix standard)`);
  return {
    code,
    verdict: String(verdict),
    evidence: f.evidence == null ? [] : Array.isArray(f.evidence) ? f.evidence : [f.evidence],
    fix: String(f.fix),
  };
}

function safeGitArgv(args) { try { return execFileSync('git', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).toString(); } catch { return ''; } }

// Admitted read-only git verbs shared by the argv-filter policies.
// symbolic-ref stays read-shaped: one positional names the ref to read,
// two positionals repoint HEAD and deny.
const GIT_READONLY_VERBS = ['rev-parse', 'rev-list', 'log', 'merge-base', 'diff', 'status', 'show', 'for-each-ref', 'symbolic-ref'];

// <full-ref>:<full-ref> with no leading plus and no glob characters — the
// only refspec form the ref-only fetch shape admits (refs/heads/... or
// refs/remotes/... both sides).
function fullRefSpecPair(spec) {
  const s = String(spec);
  const i = s.indexOf(':');
  if (i <= 0 || i === s.length - 1) return false;
  const refRe = /^refs\/(heads|remotes)\/[^\s*?[\]]+$/;
  return refRe.test(s.slice(0, i)) && refRe.test(s.slice(i + 1));
}

// config admission: `--get <key>`, `--get-all <key>` or the bare
// `--local --name-only --list` flag triple.
function configArgsAdmitted(rest) {
  if (rest[0] === '--get' || rest[0] === '--get-all') {
    return rest.length === 2 && !rest[1].startsWith('-');
  }
  return rest.length === 3 && rest.every((a) => a.startsWith('-'))
    && rest.slice().sort().join(' ') === '--list --local --name-only';
}

// filterGitArgv(argv, policy) — default-deny git argv gate for the loop's
// choked runner and the branch-close routine. Policy `loop` admits the
// read-only verbs, checkout <branch> / checkout -b <branch>, worktree prune
// and exactly one fetch shape: [fetch, ., <full-ref>:<full-ref>]. Policy
// `close` adds the pinned network fetch shape
// [fetch, --no-recurse-submodules, <remote>, +refs/heads/<base>:refs/remotes/<remote>/<base>],
// merge --ff-only <ref> and the update-ref revive/delete forms; checkout
// additionally loses -m and --autostash there, and any pathspec form (a
// `--` separator denies) so only a branch checkout passes. Refspec tokens
// carry no glob characters in either fetch shape. Everything else is
// denied — push, pull, clone, ls-remote, submodule, remote update/prune,
// reset, stash, clean and branch -d/-D included. Returns { ok: true } or
// { ok: false, reason }.
function filterGitArgv(argv, policy) {
  if (!Array.isArray(argv) || argv.length === 0 || typeof argv[0] !== 'string') {
    return { ok: false, reason: 'empty-argv' };
  }
  if (policy !== 'loop' && policy !== 'close') return { ok: false, reason: 'unknown-policy' };
  const verb = argv[0];
  const rest = argv.slice(1);
  const ok = () => ({ ok: true, reason: 'admitted' });
  if (GIT_READONLY_VERBS.includes(verb)) {
    if (verb === 'symbolic-ref') {
      return rest.filter((a) => !a.startsWith('-')).length <= 1
        ? ok() : { ok: false, reason: 'denied-symbolic-ref-shape' };
    }
    return ok();
  }
  if (verb === 'worktree') {
    if (rest[0] === 'list') return ok();
    if (rest[0] === 'prune' && policy === 'loop') return ok();
    return { ok: false, reason: 'denied-worktree-form' };
  }
  if (verb === 'branch') {
    return argv.length === 2 && argv[1] === '--show-current'
      ? ok() : { ok: false, reason: 'denied-branch-form' };
  }
  if (verb === 'config') {
    return configArgsAdmitted(rest) ? ok() : { ok: false, reason: 'denied-config-form' };
  }
  if (verb === 'remote') {
    if (argv.length === 1) return ok();
    if (argv.length === 3 && argv[1] === 'get-url' && !argv[2].startsWith('-')) return ok();
    return { ok: false, reason: 'denied-remote-form' };
  }
  if (verb === 'fetch') {
    if (argv.length === 3 && argv[1] === '.' && fullRefSpecPair(argv[2])) return ok();
    if (policy === 'close' && argv.length === 4 && argv[1] === '--no-recurse-submodules' && !argv[2].startsWith('-')) {
      const m = String(argv[3]).match(/^\+refs\/heads\/([^:\s*?[\]]+):refs\/remotes\/([^:\s*?[\]]+)\/([^:\s*?[\]]+)$/);
      if (m && m[2] === argv[2] && m[1] === m[3]) return ok();
    }
    return { ok: false, reason: 'denied-fetch-shape' };
  }
  if (verb === 'checkout') {
    const banned = rest.filter((a) => a === '-f' || a === '--force'
      || (policy === 'close' && (a === '-m' || a === '--autostash')));
    if (banned.length) return { ok: false, reason: 'denied-checkout-flag' };
    if (policy === 'close' && rest.includes('--')) {
      return { ok: false, reason: 'denied-checkout-shape' };
    }
    if (policy === 'loop') {
      const shapeOk = (argv.length === 2 && !rest[0].startsWith('-'))
        || (argv.length === 3 && rest[0] === '-b' && !rest[1].startsWith('-'));
      return shapeOk ? ok() : { ok: false, reason: 'denied-checkout-shape' };
    }
    return ok();
  }
  if (policy === 'close' && verb === 'merge') {
    return argv.length === 3 && argv[1] === '--ff-only' && !argv[2].startsWith('-')
      ? ok() : { ok: false, reason: 'denied-merge-shape' };
  }
  if (policy === 'close' && verb === 'update-ref') {
    if (argv.length === 3 && argv[1] === '-d'
      && (/^refs\/heads\/\S+$/.test(argv[2]) || /^refs\/remotes\/[^/]+\/\S+$/.test(argv[2]))) {
      return ok();
    }
    if (argv.length === 3 && /^refs\/reaped\/\S+$/.test(argv[1]) && /^[0-9a-f]{40}$|^[0-9a-f]{64}$/.test(argv[2])) {
      return ok();
    }
    return { ok: false, reason: 'denied-update-ref-shape' };
  }
  return { ok: false, reason: `denied-verb:${verb}` };
}

function symlinkOrJunction(target, linkPath, isDir = true) {
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  // Idempotent: existing correct symlink = success (re-run friendly)
  try {
    const st = fs.lstatSync(linkPath);
    if (st.isSymbolicLink()) {
      try {
        if (fs.realpathSync(linkPath) === fs.realpathSync(target)) return; // already correct
      } catch { /* dangling — fall through to replace */ }
      fs.unlinkSync(linkPath); // wrong target or dangling — replace
    }
  } catch { /* not present */ }
  try {
    fs.symlinkSync(target, linkPath, isDir ? 'dir' : 'file');
  } catch (e) {
    if (e.code === 'EPERM' && process.platform === 'win32') {
      fs.symlinkSync(target, linkPath, isDir ? 'junction' : 'file');
    } else throw e;
  }
}

module.exports = {
  PKG,
  die,
  writeAtomicJson,
  writeAtomicText,
  writeExclusiveText,
  sha256FileSync,
  sha16,
  hasCJK,
  resolvePath,
  sanitizeSingleLine,
  sanitizeEcho,
  sanitizeDisplayText,
  escCell,
  escCellMd,
  ask,
  globMatch,
  globToRegex,
  expandGlobBraces,
  shellQ,
  gateCmd,
  gateFail,
  safeGitArgv,
  filterGitArgv,
  symlinkOrJunction,
  shaReachable,
  cryptoEmptySha,
  worktreeContentHash,
  pidAlive,
  gitToplevelRealpath,
  gitInWorkTree,
  gitHeadSha,
  isHeadlessEnv,
  detectActivationSource,
  trackedFiles,
  diskHasCaseVariant,
  pathOf,
  gitArgvBytes,
  nulNames,
  GOS_DIR,
  STATE_PATH,
  SNAPSHOT_PATH,
  PROJECT_DIR,
  ARCHIVE_DIR,
  SKILLS_DIR,
  CODING_STANDARDS_TEMPLATE_DIR,
  CODING_STANDARDS_DEST_DIR,
  GOS_PATHS,
  GOS_SELF_ROOT,
};
