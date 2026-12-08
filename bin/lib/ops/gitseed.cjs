// ops/gitseed — git workflow template masters: layered file registry, render,
// and conflict-safe seeding; plus the .gos/.gitignore seed helper (file end).
// Masters live under <repo>/templates/git and are ALWAYS resolved from
// GOS_SELF_ROOT (never cwd), so a decoy ./templates/git in the target repo
// cannot shadow the masters. Layer split:
//   universal — seeded for every repository, master-diff invariant applies;
//   node      — seeded only when the target repo has a package.json.
// Render contract: fail-closed. validateCodeowner/validateRepoSlug run BEFORE
// any substitution; illegal values throw (never sanitize-and-continue). The
// template variable budget is exactly two: {{CODEOWNER}} and {{REPO}}.
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const core = require('../core/index.cjs');

const TEMPLATE_DIR = path.join(core.GOS_SELF_ROOT, 'templates', 'git');

// Destination path (repo-relative) -> master path (relative to TEMPLATE_DIR).
const LAYER_FILES = {
  universal: {
    '.github/ISSUE_TEMPLATE/bug_report.yml': 'ISSUE_TEMPLATE/bug_report.yml',
    '.github/ISSUE_TEMPLATE/feature_request.yml': 'ISSUE_TEMPLATE/feature_request.yml',
    '.github/ISSUE_TEMPLATE/config.yml': 'ISSUE_TEMPLATE/config.yml',
    '.github/PULL_REQUEST_TEMPLATE.md': 'PULL_REQUEST_TEMPLATE.md',
    '.github/CODEOWNERS': 'CODEOWNERS.tpl',
    'commitlint.config.yaml': 'commitlint.config.yaml',
    'CHANGELOG.md': 'CHANGELOG.md.tpl',
  },
  node: {
    '.github/workflows/ci.yml': 'node/ci.yml',
    '.github/workflows/release.yml': 'node/release.yml.tpl',
    '.github/release.yml': 'node/github-release-notes.yml.tpl',
  },
};

const CODEOWNER_RE = /^@?[A-Za-z0-9][A-Za-z0-9-]*(\/[A-Za-z0-9][A-Za-z0-9-]*)?$/;
const CODEOWNER_MAX_LEN = 64;
const REPO_SLUG_RE = /^[\w.-]+\/[\w.-]+$/;
const REPO_SLUG_MAX_LEN = 100;
const PLACEHOLDER_RE = /\{\{[A-Z][A-Z0-9_]*\}\}/g;

// Validate a codeowner value; returns it on success, throws on any violation.
// Accepts `@user`, `user`, `@org/team`, `org/team` (single slash segment);
// rejects empty/non-string, multi-line, whitespace, >64 chars, and any value
// outside the pattern (including `@org/team/sub` — max one path segment).
function validateCodeowner(value) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('invalid codeowner: must be a non-empty string');
  }
  if (/[\r\n]/.test(value)) {
    throw new Error('invalid codeowner: must be a single line');
  }
  if (/\s/.test(value)) {
    throw new Error('invalid codeowner: whitespace is not allowed');
  }
  if (value.length > CODEOWNER_MAX_LEN) {
    throw new Error(`invalid codeowner: exceeds maximum length of ${CODEOWNER_MAX_LEN} characters`);
  }
  if (!CODEOWNER_RE.test(value)) {
    throw new Error(`invalid codeowner: expected a GitHub username or org/team path like '@octocat' or '@org/team' (got: ${value})`);
  }
  return value;
}

// Validate an owner/repo slug; returns it on success, throws on any
// violation. Accepts `owner/repo` (GitHub forms); rejects empty/non-string,
// multi-line, whitespace, >100 chars, a missing or extra `/` separator, and
// a trailing `.git` (normalization strips one suffix, so a surviving suffix
// means the value never had a clean slug shape — strip-then-revalidate).
function validateRepoSlug(value) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('invalid repo slug: must be a non-empty string');
  }
  if (/[\r\n]/.test(value)) {
    throw new Error('invalid repo slug: must be a single line');
  }
  if (/\s/.test(value)) {
    throw new Error('invalid repo slug: whitespace is not allowed');
  }
  if (value.length > REPO_SLUG_MAX_LEN) {
    throw new Error(`invalid repo slug: exceeds maximum length of ${REPO_SLUG_MAX_LEN} characters`);
  }
  if (/\.git$/.test(value)) {
    throw new Error(`invalid repo slug: must not carry a '.git' suffix (got: ${value})`);
  }
  if (!REPO_SLUG_RE.test(value)) {
    throw new Error(`invalid repo slug: expected an 'owner/repo' form like 'octocat/widget' (got: ${value})`);
  }
  return value;
}

// Infer an owner/repo slug from the origin remote of the repository at
// `root`. Only `git remote get-url origin` is consulted — upstream and other
// remotes are never read. Normalization runs BEFORE validation: strip the
// scheme, strip an ssh user, require a github.com host, strip one trailing
// `.git`, lowercase the owner; validateRepoSlug then re-checks the result,
// rejecting malformed paths (e.g. a slug still ending in `.git`). Returns
// null whenever the slug cannot be inferred — callers fail closed and demand
// an explicit value instead of guessing.
function inferRepoSlug(root) {
  let url;
  try {
    url = execFileSync('git', ['-C', root, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch { return null; }
  let s = url.replace(/^[A-Za-z][A-Za-z0-9+.-]*:\/\//, '');
  s = s.replace(/^[^/@]+@/, '');
  if (s.startsWith('github.com:')) s = `github.com/${s.slice('github.com:'.length)}`;
  if (!s.startsWith('github.com/')) return null;
  s = s.slice('github.com/'.length).replace(/\/+$/, '');
  if (s.endsWith('.git')) s = s.slice(0, -'.git'.length);
  const slash = s.indexOf('/');
  if (slash <= 0 || s.indexOf('/', slash + 1) !== -1) return null;
  const slug = `${s.slice(0, slash).toLowerCase()}/${s.slice(slash + 1)}`;
  try { return validateRepoSlug(slug); } catch { return null; }
}

// Read one layer's masters and substitute {{CODEOWNER}}/{{REPO}}. Values
// must already be validated (fail-closed callers). After substitution any
// remaining {{UPPERCASE}} placeholder means the budget was exceeded — throw
// instead of emitting a partially rendered file.
function renderFiles(fileMap, codeowner, repoSlug) {
  const out = {};
  for (const [dest, masterRel] of Object.entries(fileMap)) {
    let content = fs.readFileSync(path.join(TEMPLATE_DIR, masterRel), 'utf8');
    if (content.includes('{{CODEOWNER}}')) {
      content = content.split('{{CODEOWNER}}').join(codeowner);
    }
    if (content.includes('{{REPO}}')) {
      content = content.split('{{REPO}}').join(repoSlug);
    }
    const leftover = content.match(PLACEHOLDER_RE);
    if (leftover) {
      throw new Error(`template variable budget exceeded: unresolved placeholder ${leftover[0]} in ${masterRel} (only {{CODEOWNER}} and {{REPO}} are defined)`);
    }
    out[dest] = content;
  }
  return out;
}

// Render ALL layers: { repoRelativePath -> content }. Validates both
// variables first (fail-closed); illegal values prevent any file from being
// produced.
function render(variables) {
  const vars = variables && typeof variables === 'object' ? variables : {};
  const codeowner = validateCodeowner(vars.codeowner);
  const repoSlug = validateRepoSlug(vars.repo);
  return {
    ...renderFiles(LAYER_FILES.universal, codeowner, repoSlug),
    ...renderFiles(LAYER_FILES.node, codeowner, repoSlug),
  };
}

// Render a single layer: 'universal' | 'node' (used by conditional seeding).
function renderLayer(layer, variables) {
  const fileMap = LAYER_FILES[layer];
  if (!fileMap) {
    throw new Error(`unknown git-seed layer '${layer}' (expected 'universal' or 'node')`);
  }
  const vars = variables && typeof variables === 'object' ? variables : {};
  const codeowner = validateCodeowner(vars.codeowner);
  const repoSlug = validateRepoSlug(vars.repo);
  return renderFiles(fileMap, codeowner, repoSlug);
}

// ---- seeding (conflict safety bundle) ----

// Fixed codeowner for rendering the template bundle into this repository
// itself (self-render mode / CI master-consistency check).
const SELF_CODEOWNER = '@chenw521';

// Self-repo slug for the config.yml Discussions URL in self-render mode —
// always passed explicitly, never inferred from a remote.
const SELF_REPO_SLUG = 'chenw521/GOS';

// Inactivity timeout for the interactive conflict prompt: silence never
// overwrites a user file — the answer falls back to 'keep'.
const ASK_TIMEOUT_MS = 30000;

// Built-in per-file conflict prompt. Mirrors core ask() semantics: non-TTY
// resolves 'keep' immediately (pipe/stdin-closed environments never prompt);
// a TTY waits for one answer line, bounded by the inactivity timeout. Prompts
// go to stderr so stdout stays machine-clean for --json reports.
function askConflict(destRel, timeoutMs) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) { resolve('keep'); return; }
    process.stderr.write(`overwrite ${destRel}? [y/N] `);
    let settled = false;
    const finish = (v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stdin.pause();
      stdin.off('data', onData);
      stdin.off('end', onHangup);
      stdin.off('close', onHangup);
      stdin.off('error', onHangup);
      resolve(v);
    };
    const onData = (d) => {
      const s = String(d).trim().toLowerCase();
      finish(s === 'y' || s === 'yes' ? 'overwrite' : 'keep');
    };
    const onHangup = () => finish('keep');
    const timer = setTimeout(() => finish('keep'), timeoutMs || ASK_TIMEOUT_MS);
    stdin.setEncoding('utf8');
    stdin.resume();
    stdin.on('data', onData);
    stdin.on('end', onHangup);
    stdin.on('close', onHangup);
    stdin.on('error', onHangup);
  });
}

// Seed rendered templates into a target repository root. Conflict policy:
//   missing file            -> create (exclusive: 'wx' opened directly on
//                              the dest, see TOCTOU below)
//   existing identical file -> keep (re-run friendly, no prompt, no backup)
//   directory at the path   -> keep (never seed over a directory)
//   non-regular dest        -> keep (a symlink/fifo/socket at the path is
//                              never followed and never replaced; reason
//                              'non-regular')
//   unreadable file         -> keep (fail-closed, no overwrite attempt)
//   escaping dest           -> keep (a '..' segment in the dest, or an
//                              existing ancestor that resolves outside the
//                              repo root — a symlinked parent is an escape,
//                              not a destination; reason 'escape')
//   create failure          -> keep (parent not creatable, or the
//                              exclusive write failed other than EEXIST;
//                              debris-free; reason 'unwritable')
//   conflicting file        -> overwrite ONLY via --overwrite or an explicit
//                              interactive 'y'; every overwrite first writes
//                              <file>.gos-bak, then renames the new content
//                              into place.
// TOCTOU: the create path opens the dest directly with 'wx', so a third
// party materializing the dest inside the lstat->create window forces
// EEXIST — seed re-enters the conflict ladder from a FRESH lstat
// (identical -> keep, differing -> conflict/overwrite, neverOverwrite ->
// keep), never a blind retry and never an overwrite of the third-party
// bytes. The dest is containment-checked before any of this: every dest
// (built-in templates and caller-supplied files alike) must stay inside
// the repo root.
// Atomicity: temp+fsync+rename (writeAtomicText) applies to the
// overwrite/.gos-bak path only. The create path is a direct wx-on-dest
// and makes NO atomic-visibility claim; the read->confirm double-write
// window on the overwrite path remains, bounded by the .gos-bak backup —
// named here, never claimed closed.
// neverOverwrite (array of repo-relative dest paths) draws a hard line ABOVE
// the conflict ladder: a listed dest that conflicts is ALWAYS kept — the
// doOverwrite decision (flag or ask) is never even consulted for it. This is
// the brownfield-adoption guard for files whose live content is authoritative
// (e.g. an adopted repo's own README).
// opts: { root, codeowner, repo | files, overwrite, nonInteractive, ask, askTimeoutMs, neverOverwrite }
// Returns { created, skipped, overwritten, skippedDetail } — skippedDetail is
// a parallel array of { dest, reason } aligned with skipped by index, with
// reason from the closed set:
//   identical | conflict-kept | never | directory | unreadable |
//   non-regular | escape | unwritable
// (non-regular = a non-regular, non-directory entry at the dest — symlink,
//  fifo, socket; escape = the dest path refuses to stay inside the repo
//  root, via a '..' segment or an ancestor resolving outside; unwritable =
//  the exclusive create failed other than EEXIST. Consumed by the
//  brownfield command's five-state file vocabulary — the irregular reasons
//  render report_only.)
// Nothing is ever staged — `git add` stays a user act.
async function seed(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const root = o.root;
  if (!root || typeof root !== 'string') {
    throw new Error('seed: root (git toplevel) is required');
  }
  const neverList = o.neverOverwrite === undefined ? [] : o.neverOverwrite;
  if (!Array.isArray(neverList) || neverList.some((p) => typeof p !== 'string')) {
    throw new Error('seed: neverOverwrite must be an array of destination paths');
  }
  const never = new Set(neverList);
  let files;
  if (o.files && typeof o.files === 'object') {
    files = o.files;
  } else {
    const codeowner = validateCodeowner(o.codeowner);
    const repoSlug = validateRepoSlug(o.repo);
    files = renderFiles(LAYER_FILES.universal, codeowner, repoSlug);
    if (fs.existsSync(path.join(root, 'package.json'))) {
      Object.assign(files, renderFiles(LAYER_FILES.node, codeowner, repoSlug));
    }
  }
  const ask = typeof o.ask === 'function' ? o.ask : askConflict;
  const created = [];
  const skipped = [];
  const skippedDetail = [];
  const overwritten = [];
  const skip = (dest, reason) => { skipped.push(dest); skippedDetail.push({ dest, reason }); };
  let rootReal;
  try { rootReal = fs.realpathSync(root); } catch (e) {
    throw new Error(`seed: repo root does not resolve (${e.message})`);
  }
  const insideRoot = (rp) => rp === rootReal || rp.startsWith(rootReal + path.sep);
  for (const dest of Object.keys(files).sort()) {
    const content = files[dest];
    const abs = path.join(root, dest);
    if (dest.split('/').includes('..')) { skip(dest, 'escape'); continue; }
    // Containment on every dest (built-in or caller-supplied): walk up to
    // the nearest ancestor that resolves at all; an ancestor realpathing
    // outside the repo root means the dest can never name a location
    // inside this repository (symlinked parent). A resolution failure
    // (raced removal, dangling leaf) keeps walking up; '/' fails the
    // inside test, so refusal is the default.
    let contained = false;
    {
      let cur = abs;
      for (;;) {
        let rp;
        try { rp = fs.realpathSync(cur); }
        catch {
          const up = path.dirname(cur);
          if (up === cur) break;
          cur = up;
          continue;
        }
        contained = insideRoot(rp);
        break;
      }
    }
    if (!contained) { skip(dest, 'escape'); continue; }
    let st = null;
    try { st = fs.lstatSync(abs); } catch { st = null; }
    if (!st) {
      try { fs.mkdirSync(path.dirname(abs), { recursive: true }); }
      catch { skip(dest, 'unwritable'); continue; }
      try {
        core.writeExclusiveText(abs, content);
        created.push(dest);
        continue;
      } catch (e) {
        if ((e && e.code) !== 'EEXIST') { skip(dest, 'unwritable'); continue; }
      }
      // EEXIST: a third party filled the create window — re-enter the
      // conflict ladder below from a fresh lstat, never a blind retry of
      // the exclusive write; if the dest vanished again, fail closed.
      try { st = fs.lstatSync(abs); } catch { st = null; }
      if (!st) { skip(dest, 'unwritable'); continue; }
    }
    if (st.isDirectory()) { skip(dest, 'directory'); continue; }
    if (!st.isFile()) { skip(dest, 'non-regular'); continue; }
    let existing;
    try { existing = fs.readFileSync(abs); } catch { skip(dest, 'unreadable'); continue; }
    if (Buffer.compare(existing, Buffer.from(content, 'utf8')) === 0) { skip(dest, 'identical'); continue; }
    if (never.has(dest)) { skip(dest, 'never'); continue; }
    let doOverwrite = o.overwrite === true;
    if (!doOverwrite) {
      if (o.nonInteractive === true) doOverwrite = false;
      else doOverwrite = (await ask(dest, o.askTimeoutMs)) === 'overwrite';
    }
    if (!doOverwrite) { skip(dest, 'conflict-kept'); continue; }
    core.writeAtomicText(`${abs}.gos-bak`, existing);
    core.writeAtomicText(abs, content);
    overwritten.push(dest);
  }
  return { created, skipped, overwritten, skippedDetail };
}

// Render the universal layer with self-repo arguments. Single entry point for
// master-consistency checking (re-render and diff against the repo); the node
// layer is exempt — this repo's CI is maintained as its own file, never from
// the node masters.
// Files the self-render must never overwrite once they exist: CHANGELOG.md
// accumulates entries via `gos changelog add`, and config.yml carries the
// repo-specific Discussions URL (placeholder in the master) — both are
// bootstrap-only; re-rendering over them would erase live data.
const SELF_BOOTSTRAP_ONLY = ['CHANGELOG.md', '.github/ISSUE_TEMPLATE/config.yml'];

function renderSelf() {
  const files = renderFiles(LAYER_FILES.universal, SELF_CODEOWNER, SELF_REPO_SLUG);
  for (const rel of SELF_BOOTSTRAP_ONLY) {
    if (fs.existsSync(path.join(core.GOS_SELF_ROOT, rel))) delete files[rel];
  }
  return files;
}

// ---- .gos/.gitignore seed lines ----

// Seed lines for .gos/.gitignore, in append order: the machine lock, then
// the two machine-local zones in content-exclusion form ('cache/**', never
// a bare 'cache/' — a directory exclusion also kills every negation
// beneath it, and a negation is how a single cache file is flipped back
// to tracked).
const GOSIGNORE_SEED_LINES = ['.lock', 'cache/**', 'logs/**'];

// What a missing .gos/.gitignore is created with: every seed line,
// newline-terminated.
const GOSIGNORE_SEED_TEXT = `${GOSIGNORE_SEED_LINES.join('\n')}\n`;

// The top-level zone directory each directory seed line stands for.
const GOSIGNORE_SEED_ZONES = { 'cache/**': 'cache', 'logs/**': 'logs' };

// Pattern lines of a gitignore body: trailing CR stripped, surrounding
// whitespace trimmed, blank and comment lines dropped. A negation keeps
// its leading '!'.
function gitignorePatternLines(text) {
  const out = [];
  for (const raw of String(text).split('\n')) {
    const line = raw.replace(/\r$/, '').trim();
    if (!line || line.startsWith('#')) continue;
    out.push(line);
  }
  return out;
}

// True when an effective ignore line for the machine lock is present:
// literal '.lock', anchored '/.lock', or the '*.lock' glob all ignore
// .gos/.lock; comments and other lines do not.
function gitignoreHasLock(text) {
  return gitignorePatternLines(text).some((line) => line === '.lock' || line === '/.lock' || line === '*.lock');
}

// The pattern lines that touch the named top-level zone directory: the
// first path segment is the zone (bare, '/'-anchored or behind a '**/'
// prefix). Negations are returned too, '!' kept.
function gitignoreZoneLines(text, zone) {
  const re = new RegExp(`^!?/?(?:\\*\\*/)?${zone}(?:/|$)`);
  return gitignorePatternLines(text).filter((line) => re.test(line));
}

// `cur` plus every seed line it lacks, appended in seed order at the end
// of the body; the text is returned unchanged when nothing is missing.
// The .lock line is appended unless an effective lock line exists. A zone
// line is appended only when no existing pattern line touches that zone:
// the last matching line wins in gitignore, so a seed line placed after
// one of the user's own (possibly negating) lines could flip it.
function seedGitignoreLines(cur) {
  const text = String(cur);
  const hasLock = gitignoreHasLock(text);
  const missing = GOSIGNORE_SEED_LINES.filter((seed) => (seed === '.lock'
    ? !hasLock
    : gitignoreZoneLines(text, GOSIGNORE_SEED_ZONES[seed]).length === 0));
  if (!missing.length) return text;
  const body = text === '' || text.endsWith('\n') ? text : `${text}\n`;
  return body + missing.join('\n') + '\n';
}

module.exports = { render, renderLayer, validateCodeowner, validateRepoSlug, inferRepoSlug, seed, renderSelf, SELF_CODEOWNER, SELF_REPO_SLUG, GOSIGNORE_SEED_LINES, GOSIGNORE_SEED_TEXT, GOSIGNORE_SEED_ZONES, gitignoreHasLock, gitignoreZoneLines, seedGitignoreLines };
