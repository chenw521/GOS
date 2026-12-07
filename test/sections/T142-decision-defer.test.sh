#!/usr/bin/env bash
# gos-map:fn bin/lib/knowledge/decisions.cjs#fn:cmdDecision bin/lib/knowledge/decisions.cjs#fn:decisionFind bin/lib/core/state.cjs#fn:validateDecision bin/lib/ops/gate.cjs#fn:checkBidirectional bin/lib/ops/gate.cjs#fn:decisionScopeRows bin/lib/nav/status.cjs#fn:decisionCoverage bin/lib/nav/cmds.cjs#fn:cmdResume bin/lib/nav/cmds.cjs#fn:cmdTrace bin/lib/task/context.cjs#fn:cmdContext
# gos-map:cmd decision gate status resume trace context instructions
# Decision defer: `decision defer <id> --to` writes status/defer_to/deferred_at,
# the default list renders the deferred status, `--undo` restores open and
# drops the pair, superseded/covered/archived rows refuse, cover refuses a
# deferred row, the stateless repo lane defers project-only rows, and the
# schema accepts the deferred row for later write-class commands.
# Consumer legs: gate coverage / gate semantic / resume / status / trace /
# context / instructions count deferred rows out of scope, every display
# shares one coverage predicate (stored flag OR plan Covers), and a task whose
# every decision is deferred fails coverage with coverage-all-deferred.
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

# ---- consumer legs: every coverage consumer and display skips deferred rows ----
# Fixture: Lv3 task at THINK holding two decisions, an eligible row and a
# deferred row (ids in creation order), both with the stored covered flag
# unset. t142_plan lands a one-task plan whose Covers is the argument at the
# path `gos context plan` supplies, and touches the declared file so the
# semantic diff-hit arm is satisfied.
t142_consumers() {
  t142_teardown; t142_setup
  DIG='{"command":"cat probe.txt","output_excerpt":"probe line one","anchor":"probe.txt:1"}'
  node "$GOS" init 3 "defer consumers" >/dev/null 2>&1
  node "$GOS" commit intent >/dev/null 2>&1
  node "$GOS" decision add D-01 "eligible row" --rationale r --dig "$DIG" >/dev/null 2>&1
  node "$GOS" decision add D-02 "deferred row" --rationale r --dig "$DIG" >/dev/null 2>&1
}

t142_plan() {
  PLAN="$(node "$GOS" context plan 2>/dev/null | python3 -c 'import json,sys;print(json.load(sys.stdin)["artifact_paths"]["plan"])' 2>/dev/null || true)"
  {
    printf '# Plan\n\n### Wave 1\n\n#### T1: impl eligible row\n'
    printf -- '- **Covers**: %s\n' "$1"
    printf -- '- **Files**: probe.txt\n'
  } > "$PLAN"
  echo more >> probe.txt
}

t142_ctx_ids() {
  printf '%s' "$1" | python3 -c "import json,sys; print(','.join(d['id'] for d in json.load(sys.stdin)['$2']))" 2>/dev/null
}

# leg 11: gate coverage — a stored-covered row plus a deferred row exits 0
t142_consumers
node -e "
const fs=require('fs');
const s=JSON.parse(fs.readFileSync('.gos/state.json','utf8'));
const d=s.decisions.find((x)=>x.id==='D-01');
d.status='covered'; d.covered=true; d.covered_by='P0:T1';
fs.writeFileSync('.gos/state.json', JSON.stringify(s,null,2));
"
node "$GOS" decision defer D-02 --to "P29: structural phases" >/dev/null 2>&1
set +e; OUT=$(node "$GOS" gate coverage 2>&1); RC=$?; set -e
assert_exit "coverage: stored-covered + deferred exits 0" 0 "$RC"
assert_contains "coverage: ✓ line reports covered over eligible" "✓ coverage: 1/1 decisions covered" "$OUT"
assert_contains "coverage: deferred accounting line names the row as out of scope" "decisions: 1 deferred (out of scope) — D-02 → P29: structural phases" "$OUT"

# leg 12: gate coverage — a plan-covered row (stored flag unset) plus a deferred row exits 0
t142_consumers
node "$GOS" decision defer D-02 --to "P29: structural phases" >/dev/null 2>&1
t142_plan "D-01"
set +e; OUT=$(node "$GOS" gate coverage 2>&1); RC=$?; set -e
assert_exit "coverage: plan-covered + deferred exits 0" 0 "$RC"
assert_contains "coverage: ✓ line credits the plan scan" "✓ coverage: 1/1 decisions covered (1 via plan.md scan)" "$OUT"

# leg 13: gate coverage — every row deferred is the defer-all floor (the only new failure)
t142_consumers
node "$GOS" decision defer D-01 --to "P29: structural phases" >/dev/null 2>&1
node "$GOS" decision defer D-02 --to "P29: structural phases" >/dev/null 2>&1
set +e; OUT=$(node "$GOS" gate coverage 2>&1); RC=$?; set -e
assert_exit "coverage: all rows deferred exits 1" 1 "$RC"
assert_contains "coverage: all-deferred names its code" "coverage-all-deferred" "$OUT"
assert_contains "coverage: all-deferred evidence lists the rows" "D-02 (deferred row)" "$OUT"
assert_contains "coverage: all-deferred fix names the undo cure" "decision defer --undo '<id>'" "$OUT"
if printf '%s' "$OUT" | grep -q "coverage-uncovered"; then
  echo "  ✗ coverage: all-deferred also raised coverage-uncovered"; FAIL=$((FAIL+1))
else
  echo "  ✓ coverage: all-deferred is the only failure raised"; PASS=$((PASS+1))
fi

# leg 13b: gate coverage — a task without decisions is not the defer-all floor
t142_teardown; t142_setup
node "$GOS" init 3 "no decisions" >/dev/null 2>&1
node "$GOS" commit intent >/dev/null 2>&1
set +e; OUT=$(node "$GOS" gate coverage 2>&1); RC=$?; set -e
assert_exit "coverage: no decisions exits 0" 0 "$RC"
assert_contains "coverage: no decisions keeps the 0/0 ✓ line" "✓ coverage: 0/0 decisions covered" "$OUT"
if printf '%s' "$OUT" | grep -q "coverage-all-deferred"; then
  echo "  ✗ coverage: a decision-less task raised coverage-all-deferred"; FAIL=$((FAIL+1))
else
  echo "  ✓ coverage: the floor needs a deferred row"; PASS=$((PASS+1))
fi

# leg 14: gate semantic — decision-uncovered lists eligible rows only; its fix names decision defer
t142_consumers
node "$GOS" decision add D-03 "still uncovered row" --rationale r --dig "$DIG" >/dev/null 2>&1
node "$GOS" decision defer D-02 --to "P29: structural phases" >/dev/null 2>&1
t142_plan "D-01"
set +e; OUT=$(node "$GOS" gate semantic 2>&1); RC=$?; set -e
assert_exit "semantic: an uncovered eligible row still exits 1" 1 "$RC"
assert_contains "semantic: decision-uncovered fires for the eligible row" "decision-uncovered" "$OUT"
assert_contains "semantic: evidence names the uncovered eligible row" "evidence: D-03 (still uncovered row)" "$OUT"
assert_contains "semantic: fix names the defer verb" "decision defer '<id>' --to \"<target>\"" "$OUT"
assert_contains "semantic: deferred accounting line is printed" "decisions: 1 deferred (out of scope) — D-02 → P29: structural phases" "$OUT"
if printf '%s' "$OUT" | grep -q "evidence: D-02"; then
  echo "  ✗ semantic: decision-uncovered evidence still lists the deferred row"; FAIL=$((FAIL+1))
else
  echo "  ✓ semantic: deferred row is absent from the evidence"; PASS=$((PASS+1))
fi

# leg 15: gate semantic — the bidirectional ✓ line passes with a deferred row present
t142_consumers
node "$GOS" decision defer D-02 --to "P29: structural phases" >/dev/null 2>&1
t142_plan "D-01"
set +e; OUT=$(node "$GOS" gate semantic 2>&1); RC=$?; set -e
assert_exit "semantic: plan-covered + deferred exits 0" 0 "$RC"
assert_contains "semantic: bidirectional ✓ line reports covered over eligible" "✓ bidirectional: 1/1 decisions covered exactly" "$OUT"

# leg 16: gate semantic — a task Covering a deferred decision is a Covers/scope misalignment
t142_consumers
node "$GOS" decision defer D-02 --to "P29: structural phases" >/dev/null 2>&1
t142_plan "D-01, D-02"
set +e; OUT=$(node "$GOS" gate semantic 2>&1); RC=$?; set -e
assert_exit "semantic: Covers naming a deferred decision exits 1" 1 "$RC"
assert_contains "semantic: the ghost-decision code names the misalignment" "plan-covers-ghost-decision" "$OUT"
assert_contains "semantic: ghost evidence names the deferred row and its task" "D-02 (task T1; deferred to P29: structural phases)" "$OUT"

# leg 17: gos resume — plan-covered row renders ✓covered; the deferred row is out of scope
t142_consumers
node "$GOS" decision defer D-02 --to "P29: structural phases" >/dev/null 2>&1
t142_plan "D-01"
set +e; OUT=$(node "$GOS" resume 2>&1); RC=$?; set -e
assert_exit "resume: exits 0" 0 "$RC"
assert_contains "resume: plan-covered row prints ✓covered" "D-01: eligible row ✓covered" "$OUT"
assert_contains "resume: header reports covered over eligible" "Decisions: 1/1 covered · 1 deferred (out of scope)" "$OUT"
assert_contains "resume: deferred row renders its status" "D-02: deferred row ⏸deferred" "$OUT"
if printf '%s' "$OUT" | grep -q "✗uncovered"; then
  echo "  ✗ resume: a plan-covered or deferred row still renders ✗uncovered"; FAIL=$((FAIL+1))
else
  echo "  ✓ resume: no ✗uncovered mark for covered or deferred rows"; PASS=$((PASS+1))
fi

# leg 18: gos status — the coverage line counts the deferred row out of scope
set +e; OUT=$(node "$GOS" status 2>&1); RC=$?; set -e
assert_exit "status: exits 0" 0 "$RC"
LINE="$(printf '%s\n' "$OUT" | grep -o "Decisions: .*" || true)"
assert_eq "status: coverage line reports covered over eligible" "Decisions: 1/1 covered · 1 deferred (out of scope)" "$LINE"

# leg 19: gos trace decisions — plan-covered row prints ✓; the deferred row is not ✗
set +e; OUT=$(node "$GOS" trace decisions 2>&1); RC=$?; set -e
assert_exit "trace decisions: exits 0" 0 "$RC"
assert_contains "trace decisions: plan-covered row prints ✓" "| D-01 | eligible row | ✓ |" "$OUT"
assert_contains "trace decisions: deferred row prints its status" "| D-02 | deferred row | ⏸ deferred |" "$OUT"
if printf '%s' "$OUT" | grep -q "| ✗ |"; then
  echo "  ✗ trace decisions: a plan-covered or deferred row still prints ✗"; FAIL=$((FAIL+1))
else
  echo "  ✓ trace decisions: no ✗ for covered or deferred rows"; PASS=$((PASS+1))
fi

# leg 20: gos context plan — uncovered_decisions = eligible minus covered; deferred_decisions keeps out-of-scope rows visible
node "$GOS" decision add D-03 "still uncovered row" --rationale r --dig "$DIG" >/dev/null 2>&1
set +e; CTX=$(node "$GOS" context plan 2>/dev/null); RC=$?; set -e
assert_exit "context plan: exits 0" 0 "$RC"
assert_eq "context plan: uncovered_decisions holds the eligible uncovered row only" "D-03" "$(t142_ctx_ids "$CTX" uncovered_decisions)"
assert_eq "context plan: deferred_decisions lists the deferred row" "D-02" "$(t142_ctx_ids "$CTX" deferred_decisions)"
assert_contains "context plan: deferred rows carry their target" '"defer_to": "P29: structural phases"' "$CTX"

# leg 21: gos instructions — the guidance inventory counts eligible rows; deferred rows are out of scope
OUT=$(node "$GOS" instructions plan 2>&1)
assert_contains "instructions plan: inventory reports uncovered over eligible" "Decision inventory: 2 D-NN (1 uncovered) · 1 deferred (out of scope)" "$OUT"
assert_contains "instructions plan: uncovered list names the eligible row" "    D-03: still uncovered row" "$OUT"
if printf '%s' "$OUT" | grep -q "D-02: deferred row"; then
  echo "  ✗ instructions plan: deferred row listed as needing tasks"; FAIL=$((FAIL+1))
else
  echo "  ✓ instructions plan: deferred row is not listed as needing tasks"; PASS=$((PASS+1))
fi
OUT=$(node "$GOS" instructions think 2>&1)
assert_contains "instructions think: decision count covers eligible rows" "Decisions so far: 2 (1 need PLAN coverage) · 1 deferred (out of scope)" "$OUT"

# leg 22: review surfaces audit eligible rows only
OUT=$(node "$GOS" instructions review 2>&1)
assert_contains "instructions review: audit count covers eligible rows" "2 decisions to audit" "$OUT"
set +e; CTX=$(node "$GOS" context review 2>/dev/null); RC=$?; set -e
assert_exit "context review: exits 0" 0 "$RC"
assert_eq "context review: decisions_to_audit holds eligible rows only" "D-01,D-03" "$(printf '%s' "$CTX" | python3 -c "import json,sys; print(','.join(json.load(sys.stdin)['decisions_to_audit']))" 2>/dev/null)"

# leg 23: gos status — the frozen snapshot source keeps its note and the deferred accounting
t142_consumers
node "$GOS" decision defer D-02 --to "P29: structural phases" >/dev/null 2>&1
node -e "
const fs=require('fs');
const s=JSON.parse(fs.readFileSync('.gos/state.json','utf8'));
s.plan_snapshot={tasks:[{id:'T1',covers:['D-01'],files:['probe.txt']}]};
fs.writeFileSync('.gos/state.json', JSON.stringify(s,null,2));
"
set +e; OUT=$(node "$GOS" status 2>&1); RC=$?; set -e
assert_exit "status (snapshot): exits 0" 0 "$RC"
LINE="$(printf '%s\n' "$OUT" | grep -o "Decisions: .*" || true)"
assert_eq "status (snapshot): coverage line carries the snapshot note and the deferred accounting" "Decisions: 1/1 covered (snapshot) · 1 deferred (out of scope)" "$LINE"

t142_teardown
echo "--- T142 summary: $PASS passed, $FAIL failed ---"
