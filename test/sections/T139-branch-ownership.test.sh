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
t139_eq "non-ASCII name round trips" "feature/分支-π" "$(t139_probe decodeBranchName "$(t139_probe encodeBranchName 'feature/分支-π')")"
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

echo "--- T139 done: PASS=$PASS FAIL=$FAIL ---"
[ "$FAIL" -eq 0 ]
