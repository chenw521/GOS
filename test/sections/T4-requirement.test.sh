#!/usr/bin/env bash
# gos-map:cmd requirement
# requirement command family (add/list/drop/claim) + dual-store
# Covers: (plan )
T4_DIR=""

t4_setup() {
  T4_DIR="$TESTBASE/test-$(date +%s)-$RANDOM-t4"
  mkdir -p "$T4_DIR" && cd "$T4_DIR" || exit 1
  git init -q . && git commit -q --allow-empty -m root
  echo ".gos/state.json" > .gitignore && git add .gitignore && git commit -q -m gi
}

t4_teardown() { cd "$TESTBASE" >/dev/null 2>&1; rm -rf "$T4_DIR"; }

# fixed-string assert (header/rows contain '|', unsafe as assert_contains regex)
assert_contains_f() {
  local label="$1" expected="$2" actual="$3"
  if printf '%s' "$actual" | grep -qF -- "$expected"; then
    echo "  ✓ $label"; PASS=$((PASS+1))
  else
    echo "  ✗ $label (expected fixed: '$expected')"
    echo "    actual: ${actual:0:160}"
    FAIL=$((FAIL+1))
  fi
}

t4_setup
echo "--- T4: requirement command family ---"

# --- .1: add auto-assigns (init created )
node "$GOS" init 2 "demo task" >/dev/null 2>&1
set +e; OUT=$(node "$GOS" requirement add "second need" 2>&1); RC=$?; set -e
assert_exit "add exits 0" 0 "$RC"
assert_contains "auto R-02 after init R-01" "R-02 added" "$OUT"
assert_contains_f "exact add line" "✓ Requirement R-02 added: second need" "$OUT"
assert_contains "next hint list" "Next: gos requirement list" "$OUT"

set +e; OUT=$(node "$GOS" requirement add "third need" 2>&1); RC=$?; set -e
assert_exit "second add exits 0" 0 "$RC"
assert_contains "auto R-03" "R-03 added" "$OUT"

# --- .3: positional R-NN rejected ( init-exclusive)
set +e; OUT=$(node "$GOS" requirement add R-09 extra 2>&1); RC=$?; set -e
assert_exit "R-09 positional exit 1" 1 "$RC"
assert_contains "init-exclusive message" "init-exclusive" "$OUT"

# --- .4: hostile text rejected, no side effects
set +e; OUT=$(node "$GOS" requirement add 'x $(touch pwned-t4)' 2>&1); RC=$?; set -e
assert_exit "hostile text exit 1" 1 "$RC"
if [ ! -e pwned-t4 ]; then echo "  ✓ pwned-t4 not created"; PASS=$((PASS+1)); else echo "  ✗ pwned-t4 WAS created"; FAIL=$((FAIL+1)); fi

# --- .5: list shows header + + added
OUT=$(node "$GOS" requirement list 2>&1 || true)
assert_contains_f "list header" "| ID | Requirement | Phase | Status |" "$OUT"
assert_contains_f "R-01 row" "| R-01 |" "$OUT"
assert_contains_f "R-02 row" "| R-02 |" "$OUT"
assert_contains_f "R-03 row" "| R-03 |" "$OUT"

# --- .6: drop → list shows dropped
set +e; OUT=$(node "$GOS" requirement drop R-02 2>&1); RC=$?; set -e
assert_exit "drop exits 0" 0 "$RC"
assert_contains_f "drop message" "✓ Requirement R-02 dropped" "$OUT"
OUT=$(node "$GOS" requirement list 2>&1 || true)
assert_contains_f "dropped status in list" "| R-02 | second need | - | dropped |" "$OUT"

set +e; OUT=$(node "$GOS" requirement claim R-03 --phase "P1: x" 2>&1); RC=$?; set -e
assert_exit "claim exits 0" 0 "$RC"
assert_contains_f "claim message" "✓ Requirement R-03 claimed by P1: x" "$OUT"
PH=$(python3 -c "
import json; s=json.load(open('.gos/state.json'))
print([r.get('phase') for r in s['requirements'] if r['id']=='R-03'][0])")
assert_eq "R-03 phase persisted in state" "P1: x" "$PH"

set +e; OUT=$(node "$GOS" requirement drop R-99 2>&1); RC=$?; set -e
assert_exit "drop unknown exit 1" 1 "$RC"
assert_contains "not found message" "not found" "$OUT"

# --- .9: Lv4 (plain init, no --project) add without --phase → exit 1
t4_teardown; t4_setup
node "$GOS" init 4 "lv4 plain" >/dev/null 2>&1
set +e; OUT=$(node "$GOS" requirement add "must claim" 2>&1); RC=$?; set -e
assert_exit "Lv4 add without phase exit 1" 1 "$RC"
assert_contains "phase required message" "phase required" "$OUT"

# --- .10: Lv4 add WITH --phase → succeeds (state-only)
set +e; OUT=$(node "$GOS" requirement add "must claim" --phase "P1: name" 2>&1); RC=$?; set -e
assert_exit "Lv4 add with phase exits 0" 0 "$RC"
assert_contains "R-02 added at Lv4" "R-02 added" "$OUT"

# --- .11: dual-store (init 4 --project): add lands in both stores
t4_teardown; t4_setup
node "$GOS" init 4 "platform" --project >/dev/null 2>&1
set +e; OUT=$(node "$GOS" requirement add "shared need" --phase "P2: later" 2>&1); RC=$?; set -e
assert_exit "dual-store add exits 0" 0 "$RC"
assert_contains "R-02 added dual" "R-02 added" "$OUT"
assert_file "project.json exists" ".gos/project/project.json"
INP=$(python3 -c "
import json; p=json.load(open('.gos/project/project.json'))
print(any(r['id']=='R-02' for r in p['requirements']))")
INS=$(python3 -c "
import os; print(os.path.exists('.gos/state.json'))")
assert_eq "R-02 in project.json" "True" "$INP"
assert_eq "bootstrap add writes no task state (project-only)" "False" "$INS"

# --- .12: claim on a project-only row mirrors the FULL row (status included) into state
t4_teardown; t4_setup
node "$GOS" init 4 "platform" --project >/dev/null 2>&1
set +e; OUT=$(node "$GOS" requirement add "shared need" --phase "P2: later" 2>&1); RC=$?; set -e
assert_exit ".12 project-only add exits 0" 0 "$RC"
node "$GOS" init 3 "t4 claim mirror" >/dev/null 2>&1
set +e; OUT=$(node "$GOS" requirement claim R-02 --phase "P1: now" 2>&1); RC=$?; set -e
assert_exit ".12 claim on project-only row exits 0" 0 "$RC"
assert_contains_f ".12 claim message" "✓ Requirement R-02 claimed by P1: now" "$OUT"
ROW=$(python3 -c "
import json; s=json.load(open('.gos/state.json'))
r=[x for x in s['requirements'] if x['id']=='R-02'][0]
print(r['phase'], r['status'], r['text'])")
assert_eq ".12 state row is a full project-row copy (phase + status + text)" "P1: now active shared need" "$ROW"
PPH=$(python3 -c "
import json; p=json.load(open('.gos/project/project.json'))
print([x['phase'] for x in p['requirements'] if x['id']=='R-02'][0])")
assert_eq ".12 project row phase updated as well" "P1: now" "$PPH"
set +e; OUT=$(node "$GOS" requirement claim R-99 --phase "P1: x" 2>&1); RC=$?; set -e
assert_exit ".12 unknown id still dies" 1 "$RC"
assert_contains ".12 not-found die stays" "not found" "$OUT"

# --- .13: a dropped project row mirrors as dropped
t4_teardown; t4_setup
node "$GOS" init 4 "platform" --project >/dev/null 2>&1
node "$GOS" requirement add "doomed need" --phase "P1: early" >/dev/null 2>&1
python3 -c "
import json; p='.gos/project/project.json'
d=json.load(open(p))
[x for x in d['requirements'] if x['id']=='R-02'][0]['status']='dropped'
json.dump(d,open(p,'w'))"
node "$GOS" init 3 "t4 dropped mirror" >/dev/null 2>&1
set +e; OUT=$(node "$GOS" requirement claim R-02 --phase "P2: revived" 2>&1); RC=$?; set -e
assert_exit ".13 claim on dropped project row exits 0" 0 "$RC"
ST=$(python3 -c "
import json; s=json.load(open('.gos/state.json'))
print([x.get('status') for x in s['requirements'] if x['id']=='R-02'][0])")
assert_eq ".13 dropped status mirrored into state" "dropped" "$ST"

# --- .14: row already in state takes the phase only (project status NOT copied over)
t4_teardown; t4_setup
node "$GOS" init 4 "platform" --project >/dev/null 2>&1
node "$GOS" requirement add "divergent need" --phase "P1: early" >/dev/null 2>&1
node "$GOS" init 3 "t4 phase only" >/dev/null 2>&1
set +e; OUT=$(node "$GOS" requirement claim R-02 --phase "P2: mid" 2>&1); RC=$?; set -e
assert_exit ".14 first claim mirrors the row" 0 "$RC"
python3 -c "
import json; p='.gos/project/project.json'
d=json.load(open(p))
[x for x in d['requirements'] if x['id']=='R-02'][0]['status']='dropped'
json.dump(d,open(p,'w'))"
set +e; OUT=$(node "$GOS" requirement claim R-02 --phase "P3: late" 2>&1); RC=$?; set -e
assert_exit ".14 re-claim exits 0" 0 "$RC"
ROW=$(python3 -c "
import json; s=json.load(open('.gos/state.json'))
r=[x for x in s['requirements'] if x['id']=='R-02'][0]
print(r['phase'], r['status'])")
assert_eq ".14 state row takes phase only and keeps its own status" "P3: late active" "$ROW"

t4_teardown
