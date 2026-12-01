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

echo "--- T138 summary: $PASS passed, $FAIL failed ---"
[ "$FAIL" -eq 0 ]
