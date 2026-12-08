#!/usr/bin/env bash
# gos-map:none   # sandbox builds its own project container; no live-repo truth source
# phase claim/list UX fixes (idx column / actionable out-of-range error / name prefix)
PASS=0; FAIL=0
command -v assert_exit >/dev/null || assert_exit() {
  local label="$1" expected="$2" actual="$3"
  if [ -n "${actual:-}" ] && [ "$actual" = "$expected" ]; then echo "  ✓ $label"; PASS=$((PASS+1)); else echo "  ✗ $label (expected exit $expected, got '${actual:-<none>}')"; FAIL=$((FAIL+1)); fi
}
command -v assert_contains >/dev/null || assert_contains() {
  local label="$1" expected="$2" actual="$3"
  if echo "$actual" | grep -q "$expected"; then echo "  ✓ $label"; PASS=$((PASS+1)); else echo "  ✗ $label (expected: '$expected')"; echo "    actual: ${actual:0:200}"; FAIL=$((FAIL+1)); fi
}
command -v assert_eq >/dev/null || assert_eq() {
  local label="$1" expected="$2" actual="$3"
  if [ "$expected" = "$actual" ]; then echo "  ✓ $label"; PASS=$((PASS+1)); else echo "  ✗ $label (expected: '$expected', got: '$actual')"; FAIL=$((FAIL+1)); fi
}
GOS="${GOS:-$(git rev-parse --show-toplevel 2>/dev/null)/bin/gos.cjs}"
T37_DIR=""

t37_setup() {
  [ -n "$TESTBASE" ] || TESTBASE="$(mktemp -d)"
  T37_DIR="$TESTBASE/test-$(date +%s)-$RANDOM-t37"
  mkdir -p "$T37_DIR" && cd "$T37_DIR" || exit 1
  git init -q . && git commit -q --allow-empty -m root
  # project container + two phases (own truth source, isolated from the live repo)
  node "$GOS" init --project >/dev/null 2>&1
  node "$GOS" phase add "A-alpha: first" --goal "t37 fixture one" >/dev/null 2>&1
  node "$GOS" phase add "B-beta: second" --goal "t37 fixture two" >/dev/null 2>&1
  # settle the wrapper state (stage may rest at PLAN after add — claim only needs project.json to exist)
}

t37_teardown() { cd "$TESTBASE" >/dev/null 2>&1; rm -rf "$T37_DIR"; }

t37_setup
echo "--- T37: phase claim/list UX ---"

# --- list table has an idx column ---
OUT=$(node "$GOS" phase list 2>&1)
assert_contains "T37.1a list has idx header column" "| idx | Phase | Goal | Status |" "$OUT"
assert_contains "T37.1b list row 0 carries index" "| 0 | A-alpha: first |" "$OUT"
assert_contains "T37.1c list row 1 carries index" "| 1 | B-beta: second |" "$OUT"

# --- out-of-range error is actionable ---
OUT=$(node "$GOS" phase claim 99 2>&1); RC=$?
assert_exit "T37.2a out-of-range exits 1" 1 "$RC"
assert_contains "T37.2b error states valid range" "valid range: 0-1" "$OUT"
assert_contains "T37.2c error maps queue entry 0" "0=A-alpha: first" "$OUT"
assert_contains "T37.2d error points to phase list" "gos phase list" "$OUT"

# --- name-prefix claim (real claim + restore in the sandbox) ---
# roadmap order gate: only the FIRST pending phase is claimable — prefix-claim A (in-order)
OUT=$(node "$GOS" phase claim A 2>&1)
assert_contains "T37.3a prefix claim claims named phase" "Phase claimed: A-alpha: first" "$OUT"
OUT=$(node "$GOS" phase unclaim 2>&1)
assert_contains "T37.3b unclaim restores" "A-alpha\|unclaim" "$OUT"
OUT=$(node "$GOS" phase claim Z 2>&1); RC=$?
assert_exit "T37.3c unknown prefix exits 1" 1 "$RC"
assert_contains "T37.3d unknown prefix points to list" "gos phase list" "$OUT"

# --- [L3] DONE-state Next: approval-gate visibility + unmerged-branch reminder ---
# branch ahead case: feature branch with extra commit, DONE+unarchived+unapproved
git checkout -q -b feature-x 2>/dev/null
echo x > f.txt && git add f.txt && git -c user.email=t@t -c user.name=t commit -qm feat
node "$GOS" init 1 "l3 fixture" >/dev/null 2>&1
node -e "
const fs=require('fs');
const d=JSON.parse(fs.readFileSync('.gos/state.json','utf8'));
d.current_stage='DONE'; delete d.completed_at; d.approvals={};
fs.writeFileSync('.gos/state.json', JSON.stringify(d,null,2));
"
OUT=$(node "$GOS" 2>&1)
assert_contains "T37.4a DONE+unapproved shows user gate" "awaiting YOUR approval" "$OUT"
assert_contains "T37.4b unmerged branch reminder" "ahead of main" "$OUT"
# approved case: ARCHIVE approval set → 'archive ready'
node -e "
const fs=require('fs');
const d=JSON.parse(fs.readFileSync('.gos/state.json','utf8'));
d.approvals={ARCHIVE:'2026-01-01T00:00:00Z'};
fs.writeFileSync('.gos/state.json', JSON.stringify(d,null,2));
"
OUT=$(node "$GOS" 2>&1)
assert_contains "T37.4c approved shows archive ready" "archive ready" "$OUT"

# --- phase add/claim level flag: stored per phase row (fresh single-phase sandbox) ---
# single-phase container so the leveled phase sits at index 0 (claimable in order)
t37_teardown
T37_DIR="$TESTBASE/test-$(date +%s)-$RANDOM-t37-level"
mkdir -p "$T37_DIR" && cd "$T37_DIR" || exit 1
git init -q . && git commit -q --allow-empty -m root
node "$GOS" init --project >/dev/null 2>&1
OUT=$(node "$GOS" phase add "P1: x" --goal "t37 leveled fixture" --level 1 2>&1); RC=$?
assert_exit "T37.5a add with a level exits 0" 0 "$RC"
OUT=$(node -e "const p=JSON.parse(require('fs').readFileSync('.gos/project/project.json','utf8')); console.log(p.phases[0].level)")
assert_eq "T37.5b add persists the level on the phase row" "1" "$OUT"
# out-of-range and valueless levels die on both verbs before any write
OUT=$(node "$GOS" phase add "P2: y" --goal g --level 4 2>&1); RC=$?
assert_exit "T37.5c add --level 4 exits 1" 1 "$RC"
assert_contains "T37.5d add --level 4 names the valid range" "0-3" "$OUT"
OUT=$(node "$GOS" phase claim 0 --level 4 2>&1); RC=$?
assert_exit "T37.5e claim --level 4 exits 1" 1 "$RC"
assert_contains "T37.5f claim --level 4 names the valid range" "0-3" "$OUT"
OUT=$(node "$GOS" phase add "P3: z" --goal g --level 2>&1); RC=$?
assert_exit "T37.5g add --level without a value exits 1" 1 "$RC"
OUT=$(node -e "const p=JSON.parse(require('fs').readFileSync('.gos/project/project.json','utf8')); console.log(p.phases.length, p.phases[0].level, p.phases[0].status)")
assert_eq "T37.5h refused levels leave the queue untouched" "1 1 pending" "$OUT"
# claim reads the row's level: no advisory, task and requirement at that depth
LOUT=$(node "$GOS" phase claim 0 2>&1); RC=$?
assert_exit "T37.5i claim of a leveled phase exits 0" 0 "$RC"
assert_contains "T37.5j claim names the phase" "Phase claimed: P1: x" "$LOUT"
OUT=$(node -e "const s=JSON.parse(require('fs').readFileSync('.gos/state.json','utf8')); console.log(s.level, s.requirements[0].level)")
assert_eq "T37.5k claim runs the task at the row's level" "1 1" "$OUT"
if echo "$LOUT" | grep -q "defaults to Lv3"; then echo "  ✗ T37.5l leveled claim prints no advisory"; FAIL=$((FAIL+1)); else echo "  ✓ T37.5l leveled claim prints no advisory"; PASS=$((PASS+1)); fi

# --- claim without any level: print-only advisory, task at the default Lv3 ---
t37_teardown
t37_setup
OUT=$(node "$GOS" phase claim 0 2>&1); RC=$?
assert_exit "T37.6a claim without a level exits 0" 0 "$RC"
assert_contains "T37.6b claim without a level prints the advisory" "defaults to Lv3" "$OUT"
assert_contains "T37.6c advisory names the override flag" "[-]-level <0-3>" "$OUT"
assert_contains "T37.6d advisory cites the router matrix" "skills/gos-router/reference/complexity-matrix.md" "$OUT"
assert_contains "T37.6e advisory names the below-Lv3 decision refusal" "below Lv3" "$OUT"
ADV1=$(echo "$OUT" | grep "defaults to Lv3")
OUT=$(node -e "const s=JSON.parse(require('fs').readFileSync('.gos/state.json','utf8')); console.log(s.level, s.requirements[0].level)")
assert_eq "T37.6f unset level claims at Lv3" "3 3" "$OUT"
# headless run prints the identical advisory line (print-only: no prompt, no TTY branch)
node "$GOS" phase unclaim >/dev/null 2>&1
OUT=$(GOS_HEADLESS=1 node "$GOS" phase claim 0 2>&1); RC=$?
assert_exit "T37.6g headless claim without a level exits 0" 0 "$RC"
ADV2=$(echo "$OUT" | grep "defaults to Lv3")
assert_eq "T37.6h advisory line is identical headless and default" "$ADV1" "$ADV2"
# a level value ahead of the index never reads as the phase index; override persists on the row
node "$GOS" phase unclaim >/dev/null 2>&1
OUT=$(node "$GOS" phase claim --level 2 0 2>&1); RC=$?
assert_exit "T37.6i claim --level 2 0 exits 0" 0 "$RC"
assert_contains "T37.6j claim --level 2 0 claims phase 0" "Phase claimed: A-alpha: first" "$OUT"
OUT=$(node -e "const fs=require('fs'); const s=JSON.parse(fs.readFileSync('.gos/state.json','utf8')); const p=JSON.parse(fs.readFileSync('.gos/project/project.json','utf8')); console.log(p.phases[0].level, p.phases[1].level, s.level, s.requirements[0].level)")
assert_eq "T37.6k claim override persists on the row and drives the task" "2 undefined 2 2" "$OUT"
# the next claim reads the persisted row level and prints no advisory
node "$GOS" phase unclaim >/dev/null 2>&1
OUT=$(node "$GOS" phase claim 0 2>&1); RC=$?
assert_exit "T37.6l re-claim exits 0" 0 "$RC"
OUT2=$(node -e "console.log(JSON.parse(require('fs').readFileSync('.gos/state.json','utf8')).level)")
assert_eq "T37.6m re-claim runs at the persisted row level" "2" "$OUT2"
if echo "$OUT" | grep -q "defaults to Lv3"; then echo "  ✗ T37.6n persisted-level claim prints no advisory"; FAIL=$((FAIL+1)); else echo "  ✓ T37.6n persisted-level claim prints no advisory"; PASS=$((PASS+1)); fi

# --- claimed state pins its task paths like an init-created one: spec_path /
# plan_path resolve to task/<phase-code>/ from the phase code, stored
# repo-relative (the state on disk is the latest re-claim of phase 0) ---
OUT=$(node -e "const s=JSON.parse(require('fs').readFileSync('.gos/state.json','utf8')); console.log(s.phase_name, s.spec_path, s.plan_path)")
assert_eq "T37.7a claimed state carries spec_path/plan_path under the phase-code task dir" "A-alpha: first .gos/task/a-alpha/spec.md .gos/task/a-alpha/plan.md" "$OUT"

t37_teardown
echo "--- T37 done: PASS=$PASS FAIL=$FAIL ---"
[ "$FAIL" -eq 0 ] || exit 1
