#!/usr/bin/env bash
# gos-map:fn bin/lib/ops/gate.cjs#fn:cmdGate
# gos-map:cmd gate,changelog,commit
# gate wiring — audit mode for stateless trees, changelog lint joins
# gate all (same-source subprocess), CHANGELOG.md allowlist default entry
# (runtime patterns + contract copy), and gos commit staging CHANGELOG.md.
T61_DIR=""

# fixture paths follow the CLI supply (task/<id>/) — never hardcode .gos/ root
gos_spec() { node "$GOS" context think 2>/dev/null | python3 -c 'import json,sys;print(json.load(sys.stdin)["artifact_paths"]["spec"])' 2>/dev/null; }
gos_plan() { node "$GOS" context plan 2>/dev/null | python3 -c 'import json,sys;print(json.load(sys.stdin)["artifact_paths"]["plan"])' 2>/dev/null; }

# t61_bare must live OUTSIDE any GOS-managed tree: a stateless exec command
# under a managed ancestor is correctly refused by the cwd guard, while the
# audit scenario models a standalone CI checkout. The mktemp base is the
# first usable of TMPDIR or /tmp (a sandboxed run can carry a host TMPDIR
# that is not mounted), with strict per-scenario teardown below.
t61_bare() {
  local base="${TMPDIR:-/tmp}"
  { [ -d "$base" ] && [ -w "$base" ]; } || base=/tmp
  T61_DIR="$(mktemp -d "$base/gos-t61-audit-XXXXXX")"
  cd "$T61_DIR" || exit 1
  git init -q . && git commit -q --allow-empty -m t61-seed
}

t61_new() {
  t61_bare
  GOS_HEADLESS=1 node "$GOS" init 3 "t61 gate wiring" >/dev/null 2>&1
}

t61_teardown() { cd "$TESTBASE" >/dev/null 2>&1; rm -rf "$T61_DIR"; }
trap 't61_teardown' EXIT

PASS=0; FAIL=0
echo "--- T61: gate wiring (audit / allowlist / changelog lint) ---"

TODAY="$(node -e "console.log(require('$GOS_ROOT/bin/lib/ops/changelog-core.cjs').utcToday())" 2>/dev/null || true)"

# ===== A: stateless tree + gate all --audit -> structural layer only, exit 0 =====
t61_bare
node "$GOS" paths --markdown >/dev/null 2>&1   # seed .gos/README.md with zero state.json
set +e; OUT=$(node "$GOS" gate all --audit 2>&1); RC=$?; set -e
assert_exit "A1 stateless --audit exit 0" 0 "$RC"
assert_contains "A2 audit banner announces structural-only scope" "audit" "$OUT"
assert_contains "A3 audit runs the readme regen guard" "README regen guard" "$OUT"
assert_contains "A4 audit runs changelog lint" "changelog lint" "$OUT"
if [ ! -f .gos/state.json ]; then echo "  ✓ A5 audit never creates a state file"; PASS=$((PASS+1)); else echo "  ✗ A5 audit created state.json"; FAIL=$((FAIL+1)); fi

# ===== A2: stateless WITHOUT --audit still dies (unchanged contract) =====
set +e; OUT=$(node "$GOS" gate all 2>&1); RC=$?; set -e
assert_exit "A6 stateless plain gate all exit 1" 1 "$RC"
assert_contains "A7 die message points at gos init" "gos init" "$OUT"

# ===== A3: audit keeps structural enforcement — README drift fails =====
echo "hand edit drift" >> .gos/README.md
set +e; OUT=$(node "$GOS" gate all --audit 2>&1); RC=$?; set -e
assert_exit "A8 readme drift under --audit exit 1" 1 "$RC"
assert_contains "A9 drift message surfaced" "README drift" "$OUT"
node "$GOS" paths --markdown >/dev/null 2>&1   # restore the regen'd README

# ===== A4: audit keeps structural enforcement — changelog lint violation fails =====
printf '# Alpha log\n\n# Beta log\n\n## [Unreleased]\n\n- Add today bullet (D-1) [%s]\n' "$TODAY" > CHANGELOG.md
set +e; OUT=$(node "$GOS" gate all --audit 2>&1); RC=$?; set -e
assert_exit "A10 lint violation under --audit exit 1" 1 "$RC"
assert_contains "A11 duplicate-title violation surfaced" "title" "$OUT"

# ===== A5: stateless audit with a clean CHANGELOG.md -> lint visible and green =====
printf '# Log\n\n## [Unreleased]\n\n- Add today bullet (D-1) [%s]\n' "$TODAY" > CHANGELOG.md
set +e; OUT=$(node "$GOS" gate all --audit 2>&1); RC=$?; set -e
assert_exit "A12 clean changelog under --audit exit 0" 0 "$RC"
assert_contains "A13 lint clean line present" "changelog lint" "$OUT"
t61_teardown

# ===== B: with state — changelog add then gate all stays green (lint joins) =====
t61_new
node "$GOS" changelog add --summary "t61 wiring entry for gate truth" >/dev/null 2>&1
set +e; OUT=$(node "$GOS" gate all 2>&1); RC=$?; set -e
assert_exit "B1 changelog add then gate all exit 0" 0 "$RC"
assert_contains "B2 gate all runs changelog lint" "changelog lint" "$OUT"
assert_contains "B3 no task-level checks were skipped" "coverage" "$OUT"

# ===== B2: subcommand scope — gate semantic does NOT drag changelog lint in =====
set +e; OUT=$(node "$GOS" gate semantic 2>&1); RC=$?; set -e
assert_exit "B4 gate semantic still exit 0" 0 "$RC"
if printf '%s' "$OUT" | grep -q "changelog lint"; then echo "  ✗ B5 lint leaked into gate semantic"; FAIL=$((FAIL+1)); else echo "  ✓ B5 lint scoped to gate all"; PASS=$((PASS+1)); fi

# ===== C: gos commit stages CHANGELOG.md alongside the task artifacts =====
node "$GOS" commit intent --subject "t61 intent with changelog on board" >/dev/null 2>&1
STAT="$(git show --stat --name-only --format= HEAD 2>/dev/null || true)"
assert_contains "C1 CHANGELOG.md present in the stage commit" "CHANGELOG.md" "$STAT"
assert_contains "C2 .gos artifacts present in the same commit" ".gos/" "$STAT"
t61_teardown

# ===== D: allowlist dual-source — runtime default + contract copy =====
node -e '
const g = require(process.argv[1] + "/bin/lib/ops/gate.cjs");
const a = g.loadSemanticAllowlist(null);
process.exit(a.patterns.includes("CHANGELOG.md") && g.semanticAllowlisted("CHANGELOG.md", a) ? 0 : 1);
' "$GOS_ROOT"; D_RC=$?
assert_exit "D1 runtime default allowlist matches CHANGELOG.md" 0 "$D_RC"
ALLOW="$(node "$GOS" _contract 2>/dev/null | python3 -c "import json,sys; print('|'.join(json.load(sys.stdin)['semantic_checks']['allowlist']))" 2>/dev/null || true)"
assert_contains "D2 contract copy includes CHANGELOG.md" "CHANGELOG.md" "$ALLOW"
node -e '
const g = require(process.argv[1] + "/bin/lib/ops/gate.cjs");
const a = g.loadSemanticAllowlist(null);
process.exit(g.semanticAllowlisted("docs/other.md", a) ? 1 : 0);
' "$GOS_ROOT"; D_RC2=$?
assert_exit "D3 allowlist stays narrow (random doc not matched)" 0 "$D_RC2"

# ===== E: same-source proof — the gate surfaces the real changelog lint verdict =====
# Wiring is observed end to end: the fixture's only failure is one malformed
# [Unreleased] entry, and the audit gate must fail carrying the lint verdict's
# class token, file:line locator, and entry text — deep lint output only the
# real lint implementation produces. The gate surfaces the lint tail, so the
# fixture stays at a single violation to keep the locator visible.
t61_bare
node "$GOS" paths --markdown >/dev/null 2>&1
printf '# Log\n\n## [Unreleased]\n\n- Rescale the frobnicator axis (D-42) [%s]\n' "$TODAY" > CHANGELOG.md
set +e; OUT=$(node "$GOS" gate all --audit 2>&1); RC=$?; set -e
assert_exit "E1a entry violation fails the audit gate" 1 "$RC"
assert_contains "E1b lint violation class token surfaced" "structure:" "$OUT"
assert_contains "E1c file:line locator surfaced" "CHANGELOG.md:5" "$OUT"
assert_contains "E1d offending entry text surfaced" "frobnicator" "$OUT"
t61_teardown
# E2 pins a static wiring fact: the CHANGELOG.md allowlist entry must sit in
# BOTH sources — the runtime default in gate.cjs and the contract copy in
# state.cjs. The dual-source sync has no CLI surface to observe, so the
# assertion stays at source level by design (structural source contract).
if grep -qF "'CHANGELOG.md'" "$GOS_ROOT/bin/lib/ops/gate.cjs" && grep -qF "'CHANGELOG.md'" "$GOS_ROOT/bin/lib/core/state.cjs"; then echo "  ✓ E2 allowlist entry present in both sources"; PASS=$((PASS+1)); else echo "  ✗ E2 allowlist dual-source sync broken"; FAIL=$((FAIL+1)); fi

# ===== F: --audit WITH a state behaves exactly like plain gate all =====
t61_new
set +e; OUT1=$(node "$GOS" gate all --audit 2>&1); RC1=$?; set -e
set +e; OUT2=$(node "$GOS" gate all 2>&1); RC2=$?; set -e
assert_exit "F1 stateful --audit exit 0" 0 "$RC1"
assert_eq "F2 stateful --audit exit matches plain gate all" "$RC2" "$RC1"
if printf '%s' "$OUT1" | grep -q "task-level checks skipped"; then echo "  ✗ F3 stateful audit wrongly skipped task checks"; FAIL=$((FAIL+1)); else echo "  ✓ F3 stateful audit kept task-level checks"; PASS=$((PASS+1)); fi
t61_teardown

# ===== G: commit-plan Covers↔requirements leg — ghost R-NN refused at PLAN
# commit time against the CURRENT plan file, claim cures it, and a re-plan
# after stage back is re-checked (stale snapshot never masks a new ghost) =====
t61_new
node "$GOS" commit intent >/dev/null 2>&1
cat > "$(gos_spec)" <<'SPECEOF'
spec v1 — fixture

## D-01 core
| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| impl a | fixture | covers gate checks | fixture only | gate semantic reports |
| impl b | fixture | covers map checks | fixture only | map closure reports |
why-not: impl b — fixture discard
SPECEOF
node "$GOS" decision add D-01 "core" --rationale "r" >/dev/null --dig-waiver "test fixture" 2>&1
node "$GOS" approve think >/dev/null 2>&1
node "$GOS" commit think >/dev/null 2>&1
cat > "$(gos_plan)" <<'PLANEOF'
# Plan

### Wave 1

#### T1: impl core
- **Covers**: D-01, R-99
- **Files**: src/a.js
PLANEOF
node "$GOS" approve plan >/dev/null 2>&1
set +e; OUT=$(node "$GOS" commit plan 2>&1); RC=$?; set -e
assert_exit "G1 ghost R-99 refuses commit plan" 1 "$RC"
assert_contains "G2 refusal names plan-covers-ghost-requirement" "plan-covers-ghost-requirement" "$OUT"
assert_contains "G3 refusal names the ghost id" "R-99" "$OUT"

# G4/G5: claim cures — the same plan commits once the requirement exists
python3 -c "
import json; s=json.load(open('.gos/state.json'))
s['requirements'].append({'id':'R-99','text':'t61 fixture row','phase':None,'status':'active'})
json.dump(s,open('.gos/state.json','w'),indent=2)"
set +e; OUT=$(node "$GOS" requirement claim R-99 --phase "P1: now" 2>&1); RC=$?; set -e
assert_exit "G4 claim R-99 exits 0" 0 "$RC"
node "$GOS" approve plan >/dev/null 2>&1
set +e; OUT=$(node "$GOS" commit plan 2>&1); RC=$?; set -e
assert_exit "G5 same plan commits after the claim" 0 "$RC"

# G6/G7: stage back plan + a NEW ghost Covers → caught on the current plan
# (the frozen snapshot still holds the old covers and must not mask it)
node "$GOS" stage back plan >/dev/null 2>&1
cat > "$(gos_plan)" <<'PLANEOF'
# Plan

### Wave 1

#### T1: impl core
- **Covers**: D-01, R-99, R-98
- **Files**: src/a.js
PLANEOF
node "$GOS" approve plan >/dev/null 2>&1
set +e; OUT=$(node "$GOS" commit plan 2>&1); RC=$?; set -e
assert_exit "G6 new ghost R-98 caught after stage back" 1 "$RC"
assert_contains "G7 refusal names the new ghost id" "R-98" "$OUT"
t61_teardown

# ===== H: an uncovered decision does NOT block commit plan through this leg
# (decision coverage stays a gate/BUILD concern) =====
t61_new
node "$GOS" commit intent >/dev/null 2>&1
cat > "$(gos_spec)" <<'SPECEOF'
spec v1 — fixture

## D-01 core
| Option | Premise | Pros | Cons | Activates |
|:--|:--|:--|:--|:--|
| impl a | fixture | covers gate checks | fixture only | gate semantic reports |
| impl b | fixture | covers map checks | fixture only | map closure reports |
why-not: impl b — fixture discard
SPECEOF
node "$GOS" decision add D-01 "core" --rationale "r" >/dev/null --dig-waiver "test fixture" 2>&1
node "$GOS" approve think >/dev/null 2>&1
node "$GOS" commit think >/dev/null 2>&1
node "$GOS" decision add D-02 "uncovered by plan" --rationale "r" >/dev/null --dig-waiver "test fixture" 2>&1
cat > "$(gos_plan)" <<'PLANEOF'
# Plan

### Wave 1

#### T1: impl core
- **Covers**: D-01
- **Files**: src/a.js
PLANEOF
node "$GOS" approve plan >/dev/null 2>&1
set +e; OUT=$(node "$GOS" commit plan 2>&1); RC=$?; set -e
assert_exit "H1 uncovered decision does not block commit plan" 0 "$RC"
t61_teardown

echo "--- T61 summary: $PASS passed, $FAIL failed ---"
[ "$FAIL" -eq 0 ]
