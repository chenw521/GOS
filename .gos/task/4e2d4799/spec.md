# Spec: Branch close loop and structured next actions

> **Date**: 2026-11-27 | **Level**: Lv3 | **Status**: Draft

## Goal

Two outcomes. First, a task branch is retired by the tool once its landing is
confirmed: one close command for a human, an ownership check at the first
commit of a task, a backstop at loop start and one verdict at the DONE exit.
Second, next-step guidance becomes structured data behind a JSON outlet,
decided by real state, rendered in both locales and pinned by tests, so a
wrong or missing hint turns a test red instead of reaching a reader.

## Motivation

Evidence collected in this repository before the design:

- 19 of the last 20 merged pull requests ran on hand-named branches closed by
  hand. The revive-ref log stops at 2026-11-09. The one loop-named branch
  (pull request 81) was left behind with a stale remote-tracking ref.
- `gos branch reap` exists but nothing in the task lifecycle calls it. Its
  active-task exemption keys on a `state.json` that the archive deliberately
  keeps until the next task starts.
- A dry run from a task branch judged `main` as `delete`: the exemption table
  has no row for the base branch.
- The publish leg has never completed a real delivery: every ledger mirror
  holds 16 disposition records and 0 closure records.
- Guidance fails in both directions. The archive hint without a remote
  promises `gos push`, which refuses without an origin. `gos status` drops its
  only unmerged-branch line once the task is archived. The loop-end guidance
  says "no delivery adapter" after a delivery. 60 of 61 next-step lines have no
  test. Under the zh locale 17 of 18 next lines are English. 8 lines name a
  `skills/` path relative to the working directory, which resolves only inside
  this repository.
- Branches are cut by hand after `gos init`: neither `gos init` nor
  `gos commit` looks at the branch. On 2026-11-18 the intent, think and plan
  commits of one task landed on the local trunk and were moved by a manual
  reset. Two continuation chains exist in the reflog: eight intent commits on
  one branch between 2026-11-04 and 2026-11-05, and a task started on
  `feat/f1-task-anchor` two days after that branch had served pull request 71.

## Requirements (R-NN)

- **R-01**: branch close loop: retire landed task branches at task end through
  a trunk-return close verb wired into the publish leg, the archive hint and
  the loop start guard, with reaper fixes that exempt the base branch and stop
  exempting archived tasks (intent recorded at init; the sequencing decisions
  below replace the publish-leg trigger with the intent-commit check, the
  loop-start backstop and the DONE verdict, D-140).
- **R-35**: next steps ship as structured data behind a JSON outlet; landing
  and closing hints are state-driven and asserted per branch.

## Approach

### Selected Approach

The lifecycle closes in this order, which is the order the repository already
uses (6 of the last 7 tasks, including all 5 Lv3 tasks):

1. Archive. The task reaches DONE. On levels below Lv3 the chain archive fires
   in the VERIFY commit; at Lv3 and above it fires at SHIP. The archive effects
   ride the pre-merge commit chain and land inside the pull request.
2. Merge. A human merges. The tool never merges on any close path.
3. Confirm, then close. The branch tip appears in the base history after a
   fetch. Only then is the branch retired.

**Branch model (D-133).** Two kinds of line. A base line is the trunk or the
developer branch named by the pin; the tool never retires it. Everything else
is a task line, whether the loop named it `auto/<task-id>` or a developer
named it by hand. A task line belongs to one task and is retired once its
content is in the base line.

**Triggers (D-140).** Four entry points share one close routine:

| Trigger | Who runs it | When | What happens |
|:--|:--|:--|:--|
| Command `gos branch close` | a human | any time; the archive hint teaches it | dry-run and apply walk one path: fetch, verdict over every local branch; with `--apply` fast-forward the base, switch when the branch underfoot is in the delete set, reap; `--apply` takes the repo lock itself |
| Intent-commit check | the agent, in conversation or in the loop | `gos commit intent`, before the first commit of a task lands | standing on the base line: pass with a notice; standing on a task line: record, owner, content; a leftover is refused with the close command, `--keep-branch` claims it; `unknown` refuses with guidance |
| Loop-start backstop | the loop | the first `ensureWorkBranch` of a run, before the dispatch-table stamp | the same ownership check; a leftover makes the run refuse with guidance, commits already on it are never moved; `unknown` passes only for the recorded work branch and the base line, any other branch is handled like a trunk checkout |
| DONE verdict | the loop | either DONE exit of `gos auto run`, only for an archived task (DONE with `completed_at`) | one fetch and one verdict on the branch underfoot; landed closes and the run ends `closed`, otherwise the run ends `done` with the command; nothing waits |

The intent-commit check asks one question, which task does this branch belong
to, in three steps:

1. Record: the branch is the active task's recorded `work_branch`, pass,
   unless the base contains its claim-time tip and the current tip differs:
   then refuse with the close command, in the backstop and the DONE verdict
   too.
2. Owner: the name is `auto/<other-task-id>`, or the branch is the
   `previous_work_branch` carried from the replaced task at any stage, refuse by
   verdict: a landed leftover names the close command, an unmerged one names
   `git checkout <base>` or `--keep-branch`.
3. Content: nobody recorded it. One verdict with the own-commit floor of
   D-131; a branch with its own commits already in the base line is refused
   with the close command; any other branch is claimed as this task's
   `work_branch` together with its claim-time tip sha and a claim mode. The
   content step needs no pin: its base is the ladder below. Outside a runner
   spawn it fetches in the user's environment; inside one it reads local refs
   only, by policy keyed on the spawn marker. Only a base that cannot be
   resolved at all, or a fetch that failed or drifted, reads `unknown`, and
   then the check refuses with guidance naming the base or the fetch;
   `--keep-branch` proceeds; step 3 never judges a remote-tracking ref it
   could not refresh. The C1 check runs first, and `--keep-branch` never
   overrides it.

**Unknown fallback (C10).** `unknown` never mutates, and each trigger says
what it does instead:

| Trigger | On `unknown` |
|:--|:--|
| Command | prints the `unknown` rows with their reason; exits 2 when any row is `unknown` or `pending` |
| Intent-commit check | refuses with guidance naming the base it could not read; `--keep-branch` proceeds |
| Loop-start backstop | passes for the recorded work branch and the base line with a stderr note; any other branch is handled like a trunk checkout: `auto/<task-id>` is cut from the local base |
| DONE verdict | ends the run as `done` with the command |

One audit record per run at most; there is no consecutive-failure counter. A
landed-branch or ownership refusal at the intent commit exits 4 with a marker
line, and the loop maps that exit to an uncounted pause with reason
`branch-landed`.

Levels differ only in where the archive node sits and whether a branch is
opened at all:

| Level | Stage flow | Chain archive node | Branch opened by the loop | Close after a hand merge |
|:--|:--|:--|:--|:--|
| Lv0 | INTENT, VERIFY | VERIFY | yes, `auto/<task-id>` cut from the base line | the command, the intent-commit check, the backstop, the DONE verdict |
| Lv1 | INTENT, BUILD, VERIFY | VERIFY | yes | same |
| Lv2 | INTENT, THINK, BUILD, VERIFY | VERIFY | yes | same |
| Lv3 and above | INTENT to SHIP | SHIP | yes | same; the publish leg, when it runs, merges before the archive |

The loop triggers are a no-op on a base-line checkout. The command sweeps
from any checkout.

**Base resolution (one resolver in core).** The pin records `{remote, base,
carriedOnRemote}`, resolved at `gos auto on`, which accepts `--base <branch>`.
The base name is the pinned base, else the base name recorded with the
`work_branch` claim, else each trunk name in core, else
`refs/remotes/<remote>/HEAD`, else the remote default branch that
`gos auto on` resolved with one `ls-remote --symref` and stored in the pin.
The fetch remote is the pinned remote, else the `--base` prefix, else the
upstream of the named local branch, else the single remote; with none of
these there is no fetch, every row carries `fetch: skipped` and
`base_source: local`, and `--base <remote>/<name>` is named when the base
itself cannot be resolved. Every successful verdict records `base_name` and
`base_source`. The resolver returns `{remoteRef, localRef,
verdictRef}`: the verdict reads the remote-tracking ref after the fetch when
the remote carries the base, and the local ref when it does not (a pinned
developer branch that lives only locally, or a gone upstream, with a row
note). A name that two remotes carry with different tips after the fetch
refuses with guidance. Every row carries `base_source`. The resolver is pure
in core with the pin passed in; delivery.cjs loads the pin and nav reaches it
through the lazy facade.

**Landed verdict (D-131).** For every branch that is not exempt by name, in
this order:

| Condition | Loop-named `auto/*` | Hand-named |
|:--|:--|:--|
| `git rev-list --count <base>..<tip>` is zero: the tip is contained in the base by ancestry | landed | `unused`, kept |
| commits outside the base, and the tip tree equals the tree of a base commit newer than the merge-base (`git log --format=%T <base> ^<tip>`) | landed | landed |
| commits outside the base, and no such tree: the tip tree is absent, or is carried only by the merge-base commit or by a commit older than it | not landed | not landed |
| base, state or git unreadable | unknown, zero mutation | unknown, zero mutation |

An unarchived DONE task's recorded branch is `keep` with the reason
`active-task-unarchived`, whatever the verdict says; `gos stage back` from
DONE clears `completed_at` so the predicate cannot go stale. The checkout
exemption is per verb: under `reap` the root HEAD branch stays `keep` with
the reason `worktree-checked-out`, because reap has no switch step; only
`close` judges it by content.

**Network (D-130).** The loop's only network call is a dedicated read-only
fetch: explicit remote and refspec, no submodule recursion, a timeout, hooks
disabled, global and system config neutralized, prompts off. Before it runs,
the remote URL, the effective values of a fixed key set (every
`credential.*`, `core.sshCommand`, `core.gitProxy`, `core.askPass`,
`http.proxy`, `http.<url>.*`, `url.*.insteadOf` and `pushInsteadOf`,
`protocol.*.allow`, `include`, `includeIf.*`, `core.fsmonitor`,
`core.alternateRefsCommand`, and the pinned remote's `url`, `pushurl`,
`proxy`, `mirror`, `uploadpack`, `receivepack` and `vcs`), and the hooks
fingerprint are compared against the pin written by `gos auto on`; the
program-valued keys are neutralized on the command line after a reset, the
credential helper by passing the pinned one, so a program planted in the
local config never runs. The remote head moving is the signal,
never drift. One call per verdict, with a timeout of 60 seconds at most; the
fetch environment sets `GIT_ASKPASS` and `SSH_ASKPASS` to a program that
fails. A failed or drifted pre-flight reads `unknown`, with at most one audit
record per run and no failure counter. The publish leg's green closure runs
the same fetch before it returns, so C1 sees the merge.

Next-step guidance is rebuilt as data. One builder produces an ordered list of
actions; each outlet renders a projection of that list:

| Outlet | Projection | Test |
|:--|:--|:--|
| `gos next` | the full list plus the handoff block | T10 |
| `gos next --json` | the full list as data, with `params` | T9, T25 |
| The Next block of `gos status` | the full list | T10 |
| `gos instructions <stage>` | the full list of the named stage, no handoff block | T10 |
| The Next tail of `gos commit` and of `gos stage` | the short projection: ids and the first runnable action | T10 |
| `gos resume` | the short projection plus the handoff block | T10 |

The auto hints of the auto family keep their own producer and are out of
scope. `gos next --json` returns the list as strict JSON with three terminal
shapes. Agents read the JSON first and dispatch by kind; a truth-table test
walks stage and state fixtures and asserts the action ids, so a missing step
fails a test.

**Action table (frozen, D-137).** Kinds form a closed enum: `command`,
`human`, `read`, `fact`, `warn`, `rule`; `gate` is retired, a gate command is a
`command`. `<cli>` is the running CLI entry pair. The Level column names the
levels that emit the row. The Verb column names the gate verb a `human` row
carries; a row without argv carries `ask` only. A gate named in the last
column is the record that must exist before the row is emitted; its own
`human` approval row comes first. Stage-work verbs the agent runs as it works
(`decision`, `truth`, `lessons add`, `checkpoint`) are not next steps and
have no row; they are in the frozen agent-runnable set.

| Stage | Level | Action id | Kind | Verb | argv template, content or gate |
|:--|:--|:--|:--|:--|:--|
| INTENT | all | `intent.confirm` | human | init | `<cli> init --confirm` |
| INTENT | all | `intent.commit` | command | commit | `<cli> commit intent`, after the intent is confirmed |
| THINK | Lv2+ | `think.read-exemplars` | read | none | install: `skills/gos-think/examples/deep-dig-cases.md` |
| THINK | Lv4 | `think.read-decisions` | read | none | repo: `.gos/project/DECISIONS.md` |
| THINK | Lv2+ | `think.decisions` | fact | none | items: the uncovered decision ids |
| THINK | Lv2+ | `think.approve` | human | approve | `<cli> approve think` |
| THINK | Lv2+ | `think.commit` | command | commit | `<cli> commit think`, after the THINK approval |
| PLAN | Lv3+ | `plan.read-spec` | read | none | repo: `.gos/task/<task-id>/spec.md` |
| PLAN | Lv3+ | `plan.gate-coverage` | command | gate | `<cli> gate coverage` |
| PLAN | Lv3+ | `plan.approve` | human | approve | `<cli> approve plan` |
| PLAN | Lv3+ | `plan.commit` | command | commit | `<cli> commit plan`, after the PLAN approval |
| BUILD | Lv1+ | `build.read-plan` | read | none | repo: `.gos/task/<task-id>/plan.md` |
| BUILD | Lv1+ | `build.tasks` | fact | none | items: task ids, waves, files |
| BUILD | Lv1+ | `build.changelog` | human | none | no argv, when a user-facing change landed: `gos changelog add` needs the sentence |
| BUILD | Lv1+ | `build.commit` | command | commit | `<cli> commit build` |
| REVIEW | Lv3+ | `review.audit` | fact | none | items: decision and requirement counts |
| REVIEW | Lv3+ | `review.commit` | command | commit | `<cli> commit review` |
| VERIFY | all | `verify.truths` | fact | none | items: the pending truth ids |
| VERIFY | Lv3+ | `verify.coldstart` | read | none | install: `skills/gos-verify/scripts/detect-coldstart.sh` |
| VERIFY | all | `verify.gate-all` | command | gate | `<cli> gate all` |
| VERIFY | Lv0-2 | `verify.approve-archive` | human | approve | `<cli> approve archive`, before the VERIFY commit |
| VERIFY | all | `verify.lessons` | human | none | no argv, when the lessons gate is open: `gos lessons add` needs the lesson text, or a recorded skip |
| VERIFY | all | `verify.commit` | command | commit | `<cli> commit verify`, after the ARCHIVE approval on Lv0-2 |
| SHIP | Lv3+ | `ship.changelog` | human | none | no argv: `gos changelog add` needs a sentence from the user |
| SHIP | Lv3+ | `ship.cleanup-scan` | read | none | install: `skills/gos-ship/scripts/cleanup-scan.sh` |
| SHIP | Lv3+ | `ship.lessons` | human | none | no argv, when the lessons gate is open |
| SHIP | Lv3+ | `ship.approve-archive` | human | approve | `<cli> approve archive` |
| SHIP | Lv3+ | `ship.archive` | human | archive | `<cli> archive`, after the ARCHIVE approval |
| SHIP | Lv3+ | `ship.push` | human | push | no argv: the push message comes from the changelog; a fact with a plain-git recipe when there is no remote |
| DONE | all | `done.approve-archive` | human | approve | `<cli> approve archive`, DONE without `completed_at`, before the approval exists |
| DONE | all | `done.land` | human | push | no argv: the pull request, or a plain-git recipe without a remote; before `done.close-branch` when the branch has commits not contained in the base |
| DONE | all | `done.close-branch` | human | close | `<cli> branch close --apply --base <base>`, whenever the task is archived and its recorded or derived branch still exists |
| DONE | all | `done.archive` | human | archive | `<cli> archive`, DONE without `completed_at`, after the ARCHIVE approval |
| DONE | Lv4 | `done.claim-phase` | command | phase | `<cli> phase claim <index>`, task archived, when a phase is pending and its predecessor is closed |
| DONE | Lv4 | `done.phase-undone-park` | command | phase | `<cli> phase park <index> --undo`, task archived, when a phase is parked |
| DONE | Lv4 | `done.phase-mark-done` | human | phase | `<cli> phase mark-done <index>`, task archived |
| DONE | all | `done.init-next` | human | init | no argv: the next task needs the user's intent |
| no task | Lv4 | `start.claim-phase` | command | phase | `<cli> phase claim <index>`, when `project.json` has a pending phase |
| no task | all | `start.init` | human | init | no argv |
| corrupt | all | `repair.state` | fact | none | how to repair or re-initialize |

### Alternatives (Rejected)

- ~~Close inside the publish leg~~: that path has zero completed deliveries and
  levels below Lv3 never reach it.
- ~~Close at the next task start only~~: the branch stays between tasks, which
  is the reported symptom.
- ~~Remind only, deletion as a human gate~~: an intermediate ruling, withdrawn
  by the user after seeing the reminder options.
- ~~Merge first, archive second~~: the designed order when the publish leg
  runs, but it reorders the working habit and rests on an unused path.
- ~~A landing watch that polls for the merge~~: holds both locks for up to 45
  minutes (D-135).
- ~~The ownership check at `gos init`~~: the branch is cut after init, so init
  sees the wrong branch (D-134).
- ~~The tool cutting the task line at the intent commit~~: 32 test calls commit
  on the base line and the cut-it-first habit would be taken away (D-134,
  deferred idea DI-7).
- ~~JSON without argv for gate actions~~: the agent runs the gate verb after
  the user agrees, so the flow needs the argv (D-137).
- ~~An interactive-terminal confirmation on gates~~: changes the gos-ship flow
  out of proportion to this task (D-137, deferred idea DI-6).

## Constraints

These are invariants of the design, not options.

- C1. After a branch has landed, no commit is created on it. The check is the
  first statement of the commit command, before the chain archive call. It
  reads local refs only and never fetches: the commit-path test injects a git
  runner and asserts that no network verb runs. Its base is the pinned base
  line, else the base name recorded with the `work_branch` claim, else the
  first trunk name that resolves as a remote-tracking ref, else the local
  trunk. A refusal names `gos archive` at the archive-carrying
  commit points and at DONE without `completed_at`, and names
  `gos branch close --apply --base <base>` at DONE with `completed_at`; the
  test holds one wording row per stage. A branch whose tip is contained in
  the base never triggers, unless the tip differs from the claim-time tip
  recorded with `work_branch`: a stage commit on a branch merged by
  fast-forward or by a merge commit counts as landed. The check runs before
  the ownership check of D-134, and `--keep-branch` never overrides it. When
  the verdict is unknown the commit passes with a warning, and one test case
  covers it. A refused commit leaves `state.json` and the index
  byte-identical; the commit command accepts an injected git runner for these
  checks.
- C2. The loop's close runs under the run lock the loop itself holds. "Own
  process" means the store's in-process ownership marker, never the pid field
  of the lock record or an environment marker; a lock held by any other live
  process still blocks.
- C3. The loop's only network git call is the dedicated read-only fetch of
  D-130, verified against the pin written by `gos auto on`. The command-line
  forms use the user's own environment. One argv choke point in the loop's git
  runner denies every network verb outside the fetch primitive and admits
  `fetch` in one more shape only: `[fetch, ., <full-ref>:<full-ref>]`, no
  leading `+`, no option, full ref names on both sides. The choke point pins
  `LC_ALL=C` and `LANG=C`.
- C4. The trunk name list has one definition, in core, asserted by grep; the
  base line is read from the pin and resolved by the ladder in the Approach.
  The loop, status and the reaper read them there; status lives in nav and
  cannot require ops.
- C5. New function names are globally unique, requires are not destructured,
  and the function-count pins move once at aggregation.
- C6. Every new user-facing string is a locale key present in both locales.
- C7. The stdout of `gos next --json` is one strict JSON document. In JSON
  mode `console.log` is redirected to stderr for the command's lifetime, so no
  uncovered print can leak. `status` is `active`, `no-task` or `corrupt`; no
  task exits 0, corrupt exits 1. Corrupt means a failed parse, a non-object
  root, a missing required key (`intent`, `current_stage`, the four
  collections), an emptied collection or a schema from a newer CLI, each with
  an `error.code`.
- C8. Gate actions never auto-run. `human` is a closed kind whose verb set
  equals the gate verb list (approve, archive, push, `close --apply`,
  `phase mark-done`, `init`); executors run only `command`. Kinds form the
  closed enum of the action table. Every `command` verb is in the frozen
  agent-runnable set. argv comes from frozen templates; every slot is
  literal-runnable; a `human` action whose slots are not literal carries no
  argv. The verb of a `human` row is its Verb column; a row without argv
  carries `ask` only. An action whose verb needs a recorded approval is
  emitted only after the approval exists.
- C9. Every git call made by the loop and by the close routine goes through
  one argv choke point that prefixes `-c core.hooksPath=/dev/null`: the fetch,
  the fast-forward, the checkout of `ensureWorkBranch` and of close, and the
  deletions alike.
- C10. The shared close routine returns a result and never exits the process:
  `landed`, `not-landed`, `unknown`, or after mutation `partial` with
  `deleted`, `switched` and `pending`. `unknown` means zero mutation and the
  per-trigger fallback of the Approach. The command exits 0 when it
  completed, 1 when it refused before any mutation, and 2 when it completed
  with `unknown` or `pending` rows.
- C11. One render choke point sanitizes every text field (control characters,
  newlines, terminal escapes, bidi marks stripped, 200 codepoints) with
  single-pass interpolation. Interpolated values ride in a separate `params`
  object.

## Design Decisions (D-NN)

### D-115: Close loop = one close command plus the DONE landing watch and the start guard; the archive hint teaches the command

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | 19 of the last 20 merges ran on hand-named branches closed by hand and the revive-ref log stops at 2026-11-09, so closing cannot ride one path or key on auto-prefixed names | one routine serves the manual merge path, the loop and the next task start; works for any branch name | three trigger points to build and test; the close runs git operations that can fail in several ways | `gos branch close`, the DONE exit of `gos auto run`, `ensureWorkBranch`, the archive hint |
| B | The publish leg is the mechanical merge point, so its tail is the natural place to close | smallest diff: one module plus its tests | the publish leg has never completed a real delivery (0 closure records in every ledger mirror) and levels below Lv3 never reach it; the manual merge path stays uncovered | the publish leg tail only |
| C | A lingering branch is harmless until the next task starts on it | zero new command; the start guard alone guarantees trunk posture | the branch stays between tasks, which is the reported symptom; nothing is offered to a repo that never runs the loop | `ensureWorkBranch` only |

why-not: B — a path with zero real deliveries cannot carry the close; C — leaves the reported symptom in place and offers nothing outside the loop.
recommendation: A — conditional: if the publish leg becomes the standard delivery path, its tail can call the same routine.
deepen: closed - merged PR head names (20 rows), revive-ref dates (16 refs, newest 2026-11-09), loop end at DONE, publishLeg call site at SHIP, reflog checkout footprint of the previous task.

- **Decision**: one close routine, several triggers (command, loop paths),
  and an archive hint that names the command. The trigger set is D-140.
- **Rationale**: recorded at intent time and amended twice as the sequencing
  rulings landed: the loop-side trigger moved from the publish leg to the loop
  paths, and after the red team to the intent-commit check, the loop-start
  backstop and the DONE verdict.

### D-116: Close verb = new subcommand gos branch close, sweeping every landed branch, dry-run by default, --base required

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | `reap` already scans every local branch, and leftovers arrive in batches: 11 of 17 revive refs came from three batches | one model: close is fetch, verdict over every local branch, switch to the base branch, then reap all landed branches; one command on the manual path; per-branch JSON as today | `branch` grows from one subcommand to two, so the registry, two locales and README gain entries; a sweep has a wider blast radius, bounded by the dry-run default and revive refs | the archive hint's command line, the landing watch, new T121 cases |
| B | no new name; reuse the registered subcommand | the registry gains one flag; reap's help and tests extend in place | a refs-only command starts switching checkouts, beyond the contract recorded in the registry; the name stops explaining itself | the same three callers, with a longer command line |
| C | one task leaves one branch | smallest scope, least chance of a wrong delete | leftovers arrive in batches, so a second reap run is still needed; same entry cost as A | the same entries as A plus a second command on the manual path |

why-not: B — makes a refs-only command switch checkouts and blurs two meanings; C — leftovers arrive in batches, so one more run is still needed.
recommendation: A — conditional: the dry-run default and `--apply` carry the same safety model as reap.
deepen: closed - 14 merged PRs tip tree equals squash tree, git 2.34.1 lacks merge-tree --write-tree, origin/HEAD is not a symbolic ref, an archive tail carried across a switch, fetch is not enforced by reap.

- **Decision**: `gos branch close [--dry-run|--apply] --base <branch>`. The
  sweep over every local branch lives in this command only. Amended after the
  red team: dry-run and apply walk one path and both fetch (D-138); the branch
  underfoot is judged by content (D-132); rows read `would_delete` and
  `applied`.
- **Rationale**: the dig showed the landed verdict held for 14 of 14 recent
  merges. The amendments keep the verdict and narrow who may sweep.

### D-117: Close routine lives in branch-reap.cjs as an exported function API

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | verdict, deletion and close are one chain of knowledge, and ops/auto is not a module root, so the new requires are same-module edges | one home for landed-branch knowledge; only function counts move, not the scan set or the frozen set; T121 stays the single test home | the file grows from 223 to about 400 lines; its recorded refs-only contract must be rewritten; it gains checkout switching and a network fetch | `cmdBranch` subcommand dispatch, one require each in the landing watch and the start guard |
| B | reap's refs-only contract deserves to stay untouched | cleanest split: reap judges and deletes, close returns, fast-forwards and fetches; small focused files | a new module moves four ledgers together (T46 scan set, fnTotal, fnDist, T25 frozen set); the knowledge splits across two files | the same callers plus four ledger updates |
| C | the close follows the merge it cleans up after | no new dependency for the publish leg; the start guard reaches it through the lazy leg | three callers exist and two have nothing to do with publishing; the publish leg never runs without a GitHub remote; the command line would load the whole auto stack | the publish leg, `legDeliveryPublish`, a reverse require in branch-reap.cjs |

why-not: B — four ledgers move to save one contract sentence; C — the wrong home for three callers, two of them non-publishing.
recommendation: A — conditional: if the refs-only contract of reap is treated as immovable, B with its ledger work.
deepen: closed - map blast (3 impacted files, T124 must-run), require-allowlist moduleRoots, static and lazy requires of the three hosts, file sizes, push.cjs no-origin refusal and the not-github-remote path.

- **Decision**: `branch-reap.cjs` exports the verdict, the apply step and the
  close routine; the command-line entry is a thin wrapper; the loop receives
  the routine through an injectable handle.
- **Rationale**: no new module. The claim that no ledger moves was wrong for
  the T46 directory ledger: `loop.cjs` requiring `../branch-reap.cjs` is the
  reverse of the one listed pair, so the exception list gains ops/auto to ops
  and both edges are named; `edge-baseline.json` is a companion artifact.

### D-118 (superseded): Start guard auto-closes a landed stale branch before creating the work branch, failing closed to a refusal

This decision was superseded by D-119, whose remind-only rule was in turn
superseded by D-120. The live statement is D-120 and D-140; the card is kept
because the options were weighed here.

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | the only real harm of a leftover branch is starting the next task on it; closing at the start point needs no one to remember | self-healing when the close never ran; every task starts from trunk posture | the start path gains a checkout (plus fetch and fast-forward with a remote) that can fail on a dirty tree and must fall back to a refusal; it deletes the branch the user stood on, keeping a revive ref; the reaper must accept a lock held by its own process | the new branch handling in `ensureWorkBranch`, an injectable close handle in the loop, the own-process lock rule, T104 cases from zero |
| B | the start path must stay non-destructive; deletion belongs to an explicit command or the publish leg | run-lock semantics unchanged; nothing deleted on the user's behalf; the same shape as the existing refusals; smallest implementation | one manual step; the loop runs detached, so a refusal lives in a run report nobody reads | a new guidance key, the refused line of the run report, T104 cases from zero |
| C | zero behavior change is safest | no new path to get wrong | the continuation still happens: `feat/f1-task-anchor` served pull request 71 and 24 more commits on pull request 78 | one stderr line at loop start |

why-not: B — a refusal lands in a detached run report nobody reads; C — changes no outcome.
recommendation: A — conditional: every failure path falls back to the refusal of B.
deepen: closed - PR 71 and 78 shared branch ancestry, run lock record fields, reaper refusal under a live lock, zero test references to ensureWorkBranch and TRUNK_BRANCHES, 19 guidance call sites.

### D-119 (superseded): Branch deletion is a human gate: the tool reminds and offers gos branch close, never deletes on its own

Superseded by D-120 after the user, having seen the reminder options, chose
automatic closing.

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | pushes are already user-executed with a printed hint, and the same rule covers branch deletion | nothing is deleted without a human act | every task gains a manual step, and forgetting returns the reported leftover | reminders at the archive hint, `gos status` and loop start |
| B | the merge has an objective signal a machine can confirm | no manual step after a merge | deletion without a human act, against the printed-never-invoked rule used for pushes | the automatic close |
| C | a reminder that can be ignored is no gate | forces one decision per task | two human gates per task | the loop pause branch, a keep flag |

why-not: B — deletion without a human act, against the push rule; C — turns one gate into two.
recommendation: A — unconditional at the time of the ruling: the user ruled that deletion mirrors the push gate.
deepen: closed - user ruling, no option dig was requested.

### D-120: Automatic close restored: landing watch and start guard close landed branches; the command serves manual merges

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | after weighing the reminder options the user chose automatic closing | no manual step; the close follows the confirmed merge | deletion without a human act; safety rests on the landed verdict, revive refs and fail-closed refusals | the landing watch, the start guard, the command for manual merges |
| B | remind only, and deletion stays a human act | nothing is deleted without a human | one manual step per task; the reported leftover returns whenever it is skipped | reminders at the archive hint and at loop start |
| C | remind and pause unless the branch is kept explicitly | forces one decision | two human gates per task; in a detached run the pause is only a failed report | the loop pause branch, a keep flag |

why-not: B — the stated goal was a complete cycle without a manual step; C — turns one gate into two.
recommendation: A — unconditional: user ruling after seeing the reminder options.
deepen: closed - user ruling, no option dig was requested.

- **Decision**: automatic closing on the loop paths; the hint and the command
  remain for the manual merge path, because no tool runs after a hand merge.
  Amended after the red team: the DONE exit runs one verdict (D-135) and the
  start guard lives at `gos commit intent` with a loop-start backstop (D-134).

### D-121: Sequence is archive, then merge, then close: the branch is retired only after the merge is confirmed

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | 6 of the last 7 tasks archived before the merge, all 5 Lv3 tasks among them | keeps the working habit; the archive rides the pre-merge commit chain, so its effects land inside the pull request | the close cannot hang on the archive; it needs a trigger that runs after the merge | the DONE landing watch, the archive hint, the refusal of a stage commit on a landed branch |
| B | the designed order when the publish leg runs: merge, watch CI, then archive | the close is simply the last step of the archive | it reorders the working habit and rests on a path with zero completed deliveries | the publish leg tail |
| C | a close pass at every loop start regardless of sequence | one trigger for every level | it would delete before the merge is confirmed whenever the loop runs between archive and merge | every loop start |

why-not: B — rests on a delivery path with zero completions; C — would delete ahead of a confirmed merge.
recommendation: A — unconditional: user ruling.
deepen: closed - archive timestamps against merge times for the last 7 tasks, chain-archive node per level (VERIFY below Lv3, SHIP at Lv3 and above), commit.cjs always committing `.gos/` changes.

- **Decision**: archive first, merge second, close third. Constraint C1
  follows: once the branch has landed, the archive-carrying stage commit
  (`gos commit ship`, and `gos commit verify` below Lv3) is refused with
  guidance to run `gos archive`, because a commit created after the merge
  would make the branch unretirable. The evaluation point and the unknown
  rule are in C1 as amended.

### D-122 (superseded by D-140): Close triggers are layered: the human command, the DONE landing watch and the start guard backstop all ship

Superseded after the red team: a watch holds both locks and the loop start
comes after the intent commit in hybrid mode. The live statement is D-140; the
card is kept because the options were weighed here.

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | the human merges, so a human confirming is the most direct | zero new mechanism; the command confirms by itself because it deletes only landed branches | one manual step per task, and forgetting returns the leftover | one line in the archive hint |
| B | a confirmed merge has an objective signal, the branch tip entering the base history, so the machine can confirm it | closes right after the merge with no further action; never merges, so the merge stays a human gate; usable without the loop through A | a detached run holds the run lock while waiting, so other `gos auto run` calls are refused; it needs a wait bound; each poll is one privileged git call; the task branch name is not persisted, so only the current non-trunk branch can be watched | the DONE exit of `drive`, the CI-watch interval and timeout, a timeout guidance key, T104 and T105 assertions |
| C | a branch kept until the next task starts is harmless | zero new mechanism | the branch stays between tasks, the reported symptom | the start guard |

why-not: A alone — one more step per task and the leftover returns when it is skipped; C alone — the branch stays between tasks.
recommendation: all three — unconditional: user choice. A stays for repos without the loop, B closes right after a hand merge, C catches a close that never ran.
deepen: closed - DONE early exit and lock order, loopBranch persistence, publish-leg watch defaults, the landed verdict as the confirmation signal.

### D-123: Base exemption is two-fold: the branch named by --base and every trunk name are never reaped; --base must name a branch

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | the base is the line that must never be deleted, and the close routine already derives the local base branch from the base argument | one derivation reused twice; holds for main, master and release bases; no cross-module dependency | a trunk the base does not name is unprotected; a tag or commit base has no name to compare | a new row in `exemptionReason`, a branch-name check on the base argument, T121 cases |
| B | trunk names are a small fixed set that already exists | independent of how the base is spelled; main and master are both protected | it cannot protect a non-trunk base such as a release branch; the reaper would need the list from the loop module, which will itself require the reaper | the list's new home, the loop reading it there, T121 cases |
| C | the name rule and the list each cover what the other misses | widest protection: the base-named branch and every trunk name | both sets of changes, including moving one constant | everything A and B activate |

why-not: B alone — leaves release bases unprotected and needs the dependency fixed first; A alone — leaves an unnamed trunk unprotected.
recommendation: C — unconditional: user choice. The list moves to core, not to the auto store, because nav cannot require ops; the base argument must name a branch.
deepen: closed - dry-run verdicts before and after switching to main, exemption table rows, the single home of the trunk list, loop-to-reaper dependency direction, base spellings in the help hint and the publish leg.

- **Decision**: `exemptionReason` gains two rows, base-named branch and trunk
  name. `--base` that is not a branch is refused by reap and by close, and it
  resolves only to `refs/heads/X` or `refs/remotes/<remote>/<X>`. The trunk
  list moves to core; `loop.cjs` and `status.cjs` read it there.

### D-124: Landing hints are state-driven with per-branch assertions, and next steps ship as structured data behind a JSON outlet

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | fixing the one known false sentence is enough | smallest change | three wrong hints and one missing one remain | one sentence in `archivePushHint`, one T76 assertion |
| B | a hint must be decided by real state, and every branch needs an assertion that runs in the matching fixture | both archive-hint branches are asserted and executable in their fixtures; `gos status` names landing and close after archive; the loop-end guidance splits by delivery | the change grows from one sentence to five outlets, and each assertion needs its fixture | `archivePushHint` both branches, `doneHint`, `auto.loop.taskAtEnd` in both locales, the gos-ship skill, README, T76 and status tests |
| C | agents and plugins should not parse prose, and 60 of 61 lines have no test | every next step becomes data, so a wrong or missing one turns a test red | a new output contract and its consumers; about doubles the task; no programmatic consumer exists today | the action model, `gos next --json`, plugin and skill consumers, a truth-table test per stage and state |

why-not: A — three wrong hints and one missing one stay; C without B — a data model over guessed state only launders the errors.
recommendation: B and C together — unconditional: user choice after a necessity dig.
deepen: closed - registry next entries and locale command spellings at name level, the no-remote hint against the push no-origin refusal, the archived branch of doneHint dropping its ahead-of-main line, 61 prose lines across 7 stages, the plugin hint channel shape, no programmatic consumer, one recorded guidance incident.

- **Rationale for keeping C**: name-level checks cannot catch a hint whose
  command refuses in that situation; the only recorded guidance incident (a
  stale banner driving a wrong `mark-done` suggestion) is the class that
  self-referential live-state data prevents; D-04 already calls fix-hints a
  dead end. The dig also showed no programmatic consumer exists today, so the
  value of C is testability of all 61 lines, not consumption.

### D-125: Next-action model = id, kind, what, why, fix, optional argv and path; commands as argv arrays, reads as resolved paths

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | a machine needs only what to do and how to run it | fewest fields, simplest rendering; all 61 lines fit | one text field mixes what, why and how, so none can be asserted or localized on its own | the JSON outlet's output shape, the renderer |
| B | 90 locale guidance entries already speak what, why, fix | one vocabulary across the guidance table; fix is the executable step; argv is an array, as the reaper's JSON already emits; id lets a truth table assert that no state lacks a next step | three more fields than A; all 61 lines split into three parts | everything in A, plus a consistency test between the guidance table and the model |
| C | conditions and sources written as data are more testable | condition, severity, version and source are all machine-assertable | four more fields per line for 61 lines; tests cover conditions by building states, and kind expresses severity | everything in B, plus validation of four fields |

why-not: A — a single mixed sentence can be neither asserted nor localized; C — four extra fields per line that tests can cover without them.
recommendation: B — conditional: a blocking flag can be added if the plugin needs to filter; kind values follow the real lines: command, read, gate, fact, warn, rule.
deepen: closed - what/why/fix counts in both locales, the revive argv precedent, the kind split of the 61 lines, the plugin prompt telling agents to read status prose, the loop hint channel shape; second round: rendered zh output, suite-wide verbatim pins, cwd-relative skill paths.

- **Decision**: stored form carries an id, a kind and a locale key per text
  field; what, why and fix are resolved at render time. Command actions carry
  `argv`, read actions carry `path` resolved against the install root, never
  the working directory. Amended after the red team: `fact` actions carry a
  non-localized `items` list for dynamic rows (decision titles, truth
  descriptions, plan fields), `human` joins the kinds (D-137), and the
  interpolated values ride in `params` (C11).

### D-126: Next actions exit through gos next --json; prose stays the default; both render from one data source

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | gos next already answers what to do right now and only lacks a machine-readable form | follows the dominant convention, four commands take a json flag; no new command name; prose and JSON share a source | the placement line now printed to stdout must move to stderr; the registry gains the flag | the json branch of `cmdNext`, the registry flag, T26 assertions |
| B | one call returns state and actions | one outlet for everything | it binds the human dashboard to the machine contract, so any display change can break the schema, and action-only callers parse the whole block | a JSON form of `printStatus`, a larger schema and test surface |
| C | stage workers already read the always-JSON context command | one call for everything; no new flag | actions gain a second producer, needing a consistency test against drift | a new field in `cmdContext`, two consistency tests |

why-not: B — a machine contract must not ride on the human dashboard; C — two producers for one thing is one more drift to guard.
recommendation: A — conditional: if stage workers turn out to need everything in one call, embed the same array in `gos context` with A as the single producer.
deepen: closed - registry entries for next, status and context, existing json flags, the stderr banner against stdout JSON, the gos next placement line on stdout, the necessity dig.

- **Decision**: each outlet renders a projection of one action list, as the
  outlet table in the Approach states; the handoff block is a projection of
  the same list, and the auto hints stay with their own producer.

### D-127: Next-step text lives in locale keys, en and zh, rendered from one data source; no hard-coded guidance strings

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | moving and correcting is the goal, and localization is not | changes concentrate on the move; the four pinned fragments stay verbatim; new landing and close guidance is bilingual by the existing key pattern | the mixed-language status quo stays: under zh 17 of 18 lines are English | the renderer, the data migration, a truth-table test, install-resolved paths for 8 lines |
| B | once data-driven, localization is one more layer of keys | every next step has Chinese; fixes the 17 English lines under zh | about 61 actions times three fields times two locales, roughly 360 strings to write and maintain | about 180 new locale keys in each language, parity tests |
| C | cheapest move | lowest cost | two truths that will drift, the very class this task closes | a consistency test that is bound to be needed |

why-not: A — leaves 17 of 18 lines in English for zh users, which the user chose to fix now; C — two truths drift.
recommendation: B — unconditional: user choice after seeing the zh counts.
deepen: closed - rendered zh output counted for next and status, suite-wide verbatim pins of 12 prose phrases, cwd-relative skills paths in 8 lines, the install root for path resolution, locale-keyed against hard-coded line counts.

### D-128: Agents take next steps from gos next --json first; plugin and router first step name it; gates never auto-run

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | agents work today on prose, so one more outlet is enough | smallest change | agents stay on prose and the structured outlet idles, the state the necessity dig found | one line in the command shortlist |
| B | the goal is that agents stop parsing prose, so the instruction itself must change | agents get structured actions from the first step; command actions carry argv, so no command is picked out of a sentence; four outlets already share one builder, so one migration covers them | the plugin's hard instruction and the router's first-step rule change, and assertions missing today must be added; human prose still renders from the same data | the plugin instruction, the router first step, the shared builder behind next, status, instructions and the commit Next tail |
| C | turn the next step from advice into one executed action | saves the hop from reading to running | state-changing commands run without a human act and human gates become decorative | an executor, gate classification, an approval bypass surface |

why-not: A — an outlet nobody is told to use; C — turns advice into execution and bypasses the human gates.
recommendation: B — conditional: gate actions only ever render; command argv exists so an agent can run it verbatim.
deepen: closed - plugin bootstrap (instruction injection only), four outlets sharing one builder, zero skill mentions of gos next, zero tests pinning the plugin instruction.

- **Decision**: agents read the JSON first and dispatch by kind; the router
  first-step rule and the plugin instruction name the outlet. Amended after
  the red team: the core shortlist stays untouched (D-139), and `human`
  actions ask first and run their argv only after consent (D-137).

### D-129: Next-action JSON carries schema_version and gos_version; text in the active locale; additive-only within a version

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | gos help with the json flag already stamps both fields, and T74 guards en and zh parity | matches the existing machine outlet; small payload; parity assertions extend from T74 | the same action reads differently per language environment; a caller wanting English sets the language variable | top-level fields of `gos next --json`, parity assertions in T74, a stated version policy |
| B | machine consumers should not depend on the environment language | self-contained payload, stable across locales | every action's three text fields double, and it diverges from the existing help outlet | a nested text structure, a larger shape test |
| C | simplest | fewest fields | an unversioned machine contract promises nothing, against the recorded rule that json is the only legal machine mode; zh agents get English | nothing new |

why-not: B — doubles the payload and diverges from the existing machine outlet; C — an unversioned contract promises nothing.
recommendation: A — conditional: the policy states that a version only adds fields, never renames or removes them, and that breaking changes bump the number.
deepen: closed - help json version fields, context and reap payloads without versions, the sole-legal-machine-mode principle, the locale source, T74 as the parity guard.

### D-130: Loop network calls use a dedicated read-only fetch verified against a pin written by gos auto on

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | a dedicated fetch with a run-start snapshot held in memory: tampering inside one run is caught by comparing against the run start | no pin file and no human step, works on the first run; a moved remote head is no longer drift; one network call per verdict; the push path is untouched | tamper that survives to the next run is captured as the baseline; with no trusted source for credentials they are cleared, so a private repository reads unknown | the DONE verdict and the loop-start backstop through the close routine, the unknown verdict row, a real fetch test, C3 |
| B | a dedicated fetch verified against a pin written by `gos auto on`: that command is already the human act that enables the loop, so it records what is trusted at no extra step | tamper across runs is detected; the pinned credential helper is passed explicitly and a helper planted in the local config never runs; only the dangerous config keys and the hooks fingerprint are compared, so ordinary config changes never trip | `gos auto on` writes one more machine-local record; a legitimate change of a dangerous key, or a real tamper, needs a re-pin; a real fetch test is still needed | the same consumers, the pin step in `cmdAutoOn`, the pin record, the re-pin guidance key |
| C | the loop makes no network call: freshness is the command's job, it fetches in the user's environment | nothing to sanitize inside the loop, no lock held on a network call | a stale local base reads a merged leftover as not landed and the next task continues on it; auto-close then depends on a manual step, which D-120 rejected | a local-only verdict, the pass-through rule, the archive hint as the only fetch path |

why-not: A — tamper between runs goes undetected and a private repository falls back to the command; C — a stale local base cannot tell a merged leftover from live work.
recommendation: B — unconditional: user ruling, on the premise that `gos auto on` stays the human act that enables the loop.
deepen: closed - pinBaseline test-only callers, no-baseline return, remoteHead drift into a 100-record breaker ring, extra ls-remote, hardcoded origin, sandbox .git bind, credential-helper probe on git 2.34.1.

- **Decision**: a dedicated read-only fetch in delivery.cjs reuses the
  neutralized environment of the push path and verifies remote URL, dangerous
  config values and hooks fingerprint against the pin written by `gos auto on`.
  The remote head is never compared. The pin also names the base line (D-133).
  A failed or drifted pre-flight reads `unknown`, with at most one audit
  record per run and no failure counter.
- **Rationale**: `runPrivilegedGit` loads a baseline that no command writes
  (pinBaseline has test callers only) and reads a moved remote head as drift,
  so the merge it waits for would trip the breaker. Wiring the missing pin for
  the push path is deferred (DI-9).

### D-131: Loop triggers retire only the branch underfoot; hand-named branches need one own commit to read landed

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | one run deletes at most one branch, the one the user stands on | a fresh branch and a fast-forwarded long-lived branch can never be swept by the loop; the sweep stays in the explicit command; a fourth verdict `unused` | other landed leftovers wait for the command; one more git call per verdict; the JSON summary gains a key | the scope argument of the close routine, the DONE verdict, the loop-start backstop, `unused` cases in T121 |
| B | both triggers call one routine with one scope | leftovers disappear without anyone remembering the command | a detached run deletes every landed branch at once, including long-lived ones meant to stay open; one wrong verdict costs more; a name filter is needed for safety | the sweep in both triggers, a keep list, more T121 sweep cases |
| C | deletion belongs to the explicit command | zero deletions by the loop, the simplest verdict | contradicts D-120; the branch stays until someone runs the command, the reported leftover | a switch-only step in `ensureWorkBranch`, the command as the only deleter |

why-not: B — a detached run deleting every landed branch multiplies what a wrong verdict costs and takes branches the user meant to keep; C — pushes deletion back behind a manual step, which D-120 rejected.
recommendation: A — unconditional: user ruling.
deepen: closed - live dry-run verdicts, tree-membership verdict lines, the work branch cut at every task start, the pass-through on non-trunk branches, the dirty-baseline exclusion in the advance commit, the three-value verdict set in T121.

- **Decision**: the loop triggers judge the branch underfoot only. A hand-named
  branch with no commit outside the base reads `unused` and is never deleted
  nor switched away from; a loop-named `auto/*` branch is retired whenever its
  tip is contained in the base line. Known limit: a hand-named branch merged
  by fast-forward or by a merge commit is indistinguishable from a fresh
  branch and stays for the command. The verdict order, the ancestry test, the
  newer-than-merge-base rule for the tree match and the base ladder are in the
  Approach; every row carries `base_source`.

### D-132: Close judges the root HEAD branch by content; only linked worktrees keep the checkout exemption

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | verdict first: only the root worktree's HEAD is a checkout the close may move safely | the branch underfoot can be retired; linked worktrees stay protected; the dry-run reports the post-switch result | the exemption must tell the root worktree from linked ones; a switch can fail on uncommitted changes, ruled under D-138; the `main: keep` pin of T121 C7 is rewritten | the exemption table, the switch step of close, T121 cases standing on a landed branch |
| B | exemption unchanged: the branch underfoot always stays, switching a checkout is the user's own act | no new logic, T121 unchanged | both loop triggers report closed with zero deletions; one manual step after every merge | nothing new; the archive hint tells the user to switch first |
| C | switch first, then sweep under the current exemption: closing always happens on the base line | the exemption table is untouched, one path | moves the user's checkout even with nothing to delete; the archive tail can make the switch fail; mutation before verdict, so the dry-run cannot predict it | the entry order of close, T121 cases |

why-not: B — turns both loop triggers into no-ops; C — moves the checkout before judging and the dry-run cannot predict a failed switch.
recommendation: A — the user deferred with "continue" and the recommendation was taken.
deepen: closed - exemption table and worktree listing, the C5 and C7 pins in T121, update-ref probes on git 2.34.1, the detached pin worktrees.

- **Decision**: the root worktree's HEAD branch loses the checkout exemption
  and is judged by content. A HEAD branch that reads `manual` makes close stay
  where it is; other landed branches are still swept. A linked worktree's
  branch stays `keep`, because `git update-ref -d` deletes a branch checked
  out there without complaint. The dropped exemption is close-only:
  `exemptionReason` takes the verb, and under `reap` the root HEAD branch
  stays `keep`, because reap has no switch step.

### D-133: The base line is read from the gos auto on pin: the trunk or a developer branch; all other branches are task lines

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | the base line is the trunk only: one feature or optimization equals one task equals one branch that goes straight to the trunk | matches 19 of 20 merged pull requests; one verdict level | a long-lived developer branch such as develop is treated as a task line and the loop commits on it, as today; a feature split into tasks cannot land them independently | the claim rule at the intent commit, the pass-through in the loop, close against the trunk |
| B | the base line comes from the pin: the trunk or a developer branch, and the pin already records the remote | unpinned behavior equals A; pinning a developer branch yields nesting: a task started there gets `auto/<id>` cut from it and retired back into it; the base line is exempt under D-123 and never deleted | the trunk is no longer a constant in the loop; the verdict must judge a non-trunk base; a develop-base fixture set | the base field of the pin, the base check in `ensureWorkBranch`, the base of close, non-trunk base cases in T104 and T121 |
| C | nested by default: every non-trunk branch is a base line, the loop always cuts `auto/<id>`, and task lines never mix with base lines | the tidiest rule | one more human merge per task back into the developer branch; the single-layer habit of 19 of 20 breaks | everything in B plus migration notes for the default |

why-not: C — adds a human merge to every single-layer task for nothing; A — a long-lived developer branch becomes a task line, the problem R2-10 named.
recommendation: B — unconditional: user ruling.
deepen: closed - the trunk constant and the pass-through line in the loop, the single-layer habit behind 19 of 20 merged pull requests, the base exemption of D-123, the pin record of D-130.

- **Decision**: the pin names the base line. Standing on it at task start, the
  loop cuts `auto/<task-id>` from it; the verdict judges against it. Without a
  pin the base line is the trunk name list in core. Every other branch is a
  task line, named by the loop or by a developer, and the two are treated
  alike.

### D-134: The task-line ownership check runs at gos commit intent, the first commit landing spot, and refuses a leftover branch

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | the branch underfoot becomes the task line only at the first commit, and conversation and loop both pass through this one command | no blind spot; when refused the state already exists, so the branch is fixed and this one command re-runs; the 32 existing test calls stay untouched because they commit on the base line and only get a notice | one fetch on a hand-named branch; ownership memory reaches one task back (`previous_work_branch`), older hand-named leftovers rely on the content verdict; a deliberate continuation needs an explicit switch | the branch check in the INTENT path of `cmdCommit`, the `work_branch` field and its claim flag, the loop-start backstop, new test cases |
| B | the earlier the notice the better: an early notice at init plus the full check at the intent commit | standing on a leftover at init is reported at once with zero network, by name and by the previous record | two wiring points and two test sets; the branch may not exist yet at init, so the early notice cannot see the final task line | the zero-network check in `cmdInit` plus everything in A |
| C | a forgotten branch is backstopped by the tool: the check at the intent commit, and the tool cuts `auto/<id>` when standing on the base line | a commit can no longer land on the trunk in conversation mode; the landing spot is always a task line | a behavior change: 32 test calls commit on the base line and each needs adjusting; anyone wanting a hand-named branch must remember to cut it first | everything in A plus the branch-cutting step in the commit path and the 32 test calls |
| D | the loop is the only automatic committer: the check at loop start only | init and commit stay untouched | in hybrid mode the INTENT, THINK and PLAN commits land before the loop, so the check can only refuse or let them pass | the first check in `ensureWorkBranch` |

why-not: B — the branch may not exist at init, so the early notice judges the wrong branch and costs a second wiring point; C — 32 test calls must move and the cut-it-first habit is taken away; D — too late in hybrid mode.
recommendation: A — unconditional: user ruling after one deepen round. C is recorded as deferred idea DI-7.
deepen: closed - branch creation and intent commit times in the reflog, the 2026-11-18 commits on main, the done-state init path, two leftover continuation chains, 32 intent commits in tests.

- **Decision**: `gos commit intent` runs the three-step ownership check
  before it commits, after the C1 check. On the base line it passes with a
  notice. On a task line it passes the recorded branch; refuses a leftover by
  verdict (landed names the close command, not landed names
  `git checkout <base>` or `--keep-branch`, unknown names `--keep-branch`);
  and claims any other branch as `work_branch` together with its claim-time
  tip sha and a claim mode, `claimed` or `kept` for `--keep-branch`. One core
  helper carries the replaced task's `work_branch` into the new state as
  `previous_work_branch` at every state replacement, `gos init --force` and
  `gos phase claim` alike: the helper copies the replaced task's `work_branch`,
  else its `previous_work_branch`, whenever either exists, at any stage. A
  branch name is stored with `encodeURIComponent` and read back with
  `decodeURIComponent`; a decode failure reads corrupt. The content step needs no pin: without one it uses the
  base ladder; outside a runner spawn it fetches in the user's environment,
  inside one it reads local refs only by policy. The loop start runs the same
  check as a backstop and refuses with guidance; it never moves commits. On
  these refusals the commit command exits 4 with a marker line, and the loop
  maps that exit to an uncounted pause with reason `branch-landed`.

### D-135: The DONE exit runs one landing verdict and never waits; landed branches close, the rest end as done

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | when the loop reaches DONE the merge has either happened or waits for a human | one fetch and one verdict, the lock is held for seconds; landed closes and reports `closed`, not landed ends at once as `done` with the command; no 90 breaker records | when the merge waits for a human this run does not close; the command, the intent-commit check and the loop-start backstop cover it | one verdict at each DONE exit, the `closed` run status, the timeout guidance key removed |
| B | someone does want the loop to wait for the merge: one verdict by default and an explicit `--watch` | the default path equals A; waiting is available on request | a wait must not hold `.gos/.lock`, so it needs a read-class subprocess or waiting after the run ends; one more command form and one test set | everything in A plus the `--watch` option and the lock-free wait |
| C | the loop should close the moment the merge lands: keep the default poll of D-122, moved outside the locks | the most timely close after a merge | the early DONE exit must move after the heartbeat definition (line 1359 against 1213); a 45-minute wait still exists; every run may wait it out | DONE exit reordering, heartbeat moved earlier, a narrower lock scope |
| D | closing already has two earlier triggers: nothing at the DONE exit, a notice only | zero network and zero deletion on the DONE path | in full-loop mode the publish leg has just merged and the obvious close is skipped | the DONE guidance key |

why-not: B — the lock question must be solved before the option means anything; C — keeps a 45-minute lock-holding wait for a rare case; D — skips the close right after the publish leg merged.
recommendation: A — unconditional: user ruling. B is recorded as deferred idea DI-8.
deepen: closed - the write-class dispatch of auto, the heartbeat against the stale rule, the five-second detach return, the 30-second and 45-minute watch constants, the re-enable gate.

- **Decision**: both DONE exits run one verdict on the branch underfoot, only
  for an archived task (DONE with `completed_at`); an unarchived DONE task's
  branch is kept. The run result lists `deleted`, `switched` and `pending`.
  The run record carries a top-level `closed` field with the reaped branches,
  shown by `gos resume`, `gos status` and the auto hints without a cross on an
  ok run; a run that only closed is not green evidence for the re-enable gate.
  The verdict is skipped when the branch tip is a commit this run itself
  created. The fetch runs under the heartbeat, which is defined above the
  early exit; a partial close ends the run as `closed` with `pending`
  non-empty.

### D-136: gos next --json has three terminal shapes: active, no-task with exit 0, corrupt with an error payload and exit 1

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | no task is a normal state, only a broken state is an error | one outlet answers every case; `status` is `active`, `no-task` or `corrupt`; no task carries a start action and exit 0; corrupt carries a repair action and an error payload with exit 1; emptied collections count as corrupt | T9 grows from one fixture to four; the silent emptying in `readState` must become detectable | the three branches of `cmdNext`, the exit codes, the T9 fixtures |
| B | scripts that read only the exit code are simplest: every non-active state exits non-zero | the exit code is the verdict | no task is the normal state at session start, so every new session opens with a failure; the two errors still need parsing to tell apart | everything in A plus two distinct non-zero codes |
| C | one shape always: both print an empty list with exit 0 | simplest to parse | an agent cannot tell nothing-to-do from a broken state; against the fail-closed house style | `actions: []` only |

why-not: B — treats the normal state as an error, so every new session opens with a failure; C — returns an empty list on a broken state and the agent reads it as nothing to do.
recommendation: A — unconditional: user ruling.
deepen: closed - the three cmdNext paths, the die and the silent collection reset in readState, the retire line on stdout, the stage override in instructions.

- **Decision**: top-level fields are `schema_version` (pinned to 1),
  `gos_version`, `status`, `stage`, `task_id`, `locale`, `repo_root` and
  `install_root` (both tilde-folded; a leading `~` expands to the home
  directory) and `actions`; a read action's `path` is an object
  `{base: repo or install, rel}`; a version only adds fields.
  `gos next --stage <stage>` asks for any stage. Stdout carries the document
  only: in JSON mode `console.log` is redirected to stderr for the command's
  lifetime. Corrupt is a structural check: a failed parse, a non-object root,
  a missing required key, an emptied collection or a newer schema, each with
  an `error.code`. The builder reads the root state through
  `currentRootRealpath()`, so a subdirectory of the repository reports the
  same as the root.

### D-137: Gate actions use a closed kind human with full argv and an ask line; executors dispatch by kind and run only command

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | a gate means a human decision first, and the agent runs the verb after the user agrees | the human outlet stays copyable; the agent uses the argv after consent; `kind` is a closed enum and `ask` turns what to ask the user into data; executors dispatch by kind and run only `command` | a strong signal and a structural constraint for an agent, not a physical bar; a weak model may still ignore `human` | the frozen action table, the `human` kind and the `ask` field, one rule in the plugin instruction, T9 cases |
| B | script consumers must get zero executable data: kind `human`, JSON without argv, the prose outlet alone carries the command | a script that honors only `argv` can never run a gate | after consent the agent must pick the command out of prose, one detour more than today; a JSON consumer has no command after consent; it fights the flow that lets the agent run the verb | the JSON projection, the prose projection, a projection parity test |
| C | a physical bar can only come from a human-present channel: everything in A plus an interactive-terminal confirmation on the irreversible gates | the agent's shell has no tty, so `approve archive` and `close --apply` truly cannot run | changes the gos-ship flow, the user types the approval; fixtures have no tty and need an escape switch; relies on a host trait; CI scripts are blocked too | everything in A plus the tty guard, skill text changes, a test escape switch |

why-not: B — after consent the agent still picks the command out of prose, which neither helps the flow nor makes anyone safer; C — changes the gos-ship flow for a physical bar out of proportion to this task.
recommendation: A — unconditional: user ruling after one deepen round. C is recorded as deferred idea DI-6.
deepen: closed - the three guard call sites, the agent-run gate verbs in the gos-think and gos-ship skills, host markers and no tty in the Bash tool, the archive approval record, the recoverable revive ref in T121 C6.

- **Decision**: `human` actions carry `ask` and, unless their slots are not
  literal, `argv`; the prose outlet
  renders them as needing confirmation. Two tests hold the line: the `human`
  verb set equals the gate verb list, and every `command` verb is in the
  frozen agent-runnable set. Sanitization rules: one render choke point
  (C11); `path` from one resolver that accepts repo-relative or
  install-root-relative only and otherwise drops the path and degrades the
  action to `fact`; argv slots never start with a dash and carry no whitespace,
  shell metacharacter or placeholder; argv[0..1] is the running CLI entry,
  exempt from the slot rule and validated as an existing absolute path.
  Kinds are the closed enum and the human verb list of the action table in the
  Approach; a `human` action whose slots are not literal carries no argv; an
  action that needs a recorded approval is emitted only after it exists.

### D-138: Close runs one path for dry-run and apply, both fetch first; apply holds the repo lock, dry-run does not

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | a preview should change nothing, and whoever needs exactness has a way: dry-run offline by default with an optional fetch | the zero-change contract of reap holds and the existing T121 cases stay; every row shows base freshness; the optional fetch walks the apply path; holding the lock serializes with commit and archive | one switch to explain; dispatch starts consuming the `branch` subclass override | the fetch switch, the freshness field, the `branch.close` subclass override, new T121 cases |
| B | preview equals result with nothing to remember: dry-run fetches by default and walks the apply path | preview and result cannot differ | a read-class command gains network behavior: dry-run is unusable offline and the fetch rewrites remote-tracking refs; the reap header contract and the T121 zero-change assertions are rewritten | the last three items of A plus the reap contract and the T121 zero-change assertions |
| C | the least change: reap as it is, offline and unannotated, `--apply` read-class | no new mechanism | preview and result may differ with no notice; no lock, and a race window remains after the live-lock check | the live-lock check only |

why-not: A — a preview that can differ from the result unless the reader remembers a switch; C — a silent preview mismatch and no mutual exclusion for a checkout switch.
recommendation: B — unconditional: user ruling, preview equals result outweighs the zero-change contract of a read-class command.
deepen: closed - the dry-run contract in the reaper header, the read-class dispatch and its one subclass consumer, the add-commit window, the guarded reset precedent in push, the archive tail as a tracked file.

- **Decision**: dry-run and apply share one path and both fetch, with
  `GIT_TERMINAL_PROMPT=0` and a timeout of 60 seconds at most; dry-run changes
  no local branch, no checkout and no `.gos` state, and its header contract
  says so. The command resolves the repository root with
  `currentRootRealpath()` and reads the state there; `--apply` refuses from a
  linked worktree. `branch close` stays read-class at dispatch and joins the
  human-gate list: with `--apply` it calls `humanGateGuard` and takes the repo
  lock itself through the re-entrant `acquireEdgeLock()`, after the verdict
  and before the first mutation, then re-reads HEAD and the tips under the
  lock (a change reads `unknown`). Step contract: verdict before mutation;
  HEAD moves only when the branch underfoot is in this run's delete set; verb
  whitelist `fetch`, `checkout` without `-f`, `-m` or `--autostash`,
  `merge --ff-only`, `update-ref` for deletions only; `reset`, `stash`,
  `clean`, `pull` and `branch -D` are rejected by an argv filter; order fetch,
  fast-forward, switch, delete (revive ref first). The base is fast-forwarded
  three ways: checked out in no worktree, by the ref-only
  `git fetch . <remote-base>:<local-base>` (it creates a missing local base,
  reported as a `base_created` row and a `would_create_base` line in the dry
  run); checked out in the root worktree, by `git merge --ff-only
  <remote-base>`; checked out in a linked worktree, skipped with a row note.
  A failed or unreadable worktree list makes the whole close read `unknown`,
  exit 1, before any mutation. A refused fast-forward is a non-fatal row
  `base_fast_forward: refused`, classified from git's stderr as `dirty-paths`
  with the path list or `diverged` with the count of local-only commits; an
  unrecognized refusal reads `unknown` with git's raw reason; after the two
  classified ones the switch and the deletions proceed. Before the switch, dirty paths are
  intersected with `git diff --name-only <branch-tip> <fetched-base>`; when
  the branch underfoot is not in the delete set nothing gates the deletions.
  A refused switch is a non-fatal row `switch: refused` with git's reason: the
  branch underfoot turns `pending` and leaves the delete set, and the other
  deletions proceed. Refuse during an in-progress merge, rebase or
  cherry-pick. Prune only the remote-tracking ref of a branch this run
  deletes, inside apply only. The result lists `deleted`, `switched` and
  `pending`. The intent record `.gos/cache/branch-close-intent.json` holds
  `{schema, started_at, base, rows: [{branch, sha}]}`: apply writes it after
  the lock and before the first mutation and removes it when every recorded
  row is deleted or no longer landed; a dry-run only reports `resumes: n`; a
  corrupt record draws a stderr note and is ignored; a resumed run always
  runs the full sweep and adds the sha constraint to the recorded rows.
  `--base` resolves only to a full ref name and a value starting with a dash
  is refused.

### D-139: gos next stays out of the core shortlist; the router first-step rule and the plugin instruction name the JSON outlet

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | the bare `gos` row already covers the human entry and `--json` is the agent's call form | four documents, the T29 cap and T28 stay untouched; the smallest change | the shortlist alone does not show the machine outlet | the first-step row of the router skill, the plugin instruction, the grep of T28 |
| B | the shortlist should list every entry an agent uses: `next` joins and the cap rises to 11 | visible at a glance | one line in four documents, a changed cap number in T29, a core flag in the registry | four documents, T29, the registry |
| C | the count stays: `next` replaces one shortlist entry | the cap stays | displaces an existing human entry, the widest blast radius | everything in B plus migration notes for the displaced entry |

why-not: B — touches four documents and a cap for a command whose entry already exists; C — sacrifices an existing human entry to make room.
recommendation: A — unconditional: user ruling.
deepen: closed - the ten shortlist entries in four documents, the core set equality and cap in T29, the first-step position pin in T28.

### D-140: Close triggers: the command, the intent-commit check, the loop-start backstop and one DONE verdict; no wait

This decision supersedes D-122.

| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| A | the merge is a human act, and the first commit of a task is where a leftover matters | every path has a trigger before damage; no lock is held on a human act; one verdict per DONE exit | four wiring points with their own tests; the DONE run may end without closing when the merge is pending | `gos branch close`, the INTENT path of `cmdCommit`, `ensureWorkBranch`, both DONE exits |
| B | the watch closes right after a hand merge: the command, a polling watch at DONE and a guard at loop start | timely without a further act | holds both locks up to 45 minutes; in hybrid mode the guard runs after the INTENT, THINK and PLAN commits already sit on the leftover | the DONE watch, the loop-start guard, the timeout guidance |
| C | a human merges, so a human confirms: the command only | zero new mechanism | one manual step per task and the leftover returns whenever it is skipped | the archive hint |

why-not: B — holds the locks on a human act and arrives after the early commits; C — one manual step per task and the leftover returns.
recommendation: A — unconditional: user rulings D-134 and D-135.
deepen: closed - both DONE exits, the heartbeat against the stale rule, the watch constants, the intent commits that precede the loop in the reflog.

## Scope

### In Scope

- Reaper fixes: base-named and trunk-name exemptions; the base argument must
  name a branch and resolves to a full ref name; an archived task's branch is
  no longer exempt as the active task; own process means the in-process
  marker; the `unused` verdict; the root HEAD branch judged by content.
- `gos branch close`: dry-run and apply on one path, both fetch; sweep of
  every landed local branch; the step contract of D-138; `--apply` takes the
  repo lock itself.
- The dedicated read-only fetch and the pin written by `gos auto on`, which
  also names the base line; the base resolver with `base_source` on every
  verdict row.
- The intent-commit ownership check with the `work_branch` record, the
  `previous_work_branch` carried by `gos init --force` and `--keep-branch`;
  the loop-start backstop; the per-trigger `unknown` fallback; the single DONE
  verdict for an archived task; `gos stage back` from DONE clears
  `completed_at`.
- The refusal of a stage commit on a landed branch (C1 as amended).
- The trunk name list moved to core, with one definition.
- The argv choke point in the loop's git runner and the close intent record
  under `.gos/cache/`.
- `gos auto on --base <branch>`; the core carry helper that `gos init --force`
  and `gos phase claim` share; exit code 4 on the intent-commit refusals and
  its uncounted pause in the loop; `branch` in the human-gate list; root
  resolution for `branch close` and the JSON builder; the base fetch at the
  end of a green publish-leg closure.
- The action model, the single builder with per-outlet projections,
  `gos next --json` with three terminal shapes and `--stage`.
- Migration of all next-step lines to locale keys in both locales, with
  install-resolved paths for read actions; the `human` kind, the frozen
  action table and the sanitization choke point.
- The plugin instruction and the router first step naming the JSON outlet;
  the core shortlist stays untouched.
- State-driven landing and close guidance at the archive hint, the status
  DONE hint and the loop end; both archive-hint branches asserted in matching
  fixtures.
- The gos-ship skill, the pull request template, the trace template and the
  slash commands that mention next steps.
- Truth-table tests over stage and state fixtures; new cases in a PR-tier
  section, `test/sections/T138-branch-close.test.sh`, which carries no
  `gos-tier:main` marker; README in both languages.

### Out of Scope

- Deleting the remote branch. This repository removes merged head branches on
  its own.
- The archive tail flow: tracked task files still leave the index one task
  late, through the next task's first commit.
- A landing verdict that tolerates a squash merge whose base moved.
- Local aggregation for repos without a remote.
- Embedding the actions array in `gos context`.
- Cleaning `branch.<name>.*` entries from the git config after a reap.
- A verdict scan inside `gos status`.
- Auto-execution of any action.
- Localization of surfaces other than next-step guidance.
- The complexity matrix recalibration, tracked as issue 82.
- Cutting the task line automatically at the intent commit (DI-7).
- An interactive-terminal confirmation on gate verbs (DI-6).
- An opt-in landing watch (DI-8).
- Wiring the pin for the publish leg push (DI-9).
- An ownership ledger reaching further back than one task (DI-10).
- About 45 registry `next` arrays and the "Next:" literals in init, checkpoint
  and approve; the auto family's own guidance table stays its own producer.

## Deferred Ideas

- DI-1: a stronger landed verdict for squash merges whose base moved, once git
  2.38 or later can be assumed (this host runs 2.34.1). On 2.34 a patch-id
  comparison of the branch diff against recent base commits is a candidate.
- DI-2: `gos push` for repos without a remote, which would turn the no-remote
  hint into a GOS command; to be tracked as an issue.
- DI-3: embed the actions array in `gos context <stage>`, with
  `gos next --json` remaining the single producer.
- DI-4: remove `branch.<name>.*` config entries when a branch is reaped.
- DI-5: register the working `gos init coding` form in the help registry; the
  onboarding hint names it, the registry does not.
- DI-6: an interactive-terminal confirmation on the irreversible gate verbs,
  a physical bar for agents; it changes the gos-ship flow and needs a test
  escape switch.
- DI-7: the tool cuts `auto/<task-id>` at `gos commit intent` when the commit
  would land on the base line; 32 test calls commit on the base line today.
- DI-8: an opt-in `gos auto run --watch` that waits for a landing without
  holding `.gos/.lock`.
- DI-9: wire `pinBaseline` into a human command so the publish leg push can
  run in production; today the pin has test callers only.
- DI-10: a machine-local ledger of task-to-branch claims reaching further
  back than the one task of `previous_work_branch`.
- DI-11: issue for the missing branch guard on the commit path: on
  2026-11-18 three stage commits landed on the local trunk.

## Observable Truths (T-NN)

Ids match the truths recorded in the task state.

- **T1**: `gos branch close --dry-run --base origin/main`, run while standing
  on a landed task branch, marks that branch `would_delete` and the base
  `keep`, and changes no local branch, no checkout and no `.gos` state (it
  fetches). Verify: new T121 case, then a dry run on this repository.
- **T2**: `gos branch close --apply --base origin/main` on a landed branch
  switches to the base, deletes the branch, leaves `refs/reaped/<branch>` at
  the old tip and prunes only the stale remote-tracking ref of each branch it
  deletes. Verify: T138 fixture with a bare origin.
- **T3**: `gos branch reap --dry-run` never returns `delete` for the branch
  named by the base or for any trunk name, checked out or not. Verify: T121
  case run from a non-base branch.
- **T4**: with a DONE and completed state, a landed task branch is no longer
  exempt as the active task and reads `delete`. Verify: T121 case with a
  planted state file.
- **T5**: a base that names something other than a branch is refused by reap
  and by close with guidance, and a value starting with a dash is refused.
  Verify: T138 cases with a tag and with `--base=--flag`.
- **T6**: replaced by T18 after D-135; the DONE exit no longer waits.
- **T7**: `gos auto run` with an active task standing on a landed branch that
  is not the task's recorded branch refuses with guidance and mutates no
  branch, no checkout and no `.gos` state when run as the backstop. Verify:
  T104.
- **T8**: a run lock held by the calling process, proven by the in-process
  ownership marker, never blocks a close with apply, while a forged record
  naming the same pid without the marker still blocks. Verify: T138 with a
  real acquire and a planted record.
- **T9**: `gos next --json` writes strict JSON to stdout carrying
  `schema_version`, `gos_version` and `actions`; every action has an id and a
  kind, every `command` action carries an argv array, and no other line
  reaches stdout. Verify: T26 shape assertions.
- **T10**: `gos next`, the Next block of `gos status`, `gos instructions`, the
  Next tail of `gos commit` and of `gos stage`, and `gos resume` render
  projections of the same action ids, asserted by one test on one state for
  every outlet of the table. Verify: T26.
- **T11**: under the zh locale every next-step text field equals its zh
  catalog string, and every action key exists in both locales (fact items are
  data and are not localized). Verify: T74 extension.
- **T12**: every read action carries `path` as `{base, rel}` that resolves to
  an existing file against `install_root` or the repo root, never the working
  directory; a path that is absolute or climbs with `..` is dropped. Verify:
  the truth-table test asserts the pair resolves for every action across all
  fixtures, plus the negative cases.
- **T13**: for an archived task on a branch with commits not contained in the
  base, `gos next` names `done.land` and then `done.close-branch`, in prose and
  in JSON; `done.close-branch` is emitted whenever the recorded or derived
  branch still exists. Verify: T26.
- **T14**: the archive hint without a remote names a plain-git landing recipe
  and `gos branch close --base main`, and that command runs in a remote-less
  fixture; with a remote it names the pull request flow and
  `gos branch close --base origin/main`. No hint names a path relative to the
  working directory. Verify: T76.
- **T15**: `gos commit ship` is refused on a branch already landed in the
  base; the refusal names `gos archive` at DONE without `completed_at` and
  names `gos branch close --apply --base <base>` at DONE with `completed_at`;
  the same refusal covers the VERIFY chain commit below Lv3; an unknown
  verdict passes with a warning; no network verb runs on the commit path;
  after a refusal `state.json` and the index are byte-identical. Verify: a
  commit-chain test with an injected git runner.
- **T16**: the trunk name list has one definition in core, and no other
  literal copy remains under `bin` (the predicate names `TRUNK_BRANCHES`,
  `DEFAULT_BASE_BRANCH` and the `main`/`master` literals at push.cjs:241-242,
  delivery-publish.cjs:37, status.cjs:94-96 and state.cjs:1477). Verify: a
  grep test.
- **T17**: README in both languages states that the loop switches from the
  base line to a work branch, corrects the statement at README.md:147-149, and
  documents `gos branch close` and `gos next --json`. Verify: grep both files.
- **T18**: `gos auto run` at stage DONE standing on a task line runs one
  verdict and never waits, only for an archived task: a landed branch is
  closed and the run reports `closed` with the reaped branch; a not-landed
  branch ends the run as `done` with the close command; an unarchived DONE
  task's branch is kept. Verify: T104 with an injected fetch result and the
  unarchived-DONE row.
- **T19**: `gos commit intent` on a leftover branch is refused with the close
  command and no commit is created; with `--keep-branch` the claim is recorded
  and the commit lands; on a fresh hand-named branch the branch is claimed.
  Verify: commit-chain tests in T138, including a `phase claim` carry, a
  non-ASCII branch name, a raw percent-bearing name, a failed fetch and a
  replaced task that was not DONE.
- **T20**: with the pin naming a developer branch as the base line, a task
  started on it gets `auto/<task-id>` cut from it and the verdict judges
  against it; without a pin the trunk names are used. Verify: T104 with a
  `develop` base fixture and a master-trunk fixture.
- **T21**: `gos auto on` writes the pin; the loop's fetch runs against a bare
  origin for real, with no injected result; a planted credential helper,
  `core.askPass` and `remote.origin.uploadpack` never run and the fetch reads
  `unknown`. Verify: T105 with a bare origin and the three planted keys.
- **T22**: a hand-named branch with no commit outside the base reads `unused`
  in reap and in close, and is neither deleted nor switched away from. Verify:
  T138 case.
- **T23**: standing on a landed branch in the root worktree, the dry-run
  marks it `would_delete` and apply switches then deletes it; the same branch
  checked out in a linked worktree stays `keep`. Verify: T138 cases.
- **T24**: the set of `human` verbs equals the gate verb list and every
  `command` verb is in the frozen agent-runnable set; a branch name with a
  shell metacharacter, a path that climbs, and a title with a placeholder or
  an escape are all neutralized; the verb sets of the table equal the sets of
  C8. Verify: T138 cases.
- **T25**: `gos next --json` with no task exits 0 with `status: no-task` and a
  start action; with a corrupt state, including a literal `null` state and a
  newer-schema state, it exits 1 with `status: corrupt` and an error payload
  carrying a code; `--stage` returns another stage's actions. Verify: T26
  with six fixtures.
- **T26**: with `--apply` the command takes `.gos/.lock` itself while dry-run
  does not; an argv filter rejects `reset`, `stash`, `clean`, `pull` and
  `branch -D`; planted post-checkout and post-merge hooks never run; a base
  checked out in a linked worktree is not fast-forwarded. Verify: T138 cases.
- **T27**: after this task merges, `gos branch close --apply --base origin/main`
  run from the pulled trunk retires `auto/4e2d4799` and leaves
  `refs/reaped/auto/4e2d4799`. Verify: the command on this repository.
- **T28**: the router first-step row and the plugin instruction name
  `gos next --json` and the dispatch-by-kind rule; the core shortlist block of
  the four documents is unchanged. Verify: a T28 extension and a grep over the
  four documents.
- **T29**: a close interrupted after the switch or between deletions leaves an
  intent record at `.gos/cache/branch-close-intent.json`, and the next close
  run re-runs the verdict and deletes only branches that still read landed at
  the recorded sha. Verify: T121 kill-window cases.
- **T30**: every git call made by the loop's git runner, by the close routine
  and by the fetch primitive carries `-c core.hooksPath=/dev/null`, and a
  network verb outside the fetch primitive is rejected by the argv choke
  point; planted post-checkout hooks in `ensureWorkBranch` and in close never
  run. Verify: T104 and T138 cases.
- **T31**: replaced by T38 after R5-7; the intent-commit check refuses on an
  unknown verdict instead of claiming the branch.
- **T32**: the DONE verdict and the sweep exemption key on DONE plus
  `completed_at`: an unarchived DONE task's recorded branch reads keep with the
  reason `active-task-unarchived`, and `gos stage back` from DONE clears
  `completed_at`; every verdict row carries `base_source`, read from the
  remote-tracking ref after the fetch or from the local ref when no remote
  carries the base. Verify: T104 and T138 cases.
- **T33**: `gos branch reap --apply` run while standing on a landed branch in
  the root worktree leaves the branch and HEAD intact: the checkout exemption
  is kept under reap and dropped only for close. Verify: T138 case.
- **T34**: a hand-named branch whose own commits cancel out (a change and its
  revert) reads not landed, and a real squash merge whose result tree equals
  the tree of an older base commit reads landed. Verify: T138 cases.
- **T35**: close exits 0 when it completed, 1 when it refused before any
  mutation, and 2 when it completed with unknown or pending rows; a failed
  switch leaves the branch underfoot pending and never deletes it. Verify:
  T138 cases.
- **T36**: after a green publish-leg closure the base fetch has run, so
  `gos commit ship` is refused on the merged branch; a landed-branch or
  ownership refusal inside the loop's stage-exit commit exits 4 and pauses
  the run uncounted with reason `branch-landed`. Verify: T105 and T104 cases.
- **T37**: run from a subdirectory of the repository, `gos branch close` and
  `gos next --json` read the root state: the exemptions hold and the JSON
  reports the active task; `close --apply` refuses from a linked worktree.
  Verify: T26 and T138 cases from a subdirectory.
- **T38**: an unknown verdict never mutates: the command prints its unknown
  rows and exits 2, the intent-commit check refuses with guidance and
  `--keep-branch` proceeds, the loop-start backstop passes only for the
  recorded work branch and the base line, and the DONE verdict ends as done
  with the command. Verify: one case per trigger in T138 and T104.
- **T39**: a failed or drifted fetch in the intent-commit check reads unknown
  and the check refuses; a recorded work branch whose claim-time tip is
  contained in the base while its current tip differs is refused with the
  close command by the backstop and the DONE verdict. Verify: T138 and T104
  cases.
- **T40**: a failed or unreadable git worktree list makes the whole close
  read unknown with exit 1 before any mutation; the argv choke point rejects
  `fetch` with a leading plus, with any option, and a bare remote fetch.
  Verify: T138 cases.
- **T41**: the carry helper keeps ownership across a replaced task at any
  stage and across two consecutive `init --force` calls; a branch name is
  stored with `encodeURIComponent` and read back with `decodeURIComponent`, a
  decode failure reading corrupt. Verify: T138 cases, including a raw
  percent-bearing name.
- **T42**: in a repository without a remote the fetch is skipped, every row
  carries `fetch: skipped` and `base_source: local`, and
  `gos branch close --base main` runs; a missing local base is created by the
  ref-only fast-forward with a `base_created` row. Verify: T138 and T76
  cases.
- **T43**: C1 resolves its base from the base name recorded with the
  `work_branch` claim and from the pin, so a trunk named develop without a
  symbolic remote HEAD is still guarded. Verify: a T138 commit-chain fixture.
- **T44**: a config key that names a program (`core.askPass`,
  `remote.<pinned>.uploadpack` and the rest of the fixed key set) planted in
  the local config never runs during the pinned fetch, which reads unknown.
  Verify: T105 with a planted uploadpack and askPass.

## Red Team Record (Lv2+ mandatory before user approval)

Rounds are run before approval and recorded here. Dispatch is through a
fresh-context subagent; the subagent tool exposes no model choice, so the
attacker runs on the session model rather than the pinned think-redteam model.

| Round | Perspective | Findings | Dispositions (A/AP/R-with-facts/D) |
|:--|:--|:--|:--|
| 1 | misuse/safety | 16 (2 Critical, 8 Major, 6 Minor) | A 13, AP 3, R 0, D 0 |
| 2 | edge/exception | 18 (2 Critical, 11 Major, 5 Minor) | A 14, AP 4, R 0, D 0 |
| 3 | completeness | 22 (2 Critical, 16 Major, 4 Minor) | A 15, AP 7, R 0, D 0 |
| 4 | convergence, re-attacks the partials first | 17 (1 Critical, 10 Major, 6 Minor); the 9 partials confirmed; 9 slinks | A 17, AP 0, R 0, D 0; the 9 slinks closed |
| 5 | convergence, re-attacks round 4 | 19 (1 Critical, 11 Major, 7 Minor); round 4 landed 17 of 17, the 9 slinks closed | A 19, AP 0, R 0, D 0 |
| 6 | convergence, re-attacks round 5 | 12 (0 Critical, 8 Major, 4 Minor); round 5 landed 16 of 19, 3 vague | A 12, AP 0, R 0, D 0; stopped after six rounds and presented to the user |

No finding was rejected. Every ACCEPT landed as a design change above; the
partial acceptances name the fact that limited them.

### Round 1, misuse and safety

| Finding | Disposition | Evidence |
|:--|:--|:--|
| R1-1 | ACCEPT → D-130 | delivery.cjs:429-434 returns no-baseline; pinBaseline has test callers only (T104:334, T105:481); delivery.cjs:335 compares remoteHead |
| R1-2 | ACCEPT → D-131, D-134 | branch-reap.cjs:174 and 187-191 judge by tree membership; loop.cjs:1119 passes through; commit.cjs:644-655 excludes pre-existing dirty paths |
| R1-3 | ACCEPT → D-135 | loop.cjs:1359-1368 refreshes the lock against lock.cjs:184 |
| R1-4 | ACCEPT → C11, D-137 | status.cjs:141-142 and 159-162 interpolate state strings; i18n.cjs:69-80 replaces sequentially; branch-reap.cjs:192 carries raw branch names |
| R1-5 | ACCEPT-PARTIAL → D-137: the `human` kind ships with argv, not without | the agent runs gate verbs after consent by the existing flow (skills/gos-think/SKILL.md:44, skills/gos-ship/SKILL.md:29); humanGateGuard blocks spawned sessions only (cmds.cjs:129, archive.cjs:181, push.cjs:161) |
| R1-6 | ACCEPT → C1 | commit.cjs:470 runs the chain archive before any check; commit.cjs:35-42 isolates git config |
| R1-7 | ACCEPT → D-138 step contract | archive.cjs:775 prints the hint before the merge; `.gos/state.json` is tracked |
| R1-8 | ACCEPT → D-133, D-134 | loop.cjs:67 lists two trunk names; branch-reap.cjs:159-166 dies on an unresolvable base |
| R1-9 | ACCEPT → C9, T26 | loop.cjs:356-358 runs git without a hooks prefix; launcher.cjs:284-285 binds `.git` read-write |
| R1-10 | ACCEPT → D-136 | status.cjs:333-336 prints prose; state.cjs:348 dies with empty stdout |
| R1-11 | ACCEPT → D-138 | rows read `would_delete` and `applied`; the run status is `closed` |
| R1-12 | ACCEPT → D-138 | registry-consts.cjs lists `branch` in READ_CMDS |
| R1-13 | ACCEPT → D-132, D-138 | branch-reap.cjs:85-103 and 120-126 keep every checked-out branch; branch-reap.cjs:54-55 skips the dash check |
| R1-14 | ACCEPT → C2, T8 | store.cjs:1223 and 1258 hold the in-process owner marker |
| R1-15 | ACCEPT → In Scope | T121:2-3 carries gos-tier:main; run-sections.sh:300-308 excludes main-tier sections from the PR tier |
| R1-16 | ACCEPT-PARTIAL → In Scope and Out of Scope | resume and the stage tail join the builder; the registry arrays and the "Next:" literals are declared out (about 45 arrays) |

### Round 2, edge and exception

| Finding | Disposition | Evidence |
|:--|:--|:--|
| R2-1 | ACCEPT → D-130 | store.cjs:103 caps the breaker ring at 100 against 90 polls; delivery.cjs:235 hardcodes origin |
| R2-2 | ACCEPT → D-133, D-134, T19, T20 | loop.cjs:95-98 derives the work branch; state.json has no branch field |
| R2-3 | ACCEPT → D-135 | lock.cjs:104-116 treats a lock older than 120 s as stale |
| R2-4 | ACCEPT → C10, D-138 | branch-reap.cjs:156-169 holds seven exit points; loop.cjs:1143-1148 checks only that the state is an object |
| R2-5 | ACCEPT → D-131, T22 | branch-reap.cjs:187-191 |
| R2-6 | ACCEPT → C1, T15 | loop.cjs:2158-2172 strips the network from spawned commits |
| R2-7 | ACCEPT → C1, D-124 | archive.cjs:371-372 returns without archiving; commit.cjs:600-604 still advances |
| R2-8 | ACCEPT → D-138 | commit.cjs:662-667 |
| R2-9 | ACCEPT → D-138 | push.cjs:236-254 is the guarded destructive precedent |
| R2-10 | ACCEPT → D-133 | delivery-publish.cjs:37 and push.cjs:164-168 hardcode main and origin; origin/HEAD is not a symbolic ref here |
| R2-11 | ACCEPT → D-138 | branch-reap.cjs:10-11 against D-116 |
| R2-12 | ACCEPT-PARTIAL → D-138: the intent record ships, with its lifecycle; a reap sweep on a base-line checkout is declined by the user ruling D-131 | the loop retires the branch underfoot only |
| R2-13 | ACCEPT → D-136 | status.cjs:109 dereferences `state.intent.confirmed` |
| R2-14 | ACCEPT → D-138 | branch-reap.cjs:105-118 reads no exemption from an unreadable state |
| R2-15 | ACCEPT → D-140 | loop.cjs:1257 runs the branch step after the stamp at 1234 |
| R2-16 | ACCEPT-PARTIAL → D-135: the `closed` field ships; the timeout part is void after D-135 | cli.cjs:108-131 reads only stage entries |
| R2-17 | ACCEPT-PARTIAL → D-138: paired with `git merge-base --is-ancestor` | probe 2026-11-27 on git 2.34.1: a merge-commit-merged tip appears in `log <base>` (1) and vanishes from `log <base> ^<tip>` (0) |
| R2-18 | ACCEPT-PARTIAL → D-137: repo paths stay repo-relative and install paths install-root-relative, no absolute paths | status.cjs:138 is cwd-relative; absolute install paths leak the home layout into evidence (lesson b608f0e8) |

### Round 3, completeness

| Finding | Disposition | Evidence |
|:--|:--|:--|
| R3-1 | ACCEPT → D-130, T21 | as R1-1 and R2-1 |
| R3-2 | ACCEPT → D-132, T23 | branch-reap.cjs:120-126; T121:274 pins `main: keep` |
| R3-3 | ACCEPT → D-135 | loop.cjs:1213-1218 and 1522-1545; loop.cjs:390 |
| R3-4 | ACCEPT → D-133, T20 | as R2-10 |
| R3-5 | ACCEPT → D-138 | branch-reap.cjs:10-11 |
| R3-6 | ACCEPT → C1, T15 | as R2-6 |
| R3-7 | ACCEPT → D-117 | T46:157-165 works on directory pairs; T46:55 lists one direction |
| R3-8 | ACCEPT → In Scope | the ai-trace whitelist pins lines by sha in the files this task rewrites |
| R3-9 | ACCEPT → D-138 | as R2-8; bin/gos.cjs:171 is the one subclass consumer |
| R3-10 | ACCEPT-PARTIAL → D-135: the `closed` field on three surfaces; no timeout remains | cli.cjs:463-467 and 625-638 |
| R3-11 | ACCEPT-PARTIAL → In Scope and Out of Scope: projections per outlet; the registry arrays are declared out | status.cjs:27-41 and 311; cmds.cjs:123; T26:89-97 |
| R3-12 | ACCEPT → D-137 | loop.cjs:531-537 is the `process.execPath` precedent |
| R3-13 | ACCEPT-PARTIAL → D-139: the shortlist stays untouched | T29:269 caps the core set at ten; four documents carry the block |
| R3-14 | ACCEPT → In Scope | skills/gos-ship/SKILL.md:16 and 31 |
| R3-15 | ACCEPT → D-136 | cmds.cjs:47 overrides the stage |
| R3-16 | ACCEPT → D-125 | status.cjs:141-142, 186, 197, 201 |
| R3-17 | ACCEPT → T14 | push.cjs:268 names a script absent from the npm file list |
| R3-18 | ACCEPT → Approach text | loop triggers are a no-op on the base line; the command sweeps from any checkout |
| R3-19 | ACCEPT → Risks, T27 | loop.cjs:31-34 is not pin-loaded |
| R3-20 | ACCEPT → T16 | push.cjs:241-242, status.cjs:94-96, state.cjs:1477 |
| R3-21 | ACCEPT → T18 to T27 | decisions D-130 to D-140 each carry a truth |
| R3-22 | ACCEPT → text | R-01, the title of D-140, "landed means merged, not CI green" |

### Round 4, convergence

The nine partial acceptances were re-attacked and each confirmed. Nine ACCEPT
promises were missing from the spec text and were closed in this amendment:
R2-7 (the archived predicate in D-135), R2-10 and R1-6 (the base ladder in the
Approach and C1), R2-17 (the verdict order in the Approach), R3-12
(`install_root` and the path object), R3-21 (T28), R2-12 (T29), R1-1 (no
failure counter), R1-15 (the section is named).

| Finding | Disposition | Evidence |
|:--|:--|:--|
| R4-1 | ACCEPT → D-134: the owner step reads `previous_work_branch`, carried by `gos init --force`; without a pin the content step judges against the trunk names, fetching in the user's environment outside a spawn | init.cjs:74-87 replaces the state; archive.cjs writes no state copy; the check runs after init |
| R4-2 | ACCEPT → unknown fallback table in the Approach, T31 | D-134 named no fallback; loop.cjs:2158-2172 strips the network inside a spawn |
| R4-3 | ACCEPT → D-135 predicate, `active-task-unarchived`, `gos stage back` clears `completed_at`, T18, T32 | archive.cjs:372 returns without archiving; stage.cjs:13-20 keeps `completed_at` |
| R4-4 | ACCEPT → base resolver and `base_source` in the Approach, T32 | the verdict against `origin/main` and against a local trunk with a tolerated intent commit differs |
| R4-5 | ACCEPT → D-138: the intersection uses `git diff --name-only <branch-tip> <target-base>` | `.gos/state.json` is tracked and dirty after `init --force` |
| R4-6 | ACCEPT → D-138: `git merge --ff-only` when the base is the branch underfoot, a linked worktree holding the base skips the step, `update-ref` never moves the base | probe 2026-11-27 on git 2.34.1: `update-ref` on the checked-out base returns 0 and leaves the reverse of the merged change staged |
| R4-7 | ACCEPT → D-138: a refused fast-forward is a non-fatal row and the deletions proceed | probe 2026-11-27: `merge --ff-only` on a diverged base aborts |
| R4-8 | ACCEPT → D-138, T2: prune only the remote-tracking ref of a deleted branch, inside apply | a plain `fetch --prune` removes every stale tracking ref with its reflog |
| R4-9 | ACCEPT → C10 `partial` result, the intent record `.gos/cache/branch-close-intent.json`, re-judging before resuming, T29 | D-138 named the records without location or reader |
| R4-10 | ACCEPT → D-138: `branch close` stays read-class and takes the lock itself through `acquireEdgeLock()` on `--apply` | bin/gos.cjs:171 keys the subclass on `args[0]`; lock.cjs:62-70 is re-entrant; lock.cjs:72-87 dies on a live pid |
| R4-11 | ACCEPT → D-136: `path` is `{base, rel}` and `install_root` is top-level, T12 | D-136 listed no `install_root` |
| R4-12 | ACCEPT → C7 corrupt predicate, T25 | state.cjs:345-351 dies or throws on unparsable and `null` states; state.cjs:324-329 exits 3 on a newer schema in write mode |
| R4-13 | ACCEPT → C1, C3, C7, C9: an injected git runner on the commit path, one unknown case per trigger, the loop's argv choke point, `console.log` redirected in JSON mode, T15, T30, T31 | loop.cjs:356-358 and 1122-1124 run git without the hooks prefix |
| R4-14 | ACCEPT → C8, the action table in the Approach: `gate` retired, `init` in the human verb list, no argv for non-literal slots, approval-gated emission, T24 | commit.cjs:423 requires the THINK approval; status.cjs:132 emits the commit unconditionally |
| R4-15 | ACCEPT → C1 refusal wording by state, T15 | archive.cjs:465-478 makes a second archive a no-op |
| R4-16 | ACCEPT → the outlet table in the Approach, D-126 decision, T10 | T26:89-97 pins the handoff block; status.cjs:322-329 renders the auto hints |
| R4-17 | ACCEPT → the tree match must be newer than the merge-base, in the Approach | a change and its revert read landed under the old table |

### Round 5, convergence

Round 4 landed in full: 17 of 17 changes were found in the spec body and the
nine slink closures held. The new findings and their dispositions:

| Finding | Disposition | Evidence |
|:--|:--|:--|
| R5-1 | ACCEPT → D-132: the dropped checkout exemption is close-only; `exemptionReason` takes the verb; T33 | branch-reap.cjs:120-126 and 201-212: reap has no switch step; probe: `update-ref -d` on the HEAD branch leaves HEAD unborn |
| R5-2 | ACCEPT → D-138: a refused switch is a `switch: refused` row and the branch underfoot turns `pending`; T35 | `applyDeletion` at branch-reap.cjs:145-152 has no HEAD check |
| R5-3 | ACCEPT → D-138: a three-way fast-forward, the ref-only form when the base is checked out nowhere; the intersection against the fetched base; `done.close-branch` before any init row | probe: the switch targets a stale base and is refused on a dirty `.gos/state.json` |
| R5-4 | ACCEPT → the base fetch at the end of a green publish-leg closure; T36 | delivery-publish.cjs:306 and 355-358 merge without a fetch afterwards |
| R5-5 | ACCEPT → D-134: exit code 4 with a marker line, an uncounted pause `branch-landed`; T36 | loop.cjs:2178-2184 counts any non-zero exit as a task failure |
| R5-6 | ACCEPT → D-130: the fixed key set, `GIT_ASKPASS` and `SSH_ASKPASS` to a failing program; T21 plants `core.askPass` | delivery.cjs:377-385 sets no askpass variable; probe: a planted `core.askPass` runs under `credential fill` |
| R5-7 | ACCEPT → the ladder gains `refs/remotes/<remote>/HEAD` and the remote default branch; on `unknown` the content step refuses; `gos auto on --base`; T38 | cli.cjs:183-311: `gos auto on` has no base flag; a trunk named otherwise reads unknown on every branch |
| R5-8 | ACCEPT → the action table gains a Level column and gates, the missing rows, and a statement for stage-work verbs; T24 compares verb sets | commit.cjs:445 requires the PLAN approval; archive.cjs:378-423 is the lessons gate |
| R5-9 | ACCEPT → D-134: one core carry helper for every state replacement, the claim mode and claim-time tip, refusal by verdict, percent-encoded names | phase.cjs:250-270 writes the next task state without `cmdInit`; state.cjs:374-379 rejects CJK leaves |
| R5-10 | ACCEPT → the base ladder names the fetch remote and the local-only fallback | probe: fetching a local-only pinned branch fails with rc 128 |
| R5-11 | ACCEPT → D-136 and D-138 read the root through `currentRootRealpath()`; `--apply` refuses from a linked worktree; T37 | fsio.cjs:13-15 is cwd-relative; `gos status` from `bin/` prints no active task |
| R5-12 | ACCEPT → C10 exit table; the intent-commit fallback is now a refusal (R5-7) | the old table claimed zero mutation for a trigger that commits |
| R5-13 | ACCEPT → D-138: the lock after the verdict and before the first mutation, tips re-read under it, prompt-off and a timeout, `branch` in the human-gate list | spawnreg.cjs:50 lists the human-gate commands without `branch` |
| R5-14 | ACCEPT → C1: the claim-time tip rule, a wording row per stage, the order against the ownership check, an injected git runner | commit.cjs:42 uses a module-level git runner |
| R5-15 | ACCEPT → D-136: `repo_root`, the tilde rule, argv[0..1] exempt from the slot rule, a structural corrupt check, `start.claim-phase` | i18n.cjs:84-91 tilde-folds; `path.join` does not expand `~` |
| R5-16 | ACCEPT → D-138: the intent record shape and lifecycle | the record had no writer, reader or removal rule |
| R5-17 | ACCEPT → the spawn rule is stated as policy; the fast-forward refusal is classified from git's stderr | launcher.cjs:259-290 composes no `--unshare-net` |
| R5-18 | ACCEPT → D-135: the verdict is skipped for a tip this run created; the heartbeat moves above the early exit; the fetch timeout | loop.cjs:1213 against 1359 |
| R5-19 | ACCEPT → T11, T24, T30, T33 to T38; the Verify fields name the section | truth ids and test-file ids share the T-NN namespace |

### Round 6, convergence

Round 5 landed: 16 of 19 changes were found in the spec body, and the three
judged vague (R5-6, R5-7, R5-8, with a read rule for R5-9) are completed below.
Twelve new findings, none Critical. The protocol stops after three
non-converging rounds; six have run, with 17, 19 and 12 findings in the last
three and 1, 1 and 0 Critical. The round is dispositioned and landed, and the
spec is presented to the user with that trend.

| Finding | Disposition | Evidence |
|:--|:--|:--|
| R6-1 | ACCEPT → D-130: the program-valued keys `remote.<pinned>.uploadpack`, `receivepack`, `vcs`, `core.fsmonitor`, `core.alternateRefsCommand` join the fixed key set; T21 and T44 | probe on git 2.34.1: a planted `remote.origin.uploadpack` ran during the fetch under the neutralized environment |
| R6-2 | ACCEPT → C3: `fetch` is admitted in one shape only, `[fetch, ., <full-ref>:<full-ref>]`; T40 | a leading `+` turns the ref-only form into a forced update |
| R6-3 | ACCEPT → D-138: a failed worktree list reads unknown; the choke point pins the locale; an unrecognized refusal reads unknown; T40 | branch-reap.cjs:85-93 yields an empty set on a failed listing; probe: the ref-only form moved a base held by a linked worktree |
| R6-4 | ACCEPT → D-134: the carry helper copies `work_branch`, else `previous_work_branch`, at any stage; T41 | init.cjs:74-87 and phase.cjs:222-223 replace a task at any stage |
| R6-5 | ACCEPT → the ownership check: a failed or drifted fetch reads unknown; step 3 never judges an unrefreshed remote-tracking ref; step 1 re-judges the recorded branch by its claim-time tip; T39 | D-134 passed the recorded branch unconditionally |
| R6-6 | ACCEPT → the backstop passes on unknown only for the recorded work branch and the base line; T7 and T38 | loop.cjs:1119 passes through on any non-trunk branch |
| R6-7 | ACCEPT → the ladder gains the recorded base name, and `gos auto on` resolves the remote default with one `ls-remote --symref`; C1 gains the rung; T43 | this repository: `git symbolic-ref -q origin/HEAD` exits 1 |
| R6-8 | ACCEPT → a remote-less repository skips the fetch; `base_created` row; T42, T14 | probe: the ref-only fast-forward creates a missing local base |
| R6-9 | ACCEPT → the action table gains `done.approve-archive` and the archived gate on the Lv4 rows | status.cjs:86 prints the approval at unarchived DONE; phase.cjs:234 and 270 replace the state without a completed check |
| R6-10 | ACCEPT → the action table gains `done.land`; `done.close-branch` is emitted whenever the branch exists; T13 | the table had no landing row for DONE |
| R6-11 | ACCEPT → the action table gains a Verb column; a no-argv human row carries ask only | five human rows carried no argv, so the verb set could not be read |
| R6-12 | ACCEPT → D-134: `encodeURIComponent` on write, `decodeURIComponent` in a try/catch on read; T41 | probe: `%` is legal in a ref name and `decodeURIComponent` throws on a raw name |

## Risks

- A squash merge whose base moved reads as not landed, so the branch is kept
  (probe 2026-11-27: the tip tree of such a branch is absent from the base
  history). This is the safe direction; DI-1 tracks the stronger verdict.
- The pin is the loop's trust anchor. A lost pin, or a changed dangerous config
  key, makes the loop's fetch read `unknown` until `gos auto on` runs again.
- A hand-named branch merged by fast-forward or by a merge commit is
  indistinguishable from a fresh branch and reads `unused`.
- Ownership memory reaches one task back (`previous_work_branch`); an older
  hand-named leftover relies on the content verdict, which a new commit on top
  would hide. The intent-commit check runs before that commit exists.
- Inside a runner spawn the intent-commit check reads local refs only, by
  policy, and may judge on a base that moved remotely since the last fetch;
  the loop-start backstop and the DONE verdict repeat the check with the
  fetch.
- Six red-team rounds have run and the last still found twelve findings, none
  Critical. The trend narrows (17, 19, 12 findings; 1, 1, 0 Critical) but no
  round has reached zero. Residual risk: precision defects of the same local
  kind, found at BUILD or VERIFY time. Mitigation: every step has a truth
  that names its section, and another round can run before approval.
- Legs load from the pinned checkout when a pin exists, so the close step may
  not run on this task's own delivery. Mitigation: the command closes
  `auto/4e2d4799` from the pulled trunk after this task merges (T27).
- Migrating 61 lines into two locales is about 360 strings; a weak translation
  passes parity tests while reading badly. Mitigation: parity tests catch
  missing keys, and the review pass reads the zh lines.
- The refusal of a stage commit on a landed branch could block a legitimate
  late bookkeeping commit. Mitigation: the refusal names `gos archive`, which
  writes the same state without a commit, and an unknown verdict passes.
