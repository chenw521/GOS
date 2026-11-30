# Plan: Branch close loop

> **Date**: 2026-11-30 | **Based on spec**: .gos/task/4e2d4799/spec.md

Task ids in this plan (T1 to T20) are plan tasks. Spec truths are written
"truth Tn" and test files are written "section TNN".

## Decision Inventory

- [x] D-115: one close routine behind several triggers → T15, T16, T18
- [x] D-116: `gos branch close`, sweep, dry-run default, `--base` required → T6, T11, T16
- [x] D-117: close routine exported from branch-reap.cjs → T11, T14, T16, T20
- [x] D-118 (superseded): the start guard became the loop-start backstop → T12
- [x] D-119 (superseded): remind-only withdrawn; hint and command stay for manual merges → T16, T18
- [x] D-120: automatic close on the loop paths → T12, T16
- [x] D-121: archive, merge, close; a landed branch takes no stage commit → T9
- [x] D-122 (superseded by D-140): the watch became the DONE verdict → T12
- [x] D-123: base-named and trunk-name exemptions; `--base` names a branch → T1, T6
- [x] D-124: landing hints decided by state, asserted per branch → T2, T18
- [x] D-130: dedicated read-only fetch verified against the pin → T3, T5, T7, T13
- [x] D-131: loop triggers retire the branch underfoot; `unused` → T6, T15
- [x] D-132: root HEAD judged by content; linked worktrees keep the exemption → T6, T11
- [x] D-133: base line from the pin, else the trunk names → T1, T3, T6, T12, T19
- [x] D-134: ownership check at `gos commit intent` → T4, T8, T10, T17, T19
- [x] D-135: one DONE verdict, never waits, `closed` run status → T4, T15, T18
- [x] D-138: one path for dry-run and apply, step contract, lock on apply → T5, T6, T11, T14, T16
- [x] D-140: four triggers → T8, T10, T12, T15

## Requirement Claims

- [x] R-01: branch close loop → T10, T16

## Patterns to Follow

- Build entry: run `node bin/gos.cjs gate semantic` before the first wave.
- Sections T46 and T102 are expected red from Wave 1 until T20 lands: the
  function-count pins and the frozen-line pins move once, at aggregation. No
  task before T20 edits them or their whitelist, and a filtered section run
  during BUILD excludes them.
- New function names are globally unique and requires are never
  destructured. The names assigned below are the only names a task may add;
  run `node bin/gos.cjs gate codemap` before any full-suite run.
- Every new user-facing string is a locale key present in
  `bin/lib/core/locales/en.cjs` and `zh.cjs`; zh strings carry commands as
  `{cmd:<name>}` placeholders, never as literal command tokens. A key family
  is created by the task that first renders it.
- Git runners come in three shapes. `judgeBranchLanded` and
  `resolveBaseLine` take a `gitTry` reader (`{ ok, out, err }`). T6 adds two
  readers to core: `toGitTry(runner)` wraps the loop runner
  (`{ status, stdout, stderr }`) and the commit runner (a Buffer, a string or
  a throw), and `gitTryAt(rootDir)` runs git with the hooks prefix and
  `LC_ALL=C` for callers outside ops, such as nav.
- Branch names, paths and git reasons printed by the routine, by the guard
  and by the hints pass through `sanitizeDisplayText` (T2); hint text is
  rendered with `interpolateOnce`.
- Section style follows `test/sections/T121-branch-reap.test.sh`: own
  `tNNN_*` helpers, `PASS`/`FAIL` counters, `[ "$FAIL" -eq 0 ]` on the last
  line, a per-case sandbox under `$TESTBASE` with its own `HOME` and
  `XDG_DATA_HOME`. `assert_contains` is `grep -q` (a regex): use a `grep -qF`
  helper for strings with brackets.
- Sections run strictly one at a time. Executors never commit; the main
  session commits after wave aggregation with a clean index.
- Comments and strings are English and carry no decision anchors.

## Execution Waves

No two tasks of one wave share a file.

### Wave 1 (no dependencies)

#### T1: One trunk name list in core, root-aware state read
- **Covers**: D-123, D-133
- **Files**: bin/lib/core/state.cjs, bin/lib/ops/auto/loop.cjs, bin/lib/nav/status.cjs, bin/lib/ops/push.cjs, bin/lib/ops/auto/delivery-publish.cjs, test/sections/T138-branch-close.test.sh
- **Read first**: bin/lib/ops/auto/loop.cjs:67 and :1119 and the export at :2483; bin/lib/nav/status.cjs:88-98; bin/lib/ops/push.cjs:160-172 and :236-255; bin/lib/ops/auto/delivery-publish.cjs:37, :139, :302; bin/lib/core/state.cjs:283-368 and :1337-1347; test/sections/T121-branch-reap.test.sh:1-110
- **Approach**: add `TRUNK_BRANCH_NAMES = Object.freeze(['main', 'master'])` and `isTrunkBranchName(name)` to core/state.cjs beside `COMMANDS`, and `PUSH_TARGET_BRANCH = 'main'` to push.cjs (the push target stays `main`: `cmdPush` converges the local branch against `origin/main`). Replace the local list in loop.cjs (the const and its export go; the consumer at :1119 calls `core.isTrunkBranchName`), the two trunk comparisons at status.cjs:92 and push.cjs:241 (the push test compares with `PUSH_TARGET_BRANCH`), the two range literals at status.cjs:94-95 (the first trunk name that exists locally builds the range) and `DEFAULT_BASE_BRANCH` in delivery-publish.cjs (the publish base defaults to the first trunk name when no base is passed; `main` stays first, so behavior is unchanged). Add `readStateAtRoot(root, opts)` to core/state.cjs: it reads `<root>/.gos/state.json` through the validation of `readState`; with `opts.lenient` a missing file returns `{ ok: true, state: null }` (no active task), a readable one returns `{ ok: true, state }` or `{ ok: false, reason }` with `reason` among `unparsable`, `not-an-object`, `invalid` and `future-schema`, catching the parse error and the null root that the plain reader dies on; `readState` becomes a call to it with the default root and keeps its exits. Declare the `--base` flag of `gos auto on` in the `auto` registry entry (the flag is read by T3). Create section T138 as a PR-tier file (`#!/usr/bin/env bash`, `# gos-map:none`, no tier marker) with `t138_*` helpers copied in shape from `t121_*` and a `t138_grep` helper; its first case block asserts the single definition and the lenient read.
- **Done when**: `grep -rn "TRUNK_BRANCHES\|DEFAULT_BASE_BRANCH" bin/ | wc -l` prints 0; `grep -rnE "\['main', 'master'\]" bin/ | wc -l` prints 1; `grep -rnE "(===|!==) '(main|master)'" bin/ | wc -l` prints 0; `grep -rnE "'(main|master)\.\.HEAD'" bin/ | wc -l` prints 0; section T138 passes with `bash test/run-sections.sh T138`, including a case where a state file holding `null` and a state file holding invalid JSON both return `{ ok: false }` from the lenient read while the plain read still exits non-zero; sections T121, T104, T14 and T94 still pass
- **Depends on**: none

#### T2: Text choke point and single-pass interpolation
- **Covers**: D-124
- **Files**: bin/lib/core/fsio.cjs, bin/lib/core/i18n.cjs, test/sections/T74-i18n.test.sh
- **Read first**: bin/lib/core/fsio.cjs:123-125 and :162-170; bin/lib/core/sanitize.cjs:15-49; bin/lib/core/i18n.cjs:60-80; test/sections/T74-i18n.test.sh:150-198
- **Approach**: `sanitizeDisplayText(text, maxCp = 200)` in core/fsio.cjs: cast to string; strip OSC sequences (`ESC ] ... BEL or ESC \`), CSI sequences, a bare ESC, every C0 and C1 control character (a newline becomes a space) and the bidi marks U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069; collapse runs of spaces; cut at `maxCp` codepoints with a trailing ellipsis. `interpolateOnce(template, params)` in core/i18n.cjs: `{cmd:<name>}` tokens resolve first against the registry rule of `resolveCmdPlaceholders`; then one `replace` pass over `{name}` tokens; an inserted value is never scanned again; an unknown token stays as written. The existing `interpolate` and `sanitizeEcho` are not changed.
- **Done when**: section T74 gains a node-heredoc block asserting that `sanitizeDisplayText` strips `\x1b[31m`, `\x1b]0;t\x07` and `\u202E`, turns a newline into a space and cuts at 200 codepoints, and that `interpolateOnce('{a}|{b}|{cmd:branch}', { a: '{b}', b: 'X' })` equals `{b}|X|gos branch`; `bash test/run-sections.sh T74` passes; `grep -c "function sanitizeDisplayText" bin/lib/core/fsio.cjs` prints 1 and `grep -c "function interpolateOnce" bin/lib/core/i18n.cjs` prints 1
- **Depends on**: none

#### T3: Fetch pin record and `gos auto on --base`
- **Covers**: D-130, D-133
- **Files**: bin/lib/ops/auto/delivery.cjs, bin/lib/ops/auto/cli.cjs, bin/lib/core/locales/en.cjs, bin/lib/core/locales/zh.cjs, test/sections/T105-auto-depth.test.sh
- **Read first**: bin/lib/ops/auto/delivery.cjs:185-322; bin/lib/ops/auto/cli.cjs:183-311; bin/lib/core/locales/en.cjs:476-480 and :672; test/sections/T105-auto-depth.test.sh:457-556
- **Approach**: a pin record `fetch-pin.json` in the store root, separate from `delivery-baseline.json` (whose push wiring stays deferred). `captureFetchPin({ rootDir, gitRunner, base, lsRemoteRunner })` in delivery.cjs records the remote (the prefix of a `remote/name` base, else the single remote, else `origin`), the base name (the `--base` value, else the remote default branch from one `ls-remote --symref <url> HEAD` run through `lsRemoteRunner` under `privilegedGitEnv`, `GIT_TERMINAL_PROMPT=0` and a 60 second timeout, else the first trunk name), `carriedOnRemote` (the remote advertises the base), the remote URL, the fixed key set as name and value pairs (`git config --local --name-only --list`, kept for every `credential.*`, `core.sshCommand`, `core.gitProxy`, `core.askPass`, `http.proxy`, `http.<url>.*`, `url.*.insteadOf`, `url.*.pushInsteadOf`, `protocol.*.allow`, `include`, `includeIf.*`, `core.fsmonitor`, `core.alternateRefsCommand`, and `url`, `pushurl`, `proxy`, `mirror`, `uploadpack`, `receivepack`, `vcs` of the pinned remote), the pinned credential helper and `hooksSha256` from `hooksFingerprint(rootDir, hooksDir)`. `writeFetchPin(pin, rootDir)` validates the shape and writes atomically; `loadFetchPin(rootDir)` returns a typed failure (`no-data-home`, `no-pin`, `corrupt-pin`); `verifyFetchPin(pinned, current)` compares the remote URL, every recorded key and the hooks sha and never the remote head. `cmdAutoOn` gains `--base <branch>` (a dash-leading value is refused) and writes the pin after the store create; an unknown flag still dies.
- **Done when**: section T105 gains a block asserting that `gos auto on --base develop` writes the pin with base `develop`, `carriedOnRemote` true, the remote, the URL, the fixed key set as name and value pairs and the hooks sha, that `gos auto on --base=--x` exits 1, that a base the remote does not carry records `carriedOnRemote` false, and that `verifyFetchPin` reports a changed `remote.origin.uploadpack` as drift and ignores an unrelated config key; the en and zh usage strings name `--base`; `bash test/run-sections.sh T105` and `bash test/run-sections.sh T74` pass
- **Depends on**: none

### Wave 2 (depends on Wave 1)

#### T4: Carry helper, branch-name codec, `stage back` from DONE
- **Covers**: D-134, D-135
- **Files**: bin/lib/core/state.cjs, bin/lib/task/init.cjs, bin/lib/knowledge/phase.cjs, bin/lib/task/stage.cjs, test/sections/T139-branch-ownership.test.sh, test/sections/T112-completed-at-cure.test.sh
- **Read first**: bin/lib/core/state.cjs:283-368 and :1064-1081; bin/lib/task/init.cjs:74-127 and :137-159; bin/lib/knowledge/phase.cjs:222-270; bin/lib/task/stage.cjs; test/sections/T112-completed-at-cure.test.sh:1-40
- **Approach**: in core/state.cjs add `encodeBranchName(name)` (`encodeURIComponent`; an empty name is refused), `decodeBranchName(encoded)` (`decodeURIComponent` in a try block; a throw or a re-encode mismatch returns null) and the record shape `work_branch = { name, tip, mode, base, baseTip }` with the encoded name, the claim-time sha or null, the mode `claimed` or `kept`, the base name recorded with the claim or null, and the base tip at claim time or null. `validateState` calls `validateWorkBranchRecord` on `work_branch` and `previous_work_branch`, so a name that does not decode makes the state invalid. `carryWorkBranchRecord(prev, fresh)` copies `prev.work_branch`, else `prev.previous_work_branch`, into `fresh.previous_work_branch` whenever either exists, at any stage; init.cjs calls it before the new state is written; its presence check of the active task reads the previous state through the lenient read: an unreadable state without `--force` exits 1 naming the reason, `init --force` can replace a state whose record does not decode, and the carry helper drops a record that fails `validateWorkBranchRecord`; phase.cjs calls it before `writeState(fresh)`. `stage back` deletes `completed_at` whenever it leaves DONE. Create section T139 as a PR-tier file with `t139_*` helpers.
- **Done when**: section T139 passes with cases for the codec (a non-ASCII name, a name with a raw percent sign, a name with a slash), the carry across a replaced task at INTENT and at BUILD, across two consecutive `init --force` calls and across a `phase claim`, and the invalid read of a state whose `work_branch.name` is `%zz`, which `init --force` replaces and does not carry; section T112 gains a case where `gos stage back verify` from an archived DONE clears `completed_at` and passes; `grep -c "carryWorkBranchRecord" bin/lib/core/state.cjs bin/lib/task/init.cjs bin/lib/knowledge/phase.cjs` prints at least 1 for each file
- **Depends on**: T1

#### T5: Loop git runner choke point and the shared argv filter
- **Covers**: D-130, D-138
- **Files**: bin/lib/ops/auto/loop.cjs, bin/lib/core/fsio.cjs, test/sections/T104-auto-core.test.sh
- **Read first**: bin/lib/ops/auto/loop.cjs:356-358, :879, :1120-1124; bin/lib/ops/auto/delivery.cjs:377-390; test/sections/T104-auto-core.test.sh:94-180
- **Approach**: `filterGitArgv(argv, policy)` in core/fsio.cjs returns `{ ok, reason }`. Policy `loop` admits the read-only verbs, `checkout [-b] <branch>` without a force flag, `worktree prune`, and `fetch` in one shape only: exactly `[fetch, ., <full-ref>:<full-ref>]` with no leading plus, no option and full ref names on both sides; everything else is denied by default, `push`, `pull`, `clone`, `ls-remote`, `submodule`, `remote update`, `remote prune`, `reset`, `stash` and `clean` included. Policy `close` admits the read-only verbs (`rev-parse`, `rev-list`, `log`, `merge-base`, `diff`, `status`, `show`, `worktree list`, `for-each-ref`, `branch --show-current`, `symbolic-ref`, `config` with a `--get`, `--get-all` or `--local --name-only --list` form, `remote` alone and `remote get-url <name>`), the ref-only fetch shape, the pinned fetch shape `[fetch, --no-recurse-submodules, <remote>, +refs/heads/<base>:refs/remotes/<remote>/<base>]`, `checkout` without `-f`, `-m`, `--force` or `--autostash`, `merge --ff-only <ref>`, `update-ref refs/reaped/<name> <sha>`, `update-ref -d refs/heads/<name>` and `update-ref -d refs/remotes/<remote>/<name>`, and rejects `reset`, `stash`, `clean`, `pull` and `branch -d` or `-D`. `chokedGitRunner(runner)` prefixes `-c core.hooksPath=/dev/null`, pins `LC_ALL=C` and `LANG=C`, and returns `{ status: 1, stderr }` without spawning when the filter denies; the loop applies it to `opts.gitRunner || loopGitRunner` for its own calls, so an injected runner is wrapped too, while `publishLeg` hands the leg the raw runner: the leg's baseline verification runs `ls-remote` by design and its pin wiring is the deferred idea. The argv spies of T104 that match a leading verb are adjusted to the prefixed argv in this task.
- **Done when**: section T104 gains cases where an injected `gitRunner` spy sees every argv start with `-c core.hooksPath=/dev/null` across a fixture run, a planted executable `.git/hooks/post-checkout` is not run by `ensureWorkBranch`, and `filterGitArgv` rejects `[fetch, ., +refs/heads/main:refs/remotes/origin/main]`, `[fetch, ., --prune, refs/heads/main:refs/remotes/origin/main]` and `[fetch, origin]` under both policies, `[push, origin, main]` and `[remote, update]` under `loop`, and `[reset, --hard]`, `[stash]`, `[clean, -fd]`, `[pull]`, `[branch, -D, x]`, `[checkout, -f, main]` under `close` while admitting `[fetch, ., refs/heads/main:refs/remotes/origin/main]`, `[fetch, --no-recurse-submodules, origin, +refs/heads/main:refs/remotes/origin/main]`, `[checkout, main]`, `[merge, --ff-only, origin/main]`, `[update-ref, -d, refs/heads/x]`, `[update-ref, -d, refs/remotes/origin/x]`, `[worktree, list, --porcelain]`, `[remote, get-url, origin]`, and, under `loop`, `[checkout, -b, auto/x]` and `[worktree, prune]`; the publish-leg cases of the section still pass with their `ls-remote` stub on the leg's runner; `bash test/run-sections.sh T104` passes
- **Depends on**: T1, T2

#### T6: Reaper judge side: base argument, resolver ladder, landed verdict, exemptions
- **Covers**: D-116, D-123, D-131, D-132, D-133, D-138
- **Files**: bin/lib/ops/branch-reap.cjs, bin/lib/core/gitprobe.cjs, bin/lib/core/locales/en.cjs, bin/lib/core/locales/zh.cjs, test/sections/T121-branch-reap.test.sh, test/sections/T138-branch-close.test.sh
- **Read first**: bin/lib/ops/branch-reap.cjs (whole file); bin/lib/core/gitprobe.cjs:1-100; spec.md sections "Base resolution" and "Landed verdict" and the D-123 and D-132 cards; test/sections/T121-branch-reap.test.sh:137-289
- **Approach**:
  - `toGitTry(runner)` and `gitTryAt(rootDir)` in core/gitprobe.cjs: the first adapts the loop runner shape and the commit runner shape (a Buffer, a string or a throw) to the `{ ok, out, err }` reader every judge function takes; the second runs git with the hooks prefix and `LC_ALL=C` for callers outside ops.
  - `resolveBaseRef(baseArg, gitTry)` refuses a missing, empty or dash-leading value in both `--base X` and `--base=X` forms and resolves only `refs/heads/X` or `refs/remotes/<remote>/X`; a tag or a commit sha is refused with guidance. It returns `{ fullRef, remote, shortName }`; the two refusals are the keys `branchReap.err.baseNotBranch` and `branchReap.err.baseDash` in both catalogs.
  - `resolveBaseLine(opts)` in core/gitprobe.cjs is pure with the pin passed in and a `gitTry` reader injected. Base name ladder: the pinned base, else the base name recorded with the claim, else each trunk name, else `refs/remotes/<remote>/HEAD`, else the remote default branch stored in the pin; with `opts.preferRemoteTracking` the trunk rung takes the first trunk name that resolves as a remote-tracking ref and falls back to the local trunk. Fetch remote ladder: the pinned remote, else the prefix of the base argument, else the upstream of the named local branch, else the single remote, else none. It returns `{ baseName, baseSource, remote, remoteRef, localRef, verdictRef, fetchSkipped }`; a name that two remotes carry with different tips returns `{ refused: 'ambiguous-remote' }`.
  - `judgeBranchLanded({ baseSha, branch, sha, gitTry })` returns facts and a verdict: `contained` (`rev-list --count <base>..<tip>` is zero), `ownCommits` (that count), `treeLanded` (the tip tree equals the tree of a base commit newer than the merge-base, from `git log --format=%T <base> ^<tip>`), and the verdict of the spec's table: `landed` when contained and loop-named, `unused` when contained and hand-named, `landed` on a tree match, `not-landed` otherwise, `unknown` on a failed git call. Callers that need the own-commit floor (T8, T9) read `ownCommits` greater than zero before they refuse. Every row carries `base_source`.
  - `readWorktrees(gitTry)` keeps the store pin-worktree probe of `worktreeBranches` and returns `{ ok, root, linked, detached, pinned }`; a failed or unreadable listing returns `{ ok: false }`, never an empty set.
  - `exemptionReason(branch, { verb, checkedOut, linkedCheckedOut, taskBranch, activeTaskUnarchived, recordedBranch })` returns `base-named`, `trunk-name`, `active-task-unarchived` (the recorded or derived branch of a DONE task without `completed_at`), `chain-namespace`, `reaped-namespace`, `pinned-worktree` or `worktree-checked-out`; the checkout row applies to the root HEAD under `reap` and to linked worktrees only under `close`. The recorded branch is supplied by the caller (T8 decodes it); this task derives `auto/<id>` only.
  - `activeTaskBranch(rootDir)` reads the state through `readStateAtRoot(core.currentRootRealpath(), { lenient: true })`, treats a missing file as no active task, returns `{ ok: false }` when the state is unreadable and `{ branch, archived }` otherwise.
  - `reap` keeps its recorded contract and also refuses a `--base` that is not a branch.
- **Done when**: section T121 gains cases where reap never returns `delete` for the branch named by `--base` nor for `main` and `master`, checked out or not, run from a non-base branch; a DONE state with `completed_at` reads `delete` for `auto/<id>`; a hand-named branch with no commit of its own reads `unused`; `--base <tag>` and `--base=--apply` exit 1 with guidance; the `main: keep` expectation at :274, the frozen action set at :257 and the header contract match the verb-aware rule. Section T138 gains cases for ancestry zero, a squash merge whose tree equals a newer base commit, a change and its revert, an unreadable base, the five ladder steps with `base_source` per step (including `fetch: skipped` and `base_source: local` in a repository without a remote), the two-remote refusal and `preferRemoteTracking`. `bash test/run-sections.sh T121` and `bash test/run-sections.sh T138` pass
- **Depends on**: T1, T3

#### T7: Two read-only fetch primitives
- **Covers**: D-130
- **Files**: bin/lib/ops/auto/delivery.cjs, test/sections/T105-auto-depth.test.sh
- **Read first**: bin/lib/ops/auto/delivery.cjs:377-462; the T3 pin functions; spec.md "Network (D-130)" and constraint C3; test/sections/T105-auto-depth.test.sh:457-556
- **Approach**: `runUserFetch({ rootDir, remote, baseName, runner, timeoutMs })` is the fetch of the command-line forms, in the user's own environment: argv `privilegedGitArgs` plus `fetch --no-recurse-submodules <remote> +refs/heads/<base>:refs/remotes/<remote>/<base>`, env with `GIT_TERMINAL_PROMPT=0`, a timeout of 60000 ms at most, the same result shape, never exits. `runPinnedFetch({ rootDir, remote, baseName, pin, runner, timeoutMs })` is the loop's fetch and returns `{ ok, status, reason, stdout, stderr }`. Pre-flight: no pin reads `unknown: no-pin`; `verifyFetchPin` drift reads `unknown: drift` and writes at most one `store.recordBreaker({ cls: 'env' }, rootDir)` per process and repository (a module-level flag keyed on `rootDir`), with no failure counter; every git call of the pre-flight, the config reads included, goes through the injected `runner` and never through the loop runner. argv: the pinned fetch shape of T5. env: `privilegedGitEnv`, `GIT_ASKPASS` and `SSH_ASKPASS` set to a program that exits 1, `LC_ALL=C`, `LANG=C`. The program-valued keys recorded by name in the pin are emptied on the command line (`core.askPass`, `core.sshCommand`, `core.gitProxy`, `core.fsmonitor`, `core.alternateRefsCommand`, every recorded `url.*.insteadOf` and `protocol.*.allow` key and the pinned remote's `uploadpack`, `receivepack`, `vcs`) and the pinned credential helper is passed as `-c credential.helper=<pinned>`. Both runners are injectable with the `privilegedRunner(argv, cwd, env)` shape; an absent `runner` defaults to that spawn, and callers pass the fetch function itself, never the loop runner.
- **Done when**: section T105 gains a block with a bare origin pushed from the fixture repo (the pattern at :460-463): `runUserFetch` and `runPinnedFetch` really fetch and the remote-tracking ref moves with no injected result; with a planted `credential.helper`, `core.askPass`, `remote.origin.uploadpack` and a `url.<name>.insteadOf` key the pinned fetch reads `unknown: drift`, the planted programs never ran (their marker files are absent) and at most one breaker record exists after three calls; the captured argv starts with `-c core.hooksPath=/dev/null`; the captured env sets `GIT_ASKPASS` and `SSH_ASKPASS` for the pinned fetch and never carries the pinned helper unchanged; `bash test/run-sections.sh T105` passes
- **Depends on**: T3

### Wave 3 (depends on Wave 2)

#### T8: Ownership check function and its vocabulary
- **Covers**: D-134, D-140
- **Files**: bin/lib/ops/branch-reap.cjs, bin/lib/core/locales/en.cjs, bin/lib/core/locales/zh.cjs, test/sections/T139-branch-ownership.test.sh
- **Read first**: the T6 verdict, resolver and adapter, the T7 fetches, the T4 codec; spec.md "The intent-commit check asks one question" and the "Unknown fallback" table; the D-134 card
- **Approach**: `checkBranchOwnership({ rootDir, state, gitRunner, fetchRunner, keepBranch, spawnMarker, pin })` in branch-reap.cjs returns `{ verdict, claim, guidanceKey, params }`, never exits and never mutates; the caller renders `guidanceKey` with `interpolateOnce` and sanitized params. On the base line it returns `base-line`. Step 1, record: the branch is the decoded `state.work_branch` and passes, unless its claim-time tip was a commit of the branch's own (it differs from the recorded `baseTip`), the base contains that tip and the current tip differs, then `leftover-landed`; a branch claimed fresh from the base never matches this row. Step 2, owner: the name is `auto/<other-task-id>` or the decoded `previous_work_branch`; one verdict decides `leftover-landed`, `leftover-unmerged` or `unknown`. Step 3, content: the facts of `judgeBranchLanded` with the own-commit floor; `ownCommits` zero on this task's own branch is claimed, never refused; landed with its own commits reads `leftover-landed`; a base that cannot be resolved, or a fetch that failed or drifted, reads `unknown` with a guidance naming the base or the fetch, and `keepBranch` turns it into `kept`; any other branch is `claimed` with `{ name, tip, mode, base }` where the mode is `kept` or `claimed`. Outside a spawn marker the content step fetches through `fetchRunner`, default `runUserFetch`; inside one it reads local refs only (the loop passes `runPinnedFetch` itself). This task also writes the locale keys of the vocabulary in both catalogs, because later tasks render them: `branchOwnership.*` (the verdict guidances), `commitLanded.*` (the landed-guard refusals, one row per stage: ship at Lv3 and above, verify below Lv3, DONE without `completed_at`, DONE with `completed_at`, and the unknown warning) and `auto.loop.branchLeftover` and `auto.loop.branchUnknown`.
- **Done when**: section T139 gains a node-heredoc block driving `checkBranchOwnership` with an injected `gitRunner` and `fetchRunner` over the matrix base line, recorded branch, recorded branch with a moved tip (refused only when its claim-time tip was a commit of its own; a fresh claim carrying one unmerged commit passes), `auto/<other>` landed and unmerged, `previous_work_branch` landed and unmerged, this task's own fresh `auto/<id>` with no commit (claimed), a fresh hand-named branch (claimed with its tip and mode), `--keep-branch` (kept), unresolvable base (unknown, names the base), failed fetch (unknown), spawn marker set (no fetch call); `bash test/run-sections.sh T139` and `bash test/run-sections.sh T74` pass; `grep -c "function checkBranchOwnership" bin/lib/ops/branch-reap.cjs` prints 1
- **Depends on**: T4, T6, T7

### Wave 4 (depends on Wave 3)

#### T9: Landed-branch commit guard
- **Covers**: D-121
- **Files**: bin/lib/task/commit.cjs, test/sections/T51-commit-guard.test.sh
- **Read first**: bin/lib/task/commit.cjs:35-42, :240-276, :462-491, :600-604; the T6 verdict, resolver and adapter; spec.md constraint C1; the T8 `commitLanded.*` keys
- **Approach**: `cmdCommit(argv, deps = {})` with `deps.gitRunner` defaulting to the module runner. After the `--refreeze` return (it creates no commit) the first statement is `commitLandedGuard(state, gitRunner)`: on the base line it passes. The recorded `work_branch` whose current tip is contained in the base and differs from its claim-time tip is refused first. Then a task line that is not the recorded `work_branch` and has no commit outside the base passes, whatever its name. Otherwise the tree facts decide: landed reads refused, not landed passes, unknown passes with a warning. The base comes from `core.resolveBaseLine({ preferRemoteTracking: true, pin, claimedBase })` through `toGitTry`, reading local refs only: `pin` is the record of `loadFetchPin(rootDir)` (ops/auto/delivery.cjs; task to ops/auto is an allowed direction) and `claimedBase` is the base name recorded with the claim. A refusal exits 4 with the marker line `gos: branch-landed` on stderr, followed by the rendered `commitLanded.*` row of the stage. The guard runs before the chain archive call and before any state write, so a refusal leaves `state.json` and the index byte-identical.
- **Done when**: section T51 gains cases that call `cmdCommit` from a node heredoc with `deps.gitRunner`: one wording row per stage (ship at Lv3, verify at Lv2, DONE without `completed_at`, DONE with `completed_at`); a squash-merged branch is refused; a fresh unrecorded `auto/<task-id>` and a fresh hand-named branch, both with no commit, pass; the recorded branch whose tip moved past its claim-time tip with every commit contained is refused; a pinned `develop` base decides when no trunk name resolves; an unknown verdict passes with a warning; the injected runner records no network verb; after a refusal the sha256 of `state.json` and `git diff --cached` are unchanged and the exit code is 4 with the marker line; `gos commit think --refreeze` on a landed branch still exits 0; `bash test/run-sections.sh T51` passes
- **Depends on**: T6, T8

#### T11: Close apply step, part A
- **Covers**: D-116, D-117, D-132, D-138
- **Files**: bin/lib/ops/branch-reap.cjs, bin/lib/ops/auto/store.cjs, bin/lib/core/lock.cjs, bin/lib/core/locales/en.cjs, bin/lib/core/locales/zh.cjs, test/sections/T138-branch-close.test.sh
- **Read first**: bin/lib/ops/branch-reap.cjs:85-152; bin/lib/ops/auto/store.cjs:1212-1371; bin/lib/core/lock.cjs:62-124; the T6 verdict; spec.md D-138 (step contract) and constraint C10
- **Approach**: `closeBranches(opts)` exported from branch-reap.cjs with `{ rootDir, base, mode, scope, branch, gitRunner, fetchRunner, lock, now, state }`, `mode` being `dry-run` or `apply`, `scope` being `sweep` or `underfoot` and `fetchRunner` defaulting to `runUserFetch`. One path: fetch, verdict over every local branch or the branch underfoot, rows. Result vocabulary: `status` is `refused` (before any mutation, with `reason` among `base-unresolvable`, `ambiguous-remote`, `in-progress`, `worktree-list`, `linked-worktree`, `lock-held`), `unknown`, `not-landed`, `landed` or `partial`; a row `action` is one of `would_delete`, `would_create_base`, `keep`, `unused`, `pending`, `unknown`, and `applied` after a deletion; the result carries `deleted`, `switched`, `pending`, `rows` and `resumes`. A missing state file means no active task; an unreadable one (lenient read) reads `status: 'unknown'`, reason `state-unreadable`, zero mutation. The routine never hands its loop-policy `gitRunner` to a fetch as `runner`. On apply the routine takes the lock after the verdict and before the first mutation through `opts.lock`, default `core.tryAcquireEdgeLock()`, a non-exiting form of `acquireEdgeLock` added to lock.cjs that returns `{ ok: true }` or `{ ok: false, reason: 'lock-held' }` (a held lock reads `refused`) and keeps the re-entrancy of `acquireEdgeLock` (`holdsLock()` and the edge root path), so the loop process, which already holds `.gos/.lock`, is never blocked by itself; it re-reads HEAD and the tips under it (a change turns the touched rows `unknown`) and refuses during an in-progress merge, rebase or cherry-pick. Then, in order: fast-forward the base three ways (checked out nowhere: `fetch . <remote-base>:<local-base>`, creating a missing local base as `base_created`; checked out in the root worktree: `merge --ff-only <remote-base>`; checked out in a linked worktree: skipped with a row note); intersect the dirty paths with `git diff --name-only <branch-tip> <fetched-base>` before any switch; switch to the base only when the branch underfoot is in the delete set (a refused switch turns that branch `pending` and drops it from the delete set; the other deletions proceed); delete with the revive ref first; prune only the remote-tracking ref of a deleted branch. A refused fast-forward is a non-fatal row `base_fast_forward: refused` classified `dirty-paths` (the path list) or `diverged` (the count) from git's stderr, else `unknown`. Every branch name and path in a row passes `sanitizeDisplayText`. One context builder, used by `reap` and by `close`, decodes `work_branch` with `decodeBranchName` and hands the recorded branch to `exemptionReason`, so `active-task-unarchived` fires for a recorded hand-named branch under `reap` too. `store.holdsRunLockInProcess()` exports the in-process ownership marker; `liveRunLockHolder` treats a run lock held by this process as no holder while a forged record with the same pid and no marker still blocks. The row notes are the `branchClose.*` keys in both catalogs, `branchClose.intentCorrupt` among them (rendered from T14 on).
- **Done when**: section T138 gains routine-level cases (a node heredoc driving `closeBranches` with an injected `gitRunner` spy and a stub lock): the order fetch, fast-forward, switch, delete; HEAD moves only when the branch underfoot is in the delete set; the branch underfoot on a landed task branch is deleted in the root worktree and kept in a linked worktree; a base checked out in a linked worktree is not fast-forwarded; a missing local base is created with a `base_created` row; a dirty intersecting path refuses the switch and leaves the branch `pending`; a diverged base reads `diverged` and the deletions proceed; an in-progress merge (a `.git/MERGE_HEAD` file) reads `refused` with zero mutation; a repository without a remote reports `fetch: skipped` and `base_source: local` on every row; an unreadable state reads `unknown` with zero mutation; the lock is taken before the first mutation and never in dry-run; a lock held elsewhere reads `refused` with reason `lock-held` and zero mutation; `refs/reaped/<branch>` points at the old tip; only the tracking ref of a deleted branch is pruned; a run lock record naming this pid with the in-process marker does not block while a planted record without the marker does; a branch name carrying an escape sequence prints sanitized; `reap --apply` keeps the landed hand-named branch of an unarchived DONE task; `bash test/run-sections.sh T138`, `bash test/run-sections.sh T74` and `bash test/run-sections.sh T104` pass
- **Depends on**: T2, T4, T6, T7

#### T12: Loop-start backstop and the pinned base line
- **Covers**: D-118, D-120, D-122, D-133, D-140
- **Files**: bin/lib/ops/auto/loop.cjs, test/sections/T104-auto-core.test.sh, test/sections/T105-auto-depth.test.sh, test/sections/T106-auto-spawn-channel.test.sh, test/sections/T107-auto-dispatch.test.sh, test/sections/T108-auto-wave-contracts.test.sh, test/sections/T123-auto-detach.test.sh, test/sections/T124-env-registry.test.sh, test/sections/T125-deny-scoring.test.sh, test/sections/T127-think-trip.test.sh, test/sections/T128-run-record.test.sh, test/sections/T133-run-start-recovery.test.sh, test/sections/T134-signal-handler.test.sh, test/sections/T135-auto-observability.test.sh, test/sections/T136-auto-dogfood-restart.test.sh
- **Read first**: bin/lib/ops/auto/loop.cjs:1111-1133, :1196-1254 and :1224-1283; the T8 check and its `auto.loop.*` keys; the T3 pin; spec.md trigger table row 3 and the "Unknown fallback" table
- **Approach**: the `ensureWorkBranch` call moves to the line right after the table-load guard and before `tableSha` is computed, so a checkout can never change the table the stamp records; its refusal returns through `endPre`. `ensureWorkBranch` gains the state and the pin: a detached head refuses as today; standing on the base line (the pinned base when the pin names one, else the trunk names) cuts or joins `auto/<task-id>` from it as today; any other branch runs `checkBranchOwnership` as the backstop with `runPinnedFetch`. The recorded branch and `claimed` pass with `switched: false`; a leftover makes the run refuse with `{ ok: false, reason: 'branch-leftover', guidance }` and mutates no branch, no checkout and no `.gos` state; on `unknown` the run passes only for the recorded branch and the base line (a stderr note) and handles any other branch like a trunk checkout, where HEAD is the base: `auto/<task-id>` is cut from HEAD, so commits already on the branch are never moved and `.gos/state.json` is unchanged by the checkout. Checkouts go through the choke-point runner. The loop-fixture sections stand on a branch named `work` that is neither a trunk nor a recorded branch; this task gives each fixture a local trunk (its case helper initializes `main` and cuts `work` from it), so the backstop reads `work` as a task line with commits of its own and passes with `switched: false`, and the intent-commit check of T10 resolves a base afterwards.
- **Done when**: section T104 gains cases: an active task standing on a landed branch that is not its recorded branch refuses with guidance and mutates nothing (refs and HEAD compared before and after); the backstop runs before the dispatch-table stamp (a spy on `store.rollDispatchTableStamp` sees no stamp when the backstop refuses); a `develop` base named by the pin cuts `auto/<task-id>` from `develop`; without a pin a `master` trunk is recognized; unknown passes only for the recorded branch and the base line; a fixture branch named `work` cut from a local `main` passes the backstop with `switched: false`; a branch named `work` with no trunk anywhere gets `auto/<task-id>` cut from HEAD; `bash test/run-sections.sh T104` passes, and the loop-fixture sections T105, T106, T107, T108, T123, T124, T125, T127, T128, T133, T134, T135 and T136 pass one at a time
- **Depends on**: T3, T5, T8

### Wave 5 (depends on Wave 4)

#### T10: Intent-commit wiring of the ownership check
- **Covers**: D-134, D-140, R-01
- **Files**: bin/lib/task/commit.cjs, bin/lib/core/state.cjs, test/sections/T139-branch-ownership.test.sh
- **Read first**: the T8 check and keys; bin/lib/task/commit.cjs:244-262 and :584-604; bin/lib/core/state.cjs:1187-1193 (the `commit` registry entry); bin/lib/ops/auto/loop.cjs:2158-2185
- **Approach**: after the landed guard, `stage === 'INTENT'` runs `checkBranchOwnership` with `runUserFetch`. `--keep-branch` is parsed and stripped like `--force`, declared in the `commit` registry flags and named in the usage strings of commit.cjs. `base-line` prints a notice and commits (the 32 existing test calls that commit on the base line keep passing); `claimed` and `kept` write `state.work_branch` in the same `writeState` as the advance; every refusal exits 4 with the marker line `gos: branch-landed` on stderr and renders the returned key with sanitized params. `--keep-branch` never overrides the landed guard. Nothing else in the commit path changes.
- **Done when**: section T139 gains end-to-end cases through `node "$GOS" commit intent`: a leftover landed branch is refused with the close command and no commit exists; `--keep-branch` records the claim with mode `kept` and the commit lands; `--keep-branch` on a landed branch is still refused; a fresh hand-named branch is claimed with its tip; on the base line a notice prints and the commit lands; a branch named `feat/100%` and a non-ASCII branch name round-trip through the claim; a failed fetch refuses with guidance; a replaced task that was not DONE is refused through `previous_work_branch`; the loop-fixture sections T104, T106, T107, T108, T123, T124, T125, T127, T128, T133, T134, T135 and T136 still pass, unedited, once the intent check runs inside their stage-exit commits; `bash test/run-sections.sh T139` and `bash test/run-sections.sh T51` pass
- **Depends on**: T8, T9

#### T13: Green publish closure runs the base fetch
- **Covers**: D-130
- **Files**: bin/lib/ops/auto/delivery-publish.cjs, test/sections/T105-auto-depth.test.sh
- **Read first**: bin/lib/ops/auto/delivery-publish.cjs:354-419; bin/lib/ops/auto/loop.cjs:2446-2479; the T7 fetches; the T9 guard
- **Approach**: before the green closure returns, `publish` runs `runPinnedFetch` for its base through `opts.fetchRunner`. A failed or unknown fetch is recorded as the step `base-fetch` with its status and never fails the closure.
- **Done when**: section T105 gains a case with this stub contract: the push and the merge go through stubbed runners, and the merge stub writes a squash commit of the branch tree into the bare origin's base with `commit-tree` and `update-ref`; the fetch is real against that bare origin; `steps` carries `base-fetch`, the fixture's remote-tracking base moved, and `gos commit ship` on the merged branch is refused with exit 4 afterwards; `bash test/run-sections.sh T105` passes
- **Depends on**: T7, T9

#### T14: Close apply step, part B
- **Covers**: D-117, D-138
- **Files**: bin/lib/ops/branch-reap.cjs, test/sections/T138-branch-close.test.sh
- **Read first**: the T11 routine and vocabulary; the T5 `filterGitArgv` close policy; spec.md D-138 (argv filter, worktree list, intent record)
- **Approach**: every git call of `closeBranches` goes through `filterGitArgv(argv, 'close')` and carries `-c core.hooksPath=/dev/null`. A failed `readWorktrees` makes the whole close read unknown with exit 1 before any mutation: `status: 'refused'`, reason `worktree-list`, every row `unknown`, zero mutation. The intent record `.gos/cache/branch-close-intent.json` holds `{ schema, started_at, base, rows: [{ branch, sha }] }`: apply writes it after the lock and before the first mutation and removes it when every recorded row is deleted or no longer landed; a dry run only reports `resumes: n`; a corrupt record draws a stderr note (a `branchClose.*` key) and is ignored; a resumed run always runs the full sweep, deletes a recorded branch only while it still reads landed at the recorded sha, and still deletes an unrecorded landed branch. Path lists taken from git's stderr pass `sanitizeDisplayText`.
- **Done when**: section T138 gains cases: every captured argv starts with the hooks prefix; a planted `post-checkout` hook and a planted `post-merge` hook never run in apply; a failed `worktree list` (the runner stub returns status 1) reads unknown with `status: 'refused'`, reason `worktree-list`, and zero mutation; a kill after the switch leaves the intent record and the next run deletes an unrecorded landed branch and the recorded branch still landed at the recorded sha while a recorded branch that gained a commit is kept; a dry run reports `resumes: 1` and writes nothing; a corrupt record is ignored with a stderr note; `bash test/run-sections.sh T138` passes
- **Depends on**: T5, T11

#### T15: DONE verdict and the `closed` run status
- **Covers**: D-115, D-131, D-135, D-140
- **Files**: bin/lib/ops/auto/loop.cjs, bin/lib/ops/auto/store.cjs, bin/lib/core/locales/en.cjs, bin/lib/core/locales/zh.cjs, test/sections/T104-auto-core.test.sh
- **Read first**: bin/lib/ops/auto/loop.cjs:1167-1254, :1209-1218, :1359-1368, :1522-1545; bin/lib/ops/auto/cli.cjs:107-132; the T8 check, the T11 and T14 routine
- **Approach**: `opts.closeBranches` is the injectable handle; the default is `closeBranches` of `../branch-reap.cjs`, required statically. `withHeartbeat` is defined above the early terminal exit. Both terminal exits (stage SHIP or DONE, at loop start and after the iterations) call one `terminalExitWithClose(stage, ctx)`: only for an archived task (DONE with `completed_at`); a no-op on a base-line checkout; skipped when the branch tip is a commit this run itself created; otherwise, under `withHeartbeat`, `checkBranchOwnership` runs first with `runPinnedFetch` and a leftover verdict ends the run as today with its guidance and no close call; then the routine runs once with `scope: 'underfoot'`, `mode: 'apply'`, `fetchRunner: runPinnedFetch` and the loop's choked git runner; the lock is the routine's default. Landed and partial close end the run as `closed` with a top-level `closed` field `{ deleted, switched, pending }` on the report and on the run record; not landed and unknown end as today (`done` or `ship`) with the close command of `auto.loop.doneNotLanded` in the guidance; an unarchived DONE task keeps its branch. The early terminal path writes no stamp and cuts no work branch. `auto.loop.taskAtEnd` splits into `auto.loop.taskAtEndDelivered` (the close command) and `auto.loop.taskAtEndOpen` (the landing recipe), chosen by whether a delivery happened, and `auto.loop.doneNotLanded` carries the close command for a DONE exit that did not close; the three keys land in the two catalogs here. Nothing waits.
- **Done when**: section T104 gains cases with an injected `closeBranches` stub: archived DONE on a landed branch reports `status: 'closed'` and `closed.deleted` naming the branch, the stub called once with scope `underfoot`; a leftover verdict from the ownership check ends `done` with the guidance and the stub is not called; not landed ends `done` with the close command in the guidance; unarchived DONE does not call the stub; a DONE run on the base line does not call the stub; a run that only closed is not green for `latestRunRecordReadsGreen`; `store.heartbeatRunLock` is armed when the stub runs; the early terminal path writes no dispatch-table stamp; the run record carries `closed`; the delivered task-at-end guidance and the DONE not-landed guidance name `gos branch close`, the open task-at-end guidance names the landing recipe and not the command; `bash test/run-sections.sh T104` and `bash test/run-sections.sh T74` pass
- **Depends on**: T4, T8, T11, T12

### Wave 6 (depends on Wave 5)

#### T16: `gos branch close` command
- **Covers**: D-115, D-116, D-117, D-119, D-120, D-138, R-01
- **Files**: bin/lib/ops/branch-reap.cjs, bin/lib/core/state.cjs, bin/lib/core/spawnreg.cjs, bin/lib/core/lock.cjs, bin/lib/core/locales/en.cjs, bin/lib/core/locales/zh.cjs, test/sections/T138-branch-close.test.sh
- **Read first**: bin/lib/ops/branch-reap.cjs:154-221; bin/lib/core/state.cjs:1467-1479 and :1524-1528; bin/lib/core/spawnreg.cjs:50; bin/lib/core/lock.cjs:226-232; bin/gos.cjs:165-172; the T11 and T14 routine and vocabulary
- **Approach**: `cmdBranch` dispatches `close` to `cmdBranchClose(args)` and `parseCloseArgs` accepts `--dry-run` (the default) or `--apply`, a required `--base <branch>` (the `--base=X` form included, a dash-leading value refused) and `--json` for the row output. The command resolves the root with `core.currentRootRealpath()`, reads the state with the lenient `readStateAtRoot`, refuses `--apply` from a linked worktree (`core.inLinkedWorktree()`, exported from lock.cjs), calls `core.humanGateGuard('branch')` on `--apply` before any lock and runs `closeBranches` with scope `sweep`. The exit mapping over the vocabulary: `refused` exits 1; `unknown` and `partial` exit 2; every other status exits 0. The header contract of branch-reap.cjs is rewritten: a dry run changes no local branch, no checkout and no `.gos` state, and it fetches. `branch` joins `HUMAN_GATE_CMDS`; the registry entry stays read-class and gains the `close` sub and its flags; every command-level refusal is a `branchClose.*` key in both catalogs.
- **Done when**: section T138 gains command cases: `gos branch close --dry-run --base main` on a landed branch marks it `would_delete` and the base `keep` while refs, HEAD and `.gos` are unchanged; `--apply` switches to the base, deletes the branch, leaves `refs/reaped/<branch>` and exits 0; a missing `--base`, `--base <tag>` and `--base=--apply` exit 1; row-level unknown exits 2 with zero mutation; a failed worktree listing exits 1; a failed switch leaves the branch underfoot `pending` and never deletes it; `--apply` under `GOS_AUTO_SPAWNED=1` exits 1 with the human-gate refusal; with a lock record naming a live foreign pid planted at `.gos/.lock`, `--apply` exits 1 while a dry run still exits 0 or 2, which proves apply takes the lock and a dry run does not; from a subdirectory the exemptions hold; from a linked worktree `--apply` exits 1; `gos help branch` lists `close`; `bash test/run-sections.sh T138` and `bash test/run-sections.sh T74` pass
- **Depends on**: T2, T14

#### T17: Exit 4 pauses the loop uncounted
- **Covers**: D-134
- **Files**: bin/lib/ops/auto/loop.cjs, bin/lib/ops/auto/breaker.cjs, test/sections/T104-auto-core.test.sh
- **Read first**: bin/lib/ops/auto/loop.cjs:2158-2185, :2263, :2294; bin/lib/ops/auto/breaker.cjs:47-59; the exit 4 contract of T9 and T10
- **Approach**: `scriptIteration` runs the stage-exit commit through `opts.stageExitRunner`, an injectable handle whose default is the existing `spawnSync` call. A child that exits 4 sets `iter.signal` to `branch-landed` and `iter.counted` to `false`, skips `recordOutcome`, and the run pauses with reason `branch-landed`; the guidance is read from the `gos: branch-landed` marker line on the child's stderr. The breaker counters stay untouched; the signal table learns the name without a class.
- **Done when**: section T104 gains a case where `stageExitRunner` returns `{ status: 4, stderr: 'gos: branch-landed: ...\n' }`: the run pauses with reason `branch-landed`, `iter.counted` is false and the breaker's consecutive counter is unchanged; a second case runs the real child on a fixture that stands on a landed branch and pauses the same way; `bash test/run-sections.sh T104` passes
- **Depends on**: T10, T15

### Wave 7 (depends on Wave 6)

#### T18: Landing and close guidance at three outlets
- **Covers**: D-115, D-119, D-124, D-135
- **Files**: bin/lib/ops/push.cjs, bin/lib/nav/status.cjs, bin/lib/ops/auto/loop.cjs, bin/lib/ops/auto/cli.cjs, bin/lib/core/locales/en.cjs, bin/lib/core/locales/zh.cjs, skills/gos-ship/SKILL.md, test/sections/T76-aggregate-push.test.sh, test/sections/T26-nav-hints.test.sh, test/sections/T104-auto-core.test.sh
- **Read first**: bin/lib/ops/push.cjs:263-269; bin/lib/nav/status.cjs:60-101 and :276-329; bin/lib/ops/auto/cli.cjs:457-467 and :625-638; the T15 keys; test/sections/T76-aggregate-push.test.sh:20-132; test/sections/T26-nav-hints.test.sh:20-56; skills/gos-ship/SKILL.md:18-32
- **Approach**: `archivePushHint()` renders two locale-keyed branches (`archiveHint.*`) with `interpolateOnce` and `sanitizeDisplayText`: without a remote, a plain-git landing recipe (merge the branch into the base locally) and `gos branch close --base <trunk>`; with a remote, the pull request flow, a reminder to guard the squash subject with `push-lint-squash.sh` named by file only, and `gos branch close --base <remote>/<trunk>`; the trunk name is interpolated from `core.resolveBaseLine({ pin: null, gitTry: core.gitTryAt(core.currentRootRealpath() || process.cwd()) })`, so a `master` trunk prints `master`; the working-directory-relative script path leaves the hint. `doneHint` for an archived task names landing while the recorded or derived branch has commits not contained in the base, then `gos branch close --apply --base <base>` whenever that branch still exists; the base comes from the same resolver call (nav requires core only); the lines are the `doneHint.*` keys; the `completed_at` return no longer skips the branch check. The `closed` branches of the latest run print on `gos resume`, `gos status` and `gos auto status` without a cross on an ok run. The gos-ship table gains one row: after the merge, `gos branch close --apply --base <base>`. The pull request template, the trace template and the slash commands name no landing step and stay unchanged. No hint names a path relative to the working directory.
- **Done when**: section T76 (fixtures initialized with `-b main`; the remote fixture pushes `main` and fetches it first) asserts both branches and runs each named command in its fixture (`gos branch close --base main` exits 0 without a remote, `--base origin/main` exits 0 with one), that a `master` trunk without a remote prints `--base master`, and that no hint line contains `test/checks/`; section T26 gains the archived-DONE case naming landing and then `gos branch close --apply`; section T104 asserts that the delivered loop-end guidance names `gos branch close` and the open one names the landing recipe, and that the `closed` line prints (the template grep lives in T19); `grep -c "test/checks/push-lint-squash" bin/lib/ops/push.cjs` prints 0; sections T76, T26, T104 and T74 pass
- **Depends on**: T16, T17

#### T19: README in both languages
- **Covers**: D-133, D-134
- **Files**: README.md, README.zh-CN.md, test/sections/T138-branch-close.test.sh
- **Read first**: README.md:131-150 and :281-290; README.zh-CN.md:97-112 and :199
- **Approach**: correct the passage at README.md:147-149 (the loop switches from the base line, the trunk or the pinned developer branch, to a work branch cut from it, and the intent commit claims the branch it lands on); add a `gos branch close` subsection (dry run by default, `--base` names a branch, `--apply` takes the repo lock and is a human gate, a revive ref keeps the old tip) and document `gos auto on --base`; mirror every change in README.zh-CN.md. A grep case pins that the pull request template, the trace template and the slash commands name no landing step and stay unchanged.
- **Done when**: section T138 gains a grep case: both files contain `gos branch close` and `--base`, README.md no longer contains `refuses a main checkout`, and `.github/PULL_REQUEST_TEMPLATE.md`, `templates/trace-template.md` and `.opencode/commands/gos/*.md` contain no `branch close`; `bash test/run-sections.sh T138`, `bash test/checks/cjk-lint.sh` and `bash test/checks/ascii-filenames.sh` pass
- **Depends on**: T12, T16

### Wave 8 (depends on Wave 7)

#### T20: Ledger aggregation and gate pass
- **Covers**: D-117
- **Files**: test/sections/T46-module-structure.test.sh, test/sections/T25-map-selfcheck.test.sh, test/sections/T102-ai-trace.test.sh, test/sections/baseline.json, .gos/codebase/edge-baseline.json, .gos/codebase/network.md, .gos/ai-trace-whitelist.json, .gos/codebase/require-allowlist.json
- **Read first**: test/sections/T46-module-structure.test.sh:49-56 and :152-184; test/sections/T25-map-selfcheck.test.sh:58-80; test/sections/T102-ai-trace.test.sh:80-135; .gos/ai-trace-whitelist.json entries of the files this plan touched; spec.md D-117 rationale
- **Approach**: runs last, on the final tree. T46 `EXPECT.exceptions` gains `['bin/lib/ops/auto', 'bin/lib/ops']` for the require of branch-reap.cjs in loop.cjs (the v2 allowlist already resolves both ends to the `bin/lib/ops` root); `fnTotal` and `fnDist` move once to the counts of the final tree; `node bin/gos.cjs map scan` rewrites `edge-baseline.json` and `network.md`; every ai-trace line pin displaced by the edits is re-pinned by content (the pinned line sha is searched at its new line; `--emit-baseline` alone is never the cure); `baseline.json` gains floors for sections T138 and T139 equal to their green pass counts; T25 changes only if the scan set changed, which no task of this plan does.
- **Done when**: `node bin/gos.cjs gate codemap` exits 0 with no `require-direction-violation` and no `codemap-dup-fn-name`; `node bin/gos.cjs gate semantic` exits 0; `bash test/run-sections.sh T46`, `bash test/run-sections.sh T25` and `bash test/run-sections.sh T102` pass; `bash test/checks/ai-trace-lint.sh` exits 0; the full suite `bash test/run-sections.sh` leaves a run manifest with `failed_sections` empty; `bash test/pack-check.sh` and `bash test/checks/cjk-lint.sh` exit 0
- **Depends on**: T18, T19

## Observable Truths

The truths are registered in the task state. The table names the section and
the plan task that make each one verifiable.

| Truth | Verified by | Section |
|:--|:--|:--|
| T1 | dry run marks `would_delete`, base `keep`, no mutation | T138 (T16) |
| T2 | apply switches, deletes, leaves the revive ref, prunes one tracking ref | T138 (T11, T16) |
| T3 | reap never deletes the base-named or trunk branch | T121 (T6) |
| T4 | DONE with `completed_at` reads `delete` | T121 (T6) |
| T5 | a non-branch base and a dash-leading base are refused | T138 (T6, T16) |
| T7 | the backstop refuses and mutates nothing | T104 (T12) |
| T8 | own-process run lock never blocks, a forged record blocks | T138 (T11) |
| T14 | both archive-hint branches run, no relative path | T76 (T18) |
| T15 | stage commit refused on a landed branch, wording per stage | T51 (T9) |
| T16 | one trunk list | T138 (T1) |
| T18 | DONE verdict shapes | T104 (T15) |
| T19 | intent-commit ownership matrix | T139 (T10, T4) |
| T20 | `develop` base and `master` trunk fixtures | T104 (T12) |
| T21 | pin written, real fetch, planted keys never run | T105 (T3, T7) |
| T22 | `unused` in reap and close | T121, T138 (T6, T11) |
| T23 | root HEAD judged by content, linked worktree kept | T138 (T11) |
| T26 | lock on apply, argv filter, hooks silent, linked base untouched | T138 (T11, T14, T16) |
| T27 | the command retires `auto/4e2d4799` after this task merges | manual, on this repository |
| T29 | intent record across a kill window | T138 (T14) |
| T30 | hooks prefix on every call, network verbs denied | T104, T138 (T5, T14) |
| T32 | archived predicate, `stage back` clears `completed_at`, `base_source` | T104, T138, T112 (T15, T4, T6) |
| T33 | reap apply keeps the root HEAD branch | T121 (T6) |
| T34 | cancel-out not landed, older-tree squash landed | T138 (T6) |
| T35 | exit codes 0, 1, 2; a failed switch leaves `pending` | T138 (T16, T11) |
| T36 | base fetch after a green closure; exit 4 pauses uncounted | T105, T104 (T13, T17) |
| T38 | `unknown` per trigger | T138, T139, T104 (T16, T10, T12, T15) |
| T48 | failed or drifted fetch, the claim-time tip rule | T139, T104 (T10, T12, T15) |
| T40 | worktree list failure, fetch shapes denied | T138, T104 (T14, T5) |
| T41 | carry helper and codec | T139 (T4) |
| T42 | no remote: fetch skipped, `--base main` runs, `base_created` | T138, T76 (T6, T11, T18) |
| T43 | the guard's base from the claim and the pin | T51 (T9) |
| T44 | planted program keys never run | T105 (T7) |
| T45 | close from a subdirectory, apply refused from a linked worktree | T138 (T16) |
| T46 | the DONE hint names landing then close | T26 (T18) |
| T47 | README in both languages | T138 (T19) |

Truths T6, T9 to T13, T17, T24, T25, T28, T31, T37 and T39 are waived in
the task state and are not verified here. T48 replaces T39.

## Plan-Attack Record

One round ran on this plan before approval. Every finding was accepted and
landed as a plan change; the task column names where.

| Finding | Disposition | Landed in |
|:--|:--|:--|
| The landed guard refused a fresh loop-cut branch (zero commits read landed) | ACCEPT: the guard follows the spec clause literally; the own-commit floor is read from the verdict facts | T6, T8, T9, T12 |
| The ownership check defaulted to the pinned fetch, so a repository without a pin could not commit on a hand-named branch | ACCEPT: a user-environment fetch serves the command-line forms; the loop passes the pinned one | T7, T8, T10, T11, T12, T15 |
| The backstop changed every loop fixture that stands on a non-trunk branch | ACCEPT: unknown cuts from the resolved local base or HEAD; the fixture sections are declared and run | T12 |
| The close argv policy did not admit the tracking-ref prune and named no read-only list | ACCEPT: both policies enumerate their verbs | T5, T14 |
| The routine's result vocabulary was unnamed, exit 1 and 2 could not be told apart | ACCEPT: status, reason and action sets named; the exit mapping is explicit | T11, T14, T16 |
| A state read inside the routine could exit the process | ACCEPT: a lenient root read; unreadable state reads `unknown` | T1, T6, T11, T16 |
| T46 and T102 are red from Wave 1 until aggregation and the plan was silent | ACCEPT: stated in Patterns | Patterns |
| Guidance keys were created by a later wave than their renderers | ACCEPT: each key family lands with the task that first renders it | T8, T11, T15, T16, T18 |
| The DONE verdict skipped the ownership step-1 refusal | ACCEPT: the check runs first; a leftover ends `done` without a close | T15 |
| An exemption row needed the codec of the same wave | ACCEPT: the row takes the recorded branch from the caller | T6, T8, T11 |
| The `auto on` flag needed a registry edit owned by another task of the wave | ACCEPT: the declaration is added with the registry work | T1, T10 |
| The green-closure case could not be built with a stubbed merge | ACCEPT: the stub contract writes the squash commit into the bare base | T13 |
| The archive-hint fixtures had no `main` and the DONE hint had no base source in nav | ACCEPT: fixtures gain `main`; the hint resolves the base through core | T18 |
| Sanitizing and single-pass interpolation had no call sites outside the hints | ACCEPT: call sites named; `{cmd:}` resolves in the single pass | T2, T8, T10, T11, T14 |
| Spec rules without a test (in-progress refusal, `--keep-branch` against the guard, `base_created`, `fetch: skipped`, `carriedOnRemote`) | ACCEPT: one case each | T3, T6, T10, T11 |
| Replacing the push literal with the trunk predicate would converge `master` | ACCEPT: the push target stays a named constant | T1 |
| The trunk grep missed the two range literals | ACCEPT: the grep names them | T1 |
| `readWorktrees` dropped the pin-worktree probe and the row names were unclear | ACCEPT: the probe stays; names fixed | T6 |
| The lock could not be observed from outside the process; the linked-worktree test was not exported | ACCEPT: a planted live lock proves the difference; the predicate is exported | T16 |
| The stage-exit child had no injection point; the marker line was undefined | ACCEPT: `opts.stageExitRunner`; one marker line for both refusals | T9, T10, T17 |
| The DONE exit never shares a run with a delivery | ACCEPT: the skip rule follows the spec; both terminal exits named | T15 |
| Three runner shapes, two ladders, a guard that also caught `--refreeze` | ACCEPT: one adapter, one resolver with an option, the guard after the refreeze return | T6, T9 |
| The pin capture ran a network call without prompt-off or timeout and kept config values without their key names | ACCEPT: names are kept; the call runs sanitized with a timeout | T3, T7 |
| The resumed-run case was narrower than the spec; the green-evidence case was hollow | ACCEPT: full-sweep case added; the evidence case kept as a pin | T14, T15 |
| The backstop refusal path and the `commit` flag declaration | ACCEPT: `endPre`, the flag declared | T10, T12 |
| The pull request template, the trace template and the slash commands name no landing step | ACCEPT: a grep in the README task pins that they stay unchanged | T19 |

A second, delta-scoped round verified those landings and attacked only the
changed interfaces. Its findings were accepted and landed as follows.

| Finding | Disposition | Landed in |
|:--|:--|:--|
| The DONE verdict called the routine with the default user-environment fetch | ACCEPT: the call passes the pinned fetch, apply mode and the choked runner | T15 |
| A grep case sat in a section another task of its wave held | ACCEPT: the case moved to the README task | T18, T19 |
| The DONE not-landed guidance contradicted the delivered and open split | ACCEPT: a third key carries the close command for that exit | T15 |
| The worktree-list failure was worded against "unknown, exit 1", and the default lock exited the process | ACCEPT: unknown rows with exit 1 through `refused`; a non-exiting lock with reason `lock-held` | T11, T14 |
| The landed guard resolved its base without the pin and the claim | ACCEPT: both are passed; a pinned-base case | T9 |
| The DONE hint had no git reader inside nav | ACCEPT: `gitTryAt` in core | T6, T18 |
| Rendered texts without a key (the unknown warning, the non-branch base, the corrupt record, the DONE hint) | ACCEPT: each key is created by the task that first renders it | T6, T8, T11, T18 |
| The active-task exemption never fired under reap for a recorded hand-named branch | ACCEPT: one context builder for both verbs | T11 |
| The backstop could run between the table hash and the stamp | ACCEPT: the call sits before `tableSha` | T12 |
| The recorded-branch clause came after the zero-commit pass | ACCEPT: the order is reversed | T9 |
| The lenient read contract was unnamed | ACCEPT: four reasons named; the null root is caught | T1 |
| `init --force` read the old state in write mode before the lenient read | ACCEPT: the presence check uses the lenient read | T4 |
| The archive hint printed a literal `main` | ACCEPT: the trunk name is interpolated | T18 |
| The pre-flight config read had no named runner | ACCEPT: the injected runner, never the loop runner | T7 |
| The commit runner returns a Buffer | ACCEPT: the adapter accepts a Buffer | T6, Patterns |
| Cutting an unrecorded branch from the local base could strand its commits | ACCEPT: the cut is from HEAD, as on a trunk checkout | T12 |
| The breaker record had no run identity | ACCEPT: one record per process and repository | T7 |
| An injected runner bypassed the choke point | ACCEPT: the choke point wraps the injected runner; the spies are adjusted | T5 |
| Two more loop-fixture sections were affected by the backstop | ACCEPT: declared and run | T12 |
| The usage string did not name the new flag | ACCEPT: named | T10 |

A third, delta-scoped round verified those landings and attacked only what
they touched. Its findings were accepted and landed as follows.

| Finding | Disposition | Landed in |
|:--|:--|:--|
| The record step refused every healthy branch: the claim-time tip of a fresh claim is the base tip itself | ACCEPT: the refusal needs a claim-time tip of the branch's own; `baseTip` is recorded; truth T39 is flagged for amendment | T4, T8, T9 |
| The loop policy denied `checkout` and `worktree prune` by default and choked the publish leg's `ls-remote` | ACCEPT: explicit verb list with default deny; the leg keeps the raw runner | T5 |
| Loop fixtures had no trunk, so the intent check would refuse their stage-exit commits | ACCEPT: each fixture gains a local trunk; section T124 declared | T10, T12 |
| The non-exiting lock was not re-entrant for the loop process | ACCEPT: the re-entrancy of `acquireEdgeLock` is kept | T11, T16 |
| The lenient read had no missing-file case | ACCEPT: a missing file is no active task | T1, T6, T11 |
| `init --force` could overwrite an unreadable state silently and carry an invalid record | ACCEPT: exit without `--force`; the carry drops an invalid record | T4 |
| `root` was undefined in the hint functions | ACCEPT: resolved from the real repository root | T18 |
| The fetch runner seam and the lenient call signature | ACCEPT: the fetch keeps its own runner; the lenient flag is passed | T6, T7, T11 |

## Risks

- The record step of the ownership check and truth T39 name a rule that
  refuses every healthy branch: for a branch claimed fresh from the base the
  claim-time tip is the base tip, the base always contains it, and the tip
  always differs after the first commit. The plan reads the rule as the
  constraint C1 clause states it (the current tip is contained and differs)
  and records `baseTip` with the claim. Truth T39 is waived and replaced by
  T48 at the plan approval; the spec sentence stays as frozen.
- The landed guard follows the spec clause "a branch whose tip is contained
  in the base never triggers, unless the tip differs from the claim-time tip"
  literally. One case is therefore allowed: a recorded branch whose claim-time
  tip is contained in the base and whose tip did not move. The DONE verdict
  and the loop-start backstop retire that leftover at the next task start.
- The commit-chain cases live in section T139, a second new PR-tier file,
  where the spec texts name T138 for them. One file per wave task keeps
  parallel executors from editing one section at the same time.
- `readStateAtRoot` refactors the reader every command uses. The existing
  state sections in the full suite and a T138 case cover it.
- The backstop cuts `auto/<task-id>` from HEAD for a branch that is neither a
  trunk nor a recorded branch: the spec's "cut from the local base" is read
  as the line underfoot, which on a trunk checkout is HEAD, so commits are
  never stranded. Loop fixtures that stand on such a branch are adjusted in
  T12.
- The early terminal path of the loop writes no stamp and cuts no branch. A
  DONE run that stands on the base line does nothing, as the spec's trigger
  table says.
- Sections T138 and T139 join the PR tier without a floor until T20 records
  one.
- The follow-up task for the structured next-step outlet, the issues for the
  deferred ideas DI-2 and DI-5 to DI-11, and the product gap parked in
  concerns (no verb defers a decision) are opened at SHIP, not in this plan.
