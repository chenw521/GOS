// core/gitprobe.cjs — fail-closed git probing primitives ( ; / ):
// clone-resume's tracked-flip gate refuses whenever git truth cannot be
// established. isTracked answers `true` (assume tracked) on ANY git failure
// (rc!=0, stderr chatter on rc=0, spawn exception, poisoned GIT_INDEX_FILE /
// GIT_DIR env, not-a-repo cwd) and caches the failure marker for callers to
// report via lastFailure(). Healthy verdict = ls-files --cached UNION
// cat-file -e HEAD:<rel> (TOCTOU-safe: files `git rm --cached`'d stay tracked
// through the HEAD blob leg). ignoredSet = one `status --porcelain -uall
// --ignored=matching` call (failure → empty set, the conservative direction).
// canonicalRepoRel = realpath + case guard → repo-relative form. Probes run in
// the caller's cwd (the worktree under inspection); node stdlib only.
// Require rule: sibling requires only (same directory).
// Judge-side primitives for the branch reaper family: toGitTry adapts loop
// and commit runner shapes onto the {ok, out, err} reader every judge
// function takes, gitTryAt runs that reader against an explicit root with
// hooks neutralized, resolveBaseRef validates the --base argument down to a
// branch ref, resolveBaseLine walks the base-name and fetch-remote ladders
// (pure, pin passed in, reader injected), and judgeBranchLanded evaluates
// the landed verdict table. All evidence legs run under
// GIT_NO_REPLACE_OBJECTS=1 so replace refs cannot fake ancestry.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const fsio = require('./fsio.cjs');

// cat-file rc!=0 stderr shapes that are CLEAN negatives (path simply absent
// from HEAD, or HEAD unborn — nothing can be tracked through HEAD there), not
// git breakage. Three phrasings seen across git versions (2.34 "Not a valid
// object name", classic "does not exist in", 2.55+ "exists on disk, but not
// in"); anchored at `fatal:` so genuine breakage text never matches.
const HEAD_NEGATIVE_RE = /^fatal: (?:Not a valid object name|path '.*' does not exist in|path '.*' exists on disk, but not in) /;

let _failure = null;   // cached fail-closed marker; null while every probe is healthy
let _toplevel;         // realpath'd `rev-parse --show-toplevel`, cached (undefined = not probed)
let _indexSet;         // { exact: Set<string>, lower: Map<lowercase, path> }, cached

function lastFailure() { return _failure; }

function fail(marker) {
  _failure = fsio.sanitizeEcho(marker) || 'git probe failed';
  return _failure;
}

// Adversarial-env pre-flight (before any spawn): GOS never sets these itself,
// so a caller environment that does is exactly the shape the gate must refuse
// (/dev/null index devices, dead GIT_DIR paths, ...). Plausible values pass
// through and git itself remains the judge.
function envPoison() {
  const idx = process.env.GIT_INDEX_FILE;
  if (idx) {
    try { if (!fs.statSync(idx).isFile()) return `GIT_INDEX_FILE not a regular file: ${idx}`; }
    catch { return `GIT_INDEX_FILE unusable: ${idx}`; }
  }
  const gd = process.env.GIT_DIR;
  if (gd) {
    try { if (!fs.statSync(gd).isDirectory()) return `GIT_DIR not a directory: ${gd}`; }
    catch { return `GIT_DIR unusable: ${gd}`; }
  }
  return null;
}

// One git invocation with fail-closed triage. Returns { ok, out, negative } —
// ok=false with negative=true means a caller-expected clean negative stderr
// (`negativeRe`) that must NOT poison the failure cache.
function git(args, opts) {
  const o = opts || {};
  const poison = envPoison();
  if (poison) { fail(poison); return { ok: false, out: '' }; }
  let r = null;
  try {
    r = spawnSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    fail(`git ${args[0]} exception: ${e && e.message}`);
    return { ok: false, out: '' };
  }
  const err = String((r && r.stderr) || '').trim();
  if (!r.error && o.negativeRe && o.negativeRe.test(err) && (r.status !== 0 || err)) {
    return { ok: false, negative: true, out: String(r.stdout || '') };
  }
  if (r.error) { fail(`git ${args[0]} spawn error: ${r.error.message}`); return { ok: false, out: '' }; }
  if (r.status !== 0) { fail(`git ${args[0]} rc=${r.status}${err ? ': ' + err : ''}`); return { ok: false, out: '' }; }
  if (err) { fail(`git ${args[0]} stderr on success: ${err}`); return { ok: false, out: '' }; }
  return { ok: true, out: String(r.stdout || '') };
}

function toplevelReal() {
  if (_failure) return null;
  if (_toplevel !== undefined) return _toplevel;
  const r = git(['rev-parse', '--show-toplevel']);
  const s = r.ok ? r.out.trim() : '';
  if (!s) { _toplevel = null; if (!_failure) fail('git rev-parse --show-toplevel: empty output'); return null; }
  try { _toplevel = fs.realpathSync(s); } catch { _toplevel = s; }
  return _toplevel;
}

// Cached ls-files --cached universe (raw -z paths, quotepath off). null once
// anything has failed — never guess from a partial read.
function indexSet() {
  if (_failure) return null;
  if (_indexSet) return _indexSet;
  const r = git(['-c', 'core.quotepath=off', 'ls-files', '--cached', '-z']);
  if (!r.ok) return null;
  const exact = new Set();
  const lower = new Map();
  for (const p of r.out.split('\0')) {
    if (!p) continue;
    exact.add(p);
    if (!lower.has(p.toLowerCase())) lower.set(p.toLowerCase(), p);
  }
  _indexSet = { exact, lower };
  return _indexSet;
}

// Absolute input → repo-relative spelling against the realpath'd toplevel,
// with a case-insensitive retry (macOS /users vs /Users prefix honesty).
// undefined = outside the worktree with git healthy (definitively untracked).
// No disk access: the file may be gone from the worktree yet alive in the
// index/HEAD (TOCTOU).
function toRepoRel(raw, top) {
  if (!path.isAbsolute(raw)) return path.normalize(raw).split(path.sep).join('/');
  if (raw === top) return '';
  if (raw.startsWith(top + path.sep)) return raw.slice(top.length + 1);
  const lt = top.toLowerCase();
  const lr = raw.toLowerCase();
  if (lr === lt) return '';
  if (lr.startsWith(lt + path.sep)) return raw.slice(top.length + 1);
  return undefined;
}

function isTracked(file) {
  if (_failure) return true;   // cached fail-closed short-circuit
  const raw = String(file == null ? '' : file).trim();
  if (!raw) { fail('isTracked: empty path'); return true; }
  let rel;
  if (path.isAbsolute(raw)) {
    const top = toplevelReal();
    if (_failure || !top) return true;
    rel = toRepoRel(raw, top);
    if (rel === undefined) return false;   // outside the worktree, git healthy
  } else {
    rel = toRepoRel(raw, '');
  }
  const set = indexSet();
  if (_failure || !set) return true;
  if (set.exact.has(rel)) return true;
 // Case-collision doubt (fail-closed bias, mirrors fsio honesty): a
  // differently-cased index twin that exists on disk counts as tracked.
  if (set.lower.has(rel.toLowerCase())) {
    const top = toplevelReal();
    if (_failure || !top) return true;
    if (fsio.diskHasCaseVariant(top, rel)) return true;
  }
  // TOCTOU leg: the index can lag HEAD (`git rm --cached` between commits) —
  // the HEAD blob is the durable truth for clone-resume.
  const cf = git(['cat-file', '-e', `HEAD:${rel}`], { negativeRe: HEAD_NEGATIVE_RE });
  if (cf.ok) return true;
  return _failure != null;   // clean negative → genuinely untracked
}

function ignoredSet() {
  const out = new Set();
  if (_failure) return out;   // fail-closed: declare nothing ignored
  const r = git(['-c', 'core.quotepath=off', 'status', '--porcelain', '-uall', '--ignored=matching', '-z']);
  if (!r.ok) return out;
  const parts = r.out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const rec = parts[i];
    if (!rec) continue;
    const xy = rec.slice(0, 2);
    if (xy === '!!') out.add(rec.slice(3));
    if (xy[0] === 'R' || xy[0] === 'C') i++;   // rename/copy: skip the NUL-joined orig path
  }
  return out;
}

// Tracked-under-prefix enumeration ( gate flip-reconcile leg): the sorted
// tracked path set under a repo-relative prefix ('.gos/' — the same set
// `git ls-files -z -- .gos` returns, quotepath off), served from the cached
// index universe with no second spawn. null when git truth is unavailable
// (fail-closed marker cached — callers must refuse, never guess a subset).
function trackedUnder(prefix) {
  if (_failure) return null;
  const set = indexSet();
  if (_failure || !set) return null;
  const raw = String(prefix == null ? '' : prefix);
  if (!raw) return [...set.exact].sort();
  const pfx = raw.endsWith('/') ? raw : raw + '/';
  return [...set.exact].filter((p) => p.startsWith(pfx)).sort();
}

function canonicalRepoRel(p) {
  const raw = String(p == null ? '' : p).trim();
  if (!raw) return null;
  let real;
  try { real = fs.realpathSync(raw); }   // on-disk case + symlink truth
  catch { return null; }                 // ENOENT etc: per-input miss, no cache poison
  if (_failure) return null;
  const top = toplevelReal();
  if (_failure || !top) return null;
  const rel = toRepoRel(real, top);
  if (rel === undefined || rel == null) return null;   // outside the worktree
  return rel;
}

// ---------- judge-side primitives (branch reaper family) ----------

// Argument prefix that keeps local hooks out of every judge invocation.
const HOOKS_NEUTRAL_PREFIX = Object.freeze(['-c', 'core.hooksPath=/dev/null']);

// Adapt a git runner onto the {ok, out, err} reader every judge function
// takes. Two runner shapes are accepted: the loop runner shape (a spawnSync
// result: {status, stdout, stderr}) and the commit runner shape (the raw
// output as a Buffer or string, failure signalled by a throw). Any other
// result reads as a failure — the reader never guesses success.
function toGitTry(runner) {
  return (args) => {
    let r;
    try { r = runner(args); }
    catch (e) { return { ok: false, out: '', err: String((e && e.message) || e) }; }
    if (r == null) return { ok: false, out: '', err: 'git runner returned nothing' };
    if (typeof r === 'string') return { ok: true, out: r, err: '' };
    if (Buffer.isBuffer(r)) return { ok: true, out: r.toString('utf8'), err: '' };
    if (typeof r === 'object') {
      const out = String(r.stdout == null ? '' : r.stdout);
      const err = String(r.stderr == null ? '' : r.stderr);
      if (r.error) return { ok: false, out, err: String(r.error.message || r.error) };
      if (typeof r.status !== 'number') return { ok: false, out, err: 'git runner returned no exit status' };
      if (r.status !== 0) return { ok: false, out, err: err || `exit ${r.status}` };
      return { ok: true, out, err };
    }
    return { ok: false, out: '', err: 'git runner returned an unusable result' };
  };
}

// Reader factory for callers outside ops: one {ok, out, err} per argv,
// rooted at rootDir, with local hooks neutralized, object replacement
// disabled and C-locale output so evidence parsing never meets a
// translated git.
function gitTryAt(rootDir) {
  return (args) => {
    let r;
    try {
      r = spawnSync('git', [...HOOKS_NEUTRAL_PREFIX, ...(Array.isArray(args) ? args : [])], {
        encoding: 'utf8',
        cwd: rootDir,
        env: Object.assign({}, process.env, { GIT_NO_REPLACE_OBJECTS: '1', LC_ALL: 'C', LANG: 'C' }),
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 64 * 1024 * 1024,
      });
    } catch (e) {
      return { ok: false, out: '', err: String((e && e.message) || e) };
    }
    const out = String((r && r.stdout) || '');
    const err = String((r && r.stderr) || '').trim();
    if (!r || r.error) return { ok: false, out, err: (r && r.error && r.error.message) || 'git spawn failed' };
    if (r.status !== 0) return { ok: false, out, err: err || `exit ${r.status}` };
    return { ok: true, out, err };
  };
}

// Full-ref candidate spellings for a --base branch name, most specific
// first. A literal refs/heads or refs/remotes spelling wins outright; a
// remote/name argument tries the remote-tracking form before the local
// branch of the same name; a bare name is a local branch.
function branchRefCandidates(arg) {
  if (arg.startsWith('refs/heads/')) {
    return [{ fullRef: arg, remote: null, shortName: arg.slice('refs/heads/'.length) }];
  }
  if (arg.startsWith('refs/remotes/')) {
    const tail = arg.slice('refs/remotes/'.length);
    const i = tail.indexOf('/');
    if (i <= 0 || i === tail.length - 1) return [];
    return [{ fullRef: arg, remote: tail.slice(0, i), shortName: tail.slice(i + 1) }];
  }
  if (arg.includes('/')) {
    const i = arg.indexOf('/');
    return [
      { fullRef: `refs/remotes/${arg}`, remote: arg.slice(0, i), shortName: arg.slice(i + 1) },
      { fullRef: `refs/heads/${arg}`, remote: null, shortName: arg },
    ];
  }
  return [{ fullRef: `refs/heads/${arg}`, remote: null, shortName: arg }];
}

// Validate and resolve the --base argument down to a branch ref. A
// dash-leading value (the --base= form skips the parser's value check) and
// an empty or missing value refuse outright; only refs/heads/<name> or
// refs/remotes/<remote>/<name> resolve; a tag or commit id (resolvable as
// an object, not a branch ref) and a value resolving nowhere refuse with
// their own marker. Returns {ok, fullRef, remote, shortName} or
// {refused: 'baseDash' | 'baseNotBranch' | 'baseMissing'}.
function resolveBaseRef(baseArg, gitTry) {
  const raw = typeof baseArg === 'string' ? baseArg.trim() : '';
  if (raw.startsWith('-')) return { refused: 'baseDash' };
  if (!raw) return { refused: 'baseNotBranch' };
  for (const cand of branchRefCandidates(raw)) {
    if (gitTry(['rev-parse', '--verify', '--quiet', `${cand.fullRef}^{commit}`]).ok) {
      return { ok: true, fullRef: cand.fullRef, remote: cand.remote, shortName: cand.shortName };
    }
  }
  if (gitTry(['rev-parse', '--verify', '--quiet', `${raw}^{commit}`]).ok) return { refused: 'baseNotBranch' };
  return { refused: 'baseMissing' };
}

// Existence probe returning the tip sha or null.
function refTip(gitTry, ref) {
  const r = gitTry(['rev-parse', '--verify', '--quiet', ref]);
  return r.ok ? r.out.trim() : null;
}

function listRemotes(gitTry) {
  const r = gitTry(['remote']);
  if (!r.ok) return [];
  return r.out.split('\n').map((l) => l.trim()).filter(Boolean).sort();
}

// Resolve one bare branch name of the ladder against local and
// remote-tracking refs. localOnly restricts the rung to the local branch
// (the default trunk rung); every other rung also accepts a tracking ref.
// A name two or more remotes carry at different tips is refused — the base
// line itself is ambiguous, not merely unfetchable.
function resolveBaseName(gitTry, remotes, remoteFor, name, source, localOnly) {
  const carriers = [];
  for (const r of remotes) {
    const sha = refTip(gitTry, `refs/remotes/${r}/${name}`);
    if (sha) carriers.push({ remote: r, ref: `refs/remotes/${r}/${name}`, sha });
  }
  const localRef = `refs/heads/${name}`;
  const localSha = refTip(gitTry, localRef);
  let remote = remoteFor(name);
  let remoteRef = remote ? `refs/remotes/${remote}/${name}` : null;
  let remoteSha = remoteRef ? refTip(gitTry, remoteRef) : null;
  if (!remoteSha && carriers.length >= 1) {
    remote = carriers[0].remote;
    remoteRef = carriers[0].ref;
    remoteSha = carriers[0].sha;
  }
  const fires = localOnly ? !!localSha : !!(localSha || remoteSha);
  if (!fires) return null;
  const tips = new Set(carriers.map((c) => c.sha));
  if (carriers.length >= 2 && tips.size >= 2) return { refused: 'ambiguous-remote' };
  return {
    baseName: name,
    // No fetch remote means the base line is purely local (D-131 ladder).
    baseSource: remote == null ? 'local' : source,
    remote: remote || null,
    remoteRef: remote ? remoteRef : null,
    localRef,
    verdictRef: remoteSha ? remoteRef : (localSha ? localRef : null),
    fetchSkipped: remote == null,
  };
}

// Base line resolver for the branch reaper family: pure, the pin passed in,
// the git reader injected. Base name ladder: the pinned base, else the base
// name recorded with the work_branch claim, else each trunk name, else the
// branch refs/remotes/<remote>/HEAD points at, else the remote default
// branch stored in the pin. Fetch remote ladder: the pinned remote, else
// the prefix of the base name, else the upstream of the named local branch,
// else the single remote, else none — with none there is no fetch, and the
// result reads fetchSkipped with base_source local. No fetching happens
// here: the resolver reads refs only and marks whether a fetch applies.
// Returns {baseName, baseSource, remote, remoteRef, localRef, verdictRef,
// fetchSkipped}; a name two remotes carry at different tips returns
// {refused: 'ambiguous-remote'}; a rung that resolves nowhere reports
// baseSource naming the first rung that had a candidate and a null
// verdictRef.
function resolveBaseLine(opts) {
  const o = opts || {};
  const gitTry = o.gitTry;
  const pin = o.pin && typeof o.pin === 'object' && !Array.isArray(o.pin) ? o.pin : null;
  const claimBase = typeof o.claimBase === 'string' && o.claimBase.trim() ? o.claimBase.trim() : null;
  const preferRemoteTracking = !!o.preferRemoteTracking;
  const pinBase = pin && typeof pin.base === 'string' && pin.base.trim() ? pin.base.trim() : null;
  const pinDefault = pin && typeof pin.defaultBranch === 'string' && pin.defaultBranch.trim() ? pin.defaultBranch.trim() : null;
  const pinRemote = pin && typeof pin.remote === 'string' && pin.remote.trim() ? pin.remote.trim() : null;
  const remotes = listRemotes(gitTry);

  const remoteFor = (name) => {
    if (pinRemote) return pinRemote;
    if (name && name.includes('/')) {
      const p = name.slice(0, name.indexOf('/'));
      if (remotes.includes(p)) return p;
    }
    if (name && !name.includes('/')) {
      const up = gitTry(['config', '--get', `branch.${name}.remote`]);
      if (up.ok) {
        const v = up.out.trim();
        if (v && v !== '.') return v;
      }
    }
    if (remotes.length === 1) return remotes[0];
    return null;
  };

  // preferRemoteTracking trunk leg: the first trunk name that resolves as
  // a remote-tracking ref, else fall back to the local trunk below.
  if (preferRemoteTracking) {
    for (const name of lazyTrunkNames()) {
      const carriers = [];
      for (const r of remotes) {
        const sha = refTip(gitTry, `refs/remotes/${r}/${name}`);
        if (sha) carriers.push({ remote: r, ref: `refs/remotes/${r}/${name}`, sha });
      }
      const tips = new Set(carriers.map((c) => c.sha));
      if (carriers.length >= 2 && tips.size >= 2) return { refused: 'ambiguous-remote' };
      if (carriers.length >= 1) {
        const remote = remoteFor(name) || carriers[0].remote;
        const remoteRef = `refs/remotes/${remote}/${name}`;
        const remoteSha = refTip(gitTry, remoteRef) || (carriers.find((c) => c.remote === remote) || carriers[0]).sha;
        return {
          baseName: name,
          baseSource: remote == null ? 'local' : 'trunk',
          remote: remote || null,
          remoteRef: remote ? remoteRef : null,
          localRef: `refs/heads/${name}`,
          verdictRef: remoteSha ? remoteRef : null,
          fetchSkipped: remote == null,
        };
      }
    }
  }

  const walk = (name, source, localOnly) => resolveBaseName(gitTry, remotes, remoteFor, name, source, localOnly);
  if (pinBase) {
    const r = walk(pinBase, 'pin', false);
    if (r) return r;
  }
  if (claimBase) {
    const r = walk(claimBase, 'claim', false);
    if (r) return r;
  }
  for (const name of lazyTrunkNames()) {
    const r = walk(name, 'trunk', true);
    if (r) return r;
  }
  const headRemote = remoteFor(null);
  if (headRemote) {
    const sym = gitTry(['symbolic-ref', '--short', `refs/remotes/${headRemote}/HEAD`]);
    if (sym.ok) {
      const out = sym.out.trim();
      const prefix = `${headRemote}/`;
      if (out.startsWith(prefix) && out.length > prefix.length) {
        const r = walk(out.slice(prefix.length), 'remote-head', false);
        if (r) return r;
      }
    }
  }
  if (pinDefault) {
    const r = walk(pinDefault, 'pin-default', false);
    if (r) return r;
  }
  const failedRemote = remoteFor(pinBase || claimBase || null);
  return {
    baseName: null,
    baseSource: pinBase ? 'pin' : (claimBase ? 'claim' : 'trunk'),
    remote: failedRemote || null,
    remoteRef: null,
    localRef: null,
    verdictRef: null,
    fetchSkipped: failedRemote == null,
  };
}

// The trunk list's single home is core/state.cjs; state requires this
// module, so the list is read lazily at call time to keep the sibling
// require cycle load-safe.
function lazyTrunkNames() {
  // eslint-disable-next-line global-require
  return require('./state.cjs').TRUNK_BRANCH_NAMES;
}

// Landed verdict for one branch against one base commit (D-131 table).
// Facts first: contained (rev-list --count <base>..<tip> is zero),
// ownCommits (that count — callers needing the own-commit floor read it
// greater than zero before they refuse), treeLanded (the tip tree equals
// the tree of a base commit newer than the merge-base, from
// `git log --format=%T <base> ^<tip>`). Verdict: landed when contained and
// loop-named (branch matches auto/<id>, the id derived from the name),
// unused when contained and hand-named, landed on a tree match,
// not-landed otherwise, unknown on a failed git call. Evidence runs under
// the injected reader — callers pass one built over
// GIT_NO_REPLACE_OBJECTS=1 so replace refs cannot fake ancestry.
function judgeBranchLanded({ baseSha, branch, sha, gitTry }) {
  const base = typeof baseSha === 'string' ? baseSha.trim() : '';
  const tip = typeof sha === 'string' ? sha.trim() : '';
  const name = typeof branch === 'string' ? branch : '';
  const loopNamed = name.startsWith('auto/') && name.length > 'auto/'.length;
  const countRes = gitTry(['rev-list', '--count', `${base}..${tip}`]);
  if (!countRes.ok) return { contained: null, ownCommits: null, treeLanded: null, verdict: 'unknown' };
  const ownCommits = Number.parseInt(countRes.out.trim(), 10);
  const contained = ownCommits === 0;
  if (contained) {
    return { contained: true, ownCommits, treeLanded: false, verdict: loopNamed ? 'landed' : 'unused' };
  }
  const tipTree = gitTry(['rev-parse', '--verify', '--quiet', `${tip}^{tree}`]);
  const trees = gitTry(['log', '--format=%T', base, `^${tip}`]);
  if (!tipTree.ok || !trees.ok) {
    return { contained, ownCommits, treeLanded: null, verdict: 'unknown' };
  }
  const newerBaseTrees = new Set(trees.out.split('\n').map((l) => l.trim()).filter(Boolean));
  const treeLanded = newerBaseTrees.has(tipTree.out.trim());
  return { contained, ownCommits, treeLanded, verdict: treeLanded ? 'landed' : 'not-landed' };
}

module.exports = { isTracked, ignoredSet, canonicalRepoRel, trackedUnder, lastFailure, HEAD_NEGATIVE_RE, toGitTry, gitTryAt, resolveBaseRef, resolveBaseLine, judgeBranchLanded };
