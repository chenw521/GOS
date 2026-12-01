// ops/branch-reap — local branch reaping: retire branches whose content has
// already landed in a base ref, keeping a revive ref instead of losing them.
// Verdict per branch, from core.judgeBranchLanded: delete (loop-named
// auto/<id> contained in the base by ancestry, or a tip tree equal to the
// tree of a base commit newer than the merge-base — squash and aggregate
// rebuilds qualify), unused (hand-named branch with no commit of its own,
// kept), manual (content not provably contained), keep (exempt, zero
// mutation: chain/* namespace, reaped/* archive, the branch named by --base,
// every trunk name, the recorded or derived auto/<id> branch of a DONE task
// without completed_at, pin-worktrees, checked-out branches). The checkout
// exemption is verb-aware: under reap the root HEAD branch stays keep
// because reap has no switch step; a close verb (same judge core) judges the
// root HEAD branch by content while linked worktrees stay keep under both
// verbs. The --base argument must name a branch: it resolves only to
// refs/heads/<name> or refs/remotes/<remote>/<name>; tags, commit ids and
// dash-leading values refuse outright. Every row carries base_name,
// base_source and fetch. Tree evidence is evaluated under
// GIT_NO_REPLACE_OBJECTS=1 so replace refs cannot fake ancestry; a non-empty
// refs/replace/ or info/grafts refuses outright instead of judging through a
// locally rewritten history. Dispatched read-class like push: dry-run never
// mutates anything, --apply mutates only git refs (never .gos state), and
// the live-run-lock guard refuses to reap under a running auto runner.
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
  return execFileSync('git', argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env }).toString();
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

// Exemption table for one branch. Reasons, in precedence order:
// chain-namespace and reaped-namespace (archive namespaces), base-named
// (the branch the --base argument names) and trunk-name (never reaped,
// checked out or not), active-task-unarchived (the recorded or derived
// branch of a DONE task without completed_at), pinned-worktree
// (store pin-worktrees), worktree-checked-out. The checkout row is
// verb-aware: under reap it covers the root HEAD branch and linked
// worktrees; a close verb drops the root HEAD row and judges that branch by
// content while linked worktrees stay keep. recordedBranch is supplied by
// the caller (close decodes the claim itself); this reaper derives
// auto/<id> only.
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
// boot-id mismatch cannot be alive and does not block.
function liveRunLockHolder() {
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
function applyDeletion(branch, sha) {
  const reapedRef = `refs/reaped/${branch}`;
  const made = gitTryNoReplace(['update-ref', reapedRef, sha]);
  if (!made.ok) return { ok: false, stage: 'revive', err: made.err, reapedRef };
  const del = gitTryNoReplace(['update-ref', '-d', `refs/heads/${branch}`]);
  if (!del.ok) return { ok: false, stage: 'delete', err: del.err, reapedRef };
  return { ok: true, reapedRef };
}

function cmdBranch(args) {
  const sub = (args[0] || '').toLowerCase();
  if (sub !== 'reap') core.die(core.t('branchReap.err.unknownSub', { sub: args[0] || '', usage: USAGE }));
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
  const exemptCtx = {
    verb: 'reap',
    checkedOut: worktrees.ok ? worktrees.root : null,
    linkedCheckedOut: new Set(worktrees.ok ? worktrees.linked : []),
    pinnedWorktrees: new Set(worktrees.ok ? worktrees.pinned : []),
    taskBranch: task.ok ? task.derivedBranch : null,
    recordedBranch: task.ok ? task.recordedBranch : null,
    activeTaskUnarchived: task.ok && task.branch != null && !task.archived,
    baseBranch: baseRef.shortName,
  };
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
      const r = applyDeletion(row.branch, row.sha);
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
    const claim = { name: headBranch, tip: headTip, mode, base: baseRes.baseName };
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
  // the work branch with its claim-time tip and claim mode.
  const judge = core.judgeBranchLanded({ baseSha, branch: headBranch, sha: headTip, gitTry });
  if (judge.verdict === 'unknown') {
    const claim = { name: headBranch, tip: headTip, mode: 'kept', base: baseRes.baseName };
    return refuseOrKeep('branchOwnership.unknownBase', { base: baseRes.baseName }, claim);
  }
  if (judge.treeLanded) {
    return row('leftover-landed', null, { branch: headBranch, base: baseRes.baseName });
  }
  const mode = keepBranch ? 'kept' : 'claimed';
  const claim = { name: headBranch, tip: headTip, mode, base: baseRes.baseName };
  return row('claimed', claim, { branch: headBranch, tip: headTip || '', base: baseRes.baseName });
}

module.exports = { cmdBranch, readWorktrees, exemptionReason, activeTaskBranch, checkBranchOwnership };
