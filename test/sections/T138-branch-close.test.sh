#!/usr/bin/env bash
# gos-map:none
# Branch close loop proof section -- the trunk-name single source, the
# root-aware lenient state read, and the reaper judge-side primitives the
# branch close loop builds on (runner adapters, base resolver ladder,
# landed verdict).
# Case map:
#   C1  single trunk definition -- the trunk list lives exactly once in core,
#       no strayed list/comparison/range literals remain in bin/, and
#       readStateAtRoot returns the lenient verdicts (missing state file,
#       null document root, unparsable JSON, schema-invalid, future schema,
#       valid state) while the plain read still exits non-zero on a null
#       document root and unparsable JSON
#   C2  runner adapter -- toGitTry maps the loop runner shape
#       ({status, stdout, stderr}), the commit runner shapes (Buffer, string)
#       and a throw onto the {ok, out, err} reader
#   C3  gitTryAt -- the reader resolves refs in the given root and runs with
#       hooks neutralized (a failing pre-commit hook cannot block a commit)
#   C4  landed verdict -- judgeBranchLanded: ancestry zero (landed when
#       loop-named, unused when hand-named), a squash merge whose tree equals
#       a newer base commit reads landed, a change and its revert reads
#       landed, a failed git call reads unknown
#   C5  base resolver ladder -- the five rungs (pin, claim, trunk,
#       remote-head, pin-default) each surface their base_source; a
#       repository without a remote reports fetchSkipped and base_source
#       local; preferRemoteTracking takes the tracking ref and falls back
#       to the local trunk
#   C6  ambiguous base -- a bare base name two remotes carry with different
#       tips refuses; agreeing tips resolve through the first carrier
#   C7  failed rung -- a pinned base that resolves nowhere reports
#       baseSource naming the rung that failed and a null verdictRef
#   C8  close routine, apply order -- fetch, fast-forward, switch, delete;
#       the lock lands after the verdict and before the first mutation and
#       never in dry-run; refs/reaped/<branch> points at the old tip
#   C9  switch gate -- HEAD moves only when the branch underfoot is in the
#       delete set
#   C10 root vs linked worktree -- the branch underfoot is deleted in the
#       root worktree and kept in a linked one
#   C11 a base checked out in a linked worktree is not fast-forwarded; the
#       deletions proceed
#   C12 a missing local base is created with a base_created row
#   C13 a dirty intersecting path refuses the switch and leaves the branch
#       pending
#   C14 a diverged base reads diverged and the deletions proceed
#   C15 an in-progress merge (a .git/MERGE_HEAD file) refuses with zero
#       mutation
#   C16 a repository without a remote reports fetch skipped and base_source
#       local on every row
#   C17 zero-mutation unknown and refusals -- an unreadable state and a lock
#       held elsewhere
#   C18 only the tracking ref of a deleted branch is pruned
#   C19 the run lock in-process marker -- our own record never blocks while
#       a planted record naming this pid does
#   C20 sanitized printing of an escape-sequence branch name, and reap
#       --apply keeps the landed hand-named branch of an unarchived DONE task
#   C21 the close argv choke -- every captured argv starts with the hooks
#       prefix and planted post-checkout / post-merge hooks never run in
#       apply
#   C22 a failed worktree list refuses with zero mutation
#   C23 the intent record -- a kill after the switch leaves the record and
#       the resume run deletes the recorded-at-sha and the unrecorded
#       landed branches while a moved recorded branch is kept; a dry run
#       reports resumes and writes nothing; a corrupt record is ignored
#       with a stderr note
#   C24 the close command dry run -- `gos branch close --dry-run --json
#       --base main` marks a landed branch would_delete and the base keep
#       while refs, HEAD and .gos stay unchanged; the human form renders
#       the row action
#   C25 the close command apply -- `--apply` switches to the base, deletes
#       the branch and leaves refs/reaped/<branch> at the old tip, exit 0
#   C26 command-level refusals -- a missing --base, `--base <tag>` and
#       `--base=--apply` each exit 1 with their branchClose.err.* guidance
#   C27 row-level unknown exits 2 with zero mutation (a stub git refusing
#       rev-list reads every judged row unknown)
#   C28 a failed worktree listing exits 1 with zero mutation (a stub git
#       refusing worktree list)
#   C29 a failed switch leaves the branch underfoot pending and never
#       deletes it (a stub git refusing checkout main), exit 2
#   C30 the human gate -- `--apply` under GOS_AUTO_SPAWNED=1 exits 1 with
#       the human-gate refusal while a dry run still runs
#   C31 the repo lock -- a planted .gos/.lock naming a live foreign pid
#       blocks `--apply` (exit 1) while a dry run exits 0; the record
#       survives the refused apply
#   C32 from a subdirectory the exemptions hold (linked-worktree branch
#       keep, base keep)
#   C33 from a linked worktree `--apply` exits 1 while a dry run exits 0
#   C34 `gos help branch` lists the close sub
#   C35 the README pair documents the close verb (`gos branch close`, --base)
#       in both languages, the refuses-a-main-checkout wording is gone, and
#       the PR template, the trace template and the slash commands name no
#       landing step
# Per case: sandbox HOME + XDG_DATA_HOME + a fixture dir under TESTBASE.
# Standalone-safe: self-provisions env when not under test/run-sections.sh.

T138_STANDALONE=0
if [ -z "${TESTBASE:-}" ]; then
  T138_STANDALONE=1
  T138_SELFROOT="$(cd "$(dirname "$0")/../.." && pwd)"
  export GOS="$T138_SELFROOT/bin/gos.cjs"
  export GOS_ROOT="$T138_SELFROOT"
  export TESTBASE="$(mktemp -d "$T138_SELFROOT/test-sections-base-XXXXXX")"
  export HOME="$TESTBASE/home"
  mkdir -p "$HOME"
  export GIT_AUTHOR_NAME="gos-test" GIT_AUTHOR_EMAIL="gos-test@test.invalid"
  export GIT_COMMITTER_NAME="gos-test" GIT_COMMITTER_EMAIL="gos-test@test.invalid"
  export GOS_HEADLESS=1 GOS_LANG=en
fi

T138_DIR="$TESTBASE/test-$(date +%s)-$RANDOM-t138"
mkdir -p "$T138_DIR" && cd "$T138_DIR" || exit 1

PASS=0
FAIL=0
t138_ok() { echo "  ✓ $1"; PASS=$((PASS+1)); }
t138_bad() { echo "  ✗ $1"; FAIL=$((FAIL+1)); }
t138_contains() {
  local label="$1" expected="$2" actual="$3"
  if printf '%s' "$actual" | grep -qF -- "$expected"; then t138_ok "$label"; else
    t138_bad "$label (expected: '$expected')"
    echo "    actual: $(printf '%s' "$actual" | head -c 200)"
  fi
}
t138_eq() {
  local label="$1" expected="$2" actual="$3"
  if [ "$expected" = "$actual" ]; then t138_ok "$label"; else t138_bad "$label (expected: '$expected', got: '$actual')"; fi
}
t138_exit() {
  local label="$1" expected="$2" actual="$3"
  if [ "$actual" = "$expected" ]; then t138_ok "$label (exit $actual)"; else
    t138_bad "$label (expected exit $expected, got '${actual:-<none>}')"; fi
}
t138_grep() {
  local label="$1" pattern="$2" subject="$3"
  if printf '%s' "$subject" | grep -qF -- "$pattern"; then t138_ok "$label"; else
    t138_bad "$label (pattern not found: '$pattern')"; fi
}

t138_teardown() {
  cd "$TESTBASE" >/dev/null 2>&1
  rm -rf "$T138_DIR"
  if [ "$T138_STANDALONE" -eq 1 ]; then rm -rf "$TESTBASE"; fi
}
trap t138_teardown EXIT

echo "--- T138: branch close loop proofs (trunk single source, lenient root state read) ---"

# One case world per call: sandbox HOME + XDG_DATA_HOME + a fixture dir
# standing in for a project root.
t138_case() {
  T138_CASE="$T138_DIR/$1"
  mkdir -p "$T138_CASE/home" "$T138_CASE/xdg" "$T138_CASE/repo"
  export HOME="$T138_CASE/home"
  export XDG_DATA_HOME="$T138_CASE/xdg"
  cd "$T138_CASE/repo" || exit 1
}

# Lenient verdict for a project root: one-line JSON from readStateAtRoot.
t138_lenient() { # $1=project root
  node -e '
    const path = require("path");
    const s = require(path.join(process.env.GOS_ROOT, "bin/lib/core/state.cjs"));
    process.stdout.write(JSON.stringify(s.readStateAtRoot(process.argv[1], { lenient: true })));
  ' "$1"
}

# Exit code of the plain readState with cwd = the given project root.
t138_plain_exit() { # $1=project root
  (cd "$1" && node -e '
    const path = require("path");
    const s = require(path.join(process.env.GOS_ROOT, "bin/lib/core/state.cjs"));
    s.readState();
  ' >/dev/null 2>&1; echo $?)
}

# One resolveBaseLine call against a fixture repo with an injected
# gitTryAt reader: pin JSON (or ""), claimBase (or ""), prefer flag.
t138_resolve() { # $1=repo dir $2=pin json $3=claimBase $4=prefer(0|1)
  node -e '
    const path = require("path");
    const gp = require(path.join(process.env.GOS_ROOT, "bin/lib/core/gitprobe.cjs"));
    const pin = process.argv[2] ? JSON.parse(process.argv[2]) : null;
    const claim = process.argv[3] || null;
    const prefer = process.argv[4] === "1";
    process.stdout.write(JSON.stringify(gp.resolveBaseLine({
      pin, claimBase: claim, preferRemoteTracking: prefer,
      gitTry: gp.gitTryAt(process.argv[1]),
    })));
  ' "$1" "$2" "$3" "$4"
}

# Field of one resolveBaseLine result.
t138_rfield() { # $1=result json $2=field
  node -e '
    let r; try { r = JSON.parse(process.argv[1]); } catch { console.log("NO-JSON"); process.exit(0); }
    const v = r[process.argv[2]];
    console.log(v === undefined ? "NO-FIELD" : v);
  ' "$1" "$2"
}

# One judgeBranchLanded call. $5=1 injects a failing gitTry (unknown path).
t138_judge() { # $1=repo dir $2=baseSha $3=branch $4=sha $5=fail-stub(0|1)
  node -e '
    const path = require("path");
    const gp = require(path.join(process.env.GOS_ROOT, "bin/lib/core/gitprobe.cjs"));
    const gitTry = process.argv[5] === "1"
      ? () => ({ ok: false, out: "", err: "injected git failure" })
      : gp.gitTryAt(process.argv[1]);
    process.stdout.write(JSON.stringify(gp.judgeBranchLanded({
      baseSha: process.argv[2], branch: process.argv[3], sha: process.argv[4], gitTry,
    })));
  ' "$1" "$2" "$3" "$4" "${5:-0}"
}

# One toGitTry shape probe: $1 = JSON array of runner shapes.
t138_adapt() { # $1=shapes json
  node -e '
    const path = require("path");
    const gp = require(path.join(process.env.GOS_ROOT, "bin/lib/core/gitprobe.cjs"));
    const shapes = JSON.parse(process.argv[1]);
    const out = shapes.map((s) => {
      let runner;
      if (s.kind === "status") runner = () => ({ status: s.status, stdout: s.stdout, stderr: s.stderr });
      else if (s.kind === "buffer") runner = () => Buffer.from(s.stdout, "utf8");
      else if (s.kind === "string") runner = () => s.stdout;
      else runner = () => { throw new Error(s.message); };
      return gp.toGitTry(runner)(["x"]);
    });
    process.stdout.write(JSON.stringify(out));
  ' "$1"
}

# ---- close routine (C8+) helpers ----------------------------------------

# One closeBranches drive: the spy git runner records every argv and runs
# real git against the fixture repo; the stub fetch and the stub lock record
# their calls into the same ordered event list, so call order and the
# never-passed runner key stay observable. Scenario json keys: {mode, scope,
# base, branch, lockOk, fetchOk, failWorktree, exitOn}. stderr written by the
# routine is captured into the errs array. exitOn names a bare verb (after
# the hooks prefix) at which the spy simulates a hard kill.
t138_write_driver() {
  cat > "$T138_DIR/t138-close-driver.cjs" <<'EOF'
const path = require('path');
const { spawnSync } = require('child_process');
const reap = require(path.join(process.env.GOS_ROOT, 'bin/lib/ops/branch-reap.cjs'));
const root = process.argv[2];
const sc = JSON.parse(process.argv[3] || '{}');
const events = [];
const fetchCalls = [];
const errs = [];
let lockCount = 0;
const bare = (argv) => {
  let a = (argv[0] === '-c' && argv[1] === 'core.hooksPath=/dev/null') ? argv.slice(2) : argv;
  return (a[0] === '-C') ? a.slice(2) : a;
};
const gitRunner = (argv) => {
  events.push({ kind: 'git', argv });
  const cmd = bare(argv);
  if (sc.failWorktree && cmd[0] === 'worktree' && cmd[1] === 'list') {
    return { status: 1, stdout: '', stderr: 'injected worktree list failure' };
  }
  const r = spawnSync('git', argv, {
    cwd: root, encoding: 'utf8',
    env: Object.assign({}, process.env, { GIT_NO_REPLACE_OBJECTS: '1', LC_ALL: 'C', LANG: 'C' }),
    stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024,
  });
  if (sc.exitOn && cmd[0] === sc.exitOn) process.exit(67);
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
};
const fetchRunner = (o) => {
  events.push({ kind: 'fetch', remote: o && o.remote, baseName: o && o.baseName, runnerPassed: !!(o && Object.prototype.hasOwnProperty.call(o, 'runner')) });
  fetchCalls.push({ remote: o && o.remote, baseName: o && o.baseName, runnerPassed: !!(o && Object.prototype.hasOwnProperty.call(o, 'runner')) });
  if (sc.fetchOk === false) return { ok: false, status: 'git-failed', stderr: 'injected fetch failure' };
  return { ok: true, status: 'ok' };
};
const lock = () => {
  lockCount += 1;
  events.push({ kind: 'lock' });
  if (sc.lockOk === false) return { ok: false, reason: 'lock-held' };
  return { ok: true };
};
const opts = { rootDir: root, base: sc.base, mode: sc.mode || 'dry-run', scope: sc.scope || 'sweep', gitRunner, fetchRunner, lock };
if (sc.branch) opts.branch = sc.branch;
const origErr = process.stderr.write;
process.stderr.write = (chunk, enc, cb) => { errs.push(String(chunk)); return origErr.call(process.stderr, chunk, enc, cb); };
let result = null;
let threw = null;
try { result = reap.closeBranches(opts); } catch (e) { threw = String((e && e.stack) || e); }
process.stderr.write = origErr;
process.stdout.write(JSON.stringify({ result, threw, events, fetch: fetchCalls, lockCalls: lockCount, errs }) + '\n');
EOF
}

t138_close() { # $1=repo-dir $2=scenario-json
  node "$T138_DIR/t138-close-driver.cjs" "$1" "$2"
}

t138_jget() { # $1=close-json $2=dotted path (numeric segments index arrays)
  node -e '
    let v;
    try { v = JSON.parse(process.argv[1]); } catch { console.log("NO-JSON"); process.exit(0); }
    let cur = v;
    for (const p of process.argv[2].split(".")) {
      if (cur == null) { cur = undefined; break; }
      cur = Array.isArray(cur) && /^\d+$/.test(p) ? cur[Number(p)] : cur[p];
    }
    console.log(cur === undefined ? "NO-FIELD" : (cur !== null && typeof cur === "object" ? JSON.stringify(cur) : String(cur)));
  ' "$1" "$2"
}

t138_evindex() { # $1=close-json $2=predicate name → first matching event index
  node -e '
    const v = JSON.parse(process.argv[1]);
    const which = process.argv[2];
    const bare = (e) => {
      let a = (e.argv && e.argv[0] === "-c" && e.argv[1] === "core.hooksPath=/dev/null") ? e.argv.slice(2) : e.argv;
      return (a && a[0] === "-C") ? a.slice(2) : a;
    };
    const mutates = (e) => e.kind === "git" && (
      (bare(e)[0] === "fetch" && bare(e)[1] === ".") ||
      bare(e)[0] === "merge" || bare(e)[0] === "checkout" || bare(e)[0] === "update-ref");
    const i = v.events.findIndex((e) => (
      which === "fetch" ? e.kind === "fetch"
      : which === "lock" ? e.kind === "lock"
      : which === "mut" ? mutates(e)
      : e.kind === "git" && bare(e).join(" ").includes(which)));
    console.log(i === -1 ? "NONE" : String(i));
  ' "$1" "$2"
}

t138_evargv() { # $1=close-json $2=index → the argv joined (or the event kind)
  node -e '
    const v = JSON.parse(process.argv[1]);
    const e = v.events[Number(process.argv[2])];
    if (!e) { console.log("NO-EVENT"); process.exit(0); }
    const stripped = (() => {
      let a = (e.argv && e.argv[0] === "-c" && e.argv[1] === "core.hooksPath=/dev/null") ? e.argv.slice(2) : e.argv;
      return (a && a[0] === "-C") ? a.slice(2) : a;
    })();
    console.log(e.argv ? stripped.join(" ") : e.kind);
  ' "$1" "$2"
}

t138_allprefixed() { # $1=close-json → ALL | count of git events missing the hooks prefix
  node -e '
    const v = JSON.parse(process.argv[1]);
    const gitEvents = (v.events || []).filter((e) => e.kind === "git");
    const bad = gitEvents.filter((e) => !(e.argv && e.argv[0] === "-c" && e.argv[1] === "core.hooksPath=/dev/null")).length;
    console.log(gitEvents.length > 0 && bad === 0 ? "ALL" : String(bad));
  ' "$1"
}

t138_intent() { # $1=repo-dir → one-line intent-record summary | NO-FILE | CORRUPT
  node -e '
    const fs = require("fs"), path = require("path");
    const f = path.join(process.argv[1], ".gos", "cache", "branch-close-intent.json");
    let raw;
    try { raw = fs.readFileSync(f, "utf8"); } catch { console.log("NO-FILE"); process.exit(0); }
    let rec;
    try { rec = JSON.parse(raw); } catch { console.log("CORRUPT"); process.exit(0); }
    const rows = (rec.rows || []).map((r) => r.branch + "@" + r.sha).sort().join(",");
    console.log("schema=" + rec.schema + " base=" + rec.base + " rows=" + rows);
  ' "$1"
}

t138_rowfield() { # $1=close-json $2=branch $3=field
  node -e '
    const v = JSON.parse(process.argv[1]);
    const r = ((v.result && v.result.rows) || []).find((x) => x.branch === process.argv[2]);
    if (!r) { console.log("NO-ROW"); process.exit(0); }
    const val = r[process.argv[3]];
    console.log(val === undefined ? "NO-FIELD" : (val !== null && typeof val === "object" ? JSON.stringify(val) : String(val)));
  ' "$1" "$2" "$3"
}

t138_allrows() { # $1=close-json $2=field $3=expected → ALL | the differing values
  node -e '
    const v = JSON.parse(process.argv[1]);
    const rows = (v.result && v.result.rows) || [];
    const ok = rows.length > 0 && rows.every((r) => String(r[process.argv[2]]) === process.argv[3]);
    console.log(ok ? "ALL" : JSON.stringify(rows.map((r) => r[process.argv[2]])));
  ' "$1" "$2" "$3"
}

# ---- close-command (CLI) helpers -----------------------------------------

# Drive `gos branch close` inside a fixture dir: stdout lands in cmd-out.txt
# and stderr in cmd-err.txt inside that dir; the exit code is echoed.
# T138_CLOSE_ENV (optional, "K=V K2=V2") prefixes the node call.
t138_closecmd() { # $1=dir-to-run-in $2...=close args
  local d="$1"; shift
  ( cd "$d" && env ${T138_CLOSE_ENV:+$T138_CLOSE_ENV} node "$GOS" branch close "$@" > cmd-out.txt 2> cmd-err.txt ); echo $?
}

# A stub git shim in $1: the "verb sub" pair named by $2 fails with exit 99,
# every other call delegates to the real git. Close always leads with the
# hooks prefix and -C root, both stripped before the verdict.
t138_stub_git() { # $1=bin-dir $2="verb sub"
  mkdir -p "$1"
  {
    printf '#!/bin/sh\n'
    printf 'while [ "$1" = "-c" ] || [ "$1" = "-C" ]; do shift 2; done\n'
    printf 'if [ "$1 $2" = "%s" ]; then echo "stub: %s refused" >&2; exit 99; fi\n' "$2" "$2"
    printf 'exec "%s" "$@"\n' "$(command -v git)"
  } > "$1/git"
  chmod +x "$1/git"
}

# Checksum over the .gos tree (paths + contents) for zero-mutation asserts.
t138_goshash() { # $1=repo-dir
  ( cd "$1" && { find .gos 2>/dev/null | sort; find .gos -type f 2>/dev/null | sort | xargs -r cat; } | md5sum | cut -d" " -f1 )
}

# Upstream fixture: two commits on main. Clone fixture: a working clone.
t138_up() { # $1=dir
  git init -q -b main "$1"
  git -C "$1" commit -q --allow-empty -m A
  git -C "$1" commit -q --allow-empty -m B
}
t138_clone() { # $1=up $2=dir
  git clone -q "$1" "$2"
}
t138_plain() { # $1=dir — a plain repo (no remote), two commits on main
  git init -q -b main "$1"
  git -C "$1" commit -q --allow-empty -m A
  git -C "$1" commit -q --allow-empty -m B
}


echo "--- C1: single trunk definition + lenient root state read ---"
t138_case "c1"

n="$(grep -rn 'TRUNK_BRANCHES\|DEFAULT_BASE_BRANCH' "$GOS_ROOT/bin" | wc -l | tr -d ' ')"
t138_eq "no strayed trunk-list or publish-base constants in bin/" "0" "$n"
n="$(grep -rnE "\['main', 'master'\]" "$GOS_ROOT/bin" | wc -l | tr -d ' ')"
t138_eq "trunk list defined exactly once in bin/" "1" "$n"
n="$(grep -rnE "(===|!==) '(main|master)'" "$GOS_ROOT/bin" | wc -l | tr -d ' ')"
t138_eq "no literal trunk equality comparisons in bin/" "0" "$n"
n="$(grep -rnE "'(main|master)\.\.HEAD'" "$GOS_ROOT/bin" | wc -l | tr -d ' ')"
t138_eq "no literal trunk range literals in bin/" "0" "$n"
t138_grep "core state holds the frozen trunk list" \
  "TRUNK_BRANCH_NAMES = Object.freeze(['main', 'master'])" \
  "$(cat "$GOS_ROOT/bin/lib/core/state.cjs")"

# Lenient verdicts over fixture roots: each writes one state.json shape and
# reads it back through readStateAtRoot(root, { lenient: true }).
mkdir -p "$T138_CASE/empty-root"
t138_eq "lenient read: missing state file is no active task" \
  '{"ok":true,"state":null}' "$(t138_lenient "$T138_CASE/empty-root")"

mkdir -p "$T138_CASE/null-root/.gos"
printf 'null' > "$T138_CASE/null-root/.gos/state.json"
t138_eq "lenient read: null document root refuses as not-an-object" \
  '{"ok":false,"reason":"not-an-object"}' "$(t138_lenient "$T138_CASE/null-root")"
pe="$(t138_plain_exit "$T138_CASE/null-root")"
if [ "$pe" -ne 0 ]; then t138_ok "plain read still exits non-zero on a null document root (exit $pe)"; else
  t138_bad "plain read exited 0 on a null document root"; fi

mkdir -p "$T138_CASE/broken-root/.gos"
printf 'not json {{{' > "$T138_CASE/broken-root/.gos/state.json"
t138_eq "lenient read: unparsable JSON refuses as unparsable" \
  '{"ok":false,"reason":"unparsable"}' "$(t138_lenient "$T138_CASE/broken-root")"
pe="$(t138_plain_exit "$T138_CASE/broken-root")"
if [ "$pe" -ne 0 ]; then t138_ok "plain read still exits non-zero on unparsable JSON (exit $pe)"; else
  t138_bad "plain read exited 0 on unparsable JSON"; fi

mkdir -p "$T138_CASE/invalid-root/.gos"
printf '{"schema_version":6,"decisions":"x","requirements":[]}' > "$T138_CASE/invalid-root/.gos/state.json"
t138_eq "lenient read: schema violation refuses as invalid" \
  '{"ok":false,"reason":"invalid"}' "$(t138_lenient "$T138_CASE/invalid-root")"

mkdir -p "$T138_CASE/future-root/.gos"
printf '{"schema_version":99,"decisions":[],"requirements":[]}' > "$T138_CASE/future-root/.gos/state.json"
t138_eq "lenient read: newer schema refuses as future-schema" \
  '{"ok":false,"reason":"future-schema"}' "$(t138_lenient "$T138_CASE/future-root")"

mkdir -p "$T138_CASE/valid-root/.gos"
printf '{"schema_version":6,"decisions":[],"requirements":[]}' > "$T138_CASE/valid-root/.gos/state.json"
t138_contains "lenient read: valid state passes through as ok" '"ok":true' "$(t138_lenient "$T138_CASE/valid-root")"
t138_contains "lenient read: valid state carries the parsed object" '"decisions":[]' "$(t138_lenient "$T138_CASE/valid-root")"

cd "$T138_DIR"

echo "--- C2: toGitTry runner-shape adaptation ---"
t138_case "c2"
C2_OUT="$(t138_adapt '[
  {"kind":"status","status":0,"stdout":"branch output","stderr":""},
  {"kind":"status","status":1,"stdout":"partial","stderr":"boom"},
  {"kind":"status","status":0,"stdout":"chatter","stderr":"warn"},
  {"kind":"buffer","stdout":"buffer output"},
  {"kind":"string","stdout":"string output"},
  {"kind":"throw","message":"runner exploded"}
]')"
t138_eq "status-0 runner maps to ok with stdout" \
  '{"ok":true,"out":"branch output","err":""}' "$(printf '%s' "$C2_OUT" | node -e 'let d="";process.stdin.on("data",(c)=>d+=c).on("end",()=>{const a=JSON.parse(d);console.log(JSON.stringify(a[0]))})')"
t138_eq "non-zero status maps to failure carrying stderr" \
  '{"ok":false,"out":"partial","err":"boom"}' "$(printf '%s' "$C2_OUT" | node -e 'let d="";process.stdin.on("data",(c)=>d+=c).on("end",()=>{const a=JSON.parse(d);console.log(JSON.stringify(a[1]))})')"
t138_eq "stderr on success stays in err" \
  '{"ok":true,"out":"chatter","err":"warn"}' "$(printf '%s' "$C2_OUT" | node -e 'let d="";process.stdin.on("data",(c)=>d+=c).on("end",()=>{const a=JSON.parse(d);console.log(JSON.stringify(a[2]))})')"
t138_eq "Buffer output maps to ok" \
  '{"ok":true,"out":"buffer output","err":""}' "$(printf '%s' "$C2_OUT" | node -e 'let d="";process.stdin.on("data",(c)=>d+=c).on("end",()=>{const a=JSON.parse(d);console.log(JSON.stringify(a[3]))})')"
t138_eq "string output maps to ok" \
  '{"ok":true,"out":"string output","err":""}' "$(printf '%s' "$C2_OUT" | node -e 'let d="";process.stdin.on("data",(c)=>d+=c).on("end",()=>{const a=JSON.parse(d);console.log(JSON.stringify(a[4]))})')"
t138_eq "a thrown runner maps to failure with the message" \
  '{"ok":false,"out":"","err":"runner exploded"}' "$(printf '%s' "$C2_OUT" | node -e 'let d="";process.stdin.on("data",(c)=>d+=c).on("end",()=>{const a=JSON.parse(d);console.log(JSON.stringify(a[5]))})')"
cd "$T138_DIR"

echo "--- C3: gitTryAt root reader + hooks neutralization ---"
t138_case "c3"
git init -q -b main "$T138_CASE/repo"
cd "$T138_CASE/repo" || exit 1
git commit -q --allow-empty -m A
mkdir -p bad-hooks
printf '#!/bin/sh\nexit 1\n' > bad-hooks/pre-commit
chmod +x bad-hooks/pre-commit
git config core.hooksPath bad-hooks
git commit -q --allow-empty -m blocked >/dev/null 2>&1; C3_CONTROL=$?
cd "$T138_DIR"
if [ "$C3_CONTROL" -ne 0 ]; then t138_ok "control: the planted pre-commit hook refuses a plain commit (exit $C3_CONTROL)"; else
  t138_bad "control: the planted hook did not fire"; fi
C3_OK="$(node -e '
  const path = require("path");
  const gp = require(path.join(process.env.GOS_ROOT, "bin/lib/core/gitprobe.cjs"));
  const r = gp.gitTryAt(process.argv[1])(["rev-parse", "--verify", "--quiet", "refs/heads/main"]);
  console.log(r.ok ? "RESOLVED" : "MISSING:" + r.err);
' "$T138_CASE/repo")"
t138_eq "gitTryAt resolves refs in the given root" "RESOLVED" "$C3_OK"
C3_MISS="$(node -e '
  const path = require("path");
  const gp = require(path.join(process.env.GOS_ROOT, "bin/lib/core/gitprobe.cjs"));
  const r = gp.gitTryAt(process.argv[1])(["rev-parse", "--verify", "--quiet", "refs/heads/nope"]);
  console.log(r.ok ? "UNEXPECTED-OK" : "FAILED");
' "$T138_CASE/repo")"
t138_eq "gitTryAt reports a clean failure on a missing ref" "FAILED" "$C3_MISS"
C3_HOOK="$(node -e '
  const path = require("path");
  const gp = require(path.join(process.env.GOS_ROOT, "bin/lib/core/gitprobe.cjs"));
  const r = gp.gitTryAt(process.argv[1])(["commit", "--allow-empty", "-m", "hooked"]);
  console.log(r.ok ? "HOOK-SKIPPED" : "HOOK-RAN:" + r.err);
' "$T138_CASE/repo")"
t138_eq "gitTryAt neutralizes hooks (failing pre-commit cannot block a commit)" "HOOK-SKIPPED" "$C3_HOOK"
cd "$T138_DIR"

echo "--- C4: judgeBranchLanded verdict table ---"
t138_case "c4"
git init -q -b main "$T138_CASE/repo"
cd "$T138_CASE/repo" || exit 1
git commit -q --allow-empty -m A
git commit -q --allow-empty -m B
git branch auto/w1 HEAD~1
git branch "hand/x" HEAD~1
git checkout -q -b sq
echo squash-payload > s.txt && git add s.txt && git commit -q -m sqwork
SQ_SHA="$(git rev-parse sq)"
git checkout -q main
echo squash-payload > s.txt && git add s.txt && git commit -q -m sqmain
git checkout -q -b cr
echo change-payload > c.txt && git add c.txt && git commit -q -m crwork
CR_SHA="$(git rev-parse cr)"
git checkout -q main
echo change-payload > c.txt && git add c.txt && git commit -q -m applyc
git rm -q c.txt && git commit -q -m revertc
git checkout -q -b lonely
echo lonely-payload > z.txt && git add z.txt && git commit -q -m lonelywork
LONELY_SHA="$(git rev-parse lonely)"
git checkout -q main
MAIN_SHA="$(git rev-parse main)"
W1_SHA="$(git rev-parse auto/w1)"
HX_SHA="$(git rev-parse hand/x)"
cd "$T138_DIR"
t138_eq "ancestry zero on a loop-named branch reads landed" \
  '{"contained":true,"ownCommits":0,"treeLanded":false,"verdict":"landed"}' \
  "$(t138_judge "$T138_CASE/repo" "$MAIN_SHA" auto/w1 "$W1_SHA")"
C4_HAND="$(t138_judge "$T138_CASE/repo" "$MAIN_SHA" "hand/x" "$HX_SHA")"
t138_eq "ancestry zero on a hand-named branch reads unused" "unused" "$(t138_rfield "$C4_HAND" verdict)"
t138_eq "the unused row still carries the zero-commit fact" "0" "$(t138_rfield "$C4_HAND" ownCommits)"
C4_SQ="$(t138_judge "$T138_CASE/repo" "$MAIN_SHA" sq "$SQ_SHA")"
t138_eq "a squash merge whose tree equals a newer base commit reads landed" "landed" "$(t138_rfield "$C4_SQ" verdict)"
t138_eq "the squash row carries its own commit" "1" "$(t138_rfield "$C4_SQ" ownCommits)"
t138_eq "the squash row proves the tree match" "true" "$(t138_rfield "$C4_SQ" treeLanded)"
C4_CR="$(t138_judge "$T138_CASE/repo" "$MAIN_SHA" cr "$CR_SHA")"
t138_eq "a change and its revert reads landed" "landed" "$(t138_rfield "$C4_CR" verdict)"
C4_LON="$(t138_judge "$T138_CASE/repo" "$MAIN_SHA" lonely "$LONELY_SHA")"
t138_eq "a branch whose tip tree matches no newer base commit reads not-landed" "not-landed" "$(t138_rfield "$C4_LON" verdict)"
t138_eq "the not-landed row disproves the tree match" "false" "$(t138_rfield "$C4_LON" treeLanded)"
C4_UN="$(t138_judge "$T138_CASE/repo" "$MAIN_SHA" auto/w1 "$W1_SHA" 1)"
t138_eq "a failed git call reads unknown" \
  '{"contained":null,"ownCommits":null,"treeLanded":null,"verdict":"unknown"}' "$C4_UN"
cd "$T138_DIR"

echo "--- C5: base resolver ladder (five rungs, no-remote local, preferRemoteTracking) ---"
t138_case "c5"
git init -q -b main "$T138_CASE/up"
(cd "$T138_CASE/up" && git commit -q --allow-empty -m A && git commit -q --allow-empty -m B)
git clone -q "$T138_CASE/up" "$T138_CASE/work"
git clone -q "$T138_CASE/up" "$T138_CASE/solo"
git -C "$T138_CASE/solo" remote remove origin
W="$T138_CASE/work"
C5_PIN="$(t138_resolve "$W" '{"remote":"origin","base":"main"}' "" 0)"
t138_eq "rung 1 pin: baseSource is pin" "pin" "$(t138_rfield "$C5_PIN" baseSource)"
t138_eq "rung 1 pin: the remote ref is the verdict ref" "refs/remotes/origin/main" "$(t138_rfield "$C5_PIN" verdictRef)"
t138_eq "rung 1 pin: fetch is not skipped" "false" "$(t138_rfield "$C5_PIN" fetchSkipped)"
C5_CLAIM="$(t138_resolve "$W" '{"remote":"origin"}' "main" 0)"
t138_eq "rung 2 claim: baseSource is claim" "claim" "$(t138_rfield "$C5_CLAIM" baseSource)"
C5_TRUNK="$(t138_resolve "$W" "" "" 0)"
t138_eq "rung 3 trunk: baseSource is trunk" "trunk" "$(t138_rfield "$C5_TRUNK" baseSource)"
t138_eq "rung 3 trunk: baseName is the first trunk" "main" "$(t138_rfield "$C5_TRUNK" baseName)"
git -C "$W" checkout -q -b side
git -C "$W" branch -q -D main
C5_HEAD="$(t138_resolve "$W" "" "" 0)"
t138_eq "rung 4 remote-head: baseSource is remote-head" "remote-head" "$(t138_rfield "$C5_HEAD" baseSource)"
t138_eq "rung 4 remote-head: the verdict reads the tracking ref" "refs/remotes/origin/main" "$(t138_rfield "$C5_HEAD" verdictRef)"
git -C "$W" symbolic-ref --delete refs/remotes/origin/HEAD
C5_DEF="$(t138_resolve "$W" '{"remote":"origin","defaultBranch":"main"}' "" 0)"
t138_eq "rung 5 pin-default: baseSource is pin-default" "pin-default" "$(t138_rfield "$C5_DEF" baseSource)"
t138_eq "rung 5 pin-default: the verdict reads the tracking ref" "refs/remotes/origin/main" "$(t138_rfield "$C5_DEF" verdictRef)"
C5_LOCAL="$(t138_resolve "$T138_CASE/solo" "" "" 0)"
t138_eq "no-remote repo: fetch is skipped" "true" "$(t138_rfield "$C5_LOCAL" fetchSkipped)"
t138_eq "no-remote repo: baseSource is local" "local" "$(t138_rfield "$C5_LOCAL" baseSource)"
t138_eq "no-remote repo: the verdict reads the local trunk" "refs/heads/main" "$(t138_rfield "$C5_LOCAL" verdictRef)"
git clone -q "$T138_CASE/up" "$T138_CASE/pref"
P="$T138_CASE/pref"
C5_PREF="$(t138_resolve "$P" "" "" 1)"
t138_eq "preferRemoteTracking: the trunk rung takes the tracking ref" "refs/remotes/origin/main" "$(t138_rfield "$C5_PREF" verdictRef)"
t138_eq "preferRemoteTracking: the rung label stays trunk" "trunk" "$(t138_rfield "$C5_PREF" baseSource)"
git -C "$P" update-ref -d refs/remotes/origin/main
git -C "$P" symbolic-ref --delete refs/remotes/origin/HEAD
C5_FALL="$(t138_resolve "$P" "" "" 1)"
t138_eq "preferRemoteTracking falls back to the local trunk" "refs/heads/main" "$(t138_rfield "$C5_FALL" verdictRef)"
cd "$T138_DIR"

echo "--- C6: ambiguous base across two remotes ---"
t138_case "c6"
git init -q -b main "$T138_CASE/up1"
(cd "$T138_CASE/up1" && git commit -q --allow-empty -m A1 && git checkout -q -b shared && echo one > f && git add f && git commit -q -m s1)
git init -q -b main "$T138_CASE/up2"
(cd "$T138_CASE/up2" && git commit -q --allow-empty -m A2 && git checkout -q -b shared && echo two > f && git add f && git commit -q -m s2)
git clone -q "$T138_CASE/up1" "$T138_CASE/work"
W="$T138_CASE/work"
git -C "$W" remote add r2 "$T138_CASE/up2" && git -C "$W" fetch -q r2
C6_BAD="$(t138_resolve "$W" '{"base":"shared"}' "" 0)"
t138_eq "a name two remotes carry with different tips refuses" "ambiguous-remote" "$(t138_rfield "$C6_BAD" refused)"
git -C "$W" branch main refs/remotes/origin/main
C6_MAIN="$(t138_resolve "$W" '{"base":"agreed"}' "" 0)"
t138_eq "the ambiguity refusal fires on the trunk rung too" "ambiguous-remote" "$(t138_rfield "$C6_MAIN" refused)"
git clone -q "$T138_CASE/up1" "$T138_CASE/agree"
A="$T138_CASE/agree"
git -C "$A" remote add twin "$T138_CASE/up1" && git -C "$A" fetch -q twin
C6_AGREE="$(t138_resolve "$A" '{"base":"shared"}' "" 0)"
t138_eq "agreeing tips resolve through the first carrier" "refs/remotes/origin/shared" "$(t138_rfield "$C6_AGREE" verdictRef)"
t138_eq "agreeing tips keep the rung label" "pin" "$(t138_rfield "$C6_AGREE" baseSource)"
cd "$T138_DIR"

echo "--- C7: failed rung names the rung that failed ---"
t138_case "c7"
git init -q -b main "$T138_CASE/up7"
(cd "$T138_CASE/up7" && git commit -q --allow-empty -m A7)
git clone -q "$T138_CASE/up7" "$T138_CASE/work"
W="$T138_CASE/work"
git -C "$W" checkout -q -b side
git -C "$W" branch -q -D main
git -C "$W" update-ref -d refs/remotes/origin/main
git -C "$W" symbolic-ref --delete refs/remotes/origin/HEAD
C7_OUT="$(t138_resolve "$W" '{"remote":"origin","base":"ghost"}' "" 0)"
t138_eq "a pinned base that resolves nowhere reports no base name" "null" "$(t138_rfield "$C7_OUT" baseName)"
t138_eq "the failed rung is named as the base source" "pin" "$(t138_rfield "$C7_OUT" baseSource)"
t138_eq "the verdict ref is null" "null" "$(t138_rfield "$C7_OUT" verdictRef)"
t138_eq "a present remote is not fetch-skipped" "false" "$(t138_rfield "$C7_OUT" fetchSkipped)"
cd "$T138_DIR"

t138_write_driver

echo "--- C8: close routine apply order (fetch, fast-forward, switch, delete) ---"
t138_case "c8"
t138_up "$T138_CASE/up"
t138_clone "$T138_CASE/up" "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" checkout -q auto/w1
C8_OLD="$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
C8_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"apply","base":"origin/main"}')"
t138_eq "C8: no driver throw" "null" "$(t138_jget "$C8_OUT" threw)"
t138_eq "C8: status is landed" "landed" "$(t138_jget "$C8_OUT" result.status)"
t138_eq "C8: the fetch runs first through the fetch runner" "origin main" "$(t138_jget "$C8_OUT" fetch.0.remote) $(t138_jget "$C8_OUT" fetch.0.baseName)"
t138_eq "C8: the fetch call never carries a runner key" "false" "$(t138_jget "$C8_OUT" fetch.0.runnerPassed)"
C8_FI="$(t138_evindex "$C8_OUT" fetch)"; C8_LI="$(t138_evindex "$C8_OUT" lock)"; C8_MI="$(t138_evindex "$C8_OUT" mut)"
if [ "$C8_FI" -lt "$C8_LI" ] && [ "$C8_LI" -lt "$C8_MI" ]; then t138_ok "C8: order fetch, verdict, lock, first mutation ($C8_FI < $C8_LI < $C8_MI)"; else
  t138_bad "C8: order broken (fetch=$C8_FI lock=$C8_LI mut=$C8_MI)"; fi
t138_eq "C8: the lock is taken once" "1" "$(t138_jget "$C8_OUT" lockCalls)"
C8_FFI="$(t138_evindex "$C8_OUT" "refs/remotes/origin/main:refs/heads/main")"
t138_eq "C8: the base fast-forwards by the ref-only fetch form" \
  "fetch . refs/remotes/origin/main:refs/heads/main" "$(t138_evargv "$C8_OUT" "$C8_FFI")"
C8_CO="$(t138_evindex "$C8_OUT" "checkout main")"
if [ "$C8_FFI" -lt "$C8_CO" ]; then t138_ok "C8: the switch follows the fast-forward"; else
  t138_bad "C8: switch order broken (ff=$C8_FFI checkout=$C8_CO)"; fi
C8_RI="$(t138_evindex "$C8_OUT" "refs/reaped/auto/w1")"
C8_DI="$(t138_evindex "$C8_OUT" "update-ref -d refs/heads/auto/w1")"
if [ "$C8_CO" -lt "$C8_RI" ] && [ "$C8_RI" -lt "$C8_DI" ]; then t138_ok "C8: the deletion follows the switch with the revive ref first"; else
  t138_bad "C8: deletion order broken (checkout=$C8_CO revive=$C8_RI delete=$C8_DI)"; fi
t138_eq "C8: switched reports true" "true" "$(t138_jget "$C8_OUT" result.switched)"
t138_eq "C8: deleted names the branch underfoot" "auto/w1" "$(t138_jget "$C8_OUT" result.deleted.0)"
t138_eq "C8: the deleted row reads applied" "applied" "$(t138_jget "$C8_OUT" result.rows.0.action)"
t138_eq "C8: refs/reaped/auto/w1 points at the old tip" "$C8_OLD" "$(git -C "$T138_CASE/repo" rev-parse refs/reaped/auto/w1 2>/dev/null)"
if git -C "$T138_CASE/repo" rev-parse --verify --quiet refs/heads/auto/w1 >/dev/null; then t138_bad "C8: auto/w1 should be deleted"; else t138_ok "C8: auto/w1 is deleted"; fi
t138_eq "C8: HEAD moved to the base" "main" "$(git -C "$T138_CASE/repo" branch --show-current)"

# Dry-run sibling: same world, nothing mutates, no lock.
t138_case "c8dry"
t138_up "$T138_CASE/up"
t138_clone "$T138_CASE/up" "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" checkout -q auto/w1
C8D_OLD="$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
C8D_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"dry-run","base":"origin/main"}')"
t138_eq "C8 dry: status is landed" "landed" "$(t138_jget "$C8D_OUT" result.status)"
t138_eq "C8 dry: the lock is never taken" "0" "$(t138_jget "$C8D_OUT" lockCalls)"
t138_eq "C8 dry: no mutating git call" "NONE" "$(t138_evindex "$C8D_OUT" mut)"
t138_eq "C8 dry: the row reads would_delete" "would_delete" "$(t138_jget "$C8D_OUT" result.rows.0.action)"
t138_eq "C8 dry: pending stays empty" "0" "$(t138_jget "$C8D_OUT" result.pending.length)"
t138_eq "C8 dry: the branch survives at its tip" "$C8D_OLD" "$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
cd "$T138_DIR"

echo "--- C9: HEAD moves only when the branch underfoot is in the delete set ---"
t138_case "c9"
t138_up "$T138_CASE/up"
t138_clone "$T138_CASE/up" "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/old HEAD~1
git -C "$T138_CASE/repo" checkout -q -b auto/open
echo open > open.txt && git -C "$T138_CASE/repo" add open.txt
git -C "$T138_CASE/repo" commit -q -m openwork
C9_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"apply","base":"origin/main"}')"
t138_eq "C9: status is landed" "landed" "$(t138_jget "$C9_OUT" result.status)"
t138_eq "C9: HEAD never moves (no checkout call)" "NONE" "$(t138_evindex "$C9_OUT" "checkout ")"
t138_eq "C9: switched stays false" "false" "$(t138_jget "$C9_OUT" result.switched)"
t138_eq "C9: the landed bystander is deleted" "auto/old" "$(t138_jget "$C9_OUT" result.deleted.0)"
t138_eq "C9: the branch underfoot stays" "auto/open" "$(git -C "$T138_CASE/repo" branch --show-current)"
t138_eq "C9: the underfoot row reads pending" "pending" "$(t138_rowfield "$C9_OUT" auto/open action)"
cd "$T138_DIR"

echo "--- C10: underfoot deleted in the root worktree, kept in a linked one ---"
t138_case "c10"
t138_up "$T138_CASE/up"
t138_clone "$T138_CASE/up" "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" checkout -q auto/w1
git -C "$T138_CASE/repo" worktree add -q "$T138_CASE/wt" -b auto/linked >/dev/null 2>&1
C10_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"apply","base":"origin/main"}')"
t138_eq "C10: status is landed" "landed" "$(t138_jget "$C10_OUT" result.status)"
t138_eq "C10: the root-worktree branch underfoot is deleted" "auto/w1" "$(t138_jget "$C10_OUT" result.deleted.0)"
t138_eq "C10: HEAD moved to the base" "main" "$(git -C "$T138_CASE/repo" branch --show-current)"
t138_eq "C10: the linked-worktree branch reads keep" "keep" "$(t138_rowfield "$C10_OUT" auto/linked action)"
t138_eq "C10: the keep reason is worktree-checked-out" "worktree-checked-out" "$(t138_rowfield "$C10_OUT" auto/linked reason)"
if git -C "$T138_CASE/repo" rev-parse --verify --quiet refs/heads/auto/linked >/dev/null; then t138_ok "C10: the linked-worktree branch survives"; else t138_bad "C10: the linked-worktree branch was deleted"; fi
cd "$T138_DIR"

echo "--- C11: a base checked out in a linked worktree is not fast-forwarded ---"
t138_case "c11"
t138_up "$T138_CASE/up"
git -C "$T138_CASE/up" commit -q --allow-empty -m C
t138_clone "$T138_CASE/up" "$T138_CASE/repo"
git -C "$T138_CASE/repo" fetch -q origin
git -C "$T138_CASE/repo" checkout -q -b auto/open
echo open > open.txt && git -C "$T138_CASE/repo" add open.txt
git -C "$T138_CASE/repo" commit -q -m openwork
git -C "$T138_CASE/repo" branch -q auto/old origin/main~1
git -C "$T138_CASE/repo" worktree add -q "$T138_CASE/wt" main >/dev/null 2>&1
C11_BEFORE="$(git -C "$T138_CASE/repo" rev-parse refs/heads/main)"
C11_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"apply","base":"origin/main"}')"
t138_eq "C11: status is landed" "landed" "$(t138_jget "$C11_OUT" result.status)"
t138_eq "C11: the base reads base_fast_forward skipped" "skipped" "$(t138_jget "$C11_OUT" result.rows.0.base_fast_forward)"
t138_grep "C11: the skipped row names the note key" "branchClose.ffSkipped" "$C11_OUT"
t138_eq "C11: the local base is not fast-forwarded" "$C11_BEFORE" "$(git -C "$T138_CASE/repo" rev-parse refs/heads/main)"
t138_eq "C11: no ref-only fetch touched the local base" "NONE" "$(t138_evindex "$C11_OUT" "refs/remotes/origin/main:refs/heads/main")"
t138_eq "C11: the deletions proceed" "auto/old" "$(t138_jget "$C11_OUT" result.deleted.0)"
t138_eq "C11: switched stays false" "false" "$(t138_jget "$C11_OUT" result.switched)"
cd "$T138_DIR"

echo "--- C12: a missing local base is created with a base_created row ---"
t138_case "c12"
t138_up "$T138_CASE/up"
t138_clone "$T138_CASE/up" "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" checkout -q auto/w1
git -C "$T138_CASE/repo" branch -q -D main
C12_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"apply","base":"origin/main"}')"
t138_eq "C12: status is landed" "landed" "$(t138_jget "$C12_OUT" result.status)"
t138_eq "C12: the base row reads would_create_base" "would_create_base" "$(t138_rowfield "$C12_OUT" main action)"
t138_eq "C12: the created base carries base_created" "true" "$(t138_rowfield "$C12_OUT" main base_created)"
C12_NEW="$(git -C "$T138_CASE/repo" rev-parse refs/heads/main 2>/dev/null)"
C12_REM="$(git -C "$T138_CASE/repo" rev-parse refs/remotes/origin/main)"
t138_eq "C12: the local base now exists at the remote tip" "$C12_REM" "$C12_NEW"
t138_eq "C12: the branch underfoot is still retired" "auto/w1" "$(t138_jget "$C12_OUT" result.deleted.0)"
t138_eq "C12: HEAD moved to the created base" "main" "$(git -C "$T138_CASE/repo" branch --show-current)"
t138_grep "C12: the row text carries base_created" "base_created" "$C12_OUT"
cd "$T138_DIR"

echo "--- C13: a dirty intersecting path refuses the switch, branch pending ---"
t138_case "c13"
git init -q -b main "$T138_CASE/up"
git -C "$T138_CASE/up" commit -q --allow-empty -m A
echo base > "$T138_CASE/up/f.txt"
git -C "$T138_CASE/up" add f.txt
git -C "$T138_CASE/up" commit -q -m B
t138_clone "$T138_CASE/up" "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" branch -q auto/old HEAD~1
git -C "$T138_CASE/repo" checkout -q auto/w1
echo dirty > "$T138_CASE/repo/f.txt"
C13_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"apply","base":"origin/main"}')"
t138_eq "C13: status is partial" "partial" "$(t138_jget "$C13_OUT" result.status)"
t138_eq "C13: the underfoot row reads pending" "pending" "$(t138_rowfield "$C13_OUT" auto/w1 action)"
t138_eq "C13: the underfoot row names the dirty-switch note" "branchClose.switchDirty" "$(t138_rowfield "$C13_OUT" auto/w1 note)"
t138_eq "C13: the branch underfoot is not deleted" "auto/w1" "$(git -C "$T138_CASE/repo" rev-parse --verify --quiet refs/heads/auto/w1 >/dev/null && echo auto/w1 || echo GONE)"
t138_grep "C13: the dirty file still reads dirty" "?? f.txt" "$(git -C "$T138_CASE/repo" status --porcelain)"
t138_eq "C13: the other landed branch is deleted" "auto/old" "$(t138_jget "$C13_OUT" result.deleted.0)"
t138_eq "C13: pending names the blocked branch" "auto/w1" "$(t138_jget "$C13_OUT" result.pending.0)"
t138_eq "C13: switched stays false" "false" "$(t138_jget "$C13_OUT" result.switched)"
cd "$T138_DIR"

echo "--- C14: a diverged base reads diverged and the deletions proceed ---"
t138_case "c14"
t138_up "$T138_CASE/up"
t138_clone "$T138_CASE/up" "$T138_CASE/repo"
git -C "$T138_CASE/up" commit -q --allow-empty -m C
git -C "$T138_CASE/repo" checkout -q main
echo local > local.txt && git -C "$T138_CASE/repo" add local.txt
git -C "$T138_CASE/repo" commit -q -m D
git -C "$T138_CASE/repo" fetch -q origin
git -C "$T138_CASE/repo" branch -q auto/old origin/main~1
C14_BEFORE="$(git -C "$T138_CASE/repo" rev-parse refs/heads/main)"
C14_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"apply","base":"origin/main"}')"
t138_eq "C14: status is landed" "landed" "$(t138_jget "$C14_OUT" result.status)"
t138_eq "C14: the base reads base_fast_forward refused" "refused" "$(t138_jget "$C14_OUT" result.rows.0.base_fast_forward)"
t138_eq "C14: the refusal is classified diverged" "diverged" "$(t138_jget "$C14_OUT" result.rows.0.ff_class)"
t138_grep "C14: the diverged row names the note key" "branchClose.ffDiverged" "$C14_OUT"
t138_eq "C14: the local base keeps its tip" "$C14_BEFORE" "$(git -C "$T138_CASE/repo" rev-parse refs/heads/main)"
t138_eq "C14: the deletions proceed" "auto/old" "$(t138_jget "$C14_OUT" result.deleted.0)"
cd "$T138_DIR"

echo "--- C15: an in-progress merge refuses with zero mutation ---"
t138_case "c15"
t138_up "$T138_CASE/up"
t138_clone "$T138_CASE/up" "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" checkout -q auto/w1
git -C "$T138_CASE/repo" rev-parse HEAD > "$T138_CASE/repo/.git/MERGE_HEAD"
C15_BEFORE="$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
C15_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"apply","base":"origin/main"}')"
t138_eq "C15: status is refused" "refused" "$(t138_jget "$C15_OUT" result.status)"
t138_eq "C15: the reason is in-progress" "in-progress" "$(t138_jget "$C15_OUT" result.reason)"
t138_eq "C15: no fetch ran" "0" "$(t138_jget "$C15_OUT" fetch.length)"
t138_eq "C15: no lock was taken" "0" "$(t138_jget "$C15_OUT" lockCalls)"
t138_eq "C15: no mutating git call" "NONE" "$(t138_evindex "$C15_OUT" mut)"
t138_eq "C15: zero mutation keeps the branch" "$C15_BEFORE" "$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
cd "$T138_DIR"

echo "--- C16: a repository without a remote reports fetch skipped, base local ---"
t138_case "c16"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
C16_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"dry-run","base":"main"}')"
t138_eq "C16: status is landed" "landed" "$(t138_jget "$C16_OUT" result.status)"
t138_eq "C16: the fetch runner is never called" "0" "$(t138_jget "$C16_OUT" fetch.length)"
t138_eq "C16: every row reads fetch skipped" "ALL" "$(t138_allrows "$C16_OUT" fetch skipped)"
t138_eq "C16: every row reads base_source local" "ALL" "$(t138_allrows "$C16_OUT" base_source local)"
t138_eq "C16: the landed branch reads would_delete" "would_delete" "$(t138_jget "$C16_OUT" result.rows.0.action)"
cd "$T138_DIR"

echo "--- C17: an unreadable state and a held lock mutate nothing ---"
t138_case "c17"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" checkout -q auto/w1
mkdir -p "$T138_CASE/repo/.gos"
printf 'not json {{{' > "$T138_CASE/repo/.gos/state.json"
C17A_BEFORE="$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
C17A_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"apply","base":"main"}')"
t138_eq "C17a: status is unknown" "unknown" "$(t138_jget "$C17A_OUT" result.status)"
t138_eq "C17a: the reason is state-unreadable" "state-unreadable" "$(t138_jget "$C17A_OUT" result.reason)"
t138_eq "C17a: no rows were judged" "0" "$(t138_jget "$C17A_OUT" result.rows.length)"
t138_eq "C17a: the lock is never taken" "0" "$(t138_jget "$C17A_OUT" lockCalls)"
t138_eq "C17a: zero mutation keeps the branch" "$C17A_BEFORE" "$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"

t138_case "c17held"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" checkout -q auto/w1
C17B_BEFORE="$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
C17B_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"apply","base":"main","lockOk":false}')"
t138_eq "C17b: status is refused" "refused" "$(t138_jget "$C17B_OUT" result.status)"
t138_eq "C17b: the reason is lock-held" "lock-held" "$(t138_jget "$C17B_OUT" result.reason)"
t138_eq "C17b: the verdict still ran (rows exist)" "would_delete" "$(t138_jget "$C17B_OUT" result.rows.0.action)"
t138_eq "C17b: no mutating git call" "NONE" "$(t138_evindex "$C17B_OUT" mut)"
t138_eq "C17b: zero mutation keeps the branch" "$C17B_BEFORE" "$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
cd "$T138_DIR"

echo "--- C18: only the tracking ref of a deleted branch is pruned ---"
t138_case "c18"
t138_up "$T138_CASE/up"
t138_clone "$T138_CASE/up" "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" push -q -u origin auto/w1:auto/w1
git -C "$T138_CASE/repo" push -q origin auto/w1:auto/stale
git -C "$T138_CASE/repo" fetch -q origin
git -C "$T138_CASE/repo" checkout -q main
C18_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"apply","base":"origin/main"}')"
t138_eq "C18: status is landed" "landed" "$(t138_jget "$C18_OUT" result.status)"
t138_eq "C18: the branch is deleted" "auto/w1" "$(t138_jget "$C18_OUT" result.deleted.0)"
if git -C "$T138_CASE/repo" rev-parse --verify --quiet refs/remotes/origin/auto/w1 >/dev/null; then
  t138_bad "C18: the deleted branch's tracking ref should be pruned"
else
  t138_ok "C18: the deleted branch's tracking ref is pruned"
fi
if git -C "$T138_CASE/repo" rev-parse --verify --quiet refs/remotes/origin/auto/stale >/dev/null; then
  t138_ok "C18: an unrelated tracking ref survives"
else
  t138_bad "C18: the unrelated tracking ref was wrongly pruned"
fi
cd "$T138_DIR"

echo "--- C19: the run lock in-process marker ---"
t138_case "c19a"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/c19a HEAD~1
cat > "$T138_CASE/repo/c19a.cjs" <<'EOF'
const path = require('path');
const store = require(path.join(process.env.GOS_ROOT, 'bin/lib/ops/auto/store.cjs'));
const reap = require(path.join(process.env.GOS_ROOT, 'bin/lib/ops/branch-reap.cjs'));
const got = store.acquireRunLock({ rootDir: process.cwd() });
if (!got.ok) { console.log('LOCK-REFUSED'); process.exit(0); }
try {
  reap.cmdBranch(['reap', '--apply', '--base', 'main']);
  console.log('C19A-APPLIED');
} finally { store.releaseRunLock(process.cwd()); }
EOF
C19A_RC=0
( cd "$T138_CASE/repo" && node c19a.cjs > c19a-out.txt 2> c19a-err.txt ) || C19A_RC=$?
t138_eq "C19a: reap --apply under our own run lock runs clean (exit 0)" "0" "$C19A_RC"
t138_grep "C19a: the run completed" "C19A-APPLIED" "$(cat "$T138_CASE/repo/c19a-out.txt")"
if git -C "$T138_CASE/repo" rev-parse --verify --quiet refs/heads/auto/c19a >/dev/null; then
  t138_bad "C19a: the branch should be deleted by apply"
else
  t138_ok "C19a: our own run-lock record does not block the apply"
fi

t138_case "c19b"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/c19b HEAD~1
cat > "$T138_CASE/repo/c19b.cjs" <<'EOF'
const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require(path.join(process.env.GOS_ROOT, 'bin/lib/ops/auto/store.cjs'));
const reap = require(path.join(process.env.GOS_ROOT, 'bin/lib/ops/branch-reap.cjs'));
const dir = store.storeRoot(process.cwd());
fs.mkdirSync(dir, { recursive: true });
let boot = null;
try { boot = fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim(); } catch { /* unavailable */ }
const rec = {
  pid: process.pid, hostname: os.hostname(), boot_id: boot,
  started_at: new Date().toISOString(), heartbeat_at: new Date().toISOString(),
  clone_path: process.cwd(),
};
fs.writeFileSync(path.join(dir, 'run.lock'), JSON.stringify(rec) + '\n');
reap.cmdBranch(['reap', '--apply', '--base', 'main']);
console.log('C19B-UNEXPECTED');
EOF
C19B_RC=0
( cd "$T138_CASE/repo" && node c19b.cjs > c19b-out.txt 2> c19b-err.txt ) || C19B_RC=$?
t138_eq "C19b: a planted record naming this pid without the marker blocks (exit 1)" "1" "$C19B_RC"
t138_grep "C19b: the refusal names the live holder" "a live auto run lock is held by pid" "$(cat "$T138_CASE/repo/c19b-err.txt")"
if git -C "$T138_CASE/repo" rev-parse --verify --quiet refs/heads/auto/c19b >/dev/null; then
  t138_ok "C19b: the forged record blocks the apply (branch survives)"
else
  t138_bad "C19b: the forged record did not block"
fi
cd "$T138_DIR"

echo "--- C20: sanitized printing and the reap hand-named keep ---"
t138_case "c20a"
t138_plain "$T138_CASE/repo"
C20A_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"dry-run","scope":"underfoot","base":"main","branch":"esc\u001b[31mname"}')"
t138_eq "C20a: the escape-sequence row prints sanitized" "escname" "$(t138_jget "$C20A_OUT" result.rows.0.branch)"
if printf '%s' "$C20A_OUT" | grep -q "$(printf '\033')"; then t138_bad "C20a: an escape byte leaked into the output"; else t138_ok "C20a: no escape byte in the output"; fi
cd "$T138_DIR"

t138_case "c20b"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q feature/hand HEAD~1
mkdir -p "$T138_CASE/repo/.gos"
printf '{"schema_version":6,"decisions":[],"requirements":[],"current_stage":"DONE","work_branch":{"name":"feature%%2Fhand","tip":null,"mode":"claimed","base":"main","baseTip":null}}' > "$T138_CASE/repo/.gos/state.json"
( cd "$T138_CASE/repo" && node "$GOS" branch reap --apply --base main > c20b-out.txt 2>/dev/null ); C20B_RC=$?
t138_exit "C20b: reap --apply runs clean with the unarchived DONE state (exit 0)" 0 "$C20B_RC"
if git -C "$T138_CASE/repo" rev-parse --verify --quiet refs/heads/feature/hand >/dev/null; then
  t138_ok "C20b: the landed hand-named branch of an unarchived DONE task survives"
else
  t138_bad "C20b: the unarchived DONE hand-named branch was deleted"
fi
t138_contains "C20b: the keep reason is active-task-unarchived" "active-task-unarchived" "$(cat "$T138_CASE/repo/c20b-out.txt")"
cd "$T138_DIR"

echo "--- C21: the close argv choke — hooks prefix, planted hooks never run ---"
t138_case "c21a"
t138_up "$T138_CASE/up"
t138_clone "$T138_CASE/up" "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" checkout -q auto/w1
C21_SENT="$T138_CASE/repo/.git/sentinel-post-checkout"
mkdir -p "$T138_CASE/repo/.git/hooks"
printf '#!/bin/sh\ntouch %s\n' "$C21_SENT" > "$T138_CASE/repo/.git/hooks/post-checkout"
chmod +x "$T138_CASE/repo/.git/hooks/post-checkout"
git -C "$T138_CASE/repo" checkout -q main
if [ -f "$C21_SENT" ]; then t138_ok "C21a: control — the plain checkout fires the planted post-checkout"; else
  t138_bad "C21a: control — the planted post-checkout did not fire"; fi
git -C "$T138_CASE/repo" checkout -q auto/w1
rm -f "$C21_SENT"
C21A_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"apply","base":"origin/main"}')"
t138_eq "C21a: status is landed" "landed" "$(t138_jget "$C21A_OUT" result.status)"
t138_eq "C21a: every captured argv starts with the hooks prefix" "ALL" "$(t138_allprefixed "$C21A_OUT")"
t138_eq "C21a: the switch ran" "true" "$(t138_jget "$C21A_OUT" result.switched)"
if [ -f "$C21_SENT" ]; then t138_bad "C21a: the planted post-checkout ran during apply"; else
  t138_ok "C21a: the planted post-checkout never ran in apply"; fi
cd "$T138_DIR"

t138_case "c21b"
t138_up "$T138_CASE/up"
t138_clone "$T138_CASE/up" "$T138_CASE/repo"
git -C "$T138_CASE/up" commit -q --allow-empty -m C
git -C "$T138_CASE/repo" fetch -q origin
git -C "$T138_CASE/repo" branch -q auto/old origin/main~1
C21_SENT="$T138_CASE/repo/.git/sentinel-post-merge"
mkdir -p "$T138_CASE/repo/.git/hooks"
printf '#!/bin/sh\ntouch %s\n' "$C21_SENT" > "$T138_CASE/repo/.git/hooks/post-merge"
chmod +x "$T138_CASE/repo/.git/hooks/post-merge"
git -C "$T138_CASE/repo" merge -q --ff-only refs/remotes/origin/main
if [ -f "$C21_SENT" ]; then t138_ok "C21b: control — the plain merge fires the planted post-merge"; else
  t138_bad "C21b: control — the planted post-merge did not fire"; fi
git -C "$T138_CASE/repo" update-ref refs/heads/main "$(git -C "$T138_CASE/repo" rev-parse refs/remotes/origin/main~1)"
rm -f "$C21_SENT"
C21B_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"apply","base":"origin/main"}')"
t138_eq "C21b: status is landed" "landed" "$(t138_jget "$C21B_OUT" result.status)"
t138_eq "C21b: the base fast-forward ran as merge --ff-only" \
  "merge --ff-only refs/remotes/origin/main" \
  "$(t138_evargv "$C21B_OUT" "$(t138_evindex "$C21B_OUT" "merge --ff-only")")"
t138_eq "C21b: every captured argv starts with the hooks prefix" "ALL" "$(t138_allprefixed "$C21B_OUT")"
if [ -f "$C21_SENT" ]; then t138_bad "C21b: the planted post-merge ran during apply"; else
  t138_ok "C21b: the planted post-merge never ran in apply"; fi
cd "$T138_DIR"

echo "--- C22: a failed worktree list refuses with zero mutation ---"
t138_case "c22"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" checkout -q auto/w1
C22_BEFORE="$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
C22_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"apply","base":"main","failWorktree":true}')"
t138_eq "C22: status is refused" "refused" "$(t138_jget "$C22_OUT" result.status)"
t138_eq "C22: the reason is worktree-list" "worktree-list" "$(t138_jget "$C22_OUT" result.reason)"
t138_eq "C22: no rows were judged" "0" "$(t138_jget "$C22_OUT" result.rows.length)"
t138_eq "C22: no fetch ran" "0" "$(t138_jget "$C22_OUT" fetch.length)"
t138_eq "C22: no lock was taken" "0" "$(t138_jget "$C22_OUT" lockCalls)"
t138_eq "C22: no mutating git call" "NONE" "$(t138_evindex "$C22_OUT" mut)"
t138_eq "C22: zero mutation keeps the branch" "$C22_BEFORE" "$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
C22D_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"dry-run","base":"main","failWorktree":true}')"
t138_eq "C22 dry: the refusal matches in dry-run" "worktree-list" "$(t138_jget "$C22D_OUT" result.reason)"
cd "$T138_DIR"

echo "--- C23: the intent record — kill after switch, resume, dry report, corrupt ---"
t138_case "c23a"
t138_up "$T138_CASE/up"
t138_clone "$T138_CASE/up" "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" branch -q auto/u1 HEAD~1
git -C "$T138_CASE/repo" checkout -q auto/w1
node "$T138_DIR/t138-close-driver.cjs" "$T138_CASE/repo" '{"mode":"apply","base":"origin/main","exitOn":"checkout"}' >/dev/null 2>&1
C23A_RC=$?
t138_eq "C23a: the injected kill stops the run at the switch (exit 67)" "67" "$C23A_RC"
t138_eq "C23a: the switch landed before the kill" "main" "$(git -C "$T138_CASE/repo" branch --show-current)"
t138_eq "C23a: the branch underfoot survives the kill" "auto/w1" \
  "$(git -C "$T138_CASE/repo" rev-parse --verify --quiet refs/heads/auto/w1 >/dev/null && echo auto/w1 || echo GONE)"
C23_INTENT="$(t138_intent "$T138_CASE/repo")"
t138_grep "C23a: the intent record survives with schema 1" "schema=1" "$C23_INTENT"
t138_grep "C23a: the record names the base" "base=main" "$C23_INTENT"
W1SHA="$(git -C "$T138_CASE/repo" rev-parse auto/w1)"
U1SHA="$(git -C "$T138_CASE/repo" rev-parse auto/u1)"
t138_grep "C23a: the record pins auto/w1 at its tip" "auto/w1@$W1SHA" "$C23_INTENT"
t138_grep "C23a: the record pins auto/u1 at its tip" "auto/u1@$U1SHA" "$C23_INTENT"

C23_TREE="$(git -C "$T138_CASE/repo" rev-parse "auto/u1^{tree}")"
C23_NEW="$(git -C "$T138_CASE/repo" commit-tree "$C23_TREE" -p "$(git -C "$T138_CASE/repo" rev-parse auto/u1)" -m extra)"
git -C "$T138_CASE/repo" update-ref refs/heads/auto/u1 "$C23_NEW"
git -C "$T138_CASE/repo" branch -q auto/u2 origin/main~1
C23R_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"apply","base":"origin/main"}')"
t138_eq "C23a: the resume run reports two recorded rows" "2" "$(t138_jget "$C23R_OUT" result.resumes)"
t138_eq "C23a: the resume run reads landed" "landed" "$(t138_jget "$C23R_OUT" result.status)"
t138_eq "C23a: the moved recorded branch reads keep" "keep" "$(t138_rowfield "$C23R_OUT" auto/u1 action)"
t138_eq "C23a: the keep reason names the sha constraint" "intent-sha-moved" "$(t138_rowfield "$C23R_OUT" auto/u1 reason)"
t138_eq "C23a: exactly two branches are deleted" "2" "$(t138_jget "$C23R_OUT" result.deleted.length)"
t138_grep "C23a: the unrecorded landed branch is deleted" "auto/u2" "$(t138_jget "$C23R_OUT" result.deleted)"
t138_grep "C23a: the recorded-at-sha branch is deleted" "auto/w1" "$(t138_jget "$C23R_OUT" result.deleted)"
t138_eq "C23a: every captured argv starts with the hooks prefix" "ALL" "$(t138_allprefixed "$C23R_OUT")"
if git -C "$T138_CASE/repo" rev-parse --verify --quiet refs/heads/auto/u1 >/dev/null; then
  t138_ok "C23a: the moved recorded branch survives"
else
  t138_bad "C23a: the moved recorded branch was deleted"
fi
if git -C "$T138_CASE/repo" rev-parse --verify --quiet refs/heads/auto/w1 >/dev/null; then
  t138_bad "C23a: the recorded-at-sha branch should be deleted"
else
  t138_ok "C23a: the recorded branch still landed at its recorded sha is deleted"
fi
t138_eq "C23a: the settled record is removed" "NO-FILE" "$(t138_intent "$T138_CASE/repo")"
cd "$T138_DIR"

t138_case "c23b"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
mkdir -p "$T138_CASE/repo/.gos/cache"
W1SHA="$(git -C "$T138_CASE/repo" rev-parse auto/w1)"
printf '{"schema":1,"started_at":"2026-01-01T00:00:00Z","base":"main","rows":[{"branch":"auto/w1","sha":"%s"}]}' "$W1SHA" \
  > "$T138_CASE/repo/.gos/cache/branch-close-intent.json"
C23B_BEFORE="$(cat "$T138_CASE/repo/.gos/cache/branch-close-intent.json")"
C23B_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"dry-run","base":"main"}')"
t138_eq "C23b: the dry run reports one resume" "1" "$(t138_jget "$C23B_OUT" result.resumes)"
t138_eq "C23b: the dry run reads landed" "landed" "$(t138_jget "$C23B_OUT" result.status)"
t138_eq "C23b: no mutating git call" "NONE" "$(t138_evindex "$C23B_OUT" mut)"
t138_eq "C23b: the dry run wrote nothing" "$C23B_BEFORE" "$(cat "$T138_CASE/repo/.gos/cache/branch-close-intent.json")"
cd "$T138_DIR"

t138_case "c23c"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
mkdir -p "$T138_CASE/repo/.gos/cache"
printf 'not json {{{' > "$T138_CASE/repo/.gos/cache/branch-close-intent.json"
C23C_OUT="$(t138_close "$T138_CASE/repo" '{"mode":"apply","base":"main"}')"
t138_eq "C23c: status is landed" "landed" "$(t138_jget "$C23C_OUT" result.status)"
t138_eq "C23c: the corrupt record reports zero resumes" "0" "$(t138_jget "$C23C_OUT" result.resumes)"
t138_grep "C23c: the stderr note names the corrupt record" "unreadable and is ignored" "$(t138_jget "$C23C_OUT" errs)"
t138_eq "C23c: the sweep deletes the landed branch unconstrained" "auto/w1" "$(t138_jget "$C23C_OUT" result.deleted.0)"
t138_eq "C23c: the settled record is removed" "NO-FILE" "$(t138_intent "$T138_CASE/repo")"
cd "$T138_DIR"

echo "--- C24: close --dry-run marks landed + keeps the base, zero mutation ---"
t138_case "c24"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" checkout -q main
mkdir -p "$T138_CASE/repo/.gos"
printf '{"schema_version":6,"decisions":[],"requirements":[]}' > "$T138_CASE/repo/.gos/state.json"
C24_W1="$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
C24_GOS="$(t138_goshash "$T138_CASE/repo")"
C24_RC="$(t138_closecmd "$T138_CASE/repo" --dry-run --json --base main)"
t138_exit "C24: --dry-run --json exits 0" 0 "$C24_RC"
C24_OUT="$(cat "$T138_CASE/repo/cmd-out.txt")"
t138_eq "C24: the landed branch reads would_delete" "would_delete" "$(t138_jget "$C24_OUT" rows.0.action)"
t138_eq "C24: the landed reason is content-landed-in-base" "content-landed-in-base" "$(t138_jget "$C24_OUT" rows.0.reason)"
t138_eq "C24: the base reads keep" "keep" "$(t138_jget "$C24_OUT" rows.1.action)"
t138_eq "C24: the base keep reason is base-named" "base-named" "$(t138_jget "$C24_OUT" rows.1.reason)"
t138_eq "C24: the status reads landed" "landed" "$(t138_jget "$C24_OUT" status)"
t138_eq "C24: the branch ref survives at its tip" "$C24_W1" "$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
t138_eq "C24: HEAD never moved" "main" "$(git -C "$T138_CASE/repo" branch --show-current)"
t138_eq "C24: .gos is unchanged" "$C24_GOS" "$(t138_goshash "$T138_CASE/repo")"
C24H_RC="$(t138_closecmd "$T138_CASE/repo" --dry-run --base main)"
t138_exit "C24: the human form exits 0" 0 "$C24H_RC"
t138_grep "C24: the human form renders the row action" "would_delete" "$(cat "$T138_CASE/repo/cmd-out.txt")"
cd "$T138_DIR"

echo "--- C25: close --apply switches, deletes, leaves the revive ref ---"
t138_case "c25"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" checkout -q auto/w1
C25_OLD="$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
C25_RC="$(t138_closecmd "$T138_CASE/repo" --apply --base main)"
t138_exit "C25: --apply exits 0" 0 "$C25_RC"
t138_eq "C25: HEAD switched to the base" "main" "$(git -C "$T138_CASE/repo" branch --show-current)"
if git -C "$T138_CASE/repo" rev-parse --verify --quiet refs/heads/auto/w1 >/dev/null; then
  t138_bad "C25: auto/w1 should be deleted"
else
  t138_ok "C25: auto/w1 is deleted"
fi
t138_eq "C25: refs/reaped/auto/w1 points at the old tip" "$C25_OLD" "$(git -C "$T138_CASE/repo" rev-parse refs/reaped/auto/w1 2>/dev/null)"
cd "$T138_DIR"

echo "--- C26: command-level refusals exit 1 ---"
t138_case "c26"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" tag v1
C26_BEFORE="$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
C26A_RC="$(t138_closecmd "$T138_CASE/repo" --dry-run)"
t138_exit "C26a: a missing --base exits 1" 1 "$C26A_RC"
t138_grep "C26a: the refusal names the required base" "is required" "$(cat "$T138_CASE/repo/cmd-err.txt")"
C26B_RC="$(t138_closecmd "$T138_CASE/repo" --dry-run --base v1)"
t138_exit "C26b: --base <tag> exits 1" 1 "$C26B_RC"
t138_grep "C26b: the refusal names the branch-only rule" "tags, commit ids" "$(cat "$T138_CASE/repo/cmd-err.txt")"
C26C_RC="$(t138_closecmd "$T138_CASE/repo" --base=--apply)"
t138_exit "C26c: --base=--apply exits 1" 1 "$C26C_RC"
t138_grep "C26c: the refusal carries the dash guidance" "starting with a dash" "$(cat "$T138_CASE/repo/cmd-err.txt")"
t138_eq "C26: every refusal mutates nothing" "$C26_BEFORE" "$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
cd "$T138_DIR"

echo "--- C27: row-level unknown exits 2 with zero mutation ---"
t138_case "c27"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" checkout -q main
t138_stub_git "$T138_CASE/bin" "rev-list --count"
C27_BEFORE="$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
OLDPATH="$PATH"; export PATH="$T138_CASE/bin:$PATH"
C27_RC="$(t138_closecmd "$T138_CASE/repo" --apply --json --base main)"
export PATH="$OLDPATH"
t138_exit "C27: the unknown rows exit 2" 2 "$C27_RC"
C27_OUT="$(cat "$T138_CASE/repo/cmd-out.txt")"
t138_eq "C27: the judged row reads unknown" "unknown" "$(t138_jget "$C27_OUT" rows.0.action)"
t138_eq "C27: the status reads unknown" "unknown" "$(t138_jget "$C27_OUT" status)"
t138_eq "C27: the branch ref survives at its tip" "$C27_BEFORE" "$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
if git -C "$T138_CASE/repo" rev-parse --verify --quiet refs/reaped/auto/w1 >/dev/null; then
  t138_bad "C27: the unknown run must not create a revive ref"
else
  t138_ok "C27: no revive ref was created"
fi
cd "$T138_DIR"

echo "--- C28: a failed worktree listing exits 1 with zero mutation ---"
t138_case "c28"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" checkout -q main
t138_stub_git "$T138_CASE/bin" "worktree list"
C28_BEFORE="$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
OLDPATH="$PATH"; export PATH="$T138_CASE/bin:$PATH"
C28_RC="$(t138_closecmd "$T138_CASE/repo" --apply --json --base main)"
export PATH="$OLDPATH"
t138_exit "C28: the failed listing exits 1" 1 "$C28_RC"
C28_OUT="$(cat "$T138_CASE/repo/cmd-out.txt")"
t138_eq "C28: no row was judged" "[]" "$(t138_jget "$C28_OUT" rows)"
t138_eq "C28: the status reads refused" "refused" "$(t138_jget "$C28_OUT" status)"
t138_grep "C28: the refusal names the unreadable listing" "worktree listing is unreadable" "$(cat "$T138_CASE/repo/cmd-err.txt")"
t138_eq "C28: zero mutation keeps the branch" "$C28_BEFORE" "$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
cd "$T138_DIR"

echo "--- C29: a failed switch leaves the branch underfoot pending ---"
t138_case "c29"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" checkout -q auto/w1
t138_stub_git "$T138_CASE/bin" "checkout main"
C29_BEFORE="$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
OLDPATH="$PATH"; export PATH="$T138_CASE/bin:$PATH"
C29_RC="$(t138_closecmd "$T138_CASE/repo" --apply --base main)"
export PATH="$OLDPATH"
t138_exit "C29: the refused switch exits 2" 2 "$C29_RC"
t138_eq "C29: HEAD stays on the branch underfoot" "auto/w1" "$(git -C "$T138_CASE/repo" branch --show-current)"
t138_eq "C29: the branch underfoot is never deleted" "$C29_BEFORE" "$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
t138_grep "C29: the human output renders the refused switch" "was refused" "$(cat "$T138_CASE/repo/cmd-out.txt")"
cd "$T138_DIR"

echo "--- C30: the human gate refuses --apply under the spawn marker ---"
t138_case "c30"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" checkout -q auto/w1
C30_BEFORE="$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
T138_CLOSE_ENV="GOS_AUTO_SPAWNED=1"
C30A_RC="$(t138_closecmd "$T138_CASE/repo" --apply --base main)"
t138_exit "C30: --apply under the marker exits 1" 1 "$C30A_RC"
t138_grep "C30: the refusal is the human gate" "human gate refused inside a spawned session" "$(cat "$T138_CASE/repo/cmd-err.txt")"
C30B_RC="$(t138_closecmd "$T138_CASE/repo" --dry-run --base main)"
t138_exit "C30: a dry run under the marker still runs" 0 "$C30B_RC"
unset T138_CLOSE_ENV
t138_eq "C30: the apply refused with zero mutation" "$C30_BEFORE" "$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
cd "$T138_DIR"

echo "--- C31: a planted live-pid lock blocks --apply, never a dry run ---"
t138_case "c31"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" checkout -q main
mkdir -p "$T138_CASE/repo/.gos"
sleep 30 & C31_PID=$!
printf '{"pid": %s, "started_at": "%s"}' "$C31_PID" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$T138_CASE/repo/.gos/.lock"
C31_BEFORE="$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
C31_LOCK="$(cat "$T138_CASE/repo/.gos/.lock")"
C31D_RC="$(t138_closecmd "$T138_CASE/repo" --dry-run --base main)"
t138_exit "C31: the dry run ignores the planted lock (exit 0)" 0 "$C31D_RC"
C31A_RC="$(t138_closecmd "$T138_CASE/repo" --apply --base main)"
t138_exit "C31: --apply under the live lock exits 1" 1 "$C31A_RC"
t138_grep "C31: the refusal names the held lock" "held by a live process" "$(cat "$T138_CASE/repo/cmd-err.txt")"
t138_eq "C31: the refused apply keeps the branch" "$C31_BEFORE" "$(git -C "$T138_CASE/repo" rev-parse refs/heads/auto/w1)"
t138_eq "C31: the lock record survives the refused apply" "$C31_LOCK" "$(cat "$T138_CASE/repo/.gos/.lock")"
if [ -f "$T138_CASE/repo/.gos/.lock" ]; then t138_ok "C31: the planted lock file still exists"; else
  t138_bad "C31: the planted lock file was removed by the apply"; fi
kill "$C31_PID" 2>/dev/null
cd "$T138_DIR"

echo "--- C32: from a subdirectory the exemptions hold ---"
t138_case "c32"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" worktree add -q "$T138_CASE/wt" -b auto/linked >/dev/null 2>&1
mkdir -p "$T138_CASE/repo/sub"
C32_RC="$(t138_closecmd "$T138_CASE/repo/sub" --dry-run --json --base main)"
t138_exit "C32: the subdir run exits 0" 0 "$C32_RC"
C32_OUT="$(cat "$T138_CASE/repo/sub/cmd-out.txt")"
t138_eq "C32: the linked-worktree branch reads keep" "keep" "$(t138_jget "$C32_OUT" rows.0.action)"
t138_eq "C32: the keep reason is worktree-checked-out" "worktree-checked-out" "$(t138_jget "$C32_OUT" rows.0.reason)"
t138_eq "C32: the base reads keep" "keep" "$(t138_jget "$C32_OUT" rows.1.action)"
t138_eq "C32: the base keep reason is base-named" "base-named" "$(t138_jget "$C32_OUT" rows.1.reason)"
cd "$T138_DIR"

echo "--- C33: from a linked worktree --apply exits 1, dry run exits 0 ---"
t138_case "c33"
t138_plain "$T138_CASE/repo"
git -C "$T138_CASE/repo" branch -q auto/w1 HEAD~1
git -C "$T138_CASE/repo" worktree add -q "$T138_CASE/wt" -b auto/linked >/dev/null 2>&1
C33A_RC="$(t138_closecmd "$T138_CASE/wt" --apply --base main)"
t138_exit "C33: --apply from a linked worktree exits 1" 1 "$C33A_RC"
t138_grep "C33: the refusal names the linked worktree" "linked git worktree" "$(cat "$T138_CASE/wt/cmd-err.txt")"
C33B_RC="$(t138_closecmd "$T138_CASE/wt" --dry-run --base main)"
t138_exit "C33: a dry run from the linked worktree still runs" 0 "$C33B_RC"
cd "$T138_DIR"

echo "--- C34: gos help branch lists the close sub ---"
t138_case "c34"
C34_RC=0
C34_OUT="$(node "$GOS" help branch 2>&1)" || C34_RC=$?
t138_exit "C34: help branch exits 0" 0 "$C34_RC"
t138_grep "C34: help lists the close sub" "close" "$C34_OUT"
t138_grep "C34: help documents the close base flag" "--base" "$C34_OUT"

echo "--- C35: the README pair documents the close verb, the templates stay unchanged ---"
T138_ROOT="$(cd "$GOS_ROOT" && pwd)"
C35_README="$(cat "$T138_ROOT/README.md")"
C35_README_ZH="$(cat "$T138_ROOT/README.zh-CN.md")"
t138_grep "C35: README.md names gos branch close" "gos branch close" "$C35_README"
t138_grep "C35: README.md documents --base" "--base" "$C35_README"
t138_grep "C35: README.zh-CN.md names gos branch close" "gos branch close" "$C35_README_ZH"
t138_grep "C35: README.zh-CN.md documents --base" "--base" "$C35_README_ZH"
if printf '%s' "$C35_README" | grep -qF "refuses a main checkout"; then
  t138_bad "C35: README.md dropped the refuses-a-main-checkout wording"
else
  t138_ok "C35: README.md dropped the refuses-a-main-checkout wording"
fi
C35_TPL_HIT=0
for C35_F in "$T138_ROOT/.github/PULL_REQUEST_TEMPLATE.md" "$T138_ROOT/templates/trace-template.md" "$T138_ROOT"/.opencode/commands/gos/*.md; do
  [ -f "$C35_F" ] || continue
  if grep -qF "branch close" "$C35_F"; then
    C35_TPL_HIT=1
    t138_bad "C35: $(basename "$C35_F") names branch close"
  fi
done
if [ "$C35_TPL_HIT" -eq 0 ]; then
  t138_ok "C35: PR template, trace template and slash commands name no landing step"
fi

echo "--- T138 summary: $PASS passed, $FAIL failed ---"
[ "$FAIL" -eq 0 ]
