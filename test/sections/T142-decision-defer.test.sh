#!/usr/bin/env bash
# gos-map:fn bin/lib/knowledge/decisions.cjs#fn:cmdDecision bin/lib/knowledge/decisions.cjs#fn:decisionFind bin/lib/core/state.cjs#fn:validateDecision
# gos-map:cmd decision
# Decision defer: `decision defer <id> --to` writes status/defer_to/deferred_at,
# the default list renders the deferred status, `--undo` restores open and
# drops the pair, superseded/covered/archived rows refuse, cover refuses a
# deferred row, the stateless repo lane defers project-only rows, and the
# schema accepts the deferred row for later write-class commands.
T142_DIR=""

t142_setup() {
  T142_DIR="$TESTBASE/test-$(date +%s)-$RANDOM-t142"
  mkdir -p "$T142_DIR" && cd "$T142_DIR" || exit 1
  git init -q . && git commit -q --allow-empty -m root
  printf ".gos/state.json\n.gos/.lock\n.gos/cache/\n" > .gitignore
  git add .gitignore && git commit -q -m gi
  printf 'probe line one\nprobe line two\n' > probe.txt
  git add probe.txt && git commit -q -m probe
}

t142_teardown() { cd "$TESTBASE" >/dev/null 2>&1; rm -rf "$T142_DIR"; }

t142_field() {
  node -e "
const s=JSON.parse(require('fs').readFileSync('.gos/state.json','utf8'));
const d=(s.decisions||[]).find((x)=>x.id==='$1');
console.log(d===undefined?'absent':JSON.stringify(d));
" 2>&1
}

t142_setup
trap 't142_teardown' EXIT
PASS=0; FAIL=0
echo "--- T142: decision defer (coverage-scope removal, undo, refusals, stateless lane) ---"

node "$GOS" init 3 "defer verb" >/dev/null 2>&1
node "$GOS" commit intent >/dev/null 2>&1
DIG='{"command":"cat probe.txt","output_excerpt":"probe line one","anchor":"probe.txt:1"}'
node "$GOS" decision add D-01 "deferred target" --rationale r --dig "$DIG" >/dev/null 2>&1
node "$GOS" decision add D-02 "plain open row" --rationale r --dig "$DIG" >/dev/null 2>&1
node "$GOS" decision add D-03 "successor row" --rationale r --dig "$DIG" --supersedes D-02 >/dev/null 2>&1

# leg 1: defer writes status + defer_to + deferred_at
set +e; OUT=$(node "$GOS" decision defer D-01 --to "P29: structural phases" 2>&1); RC=$?; set -e
assert_exit "defer accepts an open row" 0 "$RC"
ROW="$(t142_field D-01)"
assert_contains "defer writes the deferred status" '"status":"deferred"' "$ROW"
assert_contains "defer writes defer_to" '"defer_to":"P29: structural phases"' "$ROW"
assert_contains "defer writes deferred_at" '"deferred_at"' "$ROW"
assert_contains "defer confirmation names the target" "P29: structural phases" "$OUT"

# leg 2: the default list renders the deferred status
OUT=$(node "$GOS" decision list 2>&1)
assert_contains "decision list shows the deferred row" "D-01 | deferred target | deferred" "$OUT"

# leg 3: --undo restores open and drops the pair
set +e; OUT=$(node "$GOS" decision defer D-01 --undo 2>&1); RC=$?; set -e
assert_exit "undo accepts a deferred row" 0 "$RC"
ROW="$(t142_field D-01)"
assert_contains "undo restores the open status" '"status":"open"' "$ROW"
if printf '%s' "$ROW" | grep -q "defer_to"; then
  echo "  ✗ undo left defer_to behind"; FAIL=$((FAIL+1))
else
  echo "  ✓ undo dropped defer_to"; PASS=$((PASS+1))
fi
if printf '%s' "$ROW" | grep -q "deferred_at"; then
  echo "  ✗ undo left deferred_at behind"; FAIL=$((FAIL+1))
else
  echo "  ✓ undo dropped deferred_at"; PASS=$((PASS+1))
fi

# leg 4: undo refuses a non-deferred row
set +e; OUT=$(node "$GOS" decision defer D-01 --undo 2>&1); RC=$?; set -e
assert_exit "undo refuses a row that is not deferred" 1 "$RC"
assert_contains "undo refusal names the not-deferred state" "not deferred" "$OUT"

# leg 5: superseded and covered rows refuse defer
set +e; OUT=$(node "$GOS" decision defer D-02 --to "P29" 2>&1); RC=$?; set -e
assert_exit "defer refuses a superseded row" 1 "$RC"
assert_contains "superseded refusal names the rule" "cannot defer superseded" "$OUT"
node -e "
const fs=require('fs');
const s=JSON.parse(fs.readFileSync('.gos/state.json','utf8'));
const d=s.decisions.find((x)=>x.id==='D-03');
d.status='covered'; d.covered=true; d.covered_by='P0:T1';
fs.writeFileSync('.gos/state.json', JSON.stringify(s,null,2));
"
set +e; OUT=$(node "$GOS" decision defer D-03 --to "P29" 2>&1); RC=$?; set -e
assert_exit "defer refuses a covered row" 1 "$RC"
assert_contains "covered refusal teaches re-plan" "re-plan first" "$OUT"

# leg 6: cover refuses a deferred row
node -e "
const fs=require('fs');
const s=JSON.parse(fs.readFileSync('.gos/state.json','utf8'));
const d=s.decisions.find((x)=>x.id==='D-01');
d.status='deferred'; d.defer_to='P29'; d.deferred_at='2026-12-03T00:00:00.000Z';
fs.writeFileSync('.gos/state.json', JSON.stringify(s,null,2));
"
set +e; OUT=$(node "$GOS" decision cover D-01 --task T1 2>&1); RC=$?; set -e
assert_exit "cover refuses a deferred row" 1 "$RC"
assert_contains "cover refusal teaches the undo cure" "defer D-01 --undo" "$OUT"

# leg 7: a subsequent write-class command still runs (schema accepts the row)
set +e; OUT=$(node "$GOS" decision amend D-01 --title "deferred target amended" 2>&1); RC=$?; set -e
assert_exit "write-class command accepts the deferred row" 0 "$RC"
ROW="$(t142_field D-01)"
assert_contains "amend landed on the deferred row" '"title":"deferred target amended"' "$ROW"

# leg 8: archived-phase project-only row refuses defer (claimed task lane)
mkdir -p .gos/project
node -e "
const fs=require('fs');
const p={schema_version:1,last_archived_phase:'P0: bootstrap',phases:[{name:'P0: bootstrap',goal:'g',status:'done'}],decisions:[{id:'D-09',title:'archive-phase row',rationale:'r',birth_phase:'P0: bootstrap',status:'open',anchor:null,covered:false,covered_by:null}],requirements:[]};
fs.writeFileSync('.gos/project/project.json', JSON.stringify(p,null,2));
"
set +e; OUT=$(node "$GOS" decision defer D-09 --to "P29" 2>&1); RC=$?; set -e
assert_exit "defer refuses an archived-phase project-only row" 1 "$RC"
assert_contains "archived refusal teaches the supersede flow" "archived phase" "$OUT"

# leg 9: stateless repo lane defers a live project-only row
t142_teardown; t142_setup
mkdir -p .gos/project
node -e "
const fs=require('fs');
const p={schema_version:1,last_archived_phase:null,phases:[{name:'P1: live',goal:'g',status:'pending'}],decisions:[{id:'D-04',title:'stateless row',rationale:'r',birth_phase:'P1: live',status:'open',anchor:null,covered:false,covered_by:null}],requirements:[]};
fs.writeFileSync('.gos/project/project.json', JSON.stringify(p,null,2));
"
set +e; OUT=$(node "$GOS" decision defer D-04 --to "P29" 2>&1); RC=$?; set -e
assert_exit "stateless lane defers a project-only row" 0 "$RC"
PROJ=$(node -e "
const p=JSON.parse(require('fs').readFileSync('.gos/project/project.json','utf8'));
const d=p.decisions.find((x)=>x.id==='D-04');
console.log(JSON.stringify(d));
")
assert_contains "stateless lane wrote the deferred status" '"status":"deferred"' "$PROJ"
set +e; OUT=$(node "$GOS" decision defer D-04 --undo 2>&1); RC=$?; set -e
assert_exit "stateless lane undo restores the row" 0 "$RC"
PROJ=$(node -e "
const p=JSON.parse(require('fs').readFileSync('.gos/project/project.json','utf8'));
const d=p.decisions.find((x)=>x.id==='D-04');
console.log(JSON.stringify(d));
")
assert_contains "stateless lane undo restored open" '"status":"open"' "$PROJ"

# leg 10: usage line carries the verb
OUT=$(node "$GOS" decision 2>&1)
assert_contains "usage line names defer" "gos decision <add|amend|cover|defer|list|import>" "$OUT"

t142_teardown
echo "--- T142 summary: $PASS passed, $FAIL failed ---"
