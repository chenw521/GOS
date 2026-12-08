#!/usr/bin/env bash
# gos-map:fn bin/lib/task/changelog.cjs#fn:cmdChangelogPromote bin/lib/ops/gate.cjs#fn:changelogObligationLeg bin/lib/task/archive.cjs#fn:cmdArchive bin/lib/ops/changelog-core.cjs#fn:batchAddsChangelogRecord
# gos-map:cmd changelog,gate,archive
# Same-day release-day obligation (the verification home for the release-day
# observable truth): after `gos changelog promote` folds [Unreleased] into a version
# section dated today, the changelog obligation leg must stay green — the
# non-git file-shape fallback accepts "newest section dated today holding at
# least one entry", and the archive SHIP ritual (same shared predicate) must
# not block on the release day. Hand-written sections satisfy the today leg
# only with at least one entry; a stale-dated newest section still fails with
# the section date quoted.
# Sandboxes are non-git trees: no .git is created and GIT_CEILING_DIRECTORIES
# pins the git walk at TESTBASE so an enclosing checkout can never be adopted
# — gitInWorkTree() stays false and the file-shape fallback is the leg under
# test. grep -F discipline for bracketed strings ('[0.1.0] - date' parses as
# a character class under grep -q).
# Env: GOS (CLI path), TESTBASE (isolated base), assert helpers sourced by
#      runner. Direct invocation self-bootstraps the same environment.
T145_DIR=""

t145_new() {
  T145_DIR="$TESTBASE/test-$(date +%s)-$RANDOM-t145"
  mkdir -p "$T145_DIR/.gos" && cd "$T145_DIR" || exit 1
  GOS_HEADLESS=1 node "$GOS" init 3 "t145 release day obligation" >/dev/null 2>&1
}

t145_teardown() { cd "$TESTBASE" >/dev/null 2>&1; rm -rf "$T145_DIR"; }

# --- self-bootstrap: allow direct `bash test/sections/T145-*.test.sh` runs ---
T145_SELF=0
if [ -z "${GOS:-}" ]; then
  T145_SELF=1
  GOS_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
  GOS="$GOS_ROOT/bin/gos.cjs"
  TESTBASE="$(mktemp -d "$GOS_ROOT/test-sections-base-XXXXXX")"
  export GOS GOS_ROOT TESTBASE
  export HOME="$TESTBASE/home"; mkdir -p "$HOME"
  export GIT_AUTHOR_NAME="gos-test" GIT_AUTHOR_EMAIL="gos-test@test.invalid"
  export GIT_COMMITTER_NAME="gos-test" GIT_COMMITTER_EMAIL="gos-test@test.invalid"
  export GOS_HEADLESS=1 GOS_LANG=en
  assert_contains() {
    local label="$1" expected="$2" actual="$3"
    if [ -z "$expected" ]; then echo "  ✗ $label (empty pattern always matches)"; FAIL=$((FAIL+1))
    elif echo "$actual" | grep -q "$expected"; then echo "  ✓ $label"; PASS=$((PASS+1))
    else echo "  ✗ $label (expected: '$expected')"; echo "    actual: ${actual:0:160}"; FAIL=$((FAIL+1)); fi
  }
  assert_exit() {
    local label="$1" expected="$2" actual="$3"
    if [ -n "${actual:-}" ] && [ "$actual" = "$expected" ]; then echo "  ✓ $label (exit $actual)"; PASS=$((PASS+1))
    else echo "  ✗ $label (expected exit $expected, got '${actual:-<none>}')"; FAIL=$((FAIL+1)); fi
  }
  assert_file() {
    local label="$1" fpath="$2"
    if [ -n "$fpath" ] && [ -e "$fpath" ]; then echo "  ✓ $label"; PASS=$((PASS+1))
    else echo "  ✗ $label (missing: '${fpath:-<none>}')"; FAIL=$((FAIL+1)); fi
  }
  assert_eq() {
    local label="$1" expected="$2" actual="$3"
    if [ "$expected" = "$actual" ]; then echo "  ✓ $label"; PASS=$((PASS+1))
    else echo "  ✗ $label (expected: '$expected', got: '$actual')"; FAIL=$((FAIL+1)); fi
  }
  PASS=0; FAIL=0
fi

PASS=0; FAIL=0
echo "--- T145: same-day release-day obligation (promote -> gate -> ship) ---"

TODAY="$(node -e "console.log(require('$GOS_ROOT/bin/lib/ops/changelog-core.cjs').utcToday())" 2>/dev/null || true)"
YDAY="$(node -e "console.log(new Date(Date.parse(require('$GOS_ROOT/bin/lib/ops/changelog-core.cjs').utcToday()) - 86400000).toISOString().slice(0, 10))" 2>/dev/null || true)"
export GIT_CEILING_DIRECTORIES="$TESTBASE"

# ===== W: promote -> gate green -> ship ritual not blocked (release day) =====
t145_new
printf '{"version":"0.1.0"}\n' > package.json
printf '# Changelog\n\nAll notable changes to this project will be documented in this file.\n\n## [Unreleased]\n\n- Add wire the release notes generator (D-1) [%s]\n- Fix stale lock check in the ship path (R-1) [%s]\n' "$TODAY" "$TODAY" > CHANGELOG.md
set +e; OUT=$(node "$GOS" changelog promote v0.1.0 2>&1); RC=$?; set -e
assert_exit "W1 promote rc" 0 "$RC"
assert_contains "W1 promote names the fold" "entries promoted" "$OUT"
if grep -qF -- "## [0.1.0] - $TODAY" CHANGELOG.md; then echo "  ✓ W2 canonical heading carries today's UTC date"; PASS=$((PASS+1)); else echo "  ✗ W2 heading '## [0.1.0] - $TODAY' missing"; FAIL=$((FAIL+1)); fi
if grep -qxF -- '- Add wire the release notes generator (D-1)' CHANGELOG.md && grep -qxF -- '- Fix stale lock check in the ship path (R-1)' CHANGELOG.md; then echo "  ✓ W3 bullets survive the fold"; PASS=$((PASS+1)); else echo "  ✗ W3 bullets lost in the fold"; FAIL=$((FAIL+1)); fi
if grep -qF -- "[$TODAY]" CHANGELOG.md; then echo "  ✗ W4 date stamps survived promote"; FAIL=$((FAIL+1)); else echo "  ✓ W4 date stamps stripped"; PASS=$((PASS+1)); fi
set +e; OUT=$(node "$GOS" changelog promote v0.1.0 2>&1); RC=$?; set -e
assert_exit "W5 rerun on the same tag rc" 0 "$RC"
assert_contains "W5 rerun reads already-promoted" "already-promoted" "$OUT"
set +e; OUT=$(node "$GOS" gate all 2>&1); RC=$?; set -e
assert_exit "W6 gate all rc with the today-dated section" 0 "$RC"
assert_contains "W6 obligation green names the file-shape fallback" "file-shape fallback, non-git tree" "$OUT"
if printf '%s' "$OUT" | grep -Fq "unreleased-nonempty"; then echo "  ✗ W7 unreleased-nonempty fired on the release day"; FAIL=$((FAIL+1)); else echo "  ✓ W7 unreleased-nonempty stayed silent"; PASS=$((PASS+1)); fi
set +e; OUT=$(node "$GOS" archive 2>&1); RC=$?; set -e
assert_exit "W8 archive rc (unapproved)" 1 "$RC"
assert_contains "W8 ship ritual passed (approval gate reached)" "approve archive" "$OUT"
if printf '%s' "$OUT" | grep -Fq "SHIP BLOCKED"; then echo "  ✗ W8 ship ritual blocked on the release day"; FAIL=$((FAIL+1)); else echo "  ✓ W8 ship ritual did not block"; PASS=$((PASS+1)); fi
t145_teardown

# ===== N: hand-written today section with zero entries cannot satisfy =====
t145_new
printf '# Changelog\n\nAll notable changes to this project will be documented in this file.\n\n## [Unreleased]\n\n## [0.1.0] - %s\n' "$TODAY" > CHANGELOG.md
set +e; OUT=$(node "$GOS" changelog lint 2>&1); RC=$?; set -e
assert_exit "N1 lint stays clean on the empty hand-dated section" 0 "$RC"
set +e; OUT=$(node "$GOS" gate all 2>&1); RC=$?; set -e
assert_exit "N2 gate all rc with an empty today section" 1 "$RC"
assert_contains "N2 failure names unreleased-nonempty" "unreleased-nonempty" "$OUT"
t145_teardown

# ===== S: stale-dated newest section fails with the section date quoted =====
t145_new
printf '# Changelog\n\nAll notable changes to this project will be documented in this file.\n\n## [Unreleased]\n\n## [0.1.0] - %s\n\n- Add yesterday release bullet (D-1)\n' "$YDAY" > CHANGELOG.md
set +e; OUT=$(node "$GOS" gate all 2>&1); RC=$?; set -e
assert_exit "S1 gate all rc with a stale-dated section" 1 "$RC"
assert_contains "S1 failure names unreleased-nonempty" "unreleased-nonempty" "$OUT"
assert_contains "S1 failure quotes the stale section date" "section date seen: $YDAY" "$OUT"
set +e; OUT=$(node "$GOS" archive 2>&1); RC=$?; set -e
assert_exit "S2 archive rc (ship blocked)" 1 "$RC"
assert_contains "S2 ship ritual blocks on the stale date" "SHIP BLOCKED" "$OUT"
assert_contains "S2 ship block quotes the stale section date" "section date seen: $YDAY" "$OUT"
t145_teardown

echo "--- T145 summary: $PASS passed, $FAIL failed ---"
if [ "$T145_SELF" = "1" ]; then
  rm -rf "$TESTBASE"
fi
[ "$FAIL" -eq 0 ]
