// ops/branch-reap — local branch retirement: retire branches whose content
// has already landed in a base ref, keeping a revive ref instead of losing
// them. Two CLI verbs dispatch here: `branch reap` (per-branch verdict JSON
// over every local branch; it never fetches) and `branch close` (the
// trunk-return close behind the task-end loop, driven through the shared
// closeBranches routine below). Verdict per branch, from
// core.judgeBranchLanded: delete (loop-named auto/<id> contained in the
// base by ancestry, or a tip tree equal to the tree of a base commit newer
// than the merge-base — squash and aggregate rebuilds qualify), unused
// (hand-named branch with no commit of its own, kept), manual (content not
// provably contained), keep (exempt, zero mutation: chain/* namespace,
// reaped/* archive, the branch named by --base, every trunk name, the
// recorded or derived auto/<id> branch of a DONE task without
// completed_at, pin-worktrees, checked-out branches). The checkout
// exemption is verb-aware: under reap the root HEAD branch stays keep
// because reap has no switch step; a close verb (same judge core) judges
// the root HEAD branch by content while linked worktrees stay keep under
// both verbs. The --base argument must name a branch: it resolves only to
// refs/heads/<name> or refs/remotes/<remote>/<name>; tags, commit ids and
// dash-leading values refuse outright. Tree evidence is evaluated under
// GIT_NO_REPLACE_OBJECTS=1 so replace refs cannot fake ancestry; the reap
// verb refuses outright on a non-empty refs/replace/ or info/grafts
// instead of judging through a locally rewritten history.
//
// The close verb's contract: a dry run changes no local branch, does no
// checkout and writes no .gos state, and it fetches — the fetch is the dry
// run's own evidence refresh. --apply mutates only git refs plus the
// branch-close intent record under .gos/cache/: it fetches first, refuses
// under a live auto run lock, from a linked worktree, or inside a spawned
// session (the human gate), takes the repo lock after the verdict and
// before the first mutation, re-reads HEAD and the delete-set tips under
// it, fast-forwards the base, switches to it behind a dirty-path gate,
// deletes behind refs/reaped/<branch> revive refs, and prunes only the
// deleted branches' own tracking refs. The verb maps the result status
// onto the exit code: refused exits 1, unknown and partial exit 2, every
// other status exits 0.
//
// The same module exports closeBranches, the shared close routine behind
// the close verb and the loop-side triggers: dry-run and apply walk one
// path — fetch (never through the loop-policy git runner), verdict, then
// on apply the repo lock taken after the verdict and before the first
// mutation, a re-read of HEAD and the delete-set tips under it, the base
// fast-forwarded three ways, a dirty-path-gated switch to the base, the
// deletions with the revive ref first, and the tracking-ref prune of the
// deleted branches only. Every git call of the routine passes the
// close-policy argv filter, runs with hooks neutralized through
// core.hooksPath=/dev/null and rooted at the repo root through -C; a
// denied argv reads as a failed git call. The apply bookkeeping
// keeps the branch-close intent record under
// .gos/cache/branch-close-intent.json: written after the lock and before
// the first mutation, removed once every recorded row is gone or no longer
// reads landed at its recorded sha, and reported (never written) by a dry
// run as the resume count. It returns a result and never exits: unknown
// verdicts and every refusal mutate nothing.
'use strict';

const core = require('../core/index.cjs');
const store = require('./auto/store.cjs');
const delivery = require('./auto/delivery.cjs');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const USAGE = 'gos branch reap [--dry-run|--apply] --base <branch>';

// Every git invocation here runs with object replacement disabled: the
// delete verdict must reflect real repository objects, never a refs/replace
// rewrite of them.
function gitOutNoReplace(argv) {
  const env = Object.assign({}, process.env, { GIT_NO_REPLACE_OBJECTS: '1', LC_ALL: 'C', LANG: 'C' });
  return execFileSync('git', argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, env }).toString();
}

function gitTryNoReplace(argv) {
  try {
    return { ok: true, out: gitOutNoReplace(argv), err: '' };
  } catch (e) {
    return { ok: false, out: '', err: String((e && (e.stderr || e.stdout)) || e.message || '') };
  }
}

function parseReapArgs(args) {
  let mode = null;
  let base = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--dry-run' || a === '--apply') {
      if (mode !== null) core.die(core.t('branchReap.err.modeExclusive', { usage: USAGE }));
      mode = a === '--apply' ? 'apply' : 'dry-run';
    }
    else if (a === '--base') {
      const v = args[i + 1];
      if (v == null || v.startsWith('--')) core.die(core.t('branchReap.err.baseValue', { arg: a, usage: USAGE }));
      base = v;
      i++;
    } else if (a.startsWith('--base=')) {
      base = a.slice('--base='.length);
    } else {
      core.die(core.t('branchReap.err.unknownArg', { arg: a, usage: USAGE }));
    }
  }
  if (mode === null) mode = 'dry-run';
  if (!base) core.die(core.t('branchReap.err.baseRequired', { usage: USAGE }));
  return { mode, base };
}

// Active info/grafts lines: comments and blanks do not count, any other
// line rewrites parentage.
function graftsActive() {
  let text;
  try {
    text = fs.readFileSync(path.join(gitOutNoReplace(['rev-parse', '--absolute-git-dir']).trim(), 'info', 'grafts'), 'utf8');
  } catch {
    return false;
  }
  return text.split('\n').some((l) => l.trim() && !l.trim().startsWith('#'));
}

function replaceRefCount() {
  return gitTryNoReplace(['for-each-ref', 'refs/replace/']).out.split('\n').filter(Boolean).length;
}

// Worktree snapshot for the exemption table: the branch the root worktree
// has checked out, the branches checked out in linked worktrees, the linked
// worktrees sitting detached, and the branches the store's pin-worktrees
// hold. Pin-worktrees are ordinary linked worktrees and appear in the
// porcelain listing; their recorded store entries are probed as well so a
// temporarily unlisted pin (broken prune state) still vetoes deleting
// whatever it has checked out. A failed or unreadable listing returns
// {ok: false} — never an empty set, which would read as "nothing is checked
// out anywhere".
function readWorktrees(gitTry) {
  const res = gitTry(['worktree', 'list', '--porcelain']);
  if (!res.ok) return { ok: false };
  let first = true;
  let cur = null;
  let rootBranch = null;
  const linked = new Set();
  const pinned = new Set();
  const detached = [];
  const flush = () => {
    if (!cur) return;
    if (first) {
      first = false;
      rootBranch = cur.branch;
    } else if (cur.branch) {
      linked.add(cur.branch);
    } else if (cur.detached) {
      detached.push(cur.path);
    }
    cur = null;
  };
  for (const line of res.out.split('\n')) {
    if (line.startsWith('worktree ')) {
      flush();
      cur = { path: line.slice('worktree '.length), branch: null, detached: false };
    } else if (line.startsWith('branch refs/heads/') && cur) {
      cur.branch = line.slice('branch refs/heads/'.length);
    } else if (line === 'detached' && cur) {
      cur.detached = true;
    }
  }
  flush();
  const pins = store.readPins();
  if (pins && pins.ok) {
    for (const rec of Object.values(pins.pins || {})) {
      if (typeof rec.path !== 'string' || !fs.existsSync(rec.path)) continue;
      const b = gitTry(['-C', rec.path, 'branch', '--show-current']);
      if (b.ok && b.out.trim()) pinned.add(b.out.trim());
    }
  }
  return { ok: true, root: rootBranch, linked: [...linked], detached, pinned: [...pinned] };
}

// Branch of the active auto task as the exemption table sees it: the
// recorded work-branch name (decoded from the state's work_branch record)
// or the derived auto/<taskId>, surfaced only for a DONE task — the
// active-task-unarchived exemption keys on a DONE task without
// completed_at, and `gos stage back` out of DONE clears the predicate.
// State is optional evidence, never a hard dependency: a missing file is no
// active task, an unreadable state is {ok: false} and simply means no
// exemption.
function activeTaskBranch(rootDir) {
  let root = null;
  try { root = rootDir || core.currentRootRealpath(); } catch { root = null; }
  if (!root) return { ok: true, branch: null, recordedBranch: null, derivedBranch: null, archived: false };
  const read = core.readStateAtRoot(root, { lenient: true });
  if (!read.ok) return { ok: false };
  if (!read.state) return { ok: true, branch: null, recordedBranch: null, derivedBranch: null, archived: false };
  const s = read.state;
  if (s.current_stage !== 'DONE') {
    return { ok: true, branch: null, recordedBranch: null, derivedBranch: null, archived: false };
  }
  const recorded = s.work_branch && typeof s.work_branch.name === 'string'
    ? core.decodeBranchName(s.work_branch.name)
    : null;
  const id = core.currentTaskId(s);
  const slug = id ? String(id).replace(/[^a-z0-9_-]/gi, '-').replace(/^[-.]+|[-.]+$/g, '') : '';
  const derivedBranch = slug ? `auto/${slug}` : null;
  return {
    ok: true,
    branch: recorded || derivedBranch,
    recordedBranch: recorded || null,
    derivedBranch,
    archived: typeof s.completed_at === 'string' && s.completed_at.length > 0,
  };
}

// Exemption-context builder shared by reap and close: the worktree
// snapshot, the active-task facts and the verb decide which checkout rows
// hold. The recorded branch is decoded by activeTaskBranch with
// decodeBranchName and handed to exemptionReason, so active-task-unarchived
// fires for a recorded hand-named branch under reap too.
function exemptionContext(verb, worktrees, task, baseBranch) {
  return {
    verb,
    checkedOut: worktrees.ok ? worktrees.root : null,
    linkedCheckedOut: new Set(worktrees.ok ? worktrees.linked : []),
    pinnedWorktrees: new Set(worktrees.ok ? worktrees.pinned : []),
    taskBranch: task.ok ? task.derivedBranch : null,
    recordedBranch: task.ok ? task.recordedBranch : null,
    activeTaskUnarchived: task.ok && task.branch != null && !task.archived,
    baseBranch: baseBranch != null ? baseBranch : null,
  };
}

// Exemption table for one branch. Reasons, in precedence order:
// chain-namespace and reaped-namespace (archive namespaces), base-named
// (the branch the --base argument names) and trunk-name (never reaped,
// checked out or not), active-task-unarchived (the recorded or derived
// branch of a DONE task without completed_at), pinned-worktree
// (store pin-worktrees), worktree-checked-out. The checkout row is
// verb-aware: under reap it covers the root HEAD branch and linked
// worktrees; a close verb drops the root HEAD row and judges that branch by
// content while linked worktrees stay keep. The context comes from
// exemptionContext; the recorded branch arrives already decoded.
function exemptionReason(branch, ctx) {
  const c = ctx || {};
  if (branch.startsWith('chain/')) return 'chain-namespace';
  if (branch.startsWith('reaped/')) return 'reaped-namespace';
  if (c.baseBranch != null && branch === c.baseBranch) return 'base-named';
  if (core.isTrunkBranchName(branch)) return 'trunk-name';
  if (c.activeTaskUnarchived) {
    if (c.recordedBranch != null && branch === c.recordedBranch) return 'active-task-unarchived';
    if (c.taskBranch != null && branch === c.taskBranch) return 'active-task-unarchived';
  }
  if (c.pinnedWorktrees && c.pinnedWorktrees.has(branch)) return 'pinned-worktree';
  if (c.verb === 'reap' && c.checkedOut != null && branch === c.checkedOut) return 'worktree-checked-out';
  if (c.linkedCheckedOut && c.linkedCheckedOut.has(branch)) return 'worktree-checked-out';
  return null;
}

// A run lock blocks --apply when its holder could still be alive: a live
// same-host pid (boot-id consistent), or any cross-host holder — this
// machine cannot verify a remote pid, so it fails closed. A dead pid or a
// boot-id mismatch cannot be alive and does not block. A record naming this
// pid blocks only when this process does not hold the run lock itself: the
// in-process marker separates our own acquisition from a forged record.
function liveRunLockHolder() {
  if (store.holdsRunLockInProcess()) return null;
  const rec = store.readRunLock();
  if (!rec) return null;
  if (rec.hostname !== os.hostname()) return rec;
  let boot = null;
  try { boot = fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim(); } catch { /* unavailable */ }
  if (boot && rec.boot_id && boot !== rec.boot_id) return null;
  if (!core.pidAlive(Number(rec.pid))) return null;
  return rec;
}

// One deletion: revive ref first, branch ref second — a crash between the
// two leaves the branch intact (safe direction), never the reverse.
function applyDeletion(branch, sha, gitTry) {
  const tryGit = gitTry || gitTryNoReplace;
  const reapedRef = `refs/reaped/${branch}`;
  const made = tryGit(['update-ref', reapedRef, sha]);
  if (!made.ok) return { ok: false, stage: 'revive', err: made.err, reapedRef };
  const del = tryGit(['update-ref', '-d', `refs/heads/${branch}`]);
  if (!del.ok) return { ok: false, stage: 'delete', err: del.err, reapedRef };
  return { ok: true, reapedRef };
}

function cmdBranch(args) {
  const sub = (args[0] || '').toLowerCase();
  if (sub === 'close') return cmdBranchClose(args.slice(1));
  if (sub !== 'reap') core.die(core.t('branchReap.err.unknownSub', { sub: args[0] || '', usage: `${USAGE} | ${CLOSE_USAGE}` }));
  const opts = parseReapArgs(args.slice(1));
  if (!gitTryNoReplace(['rev-parse', '--is-inside-work-tree']).ok) core.die(core.t('branchReap.err.noRepo'));
  // History-rewrite refusal: tier-1 evidence is only trustworthy on the
  // real object graph.
  const nReplace = replaceRefCount();
  if (nReplace > 0) core.die(core.t('branchReap.err.replaceRefs', { n: nReplace }));
  if (graftsActive()) core.die(core.t('branchReap.err.grafts'));
  // The base argument must name a branch: tags, commit ids, dash-leading
  // values and unresolvable refs refuse before any judgment.
  const baseRef = core.resolveBaseRef(opts.base, gitTryNoReplace);
  if (baseRef.refused === 'baseDash') core.die(core.t('branchReap.err.baseDash', { base: opts.base }));
  if (baseRef.refused === 'baseNotBranch') core.die(core.t('branchReap.err.baseNotBranch', { base: opts.base }));
  if (baseRef.refused) core.die(core.t('branchReap.err.baseMissing', { base: opts.base }));
  const baseShaRes = gitTryNoReplace(['rev-parse', '--verify', `${baseRef.fullRef}^{commit}`]);
  if (!baseShaRes.ok) core.die(core.t('branchReap.err.baseMissing', { base: opts.base }));
  const baseSha = baseShaRes.out.trim();
  if (opts.mode === 'apply') {
    const holder = liveRunLockHolder();
    if (holder) core.die(core.t('branchReap.err.runLockLive', { pid: holder.pid, host: holder.hostname }));
  }
  const worktrees = readWorktrees(gitTryNoReplace);
  const task = activeTaskBranch(core.currentRootRealpath());
  const exemptCtx = exemptionContext('reap', worktrees, task, baseRef.shortName);
  const rows = [];
  const listing = gitOutNoReplace(['for-each-ref', '--format=%(refname:short)%09%(objectname)%09%(committerdate:iso8601)', 'refs/heads/']);
  for (const line of listing.split('\n').filter(Boolean)) {
    const [branch, sha, when] = line.split('\t');
    const row = { branch, sha, lastCommitIso: when || null };
    const exempt = exemptionReason(branch, exemptCtx);
    if (exempt != null) {
      row.action = 'keep';
      row.reason = exempt;
    } else if (!worktrees.ok) {
      // Unreadable git state: unknown verdict, zero mutation (D-131 row).
      row.action = 'keep';
      row.reason = 'unknown';
    } else {
      const judge = core.judgeBranchLanded({ baseSha, branch, sha, gitTry: gitTryNoReplace });
      if (judge.verdict === 'landed') {
        row.action = 'delete';
        row.reason = 'content-landed-in-base';
        row.reapedRef = `refs/reaped/${branch}`;
        row.revive = ['git', 'branch', branch, sha];
      } else if (judge.verdict === 'unused') {
        row.action = 'keep';
        row.reason = 'unused';
      } else if (judge.verdict === 'not-landed') {
        row.action = 'manual';
        row.reason = 'content-not-contained-in-base';
      } else {
        row.action = 'keep';
        row.reason = 'unknown';
      }
    }
    // The reaper's base line is the caller's own --base argument; it never
    // fetches (fetch is close's contract), so the row names the remote the
    // argument rides or the skipped marker.
    row.base_name = baseRef.shortName;
    row.base_source = baseRef.remote ? 'argument' : 'local';
    row.fetch = baseRef.remote || 'skipped';
    rows.push(row);
  }
  let applyFailures = 0;
  if (opts.mode === 'apply') {
    for (const row of rows) {
      if (row.action !== 'delete') continue;
      const r = applyDeletion(row.branch, row.sha, gitTryNoReplace);
      row.applied = r.ok;
      if (!r.ok) {
        applyFailures++;
        row.errorStage = r.stage;
        row.error = String(r.err || '').split('\n').filter(Boolean).slice(0, 3).join(' | ');
      }
    }
  }
  const summary = { delete: 0, manual: 0, keep: 0 };
  for (const r of rows) summary[r.action]++;
  const payload = { mode: opts.mode, base: opts.base, baseSha, summary, branches: rows };
  console.log(JSON.stringify(payload, null, 2));
  if (applyFailures > 0) {
    console.error(core.t('branchReap.apply.errors', { n: applyFailures }));
    process.exitCode = 1;
  }
}

// Tip sha of one ref, or null when the ref does not resolve. The ownership
// check reads HEAD, branch tips and the base commit through this probe only.
function ownershipTipOf(gitTry, ref) {
  const r = gitTry(['rev-parse', '--verify', '--quiet', ref]);
  return r.ok ? r.out.trim() : null;
}

// Guidance key per ownership verdict; 'unknown' splits by cause into
// unknownBase and unknownFetch, chosen at the row sites.
const BRANCH_OWNERSHIP_GUIDANCE = {
  'leftover-landed': 'branchOwnership.leftoverLanded',
  'leftover-unmerged': 'branchOwnership.leftoverUnmerged',
  'base-line': 'branchOwnership.baseLine',
  claimed: 'branchOwnership.claimed',
  kept: 'branchOwnership.kept',
};

// The intent-commit ownership check: which task does the branch underfoot
// belong to, in three steps — record, owner, content. Read-only end to end:
// the caller renders guidanceKey with interpolateOnce over sanitized params
// and decides the refusal, the claim write and the exit. The git runner is
// the loop/commit shape adapted through toGitTry; the fetch runner defaults
// to the user-environment fetch and is replaced by the pinned fetch on the
// loop paths; inside a runner spawn (spawnMarker) the check reads local refs
// only and makes no fetch call. --keep-branch turns an unknown row into a
// kept claim; the per-verdict guidance lives in the branchOwnership.* keys.
function checkBranchOwnership(opts) {
  const o = opts || {};
  const state = o.state && typeof o.state === 'object' && !Array.isArray(o.state) ? o.state : null;
  const gitTry = core.toGitTry(o.gitRunner);
  const fetch = typeof o.fetchRunner === 'function' ? o.fetchRunner : delivery.runUserFetch;
  const keepBranch = !!o.keepBranch;
  const spawnMarker = !!o.spawnMarker;
  const pin = o.pin && typeof o.pin === 'object' && !Array.isArray(o.pin) ? o.pin : null;
  const record = state && state.work_branch && typeof state.work_branch === 'object' && !Array.isArray(state.work_branch)
    ? state.work_branch
    : null;
  const claimBase = record && typeof record.base === 'string' && record.base.trim() ? record.base.trim() : null;
  const fallbackBase = claimBase || core.TRUNK_BRANCH_NAMES[0];

  const row = (verdict, claim, params) => ({
    verdict,
    claim: claim || null,
    guidanceKey: BRANCH_OWNERSHIP_GUIDANCE[verdict],
    params: params || {},
  });
  const keptRow = (claim) => row('kept', claim, claim ? { branch: claim.name, tip: claim.tip || '', base: claim.base || '' } : {});
  const refuseOrKeep = (guidanceKey, params, claim) => (
    keepBranch ? keptRow(claim) : { verdict: 'unknown', claim: null, guidanceKey, params }
  );

  // The check judges the branch underfoot only; an unreadable or detached
  // HEAD reads unknown like any other unreadable fact.
  const headRes = gitTry(['branch', '--show-current']);
  const headBranch = headRes.ok ? headRes.out.trim() : '';
  if (!headBranch) {
    return refuseOrKeep('branchOwnership.unknownBase', { base: fallbackBase });
  }

  // Base line first: the resolver reads refs only and never fetches; a base
  // that resolves nowhere or is ambiguous reads unknown naming the base.
  const baseRes = core.resolveBaseLine({ gitTry, pin, claimBase });
  if (baseRes.refused || !baseRes.baseName) {
    return refuseOrKeep('branchOwnership.unknownBase', { base: fallbackBase });
  }
  if (headBranch === baseRes.baseName) {
    return row('base-line', null, { base: baseRes.baseName });
  }
  const headTip = ownershipTipOf(gitTry, 'HEAD');

  // One fetch per check, in the caller's chosen shape; inside a spawn the
  // local refs are judged as they stand. A failed or drifted fetch counts as
  // the failed-fetch row.
  if (!spawnMarker && baseRes.remote && !baseRes.fetchSkipped) {
    let fetchRes = null;
    try { fetchRes = fetch({ rootDir: o.rootDir, remote: baseRes.remote, baseName: baseRes.baseName }); }
    catch (e) { fetchRes = { ok: false, status: 'git-failed', stderr: String((e && e.message) || e) }; }
    const fetchOk = !!(fetchRes && fetchRes.ok === true && fetchRes.status === 'ok');
    if (!fetchOk) {
      const claim = { name: headBranch, tip: headTip, mode: 'kept', base: baseRes.baseName };
      return refuseOrKeep('branchOwnership.unknownFetch', { remote: baseRes.remote, base: baseRes.baseName }, claim);
    }
  }
  const baseSha = ownershipTipOf(gitTry, `${baseRes.verdictRef}^{commit}`);
  if (!baseSha) {
    const claim = { name: headBranch, tip: headTip, mode: 'kept', base: baseRes.baseName };
    return refuseOrKeep('branchOwnership.unknownBase', { base: baseRes.baseName }, claim);
  }

  // Step 1, record: the branch underfoot is the active task's recorded
  // work_branch. It passes unless its claim-time tip was a commit of the
  // branch's own (differs from the recorded baseTip), the base contains that
  // tip and the current tip has moved on — a landed leftover. A fresh claim
  // (null tip or the base tip) never matches the row.
  const recordedName = record && typeof record.name === 'string' ? core.decodeBranchName(record.name) : null;
  if (recordedName && headBranch === recordedName) {
    const claimTip = record && typeof record.tip === 'string' && record.tip ? record.tip : null;
    const claimBaseTip = record && typeof record.baseTip === 'string' && record.baseTip ? record.baseTip : null;
    const claimWasOwn = claimTip != null && claimBaseTip != null && claimTip !== claimBaseTip;
    const movedOffClaim = headTip != null && claimTip != null && headTip !== claimTip;
    let landedClaim = false;
    if (claimWasOwn && movedOffClaim) {
      const count = gitTry(['rev-list', '--count', `${baseSha}..${claimTip}`]);
      landedClaim = count.ok && Number.parseInt(count.out.trim(), 10) === 0;
    }
    if (landedClaim) {
      return row('leftover-landed', null, { branch: headBranch, base: baseRes.baseName });
    }
    const mode = record.mode === 'kept' ? 'kept' : 'claimed';
    const claim = { name: headBranch, tip: headTip, mode, base: baseRes.baseName, baseTip: baseSha };
    return row('claimed', claim, { branch: headBranch, tip: headTip || '', base: baseRes.baseName });
  }

  // Step 2, owner: another task's loop-named branch, or the previous
  // work_branch carried from the replaced task — one verdict over the
  // landed facts: contained or a tree match reads landed, unmerged reads
  // the checkout guidance, unreadable facts read unknown.
  const taskId = state ? core.currentTaskId(state) : null;
  const ownerNamed = headBranch.startsWith('auto/') && headBranch.length > 'auto/'.length
    && taskId != null && headBranch.slice('auto/'.length) !== String(taskId);
  const prevRec = state && state.previous_work_branch && typeof state.previous_work_branch === 'object'
    && !Array.isArray(state.previous_work_branch)
    ? state.previous_work_branch
    : null;
  const prevNamed = prevRec && typeof prevRec.name === 'string'
    && core.decodeBranchName(prevRec.name) === headBranch;
  if (ownerNamed || prevNamed) {
    const judge = core.judgeBranchLanded({ baseSha, branch: headBranch, sha: headTip, gitTry });
    if (judge.verdict === 'unknown') {
      const claim = { name: headBranch, tip: headTip, mode: 'kept', base: baseRes.baseName };
      return refuseOrKeep('branchOwnership.unknownBase', { base: baseRes.baseName }, claim);
    }
    if (judge.contained || judge.treeLanded) {
      return row('leftover-landed', null, { branch: headBranch, base: baseRes.baseName });
    }
    return row('leftover-unmerged', null, { branch: headBranch, base: baseRes.baseName });
  }

  // Step 3, content: nobody recorded this branch. One verdict with the
  // own-commit floor: a branch whose content already sits in the base as a
  // tree match refuses as a landed leftover; every other branch — including
  // this task's own fresh auto/<id> with zero own commits — is claimed as
  // the work branch with its claim-time tip, the claim-time base tip and
  // the claim mode.
  const judge = core.judgeBranchLanded({ baseSha, branch: headBranch, sha: headTip, gitTry });
  if (judge.verdict === 'unknown') {
    const claim = { name: headBranch, tip: headTip, mode: 'kept', base: baseRes.baseName };
    return refuseOrKeep('branchOwnership.unknownBase', { base: baseRes.baseName }, claim);
  }
  if (judge.treeLanded) {
    return row('leftover-landed', null, { branch: headBranch, base: baseRes.baseName });
  }
  const mode = keepBranch ? 'kept' : 'claimed';
  const claim = { name: headBranch, tip: headTip, mode, base: baseRes.baseName, baseTip: baseSha };
  return row('claimed', claim, { branch: headBranch, tip: headTip || '', base: baseRes.baseName });
}

// ---- the shared close routine: dry-run and apply walk one path ----

// Default evidence runner for a close call without an injected one: rooted
// at the repo root, C-locale git output, object replacement disabled. The
// fetch never runs through this runner — the fetch runner carries its own.
function closeDefaultRunner(root) {
  return (argv) => {
    const env = Object.assign({}, process.env, { GIT_NO_REPLACE_OBJECTS: '1', LC_ALL: 'C', LANG: 'C' });
    return execFileSync('git', ['-C', root, ...argv], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, env }).toString();
  };
}

// The close argv choke: every git call passes the close-policy argv filter,
// runs with hooks neutralized and is rooted at the repo root through a -C
// pair riding after the hooks prefix, so a planted hook can never act on a
// close run and no caller cwd can redirect it. A leading -C pair in the
// callee's own argv rides past the filter, which judges the command word
// on; a denied argv reads as a failed git call and the caller's failure
// handling takes over.
function closeGitTry(gitTry, root) {
  return (argv) => {
    const lead = [];
    let rest = argv;
    if (rest.length >= 2 && rest[0] === '-C') {
      lead.push(rest[0], rest[1]);
      rest = rest.slice(2);
    }
    const gate = core.filterGitArgv(rest, 'close');
    if (!gate.ok) return { ok: false, out: '', err: `argv-filter: ${gate.reason}` };
    return gitTry(['-c', 'core.hooksPath=/dev/null', '-C', root, ...lead, ...rest]);
  };
}

// Tip sha of one ref through the injected reader, or null when the ref does
// not resolve.
function closeTipOf(gitTry, ref) {
  const r = gitTry(['rev-parse', '--verify', '--quiet', ref]);
  return r.ok ? r.out.trim() : null;
}

// First stderr lines through the display-text choke point, for row reasons
// and note params.
function closeErrLine(err) {
  return core.sanitizeDisplayText(String(err || '').split('\n').filter(Boolean).slice(0, 3).join(' | '));
}

// In-progress git operation markers under the git dir: a merge, a rebase or
// a cherry-pick each leave one behind while it runs.
function closeInProgress(gitDir) {
  if (!gitDir) return false;
  return ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'rebase-merge', 'rebase-apply']
    .some((m) => fs.existsSync(path.join(gitDir, m)));
}

// Dirty paths under the root — staged, unstaged and untracked — NUL-parsed
// so quoted and renamed paths survive. Null when git cannot say; the switch
// treats null as blocking.
function closeDirtyPaths(gitTry) {
  const r = gitTry(['status', '--porcelain', '-z']);
  if (!r.ok) return null;
  const out = [];
  const parts = r.out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const rec = parts[i];
    if (!rec || rec.length < 4) continue;
    const xy = rec.slice(0, 2);
    const p = rec.slice(3);
    if (p) out.push(p);
    if (xy[0] === 'R' || xy[0] === 'C') { i += 1; if (parts[i]) out.push(parts[i]); }
  }
  return out;
}

// True when the root itself sits in a linked worktree (its git dir differs
// from the common dir); null when git cannot say.
function closeRootIsLinked(gitTry, root) {
  const gd = gitTry(['rev-parse', '--absolute-git-dir']);
  const cd = gitTry(['rev-parse', '--git-common-dir']);
  if (!gd.ok || !cd.ok) return null;
  const cdRaw = cd.out.trim();
  const cdAbs = path.isAbsolute(cdRaw) ? cdRaw : path.resolve(root, cdRaw);
  try { return fs.realpathSync(gd.out.trim()) !== fs.realpathSync(cdAbs); } catch { return null; }
}

// Local-only commit count for a diverged base row, null when git cannot
// say.
function closeLocalOnlyCount(gitTry, baseSha, localRef) {
  const r = gitTry(['rev-list', '--count', `${baseSha}..${localRef}`]);
  if (!r.ok) return null;
  const n = Number.parseInt(r.out.trim(), 10);
  return Number.isNaN(n) ? null : n;
}

// Schema of the branch-close intent record written on apply.
const CLOSE_INTENT_SCHEMA = 1;

// Path of the branch-close intent record under the project root.
function closeIntentPath(root) {
  return path.join(root, '.gos', 'cache', 'branch-close-intent.json');
}

// Shape of one recorded row: a non-empty branch name and a non-empty sha.
function closeIntentRowOk(row) {
  return row != null && typeof row === 'object' && !Array.isArray(row)
    && typeof row.branch === 'string' && row.branch.length > 0
    && typeof row.sha === 'string' && row.sha.length > 0;
}

// The intent-record reader: an absent file reads no rows; a file that
// fails to parse or breaks the {schema, started_at, base, rows} shape
// reads corrupt with no rows and the caller draws the stderr note.
function closeIntentRead(root) {
  let raw;
  try { raw = fs.readFileSync(closeIntentPath(root), 'utf8'); }
  catch { return { corrupt: false, rows: [] }; }
  let rec;
  try { rec = JSON.parse(raw); } catch { return { corrupt: true, rows: [] }; }
  if (rec == null || typeof rec !== 'object' || Array.isArray(rec) || !Array.isArray(rec.rows)) {
    return { corrupt: true, rows: [] };
  }
  if (!rec.rows.every(closeIntentRowOk)) return { corrupt: true, rows: [] };
  return { corrupt: false, rows: rec.rows.map((r) => ({ branch: r.branch, sha: r.sha })) };
}

// The apply-side record write: the delete set is pinned before the first
// mutation so a kill mid-run leaves the recorded (branch, sha) pairs the
// next run constrains its deletions on.
function closeIntentWrite(root, base, rows, now) {
  core.writeAtomicJson(closeIntentPath(root), {
    schema: CLOSE_INTENT_SCHEMA,
    started_at: now(),
    base,
    rows: rows.map((r) => ({ branch: r.branch, sha: r.sha })),
  });
}

function closeIntentRemove(root) {
  try { fs.unlinkSync(closeIntentPath(root)); } catch { /* already gone */ }
}

// The apply-side settle: every recorded row that is gone, has moved off
// its recorded sha, or no longer reads landed is satisfied; the record is
// removed only when no row still pins a branch that reads landed at its
// recorded sha. A corrupt record is left alone — it was ignored on read.
function closeIntentSettle(root, baseSha, gitTry) {
  const intent = closeIntentRead(root);
  if (intent.corrupt || intent.rows.length === 0) return;
  const settled = intent.rows.every((r) => {
    const tip = closeTipOf(gitTry, `refs/heads/${r.branch}`);
    if (tip == null || tip !== r.sha) return true;
    const judge = core.judgeBranchLanded({ baseSha, branch: r.branch, sha: tip, gitTry });
    return judge.verdict !== 'landed';
  });
  if (settled) closeIntentRemove(root);
}

// Classify a refused fast-forward from git's stderr: dirty-paths with the
// path list, diverged with the local-only commit count, or unknown with the
// raw reason. Every path string passes the display-text choke point.
function closeClassifyFf(err, localRef, baseSha, gitTry) {
  const raw = String(err || '');
  if (/would be overwritten|Your local changes|Please commit your changes|untracked working tree files/i.test(raw)) {
    const paths = raw.split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !/^(error:|fatal:|hint:)/i.test(l)
        && !/would be overwritten|Your local changes|Please commit/i.test(l));
    return { kind: 'refused', classification: 'dirty-paths', paths: paths.map((p) => core.sanitizeDisplayText(p)) };
  }
  if (/not possible to fast-forward|non-fast-forward|diverged/i.test(raw)) {
    return { kind: 'refused', classification: 'diverged', count: closeLocalOnlyCount(gitTry, baseSha, localRef) };
  }
  return { kind: 'refused', classification: 'unknown', reason: closeErrLine(raw) };
}

// The deleted branch's own upstream tracking ref is pruned; no other
// tracking ref is touched.
function closePruneTrackingRef(branch, gitTry) {
  const up = gitTry(['config', '--get', `branch.${branch}.remote`]);
  const merge = gitTry(['config', '--get', `branch.${branch}.merge`]);
  if (!up.ok || !merge.ok) return;
  const remoteName = up.out.trim();
  const mergeRef = merge.out.trim();
  if (!remoteName || remoteName === '.' || !mergeRef.startsWith('refs/heads/')) return;
  const tracking = `refs/remotes/${remoteName}/${mergeRef.slice('refs/heads/'.length)}`;
  if (closeTipOf(gitTry, tracking)) gitTry(['update-ref', '-d', tracking]);
}

// The shared close routine behind the close verb and the loop-side
// triggers. opts: { rootDir, base, mode ('dry-run'|'apply'), scope
// ('sweep'|'underfoot'), branch, gitRunner, fetchRunner, lock, now, state }.
// One path: fetch, verdict over every local branch (sweep) or the branch
// underfoot (underfoot), rows — then on apply the repo lock taken after the
// verdict and before the first mutation, HEAD and the delete-set tips
// re-read under it, the base fast-forwarded three ways, the dirty-path
// gated switch to the base, the deletions with the revive ref first, and
// the tracking-ref prune of the deleted branches only. A refused switch
// turns the branch underfoot pending and drops it while the other deletions
// proceed; a refused fast-forward is a non-fatal row. Returns a result and
// never exits: `unknown` and every refusal mutate nothing. Every git call
// runs through the close argv choke (close-policy filter + neutralized
// hooks) and the apply leg keeps the branch-close intent record under
// .gos/cache/. The loop-policy
// git runner is never handed to a fetch — the fetch runner carries its own
// runner. `now` and `state` are injection seams for callers that drive the
// clock or bring a pre-read state.
function closeBranches(opts) {
  const o = opts || {};
  const mode = o.mode === 'apply' ? 'apply' : 'dry-run';
  const scope = o.scope === 'underfoot' ? 'underfoot' : 'sweep';
  const root = o.rootDir || core.currentRootRealpath() || process.cwd();
  const closeRunner = typeof o.gitRunner === 'function' ? o.gitRunner : closeDefaultRunner(root);
  const rawTry = core.toGitTry((argv) => closeRunner(argv, root));
  const gitTry = closeGitTry(rawTry, root);
  const fetch = typeof o.fetchRunner === 'function' ? o.fetchRunner : delivery.runUserFetch;
  const acquireLock = typeof o.lock === 'function' ? o.lock : core.tryAcquireEdgeLock;
  const now = typeof o.now === 'function' ? o.now : () => new Date().toISOString();

  // The intent record is read once at the start: its rows report as the
  // resume count and pin the sha constraint of a resumed run; a corrupt
  // record draws a stderr note and is ignored.
  const intent = closeIntentRead(root);
  if (intent.corrupt) console.error(core.t('branchClose.intentCorrupt', { path: closeIntentPath(root) }));
  const recorded = new Map(intent.rows.map((r) => [r.branch, r.sha]));

  const result = {
    status: null,
    reason: null,
    mode,
    scope,
    base: typeof o.base === 'string' ? o.base : null,
    deleted: [],
    switched: false,
    pending: [],
    rows: [],
    resumes: intent.rows.length,
  };

  // Active task state: a missing file means no active task; an unreadable
  // one reads unknown before anything else runs.
  const injectedState = o.state && typeof o.state === 'object' && !Array.isArray(o.state) ? o.state : null;
  if (!injectedState) {
    const read = core.readStateAtRoot(root, { lenient: true });
    if (!read.ok) {
      result.status = 'unknown';
      result.reason = 'state-unreadable';
      return result;
    }
  }

  // The base argument must name a branch: tags, commit ids and dash-leading
  // values refuse before any judgment.
  const baseRes = core.resolveBaseRef(o.base, gitTry);
  if (baseRes.refused) {
    result.status = 'refused';
    result.reason = 'base-unresolvable';
    return result;
  }
  const baseName = baseRes.shortName;
  const localRef = `refs/heads/${baseName}`;

  // Worktree snapshot first: an unreadable listing refuses before any
  // judgment — every later step keys on it.
  const worktrees = readWorktrees(gitTry);
  if (!worktrees.ok) {
    result.status = 'refused';
    result.reason = 'worktree-list';
    return result;
  }

  // Apply never runs from a linked worktree: the .gos state is shared.
  if (mode === 'apply' && closeRootIsLinked(gitTry, root) === true) {
    result.status = 'refused';
    result.reason = 'linked-worktree';
    return result;
  }

  // An in-progress merge, rebase or cherry-pick refuses before any
  // mutation, in both modes — no verdict is trustworthy mid-operation.
  const gitDirRes = gitTry(['rev-parse', '--absolute-git-dir']);
  if (closeInProgress(gitDirRes.ok ? gitDirRes.out.trim() : null)) {
    result.status = 'refused';
    result.reason = 'in-progress';
    return result;
  }

  // Fetch remote for the base: a remote spelled in the argument wins, else
  // the branch upstream, else a single remote; two or more remotes carrying
  // the name at different tips refuse as ambiguous.
  let remote = baseRes.remote;
  if (!remote) {
    const up = gitTry(['config', '--get', `branch.${baseName}.remote`]);
    if (up.ok) { const v = up.out.trim(); if (v && v !== '.') remote = v; }
    if (!remote) {
      const remotes = gitTry(['remote']).ok
        ? gitTry(['remote']).out.split('\n').map((l) => l.trim()).filter(Boolean).sort()
        : [];
      const carriers = remotes
        .map((r) => ({ r, sha: closeTipOf(gitTry, `refs/remotes/${r}/${baseName}`) }))
        .filter((c) => c.sha);
      const tips = new Set(carriers.map((c) => c.sha));
      if (carriers.length >= 2 && tips.size >= 2) {
        result.status = 'refused';
        result.reason = 'ambiguous-remote';
        return result;
      }
      if (carriers.length >= 1) remote = carriers[0].r;
      else if (remotes.length === 1) remote = remotes[0];
    }
  }
  const remoteRef = remote ? `refs/remotes/${remote}/${baseName}` : null;

  // One fetch per run through the caller's fetch runner; a failed or
  // drifted fetch reads unknown with zero mutation.
  if (remote) {
    let fetchRes = null;
    try { fetchRes = fetch({ rootDir: root, remote, baseName }); }
    catch (e) { fetchRes = { ok: false, status: 'git-failed', stderr: String((e && e.message) || e) }; }
    if (!(fetchRes && fetchRes.ok === true && fetchRes.status === 'ok')) {
      result.status = 'unknown';
      result.reason = 'fetch-failed';
      return result;
    }
  }
  const baseSha = (remote ? closeTipOf(gitTry, remoteRef) : null) || closeTipOf(gitTry, localRef);
  if (!baseSha) {
    result.status = 'refused';
    result.reason = 'base-unresolvable';
    return result;
  }

  const sanitize = (t) => core.sanitizeDisplayText(t);
  const baseSource = (baseRes.remote || remote) ? 'argument' : 'local';
  const baseFields = () => ({ base_name: baseName, base_source: baseSource, fetch: remote || 'skipped' });

  const task = activeTaskBranch(root);
  const exemptCtx = exemptionContext('close', worktrees, task, baseName);
  const underfoot = worktrees.root || null;

  // Judge targets: every local branch in the sweep, the branch underfoot in
  // the underfoot scope (opts.branch overrides the HEAD read).
  const targets = [];
  if (scope === 'underfoot') {
    const name = typeof o.branch === 'string' && o.branch ? o.branch : underfoot;
    if (!name) {
      result.status = 'unknown';
      result.reason = 'no-branch-underfoot';
      return result;
    }
    targets.push({ branch: name, sha: closeTipOf(gitTry, `refs/heads/${name}`) });
  } else {
    const listing = gitTry(['for-each-ref', '--format=%(refname:short)%09%(objectname)', 'refs/heads/']);
    if (!listing.ok) {
      result.status = 'unknown';
      result.reason = 'branch-list';
      return result;
    }
    for (const line of listing.out.split('\n').filter(Boolean)) {
      const [branch, sha] = line.split('\t');
      targets.push({ branch, sha });
    }
  }

  const rows = [];
  const deleteSet = [];
  for (const t of targets) {
    const row = Object.assign({ branch: sanitize(t.branch), sha: t.sha || null }, baseFields());
    const exempt = exemptionReason(t.branch, exemptCtx);
    if (exempt != null) {
      row.action = 'keep';
      row.reason = exempt;
    } else {
      const judge = core.judgeBranchLanded({ baseSha, branch: t.branch, sha: t.sha, gitTry });
      if (judge.verdict === 'unknown') {
        row.action = 'unknown';
        row.reason = 'judge-unknown';
      } else if (judge.verdict === 'landed') {
        // A recorded row pins its (branch, sha) pair: the deletion only
        // proceeds while the branch still sits at the recorded sha.
        const pinnedSha = recorded.get(t.branch);
        if (pinnedSha != null && pinnedSha !== t.sha) {
          row.action = 'keep';
          row.reason = 'intent-sha-moved';
        } else {
          row.action = 'would_delete';
          row.reason = 'content-landed-in-base';
          deleteSet.push({ branch: t.branch, sha: t.sha, row });
        }
      } else if (judge.verdict === 'unused') {
        row.action = 'unused';
        row.reason = 'unused';
      } else {
        row.action = 'pending';
        row.reason = 'content-not-contained-in-base';
      }
    }
    rows.push(row);
  }
  result.rows = rows;
  const hadCandidates = deleteSet.length > 0;
  let unknownRow = rows.some((r) => r.action === 'unknown');

  // A missing local base reads its own row; the ref-only fetch creates it.
  const localBaseMissing = !closeTipOf(gitTry, localRef);
  if (remote && localBaseMissing) {
    rows.push(Object.assign({
      branch: sanitize(baseName),
      sha: null,
      action: 'would_create_base',
      reason: 'base-missing',
      note: 'branchClose.baseMissing',
      params: { base: baseName, ref: remoteRef || '' },
    }, baseFields()));
  }

  // Where the local base sits decides the fast-forward form: the ref-only
  // fetch when it is checked out nowhere (creating it when missing), merge
  // --ff-only in the root worktree, a skip with a row note in a linked or
  // pinned worktree.
  const baseInRoot = worktrees.root === baseName;
  const baseLinked = worktrees.linked.includes(baseName) || worktrees.pinned.includes(baseName);
  const ffPlan = (() => {
    if (!remote) return { kind: 'none' };
    if (localBaseMissing) return { kind: 'create' };
    if (baseLinked) return { kind: 'skipped' };
    const anc = gitTry(['merge-base', '--is-ancestor', closeTipOf(gitTry, localRef), baseSha]);
    if (anc.ok) return { kind: 'ok' };
    return { kind: 'refused', classification: 'diverged', count: closeLocalOnlyCount(gitTry, baseSha, localRef) };
  })();

  // The base fast-forward facts land on every row; the create row carries
  // its own action and, after a creation, the base_created marker.
  const attachFf = (ff) => {
    for (const row of rows) {
      if (ff.kind === 'none') continue;
      row.base_fast_forward = ff.kind === 'ok' ? 'ok'
        : (ff.kind === 'created' || ff.kind === 'create') ? 'created'
          : ff.kind === 'skipped' ? 'skipped' : 'refused';
      if (ff.kind === 'skipped') {
        row.note = 'branchClose.ffSkipped';
        row.params = { base: baseName };
      } else if (ff.kind === 'refused') {
        row.ff_class = ff.classification;
        if (ff.classification === 'diverged') {
          row.note = 'branchClose.ffDiverged';
          row.params = { base: baseName, ref: remoteRef || '', n: ff.count == null ? '?' : String(ff.count) };
        } else if (ff.classification === 'dirty-paths') {
          row.note = 'branchClose.ffDirty';
          row.params = { base: baseName, paths: (ff.paths || []).join(', ') };
        } else {
          row.note = 'branchClose.ffUnknown';
          row.params = { base: baseName, reason: ff.reason || '' };
        }
      }
    }
    const baseRow = rows.find((r) => r.action === 'would_create_base');
    if (baseRow && ff.kind === 'created') {
      baseRow.base_created = true;
      baseRow.note = 'branchClose.baseCreated';
    }
  };

  const pendingNames = [];
  const deleted = [];
  let ff = ffPlan;
  let applyRan = false;

  if (mode === 'apply' && !unknownRow) {
    // The lock lands after the verdict and before the first mutation; a
    // held lock reads refused with zero mutation.
    const got = acquireLock();
    if (!got || got.ok !== true) {
      attachFf(ffPlan);
      result.status = 'refused';
      result.reason = 'lock-held';
      return result;
    }

    // HEAD and the delete-set tips are re-read under the lock; a change
    // turns the touched rows unknown and nothing mutates.
    const headRes = gitTry(['branch', '--show-current']);
    const headNow = headRes.ok ? headRes.out.trim() : '';
    if (underfoot && headNow !== underfoot) {
      const uRow = rows.find((r) => r.branch === sanitize(underfoot));
      if (uRow) {
        uRow.action = 'unknown';
        uRow.reason = 'head-moved';
        uRow.note = 'branchClose.headMoved';
        uRow.params = { branch: sanitize(underfoot) };
      }
      unknownRow = true;
    }
    for (const d of deleteSet) {
      const fresh = closeTipOf(gitTry, `refs/heads/${d.branch}`);
      if (fresh !== d.sha) {
        d.row.action = 'unknown';
        d.row.reason = 'tip-moved';
        d.row.note = 'branchClose.tipMoved';
        d.row.params = { branch: sanitize(d.branch) };
        unknownRow = true;
      }
    }
    if (unknownRow) {
      attachFf(ffPlan);
      result.status = 'unknown';
      result.reason = 'changed-under-lock';
      return result;
    }
    if (closeInProgress(gitDirRes.ok ? gitDirRes.out.trim() : null)) {
      attachFf(ffPlan);
      result.status = 'refused';
      result.reason = 'in-progress';
      return result;
    }

    // The intent record lands after the lock and before the first
    // mutation, pinning this run's delete set for a resumed run.
    if (deleteSet.length > 0) closeIntentWrite(root, baseName, deleteSet, now);

    // Fast-forward the base three ways; a classified refusal stays a
    // non-fatal row, an unrecognized one reads unknown and stops.
    if (ffPlan.kind === 'create' || (ffPlan.kind === 'ok' && !baseInRoot)) {
      const r = gitTry(['fetch', '.', `${remoteRef}:${localRef}`]);
      ff = r.ok ? { kind: ffPlan.kind === 'create' ? 'created' : 'ok' } : closeClassifyFf(r.err, localRef, baseSha, gitTry);
    } else if (ffPlan.kind === 'ok') {
      const r = gitTry(['merge', '--ff-only', remoteRef]);
      ff = r.ok ? { kind: 'ok' } : closeClassifyFf(r.err, localRef, baseSha, gitTry);
    } else {
      ff = ffPlan;
    }
    if (ff.kind === 'refused' && ff.classification === 'unknown') {
      attachFf(ff);
      result.status = 'unknown';
      result.reason = 'fast-forward';
      return result;
    }
    applyRan = true;
  }

  // The switch gates on the branch underfoot being in this run's delete
  // set. Dirty paths are intersected with the branch-to-base change set in
  // both modes; a blocked or refused switch turns that branch pending and
  // drops it while the other deletions proceed.
  const underfootIdx = underfoot ? deleteSet.findIndex((d) => d.branch === underfoot) : -1;
  if (underfootIdx !== -1 && !unknownRow) {
    const entry = deleteSet[underfootIdx];
    const dirty = closeDirtyPaths(gitTry);
    const changed = gitTry(['diff', '--name-only', entry.sha, baseSha]);
    const changedPaths = changed.ok ? changed.out.split('\n').map((l) => l.trim()).filter(Boolean) : null;
    const dirtySet = dirty == null ? null : new Set(dirty);
    const intersect = dirtySet && changedPaths ? changedPaths.filter((p) => dirtySet.has(p)) : null;
    const dropUnderfoot = (noteKey, params) => {
      entry.row.action = 'pending';
      entry.row.reason = 'switch-blocked';
      entry.row.note = noteKey;
      entry.row.params = params;
      deleteSet.splice(underfootIdx, 1);
      pendingNames.push(entry.branch);
    };
    if (intersect == null) {
      dropUnderfoot('branchClose.switchDirty', { base: baseName, paths: '' });
    } else if (intersect.length > 0) {
      dropUnderfoot('branchClose.switchDirty', { base: baseName, paths: intersect.map((p) => sanitize(p)).join(', ') });
    } else if (applyRan) {
      const co = gitTry(['checkout', baseName]);
      if (co.ok) {
        result.switched = true;
      } else {
        dropUnderfoot('branchClose.switchRefused', { base: baseName, reason: closeErrLine(co.err) });
      }
    }
  }

  // Delete the landed branches with the revive ref first, then prune only
  // the tracking ref of each deleted branch.
  if (applyRan) {
    for (const d of deleteSet) {
      const r = applyDeletion(d.branch, d.sha, gitTry);
      if (r.ok) {
        d.row.action = 'applied';
        d.row.applied = true;
        deleted.push(d.branch);
      } else {
        d.row.applied = false;
        d.row.errorStage = r.stage;
        d.row.error = closeErrLine(r.err);
        d.row.note = 'branchClose.deleteFailed';
        d.row.params = { branch: sanitize(d.branch), stage: r.stage, reason: d.row.error };
        pendingNames.push(d.branch);
      }
    }
    for (const name of deleted) closePruneTrackingRef(name, gitTry);
    closeIntentSettle(root, baseSha, gitTry);
  }

  attachFf(ff);
  if (unknownRow) result.status = 'unknown';
  else if (!hadCandidates) result.status = 'not-landed';
  else if (mode === 'dry-run') result.status = 'landed';
  else result.status = pendingNames.length > 0 ? 'partial' : 'landed';
  result.pending = pendingNames;
  result.deleted = deleted;
  return result;
}

// ---- the close verb: command surface over closeBranches ----

const CLOSE_USAGE = 'gos branch close [--dry-run|--apply] --base <branch> [--json]';

// closeBranches result.reason → the branchClose.* key the close verb renders
// on a refused run. Unknown-status reasons stay on the result alone — the
// JSON body and the human summary line already carry them.
const CLOSE_REFUSAL_KEYS = {
  'base-unresolvable': 'branchClose.refusal.base',
  'worktree-list': 'branchClose.refusal.worktreeList',
  'linked-worktree': 'branchClose.err.linkedWorktree',
  'in-progress': 'branchClose.refusal.inProgress',
  'ambiguous-remote': 'branchClose.refusal.ambiguousRemote',
  'lock-held': 'branchClose.refusal.lockHeld',
};

function parseCloseArgs(args) {
  let mode = null;
  let base = null;
  let json = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--dry-run' || a === '--apply') {
      if (mode !== null) core.die(core.t('branchClose.err.modeExclusive', { usage: CLOSE_USAGE }));
      mode = a === '--apply' ? 'apply' : 'dry-run';
    } else if (a === '--base') {
      const v = args[i + 1];
      if (v == null) core.die(core.t('branchClose.err.baseValue', { usage: CLOSE_USAGE }));
      if (v.startsWith('-')) core.die(core.t('branchClose.err.baseDash', { base: v }));
      base = v;
      i++;
    } else if (a.startsWith('--base=')) {
      const v = a.slice('--base='.length);
      if (v.startsWith('-')) core.die(core.t('branchClose.err.baseDash', { base: v }));
      base = v;
    } else if (a === '--json') {
      json = true;
    } else {
      core.die(core.t('branchClose.err.unknownArg', { arg: a, usage: CLOSE_USAGE }));
    }
  }
  if (mode === null) mode = 'dry-run';
  if (!base) core.die(core.t('branchClose.err.baseRequired', { usage: CLOSE_USAGE }));
  return { mode, base, json };
}

// Human rendering of one result row: action, branch, reason, and a rendered
// note key when the row carries one.
function printCloseRow(row) {
  let line = `  ${row.action}  ${row.branch}`;
  if (row.reason) line += ` — ${row.reason}`;
  if (row.note) line += ` — ${core.interpolateOnce(core.t(row.note), row.params || {})}`;
  console.log(line);
}

function printCloseResult(result) {
  let head = `branch close (${result.mode}) base=${result.base || '?'} status=${result.status}`;
  if (result.reason) head += ` reason=${result.reason}`;
  if (result.resumes > 0) head += ` resumes=${result.resumes}`;
  if (result.deleted.length > 0) head += ` deleted=${result.deleted.map((n) => core.sanitizeDisplayText(n)).join(',')}`;
  if (result.pending.length > 0) head += ` pending=${result.pending.map((n) => core.sanitizeDisplayText(n)).join(',')}`;
  console.log(head);
  for (const row of result.rows) printCloseRow(row);
}

// The `gos branch close` verb: parse, resolve the root, read the state
// leniently, refuse --apply from a linked worktree, gate --apply on the
// human gate (before any lock), then walk closeBranches with scope sweep.
// Exit mapping over the result vocabulary: refused 1, unknown and partial
// 2, every other status 0. --json prints the result object (rows included);
// the human form renders a summary line plus one line per row.
function cmdBranchClose(args) {
  const opts = parseCloseArgs(args);
  const root = core.currentRootRealpath() || process.cwd();
  const read = core.readStateAtRoot(root, { lenient: true });
  if (opts.mode === 'apply' && core.inLinkedWorktree()) {
    core.die(core.t('branchClose.err.linkedWorktree', { path: root }));
  }
  if (opts.mode === 'apply') core.humanGateGuard('branch');
  const result = closeBranches({
    rootDir: root,
    base: opts.base,
    mode: opts.mode,
    scope: 'sweep',
    state: read.ok ? read.state : null,
  });
  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    printCloseResult(result);
  }
  if (result.status === 'refused') {
    const key = CLOSE_REFUSAL_KEYS[result.reason];
    if (key) console.error(core.t(key, { base: result.base || '' }));
    process.exitCode = 1;
  } else if (result.status === 'unknown' || result.status === 'partial') {
    process.exitCode = 2;
  } else {
    process.exitCode = 0;
  }
}

module.exports = { cmdBranch, cmdBranchClose, readWorktrees, exemptionReason, exemptionContext, activeTaskBranch, checkBranchOwnership, closeBranches };
