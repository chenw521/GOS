#!/usr/bin/env bash
# gos-map:fn bin/lib/task/changelog.cjs#fn:cmdChangelogPromote bin/lib/task/changelog.cjs#fn:parsePromoteArgs bin/lib/task/changelog.cjs#fn:promoteGates
# gos-map:cmd changelog
# gos changelog promote <tag> [--dry-run] — the gated release path folding
# [Unreleased] into a dated version section.
# Covers: the full gate ladder, each rejection named, non-zero and
# non-mutating (changelog-missing / no-header / no-unreleased /
# multi-unreleased / invalid-tag / version-rollback / nothing-to-release /
# invalid-entry / package-version-mismatch / no-package-json), the
# idempotence short-circuit placed before the ordering leg, dry-run
# read-only (no lock file, no write), the real promote (canonical heading
# with the v prefix stripped, stamps stripped, dedicated lock released) and
# the already-promoted rerun. Sandboxes are bare git repos (no gos init)
# unless a case needs the .gos zone — promote is state-free, so every bare
# case doubles as the state-free-dispatch proof.
T144_DIR=""

# --- self-bootstrap: allow direct `bash test/sections/T144-*.test.sh` runs ---
T144_SELF=0
if [ -z "${GOS:-}" ]; then
  T144_SELF=1
  GOS_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
  GOS="$GOS_ROOT/bin/gos.cjs"
  TESTBASE="$(mktemp -d "$GOS_ROOT/test-sections-base-XXXXXX")"
  export GOS GOS_ROOT TESTBASE
  export HOME="$TESTBASE/home"; mkdir -p "$HOME"
  export GIT_AUTHOR_NAME="gos-test" GIT_AUTHOR_EMAIL="gos-test@test.invalid"
  export GIT_COMMITTER_NAME="gos-test" GIT_COMMITTER_EMAIL="gos-test@test.invalid"
  export GOS_HEADLESS=1 GOS_LANG=en
  assert_exit() {
    local label="$1" expected="$2" actual="$3"
    if [ -n "${actual:-}" ] && [ "$actual" = "$expected" ]; then echo "  ✓ $label (exit $actual)"; PASS=$((PASS+1))
    else echo "  ✗ $label (expected exit $expected, got '${actual:-<none>}')"; FAIL=$((FAIL+1)); fi
  }
  assert_contains() {
    local label="$1" expected="$2" actual="$3"
    if [ -z "$expected" ]; then echo "  ✗ $label (empty pattern always matches)"; FAIL=$((FAIL+1))
    elif echo "$actual" | grep -q "$expected"; then echo "  ✓ $label"; PASS=$((PASS+1))
    else echo "  ✗ $label (expected: '$expected')"; echo "    actual: ${actual:0:160}"; FAIL=$((FAIL+1)); fi
  }
  assert_eq() {
    local label="$1" expected="$2" actual="$3"
    if [ "$expected" = "$actual" ]; then echo "  ✓ $label"; PASS=$((PASS+1))
    else echo "  ✗ $label (expected: '$expected', got: '$actual')"; FAIL=$((FAIL+1)); fi
  }
fi

t144_new() {
  T144_DIR="$TESTBASE/test-$(date +%s)-$RANDOM-t144"
  mkdir -p "$T144_DIR" && cd "$T144_DIR" || exit 1
  git init -q . && git commit -q --allow-empty -m t144-seed
}

t144_gos() {
  t144_new
  GOS_HEADLESS=1 node "$GOS" init 3 "t144 changelog promote" >/dev/null 2>&1
}

t144_teardown() { cd "$TESTBASE" >/dev/null 2>&1; rm -rf "$T144_DIR"; }

t144_promotable() {
  printf '# Changelog\n\n## [Unreleased]\n\n- Add wire the release notes generator (R-01) [2026-01-02]\n' > CHANGELOG.md
}

t144_snap() { md5sum CHANGELOG.md 2>/dev/null | cut -d' ' -f1; }

PASS=0; FAIL=0
echo "--- T144: gos changelog promote (gated release path) ---"

TODAY="$(node -e "console.log(require('$GOS_ROOT/bin/lib/ops/changelog-core.cjs').utcToday())" 2>/dev/null || true)"

# ===== G: gate ladder — every rejection named, non-zero, non-mutating =====
t144_new
set +e; OUT=$(node "$GOS" changelog promote 1.2.3 2>&1); RC=$?; set -e
assert_exit "G1 changelog-missing rc" 1 "$RC"
assert_contains "G1 changelog-missing reason" "changelog-missing" "$OUT"
[ ! -f CHANGELOG.md ] && { echo "  ✓ G2 no bootstrap on rejection"; PASS=$((PASS+1)); } || { echo "  ✗ G2 CHANGELOG.md created by a rejected promote"; FAIL=$((FAIL+1)); }
t144_teardown

t144_new
printf '## [Unreleased]\n\n- Add no title anywhere (R-01) [2026-01-02]\n' > CHANGELOG.md
SNAP="$(t144_snap)"
set +e; OUT=$(node "$GOS" changelog promote 1.2.3 2>&1); RC=$?; set -e
assert_exit "G3 no-header rc" 1 "$RC"
assert_contains "G3 no-header reason" "no-header" "$OUT"
assert_eq "G4 bytes unchanged" "$SNAP" "$(t144_snap)"
t144_teardown

t144_new
printf '# Changelog\n\n## [1.0.0] - 2026-01-01\n\n- Add seed (D-1) [2026-01-01]\n' > CHANGELOG.md
SNAP="$(t144_snap)"
set +e; OUT=$(node "$GOS" changelog promote 1.2.3 2>&1); RC=$?; set -e
assert_exit "G5 no-unreleased rc" 1 "$RC"
assert_contains "G5 no-unreleased reason" "no-unreleased" "$OUT"
assert_eq "G6 bytes unchanged" "$SNAP" "$(t144_snap)"
t144_teardown

t144_new
printf '# Changelog\n\n## [Unreleased]\n\n- Add first (R-01) [2026-01-02]\n\n## [Unreleased]\n\n- Add second (R-01) [2026-01-02]\n' > CHANGELOG.md
SNAP="$(t144_snap)"
set +e; OUT=$(node "$GOS" changelog promote 1.2.3 2>&1); RC=$?; set -e
assert_exit "G7 multi-unreleased rc" 1 "$RC"
assert_contains "G7 multi-unreleased reason" "multi-unreleased" "$OUT"
assert_eq "G8 bytes unchanged" "$SNAP" "$(t144_snap)"
t144_teardown

t144_new
t144_promotable
SNAP="$(t144_snap)"
set +e; OUT=$(node "$GOS" changelog promote V1.2.3 2>&1); RC=$?; set -e
assert_exit "G9 uppercase-V tag rc" 1 "$RC"
assert_contains "G9 invalid-tag reason" "invalid-tag" "$OUT"
assert_contains "G9 rejected tag quoted" "V1.2.3" "$OUT"
assert_eq "G10 bytes unchanged" "$SNAP" "$(t144_snap)"
set +e; OUT=$(node "$GOS" changelog promote not-semver 2>&1); RC=$?; set -e
assert_exit "G11 bareword tag rc" 1 "$RC"
assert_contains "G11 invalid-tag reason" "invalid-tag" "$OUT"
t144_teardown

# Idempotence: equal tag + [Unreleased] empty + dated today. The ordering leg
# would verdict this equal-tag case a rollback, so an exit 0 here pins the
# short-circuit ABOVE the ordering leg.
t144_new
printf '# Changelog\n\n## [Unreleased]\n\n## [1.2.3] - %s\n\n- Add landed earlier today (R-01)\n' "$TODAY" > CHANGELOG.md
SNAP="$(t144_snap)"
set +e; OUT=$(node "$GOS" changelog promote 1.2.3 2>&1); RC=$?; set -e
assert_exit "G12 already-promoted rc" 0 "$RC"
assert_contains "G12 already-promoted reason" "already-promoted" "$OUT"
assert_eq "G13 bytes unchanged" "$SNAP" "$(t144_snap)"
t144_teardown

t144_new
printf '# Changelog\n\n## [Unreleased]\n\n- Add pending work (R-01) [2026-01-02]\n\n## [1.3.0] - 2026-01-01\n\n- Add shipped (R-01)\n' > CHANGELOG.md
SNAP="$(t144_snap)"
set +e; OUT=$(node "$GOS" changelog promote 1.2.3 2>&1); RC=$?; set -e
assert_exit "G14 strictly-lower tag rc" 1 "$RC"
assert_contains "G14 version-rollback reason" "version-rollback" "$OUT"
assert_eq "G15 bytes unchanged" "$SNAP" "$(t144_snap)"
t144_teardown

t144_new
printf '# Changelog\n\n## [Unreleased]\n\n## [1.2.3] - 2026-01-01\n\n- Add older landing (R-01)\n' > CHANGELOG.md
SNAP="$(t144_snap)"
set +e; OUT=$(node "$GOS" changelog promote 1.2.3 2>&1); RC=$?; set -e
assert_exit "G16 equal tag, stale date rc" 1 "$RC"
assert_contains "G16 version-rollback reason" "version-rollback" "$OUT"
assert_eq "G17 bytes unchanged" "$SNAP" "$(t144_snap)"
t144_teardown

t144_new
printf '# Changelog\n\n## [Unreleased]\n' > CHANGELOG.md
SNAP="$(t144_snap)"
set +e; OUT=$(node "$GOS" changelog promote 1.2.3 2>&1); RC=$?; set -e
assert_exit "G18 nothing-to-release rc" 1 "$RC"
assert_contains "G18 nothing-to-release reason" "nothing-to-release" "$OUT"
assert_eq "G19 bytes unchanged" "$SNAP" "$(t144_snap)"
t144_teardown

t144_new
printf '# Changelog\n\n## [Unreleased]\n\n- broken summary without refs [2026-01-02]\n' > CHANGELOG.md
SNAP="$(t144_snap)"
set +e; OUT=$(node "$GOS" changelog promote 1.2.3 2>&1); RC=$?; set -e
assert_exit "G20 invalid-entry rc" 1 "$RC"
assert_contains "G20 invalid-entry reason" "invalid-entry" "$OUT"
assert_contains "G20 failing entry quoted" "broken summary without refs" "$OUT"
assert_eq "G21 bytes unchanged" "$SNAP" "$(t144_snap)"
t144_teardown

t144_new
t144_promotable
printf '{"name":"t144","version":"1.0.0"}\n' > package.json
SNAP="$(t144_snap)"
set +e; OUT=$(node "$GOS" changelog promote 1.2.3 2>&1); RC=$?; set -e
assert_exit "G22 package-version-mismatch rc" 1 "$RC"
assert_contains "G22 mismatch reason" "package-version-mismatch" "$OUT"
assert_contains "G22 tag quoted" "1.2.3" "$OUT"
assert_contains "G22 package version quoted" "1.0.0" "$OUT"
assert_eq "G23 bytes unchanged" "$SNAP" "$(t144_snap)"
t144_teardown

t144_new
t144_promotable
SNAP="$(t144_snap)"
set +e; OUT=$(node "$GOS" changelog promote 1.2.3 2>&1); RC=$?; set -e
assert_exit "G24 no-package-json rc" 1 "$RC"
assert_contains "G24 no-package-json reason" "no-package-json" "$OUT"
assert_eq "G25 bytes unchanged" "$SNAP" "$(t144_snap)"
t144_teardown

# ===== D: dry-run — full ladder read-only, no lock, no write =====
t144_gos
t144_promotable
printf '{"name":"t144","version":"1.2.3"}\n' > package.json
SNAP="$(t144_snap)"
set +e; OUT=$(node "$GOS" changelog promote 1.2.3 --dry-run 2>&1); RC=$?; set -e
assert_exit "D1 dry-run rc" 0 "$RC"
assert_contains "D1 dry-run summary" "dry-run" "$OUT"
assert_eq "D2 bytes unchanged" "$SNAP" "$(t144_snap)"
[ ! -e .gos/cache/changelog.lock ] && { echo "  ✓ D3 dry-run took no lock"; PASS=$((PASS+1)); } || { echo "  ✗ D3 changelog.lock left behind by dry-run"; FAIL=$((FAIL+1)); }
rm -f package.json
set +e; OUT2=$(node "$GOS" changelog promote 1.2.3 --dry-run 2>&1); RC2=$?; set -e
assert_exit "D4 dry-run gate failure rc" 1 "$RC2"
assert_contains "D4 dry-run gate reason" "no-package-json" "$OUT2"
t144_teardown

# ===== R: real promote + already-promoted rerun (bare sandbox, state-free) =====
t144_new
t144_promotable
printf '{"name":"t144","version":"1.2.3"}\n' > package.json
set +e; OUT=$(node "$GOS" changelog promote v1.2.3 2>&1); RC=$?; set -e
assert_exit "R1 promote rc (lowercase v accepted)" 0 "$RC"
if grep -q "^## \[1\.2\.3\] - $TODAY" CHANGELOG.md; then echo "  ✓ R2 canonical heading (v stripped, today)"; PASS=$((PASS+1)); else echo "  ✗ R2 heading missing: $(grep '^## ' CHANGELOG.md | tr '\n' ' ')"; FAIL=$((FAIL+1)); fi
if grep -qF -- '- Add wire the release notes generator (R-01)' CHANGELOG.md && ! grep -qF -- '(R-01) [2026-01-02]' CHANGELOG.md; then echo "  ✓ R3 stamps stripped"; PASS=$((PASS+1)); else echo "  ✗ R3 stamp survived promotion"; FAIL=$((FAIL+1)); fi
if [ "$(sed -n '/^## \[Unreleased\]/,/^## \[1/p' CHANGELOG.md | grep -c '^- ')" = "0" ]; then echo "  ✓ R4 [Unreleased] emptied"; PASS=$((PASS+1)); else echo "  ✗ R4 [Unreleased] still holds bullets"; FAIL=$((FAIL+1)); fi
[ ! -e .gos/cache/changelog.lock ] && { echo "  ✓ R5 lock released after promote"; PASS=$((PASS+1)); } || { echo "  ✗ R5 changelog.lock left behind"; FAIL=$((FAIL+1)); }
SNAP="$(t144_snap)"
set +e; OUT=$(node "$GOS" changelog promote 1.2.3 2>&1); RC=$?; set -e
assert_exit "R6 rerun rc" 0 "$RC"
assert_contains "R6 rerun already-promoted" "already-promoted" "$OUT"
assert_eq "R7 rerun bytes unchanged" "$SNAP" "$(t144_snap)"
t144_teardown

# ===== A: argv-strict parsing + dispatch usage =====
t144_new
set +e; OUT=$(node "$GOS" changelog promote 2>&1); RC=$?; set -e
assert_exit "A1 missing tag rc" 1 "$RC"
assert_contains "A1 usage line" "Usage: gos changelog promote <tag> \[--dry-run\]" "$OUT"
set +e; OUT=$(node "$GOS" changelog promote 1.2.3 extra 2>&1); RC=$?; set -e
assert_exit "A2 extra positional rc" 1 "$RC"
set +e; OUT=$(node "$GOS" changelog promote 1.2.3 --bogus 2>&1); RC=$?; set -e
assert_exit "A3 unknown flag rc" 1 "$RC"
assert_contains "A3 unknown flag message" "unknown argument" "$OUT"
t144_teardown

t144_new
set +e; OUT=$(node "$GOS" changelog 2>&1); RC=$?; set -e
assert_exit "A4 bare changelog usage rc" 1 "$RC"
assert_contains "A4 dispatch usage mentions promote" "gos changelog promote <tag> \[--dry-run\]" "$OUT"
t144_teardown

echo "--- T144 summary: $PASS passed, $FAIL failed ---"
if [ "$T144_SELF" = "1" ]; then
  rm -rf "$TESTBASE"
fi
[ "$FAIL" -eq 0 ]
