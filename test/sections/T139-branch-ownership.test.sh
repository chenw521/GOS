#!/usr/bin/env bash
# gos-map:none
# Work-branch record plumbing (branch close loop) -- the branch-name codec,
# the work_branch record schema, and the carry of the record across task
# replacement paths. The codec and schema are probed directly against the
# state module; the carry flows are driven through the CLI on fixture repos.
# Case map:
#   C1  codec round trips -- non-ASCII name, name with a raw percent sign,
#       name with a slash; empty name refused; lossy input decodes to null
#   C2  record schema -- a well-formed record validates clean; an undecodable
#       name, a bad mode, a non-sha tip and a non-string base all fail
#   C3  carry across a replaced task at INTENT -- the planted record lands on
#       the fresh state as previous_work_branch
#   C4  carry across a replaced task at BUILD -- same, mid-flight replacement
#   C5  carry across two consecutive init --force calls -- the second
#       replacement carries the second record, not the first
#   C6  carry across a phase claim -- the holder state's record lands on the
#       claimed phase state
#   C7  invalid read -- a state whose work_branch.name is '%zz' refuses a
#       plain init naming the reason; init --force replaces it and does not
#       carry the broken record
#   O1  base line underfoot -- base-line verdict, no fetch call
#   O2  recorded work branch, fresh claim -- passes as claimed with the claim
#   O3  recorded branch whose claim-time tip was a commit of its own, landed
#       in the base and moved since -- leftover-landed
#   O4  fresh claim carrying one unmerged commit -- passes
#   O5  auto/<other-task-id> landed -- leftover-landed
#   O6  auto/<other-task-id> unmerged -- leftover-unmerged
#   O7  previous_work_branch landed -- leftover-landed
#   O8  previous_work_branch unmerged -- leftover-unmerged
#   O9  this task's own fresh auto/<id> with no commit -- claimed
#   O10 fresh hand-named branch -- claimed with its tip and mode
#   O11 unresolvable base -- unknown naming the base, no fetch call
#   O12 failed fetch, and the drift row -- unknown naming the fetch
#   O13 --keep-branch over a failed fetch -- kept
#   O14 spawn marker set -- local refs only, no fetch call
#   O15 --keep-branch over a claimable branch -- claimed with mode kept
#   O16 pin names the base line -- base-line through the pin rung
#   E1  leftover landed branch refuses commit intent with the close command,
#       no commit created
#   E2  --keep-branch records the claim (mode kept) and the commit lands
#   E3  --keep-branch on a landed branch is still refused
#   E4  fresh hand-named branch is claimed with its tip
#   E5  on the base line a notice prints and the commit lands
#   E6  feat/100% and a non-ASCII branch name round-trip through the claim
#   E7  a failed fetch refuses with guidance
#   E8  a replaced task's unmerged previous_work_branch refuses
# Per case: sandbox HOME + XDG_DATA_HOME + a fresh fixture repo under
# TESTBASE. Standalone-safe: self-provisions env when not under
# test/run-sections.sh.

T139_STANDALONE=0
if [ -z "${TESTBASE:-}" ]; then
  T139_STANDALONE=1
  T139_SELFROOT="$(cd "$(dirname "$0")/../.." && pwd)"
  export GOS="$T139_SELFROOT/bin/gos.cjs"
  export GOS_ROOT="$T139_SELFROOT"
  export TESTBASE="$(mktemp -d "$T139_SELFROOT/test-sections-base-XXXXXX")"
  export HOME="$TESTBASE/home"
  mkdir -p "$HOME"
  export GIT_AUTHOR_NAME="gos-test" GIT_AUTHOR_EMAIL="gos-test@test.invalid"
  export GIT_COMMITTER_NAME="gos-test" GIT_COMMITTER_EMAIL="gos-test@test.invalid"
  export GOS_LANG=en
fi

T139_DIR="$TESTBASE/test-$(date +%s)-$RANDOM-t139"
mkdir -p "$T139_DIR" && cd "$T139_DIR" || exit 1

PASS=0
FAIL=0
t139_ok() { echo "  ✓ $1"; PASS=$((PASS+1)); }
t139_bad() { echo "  ✗ $1"; FAIL=$((FAIL+1)); }
t139_contains() {
  local label="$1" expected="$2" actual="$3"
  if printf '%s' "$actual" | grep -qF -- "$expected"; then t139_ok "$label"; else
    t139_bad "$label (expected: '$expected')"
    echo "    actual: $(printf '%s' "$actual" | head -c 200)"
  fi
}
t139_eq() {
  local label="$1" expected="$2" actual="$3"
  if [ "$expected" = "$actual" ]; then t139_ok "$label"; else t139_bad "$label (expected: '$expected', got: '$actual')"; fi
}
t139_exit() {
  local label="$1" expected="$2" actual="$3"
  if [ "$actual" = "$expected" ]; then t139_ok "$label (exit $actual)"; else
    t139_bad "$label (expected exit $expected, got '${actual:-<none>}')"; fi
}

t139_teardown() {
  cd "$TESTBASE" >/dev/null 2>&1
  rm -rf "$T139_DIR"
  if [ "$T139_STANDALONE" -eq 1 ]; then rm -rf "$TESTBASE"; fi
}
trap t139_teardown EXIT

echo "--- T139: work-branch codec, record schema, carry across replacement ---"

# One case world per call: sandbox HOME + XDG_DATA_HOME + a fixture repo on
# branch main with three commits. Headless so init confirms in one shot.
t139_case() {
  T139_CASE="$T139_DIR/$1"
  mkdir -p "$T139_CASE/home" "$T139_CASE/xdg" "$T139_CASE/repo"
  export HOME="$T139_CASE/home"
  export XDG_DATA_HOME="$T139_CASE/xdg"
  export GOS_HEADLESS=1
  cd "$T139_CASE/repo" || exit 1
  git init -q -b main .
  git commit -q --allow-empty -m A
  git commit -q --allow-empty -m B
  printf ".gos/state.json\n.gos/.lock\n.gos/cache/\n" > .gitignore
  git add .gitignore && git commit -q -m gi
}

# Direct module probe: one codec or validator call against the state module.
# Prints 'MISSING' (and exits 0) when the export is absent, so a missing
# implementation fails assertions instead of crashing the probe.
t139_probe() { # $1=export name $2=arg -> printed result ('null' for null)
  node -e '
    const mod = require(process.argv[1]);
    const fn = mod[process.argv[2]];
    if (typeof fn !== "function") { console.log("MISSING"); process.exit(0); }
    const out = fn(process.argv[3]);
    console.log(out === null || out === undefined ? "null" : String(out));
  ' "$GOS_ROOT/bin/lib/core/state.cjs" "$1" "$2"
}

# Validator probe: error count for one record JSON ('-1' on unparsable input).
t139_record_errors() { # $1=record JSON
  node -e '
    const mod = require(process.argv[1]);
    const fn = mod.validateWorkBranchRecord;
    if (typeof fn !== "function") { console.log("MISSING"); process.exit(0); }
    let rec; try { rec = JSON.parse(process.argv[2]); } catch { console.log("-1"); process.exit(0); }
    console.log(String(fn(rec, "rec").length));
  ' "$GOS_ROOT/bin/lib/core/state.cjs" "$1"
}

t139_fails() { # $1=label $2=record JSON -- validator must report >= 1 error
  local n; n="$(t139_record_errors "$2")"
  if [ "$n" -ge 1 ] 2>/dev/null; then t139_ok "$1 (errors: $n)"; else t139_bad "$1 (expected errors, got: '$n')"; fi
}

# Plant a work_branch record on the current state.json and remember its JSON
# (key order preserved) for carry comparisons.
t139_plant_work_branch() { # $1=encoded name $2=mode (default claimed)
  T139_PLANTED="$(node -e '
    const fs = require("fs");
    const s = JSON.parse(fs.readFileSync(".gos/state.json", "utf8"));
    s.work_branch = {
      name: process.argv[1],
      tip: "0123456789abcdef0123456789abcdef01234567",
      mode: process.argv[2] || "claimed",
      base: "main",
      baseTip: "89abcdef0123456789abcdef0123456789abcdef",
    };
    fs.writeFileSync(".gos/state.json", JSON.stringify(s, null, 2));
    console.log(JSON.stringify(s.work_branch));
  ' "$1" "$2")"
}

t139_set_stage() { # $1=stage -- fixture surgery on the live state
  node -e '
    const fs = require("fs");
    const s = JSON.parse(fs.readFileSync(".gos/state.json", "utf8"));
    s.current_stage = process.argv[1];
    s.completed_stages = ["INTENT"];
    fs.writeFileSync(".gos/state.json", JSON.stringify(s, null, 2));
  ' "$1"
}

t139_prev_branch() { # -> 'absent' or the previous_work_branch JSON
  node -e '
    const fs = require("fs");
    let s; try { s = JSON.parse(fs.readFileSync(".gos/state.json", "utf8")); } catch { console.log("NO-JSON"); process.exit(0); }
    const r = s.previous_work_branch;
    console.log(r === undefined || r === null ? "absent" : JSON.stringify(r));
  '
}

t139_active_branch() { # -> 'absent' or the work_branch JSON
  node -e '
    const fs = require("fs");
    let s; try { s = JSON.parse(fs.readFileSync(".gos/state.json", "utf8")); } catch { console.log("NO-JSON"); process.exit(0); }
    const r = s.work_branch;
    console.log(r === undefined || r === null ? "absent" : JSON.stringify(r));
  '
}

# ===== C1: codec round trips =====
t139_case codec
T139_CJK_BRANCH="$(node -e 'process.stdout.write("feature/\u5206\u652F-\u03C0")')"
t139_eq "non-ASCII name round trips" "$T139_CJK_BRANCH" "$(t139_probe decodeBranchName "$(t139_probe encodeBranchName "$T139_CJK_BRANCH")")"
t139_eq "raw percent name encodes the percent" "100%25done" "$(t139_probe encodeBranchName '100%done')"
t139_eq "raw percent name round trips" "100%done" "$(t139_probe decodeBranchName "$(t139_probe encodeBranchName '100%done')")"
t139_eq "slash name encodes the slash" "feat%2Floop" "$(t139_probe encodeBranchName 'feat/loop')"
t139_eq "slash name round trips" "feat/loop" "$(t139_probe decodeBranchName "$(t139_probe encodeBranchName 'feat/loop')")"
t139_eq "empty name is refused" "null" "$(t139_probe encodeBranchName '')"
t139_eq "lossy percent input decodes to null" "null" "$(t139_probe decodeBranchName '50%zz')"
t139_eq "re-encode mismatch decodes to null" "null" "$(t139_probe decodeBranchName '%2fbranch')"

# ===== C2: record schema =====
t139_eq "well-formed record validates clean" "0" "$(t139_record_errors '{"name":"feat%2Fx","tip":"0123456789abcdef0123456789abcdef01234567","mode":"claimed","base":"main","baseTip":"89abcdef0123456789abcdef0123456789abcdef"}')"
t139_eq "null tip/base/baseTip validate clean" "0" "$(t139_record_errors '{"name":"kept-branch","tip":null,"mode":"kept","base":null,"baseTip":null}')"
t139_fails "undecodable name fails the record" '{"name":"%zz","tip":null,"mode":"kept","base":null,"baseTip":null}'
t139_fails "mode outside claimed|kept fails" '{"name":"b","tip":null,"mode":"pinned","base":null,"baseTip":null}'
t139_fails "non-sha tip fails" '{"name":"b","tip":"not-a-sha","mode":"kept","base":null,"baseTip":null}'
t139_fails "non-string base fails" '{"name":"b","tip":null,"mode":"kept","base":42,"baseTip":null}'
t139_fails "empty record fails" '{}'

# ===== C3: carry across a replaced task at INTENT =====
t139_case carry-intent
node "$GOS" init 1 "t139 carry intent" >/dev/null 2>&1
t139_plant_work_branch 'feat%2Fheld-one'
set +e; OUT=$(node "$GOS" init --force 1 "t139 replacement one" 2>&1); RC=$?; set +e
t139_exit "init --force replaces an INTENT task" 0 "$RC"
t139_eq "carried record lands on the fresh state" "$T139_PLANTED" "$(t139_prev_branch)"
t139_eq "fresh state carries no active record" "absent" "$(t139_active_branch)"

# ===== C4: carry across a replaced task at BUILD =====
t139_case carry-build
node "$GOS" init 1 "t139 carry build" >/dev/null 2>&1
t139_set_stage BUILD
t139_plant_work_branch 'feat%2Fheld-two'
set +e; OUT=$(node "$GOS" init --force 1 "t139 replacement two" 2>&1); RC=$?; set +e
t139_exit "init --force replaces a BUILD task" 0 "$RC"
t139_eq "mid-flight record carried across replacement" "$T139_PLANTED" "$(t139_prev_branch)"

# ===== C5: carry across two consecutive init --force calls =====
t139_case carry-double
node "$GOS" init 1 "t139 first" >/dev/null 2>&1
t139_plant_work_branch 'feat%2Ffirst'
node "$GOS" init --force 1 "t139 second" >/dev/null 2>&1
t139_eq "first replacement carries the first record" "$T139_PLANTED" "$(t139_prev_branch)"
t139_plant_work_branch 'feat%2Fsecond'
node "$GOS" init --force 1 "t139 third" >/dev/null 2>&1
t139_eq "second replacement carries the second record, not the first" "$T139_PLANTED" "$(t139_prev_branch)"

# ===== C6: carry across a phase claim =====
t139_case carry-claim
node "$GOS" init --project >/dev/null 2>&1
node "$GOS" phase add "P1: core" --goal "goal one" >/dev/null 2>&1
node "$GOS" init 1 "t139 holder" >/dev/null 2>&1
t139_plant_work_branch 'feat%2Fheld-phase'
set +e; OUT=$(node "$GOS" phase claim 0 2>&1); RC=$?; set +e
t139_exit "phase claim succeeds with a holder state present" 0 "$RC"
t139_eq "claimed phase state carries the holder record" "$T139_PLANTED" "$(t139_prev_branch)"

# ===== C7: invalid read of an undecodable record =====
t139_case invalid-read
node "$GOS" init 1 "t139 broken" >/dev/null 2>&1
node -e '
  const fs = require("fs");
  const s = JSON.parse(fs.readFileSync(".gos/state.json", "utf8"));
  s.work_branch = { name: "%zz", tip: null, mode: "claimed", base: "main", baseTip: null };
  s.current_stage = "BUILD";
  fs.writeFileSync(".gos/state.json", JSON.stringify(s, null, 2));
'
set +e; OUT=$(node "$GOS" init 1 "t139 next" 2>&1); RC=$?; set +e
t139_exit "undecodable work_branch refuses a plain init" 1 "$RC"
t139_contains "refusal names the reason" "invalid" "$OUT"
set +e; OUT=$(node "$GOS" init --force 1 "t139 rescue" 2>&1); RC=$?; set +e
t139_exit "init --force replaces the undecodable state" 0 "$RC"
t139_eq "broken record is not carried" "absent" "$(t139_prev_branch)"
t139_eq "rescued state carries no active record" "absent" "$(t139_active_branch)"

# ===== O: checkBranchOwnership verdict matrix =====
# Node-heredoc drives: one drive per case, the state object crafted inline,
# the git runner a plain spawnSync adapter, the fetch runner injected and
# counted. Every fixture repo carries a dummy origin so the fetch leg is
# always reachable; the fetch itself never runs (the injected runner answers).

t139_own_case() { # $1=name -- t139_case world plus a dummy origin remote
  t139_case "$1"
  git remote add origin https://example.invalid/gos-t139.git
}

# One drive: prints verdict, guidanceKey, params, claim and fetchCalls as a
# single JSON line for exact comparison.
t139_own_drive() { # env: OWN_STATE (JSON), OWN_KEEP=1, OWN_MARKER=1,
                   # OWN_PIN (JSON), OWN_FETCH ok|failed|drift
  node <<'T139OWN'
const reap = require(process.env.GOS_ROOT + '/bin/lib/ops/branch-reap.cjs');
const { spawnSync } = require('child_process');
let fetchCalls = 0;
const gitRunner = (args) => spawnSync('git', args, { encoding: 'utf8' });
const fetchRunner = () => {
  fetchCalls++;
  if (process.env.OWN_FETCH === 'failed') return { ok: false, status: 'git-failed', stderr: 'network down' };
  if (process.env.OWN_FETCH === 'drift') return { ok: false, status: 'unknown', reason: 'drift' };
  return { ok: true, status: 'ok' };
};
const state = process.env.OWN_STATE ? JSON.parse(process.env.OWN_STATE) : {};
const r = reap.checkBranchOwnership({
  rootDir: process.cwd(),
  state,
  gitRunner,
  fetchRunner,
  keepBranch: process.env.OWN_KEEP === '1',
  spawnMarker: process.env.OWN_MARKER === '1',
  pin: process.env.OWN_PIN ? JSON.parse(process.env.OWN_PIN) : undefined,
});
console.log(JSON.stringify({ verdict: r.verdict, key: r.guidanceKey, params: r.params, claim: r.claim, fetchCalls }));
T139OWN
}

# ===== O1: base line underfoot =====
t139_own_case own-base-line
OUT="$(t139_own_drive)"
t139_eq "base line underfoot reads base-line without a fetch" '{"verdict":"base-line","key":"branchOwnership.baseLine","params":{"base":"main"},"claim":null,"fetchCalls":0}' "$OUT"

# ===== O2: recorded work branch, fresh claim =====
t139_own_case own-record-pass
git checkout -q -b feat/rec
TIP="$(git rev-parse HEAD)"
STATE_JSON="$(printf '{"work_branch":{"name":"feat%%2Frec","tip":"%s","mode":"claimed","base":"main","baseTip":"%s"}}' "$TIP" "$TIP")"
OUT="$(OWN_STATE="$STATE_JSON" t139_own_drive)"
t139_eq "recorded fresh claim passes with its claim" "{\"verdict\":\"claimed\",\"key\":\"branchOwnership.claimed\",\"params\":{\"branch\":\"feat/rec\",\"tip\":\"$TIP\",\"base\":\"main\"},\"claim\":{\"name\":\"feat/rec\",\"tip\":\"$TIP\",\"mode\":\"claimed\",\"base\":\"main\",\"baseTip\":\"$TIP\"},\"fetchCalls\":1}" "$OUT"

# ===== O3: recorded branch landed at its own claim-time tip and moved =====
t139_own_case own-record-landed
git checkout -q -b feat/own
git commit -q --allow-empty -m own-t1
CLAIM_TIP="$(git rev-parse HEAD)"
BASE_TIP="$(git rev-parse main)"
git checkout -q main && git merge -q --ff-only feat/own
git checkout -q feat/own && git commit -q --allow-empty -m own-t2
STATE_JSON="$(printf '{"work_branch":{"name":"feat%%2Fown","tip":"%s","mode":"claimed","base":"main","baseTip":"%s"}}' "$CLAIM_TIP" "$BASE_TIP")"
OUT="$(OWN_STATE="$STATE_JSON" t139_own_drive)"
t139_eq "recorded branch landed at its own claim-time tip refuses" '{"verdict":"leftover-landed","key":"branchOwnership.leftoverLanded","params":{"branch":"feat/own","base":"main"},"claim":null,"fetchCalls":1}' "$OUT"

# ===== O4: fresh claim carrying one unmerged commit =====
t139_own_case own-record-fresh-moved
git checkout -q -b feat/fresh
BASE_TIP="$(git rev-parse main)"
git commit -q --allow-empty -m own-t3
CUR_TIP="$(git rev-parse HEAD)"
STATE_JSON="$(printf '{"work_branch":{"name":"feat%%2Ffresh","tip":"%s","mode":"claimed","base":"main","baseTip":"%s"}}' "$BASE_TIP" "$BASE_TIP")"
OUT="$(OWN_STATE="$STATE_JSON" t139_own_drive)"
t139_eq "fresh claim carrying one unmerged commit passes" "{\"verdict\":\"claimed\",\"key\":\"branchOwnership.claimed\",\"params\":{\"branch\":\"feat/fresh\",\"tip\":\"$CUR_TIP\",\"base\":\"main\"},\"claim\":{\"name\":\"feat/fresh\",\"tip\":\"$CUR_TIP\",\"mode\":\"claimed\",\"base\":\"main\",\"baseTip\":\"$BASE_TIP\"},\"fetchCalls\":1}" "$OUT"

# ===== O5: auto/<other> landed =====
t139_own_case own-auto-landed
git checkout -q -b auto/other
git commit -q --allow-empty -m own-t4
git checkout -q main && git merge -q --ff-only auto/other
git checkout -q auto/other
OUT="$(OWN_STATE='{"task_head":"aaaaaaaa"}' t139_own_drive)"
t139_eq "auto/<other> landed reads leftover-landed" '{"verdict":"leftover-landed","key":"branchOwnership.leftoverLanded","params":{"branch":"auto/other","base":"main"},"claim":null,"fetchCalls":1}' "$OUT"

# ===== O6: auto/<other> unmerged =====
t139_own_case own-auto-unmerged
git checkout -q -b auto/other2
git commit -q --allow-empty -m own-t5
OUT="$(OWN_STATE='{"task_head":"aaaaaaaa"}' t139_own_drive)"
t139_eq "auto/<other> unmerged reads leftover-unmerged" '{"verdict":"leftover-unmerged","key":"branchOwnership.leftoverUnmerged","params":{"branch":"auto/other2","base":"main"},"claim":null,"fetchCalls":1}' "$OUT"

# ===== O7: previous_work_branch landed =====
t139_own_case own-prev-landed
git checkout -q -b feat/prev
git commit -q --allow-empty -m own-t6
git checkout -q main && git merge -q --ff-only feat/prev
git checkout -q feat/prev
OUT="$(OWN_STATE='{"previous_work_branch":{"name":"feat%2Fprev","tip":null,"mode":"kept","base":"main","baseTip":null}}' t139_own_drive)"
t139_eq "previous_work_branch landed reads leftover-landed" '{"verdict":"leftover-landed","key":"branchOwnership.leftoverLanded","params":{"branch":"feat/prev","base":"main"},"claim":null,"fetchCalls":1}' "$OUT"

# ===== O8: previous_work_branch unmerged =====
t139_own_case own-prev-unmerged
git checkout -q -b feat/prev2
git commit -q --allow-empty -m own-t7
OUT="$(OWN_STATE='{"previous_work_branch":{"name":"feat%2Fprev2","tip":null,"mode":"kept","base":"main","baseTip":null}}' t139_own_drive)"
t139_eq "previous_work_branch unmerged reads leftover-unmerged" '{"verdict":"leftover-unmerged","key":"branchOwnership.leftoverUnmerged","params":{"branch":"feat/prev2","base":"main"},"claim":null,"fetchCalls":1}' "$OUT"

# ===== O9: this task's own fresh auto/<id> with no commit =====
t139_own_case own-auto-fresh
git checkout -q -b auto/t139id
TIP="$(git rev-parse HEAD)"
OUT="$(OWN_STATE='{"phase_name":"t139id: ownership matrix"}' t139_own_drive)"
t139_eq "own fresh auto/<id> with no commit is claimed" "{\"verdict\":\"claimed\",\"key\":\"branchOwnership.claimed\",\"params\":{\"branch\":\"auto/t139id\",\"tip\":\"$TIP\",\"base\":\"main\"},\"claim\":{\"name\":\"auto/t139id\",\"tip\":\"$TIP\",\"mode\":\"claimed\",\"base\":\"main\",\"baseTip\":\"$TIP\"},\"fetchCalls\":1}" "$OUT"

# ===== O10: fresh hand-named branch =====
t139_own_case own-hand-claimed
git checkout -q -b hand-feat
TIP="$(git rev-parse HEAD)"
OUT="$(t139_own_drive)"
t139_eq "fresh hand-named branch is claimed with its tip and mode" "{\"verdict\":\"claimed\",\"key\":\"branchOwnership.claimed\",\"params\":{\"branch\":\"hand-feat\",\"tip\":\"$TIP\",\"base\":\"main\"},\"claim\":{\"name\":\"hand-feat\",\"tip\":\"$TIP\",\"mode\":\"claimed\",\"base\":\"main\",\"baseTip\":\"$TIP\"},\"fetchCalls\":1}" "$OUT"

# ===== O11: unresolvable base =====
t139_own_case own-base-unresolvable
git checkout -q -b scratch
git branch -q -D main
OUT="$(OWN_STATE='{"work_branch":{"name":"other%2Fbranch","tip":null,"mode":"claimed","base":"nosuchbase","baseTip":null}}' t139_own_drive)"
t139_eq "unresolvable base reads unknown naming the base" '{"verdict":"unknown","key":"branchOwnership.unknownBase","params":{"base":"nosuchbase"},"claim":null,"fetchCalls":0}' "$OUT"

# ===== O12: failed fetch, and the drift row =====
t139_own_case own-fetch-failed
git checkout -q -b hand-broken
OUT="$(OWN_FETCH=failed t139_own_drive)"
t139_eq "failed fetch reads unknown naming the fetch" '{"verdict":"unknown","key":"branchOwnership.unknownFetch","params":{"remote":"origin","base":"main"},"claim":null,"fetchCalls":1}' "$OUT"
OUT="$(OWN_FETCH=drift t139_own_drive)"
t139_eq "drifted fetch reads the same unknown row" '{"verdict":"unknown","key":"branchOwnership.unknownFetch","params":{"remote":"origin","base":"main"},"claim":null,"fetchCalls":1}' "$OUT"

# ===== O13: --keep-branch over a failed fetch =====
t139_own_case own-keep-unknown
git checkout -q -b hand-kept
TIP="$(git rev-parse HEAD)"
OUT="$(OWN_FETCH=failed OWN_KEEP=1 t139_own_drive)"
t139_eq "keep-branch turns a failed fetch into kept" "{\"verdict\":\"kept\",\"key\":\"branchOwnership.kept\",\"params\":{\"branch\":\"hand-kept\",\"tip\":\"$TIP\",\"base\":\"main\"},\"claim\":{\"name\":\"hand-kept\",\"tip\":\"$TIP\",\"mode\":\"kept\",\"base\":\"main\"},\"fetchCalls\":1}" "$OUT"

# ===== O14: spawn marker set =====
t139_own_case own-spawn-local
git checkout -q -b hand-marker
TIP="$(git rev-parse HEAD)"
OUT="$(OWN_MARKER=1 t139_own_drive)"
t139_eq "spawn marker reads local refs only without a fetch call" "{\"verdict\":\"claimed\",\"key\":\"branchOwnership.claimed\",\"params\":{\"branch\":\"hand-marker\",\"tip\":\"$TIP\",\"base\":\"main\"},\"claim\":{\"name\":\"hand-marker\",\"tip\":\"$TIP\",\"mode\":\"claimed\",\"base\":\"main\",\"baseTip\":\"$TIP\"},\"fetchCalls\":0}" "$OUT"

# ===== O15: --keep-branch over a claimable branch =====
t139_own_case own-keep-claim
git checkout -q -b hand-keep2
TIP="$(git rev-parse HEAD)"
OUT="$(OWN_KEEP=1 t139_own_drive)"
t139_eq "keep-branch claims a fresh branch with mode kept" "{\"verdict\":\"claimed\",\"key\":\"branchOwnership.claimed\",\"params\":{\"branch\":\"hand-keep2\",\"tip\":\"$TIP\",\"base\":\"main\"},\"claim\":{\"name\":\"hand-keep2\",\"tip\":\"$TIP\",\"mode\":\"kept\",\"base\":\"main\",\"baseTip\":\"$TIP\"},\"fetchCalls\":1}" "$OUT"

# ===== O16: pin names the base line =====
t139_own_case own-pin-base
git checkout -q -b pinbase
OUT="$(OWN_PIN='{"base":"pinbase","remote":"origin"}' t139_own_drive)"
t139_eq "pinned base line reads base-line through the pin rung" '{"verdict":"base-line","key":"branchOwnership.baseLine","params":{"base":"pinbase"},"claim":null,"fetchCalls":0}' "$OUT"

# ===== E: end-to-end through `node "$GOS" commit intent` =====
# The real commit path drives the ownership check. One world per case (no
# origin remote — the base line stays purely local unless the case adds
# one), a headless Lv1 task at INTENT. Commits carry real file content so
# the pre-commit landed guard never fires ahead of the ownership check.

t139_e_case() { # $1=name -- t139_case world plus a headless Lv1 task
  t139_case "$1"
  node "$GOS" init 1 "t139 e2e $1" >/dev/null 2>&1
}

t139_commit_file() { # $1=content $2=message -- one real-content commit
  printf '%s\n' "$1" > e2e-file.txt
  git add e2e-file.txt && git commit -q -m "$2"
}

t139_work_branch_row() { # -> 'absent' or 'name|tip|mode|base|baseTip'
  node -e '
    const fs = require("fs");
    let s; try { s = JSON.parse(fs.readFileSync(".gos/state.json", "utf8")); } catch { console.log("NO-JSON"); process.exit(0); }
    const r = s.work_branch;
    if (r === undefined || r === null) { console.log("absent"); process.exit(0); }
    console.log([r.name, r.tip, r.mode, r.base, r.baseTip === null ? "null" : r.baseTip].join("|"));
  '
}

t139_stage_now() { # -> current_stage
  node -e '
    const fs = require("fs");
    const s = JSON.parse(fs.readFileSync(".gos/state.json", "utf8"));
    console.log(s.current_stage);
  '
}

t139_plant_work_branch_tips() { # $1=encoded name $2=tip $3=baseTip
  node -e '
    const fs = require("fs");
    const s = JSON.parse(fs.readFileSync(".gos/state.json", "utf8"));
    s.work_branch = {
      name: process.argv[1],
      tip: process.argv[2] === "null" ? null : process.argv[2],
      mode: "claimed",
      base: "main",
      baseTip: process.argv[3] === "null" ? null : process.argv[3],
    };
    fs.writeFileSync(".gos/state.json", JSON.stringify(s, null, 2));
  ' "$1" "$2" "$3"
}

t139_plant_prev_branch() { # $1=encoded name $2=tip
  node -e '
    const fs = require("fs");
    const s = JSON.parse(fs.readFileSync(".gos/state.json", "utf8"));
    s.previous_work_branch = {
      name: process.argv[1],
      tip: process.argv[2] === "null" ? null : process.argv[2],
      mode: "kept",
      base: "main",
      baseTip: null,
    };
    fs.writeFileSync(".gos/state.json", JSON.stringify(s, null, 2));
  ' "$1" "$2"
}

# ===== E1: leftover landed branch refused with the close command =====
t139_e_case e-landed
git checkout -q -b feat/landed
t139_commit_file e1 'e1-own'
E1_CLAIM="$(git rev-parse HEAD)"
E1_BASE="$(git rev-parse main)"
git checkout -q main && git merge -q --ff-only feat/landed
git checkout -q feat/landed
t139_commit_file e1e2 'e1-moved'
t139_plant_work_branch_tips 'feat%2Flanded' "$E1_CLAIM" "$E1_BASE"
E1_HEAD="$(git rev-parse HEAD)"
set +e; OUT=$(node "$GOS" commit intent 2>&1); RC=$?; set +e
t139_exit "landed leftover refuses commit intent" 4 "$RC"
t139_contains "refusal carries the branch-landed marker" "gos: branch-landed" "$OUT"
t139_contains "refusal names the close command" "branch close --apply --base main" "$OUT"
t139_eq "refusal creates no commit" "$E1_HEAD" "$(git rev-parse HEAD)"
t139_eq "refusal leaves the stage at INTENT" "INTENT" "$(t139_stage_now)"

# ===== E2: --keep-branch records the claim (mode kept) and the commit lands =====
t139_e_case e-keep
git checkout -q -b feat/keep
t139_commit_file e2 'e2-own'
E2_TIP="$(git rev-parse HEAD)"
set +e; OUT=$(node "$GOS" commit intent --keep-branch 2>&1); RC=$?; set +e
t139_exit "keep-branch commit intent lands" 0 "$RC"
t139_contains "keep-branch run advances the stage" "advanced" "$OUT"
t139_eq "keep-branch claim recorded with mode kept" "feat%2Fkeep|$E2_TIP|kept|main|$(git rev-parse "$E2_TIP^")" "$(t139_work_branch_row)"

# ===== E3: --keep-branch on a landed branch is still refused =====
t139_e_case e-keep-landed
git checkout -q -b feat/landed2
t139_commit_file e3 'e3-own'
E3_CLAIM="$(git rev-parse HEAD)"
E3_BASE="$(git rev-parse main)"
git checkout -q main && git merge -q --ff-only feat/landed2
git checkout -q feat/landed2
t139_commit_file e3e4 'e3-moved'
t139_plant_work_branch_tips 'feat%2Flanded2' "$E3_CLAIM" "$E3_BASE"
E3_HEAD="$(git rev-parse HEAD)"
set +e; OUT=$(node "$GOS" commit intent --keep-branch 2>&1); RC=$?; set +e
t139_exit "keep-branch on a landed branch still refuses" 4 "$RC"
t139_contains "landed refusal carries the marker under keep-branch" "gos: branch-landed" "$OUT"
t139_eq "landed refusal under keep-branch creates no commit" "$E3_HEAD" "$(git rev-parse HEAD)"

# ===== E4: fresh hand-named branch is claimed with its tip =====
t139_e_case e-hand
git checkout -q -b hand-e2e
E4_TIP="$(git rev-parse HEAD)"
set +e; OUT=$(node "$GOS" commit intent 2>&1); RC=$?; set +e
t139_exit "fresh hand-named branch commit intent lands" 0 "$RC"
t139_eq "hand-named branch claimed with its tip" "hand-e2e|$E4_TIP|claimed|main|$E4_TIP" "$(t139_work_branch_row)"

# ===== E5: on the base line a notice prints and the commit lands =====
t139_e_case e-baseline
set +e; OUT=$(node "$GOS" commit intent 2>&1); RC=$?; set +e
t139_exit "base line commit intent lands" 0 "$RC"
t139_contains "base line prints the notice" "standing on the base line 'main'" "$OUT"
t139_eq "base line records no claim" "absent" "$(t139_work_branch_row)"

# ===== E6: feat/100% and a non-ASCII branch name round-trip =====
t139_e_case e-percent
git checkout -q -b 'feat/100%'
t139_commit_file e6 'e6-own'
set +e; OUT=$(node "$GOS" commit intent 2>&1); RC=$?; set +e
t139_exit "percent-name branch commit intent lands" 0 "$RC"
t139_eq "percent name stored encoded" "feat%2F100%25|$(git rev-parse 'feat/100%^')|claimed|main|$(git rev-parse main)" "$(t139_work_branch_row)"
t139_e_case e-nonascii
T139_E6_BRANCH="$(node -e 'process.stdout.write("\u5206\u652F-\u03C0")')"
git checkout -q -b "$T139_E6_BRANCH"
t139_commit_file e6b 'e6b-own'
set +e; OUT=$(node "$GOS" commit intent 2>&1); RC=$?; set +e
t139_exit "non-ASCII branch commit intent lands" 0 "$RC"
t139_eq "non-ASCII name stored encoded" "$(node -e 'console.log(encodeURIComponent(process.argv[1]))' "$T139_E6_BRANCH")|$(git rev-parse "$T139_E6_BRANCH^")|claimed|main|$(git rev-parse main)" "$(t139_work_branch_row)"
E6_DEC="$(node -e '
  const mod = require(process.env.GOS_ROOT + "/bin/lib/core/state.cjs");
  const fs = require("fs");
  const s = JSON.parse(fs.readFileSync(".gos/state.json", "utf8"));
  console.log(mod.decodeBranchName(s.work_branch.name));
')"
t139_eq "non-ASCII name decodes back" "$T139_E6_BRANCH" "$E6_DEC"

# ===== E7: a failed fetch refuses with guidance =====
t139_e_case e-fetchfail
git remote add origin https://gos-t139-unreachable.invalid/repo.git
git checkout -q -b feat/fetchfail
t139_commit_file e7 'e7-own'
E7_HEAD="$(git rev-parse HEAD)"
set +e; OUT=$(node "$GOS" commit intent 2>&1); RC=$?; set +e
t139_exit "failed fetch refuses commit intent" 4 "$RC"
t139_contains "fetch refusal carries the marker" "gos: branch-landed" "$OUT"
t139_contains "fetch refusal names the remote and base" "the fetch of 'origin/main' failed" "$OUT"
t139_eq "fetch refusal creates no commit" "$E7_HEAD" "$(git rev-parse HEAD)"

# ===== E8: a replaced task's unmerged previous_work_branch refuses =====
t139_e_case e-prev
git checkout -q -b feat/prev2
t139_commit_file e8 'e8-own'
t139_plant_prev_branch 'feat%2Fprev2' "$(git rev-parse HEAD)"
E8_HEAD="$(git rev-parse HEAD)"
set +e; OUT=$(node "$GOS" commit intent 2>&1); RC=$?; set +e
t139_exit "unmerged previous branch refuses commit intent" 4 "$RC"
t139_contains "unmerged refusal carries the marker" "gos: branch-landed" "$OUT"
t139_contains "unmerged refusal names the branch" "feat/prev2" "$OUT"
t139_eq "unmerged refusal creates no commit" "$E8_HEAD" "$(git rev-parse HEAD)"

echo "--- T139 done: PASS=$PASS FAIL=$FAIL ---"
[ "$FAIL" -eq 0 ]
