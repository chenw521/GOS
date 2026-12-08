#!/usr/bin/env bash
# gos-map:file scripts/release-validate.sh
# gos-map:fn bin/lib/ops/changelog-core.cjs#fn:isOfficialSemver
# Cross-examination of the two semver consumers on identical golden inputs.
# The release script and the shared grammar function must hand down the same
# verdict for every tag, so the promote command and the release gate cannot
# drift apart at the syntax layer.
# Mechanism: each golden tag is fed to the REAL script in a sandbox release
# root (an empty dir, so the script aborts right after the semver stage — the
# semver verdict is read from its output contract, never from its source) and
# to isOfficialSemver in the same harness process; verdicts must be identical.
# Case map: X0-X24 = one golden tag each (accept + reject halves), each
# asserting script verdict == grammar verdict and printing a verdict table.
T146_DIR=""

# --- self-bootstrap: allow direct `bash test/sections/T146-*.test.sh` runs ---
T146_SELF=0
if [ -z "${GOS_ROOT:-}" ]; then
  T146_SELF=1
  GOS_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
  TESTBASE="$(mktemp -d "$GOS_ROOT/test-sections-base-XXXXXX")"
  export GOS_ROOT TESTBASE
  PASS=0; FAIL=0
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
fi

t146_setup() {
  T146_DIR="$TESTBASE/test-$(date +%s)-$RANDOM-t146"
  mkdir -p "$T146_DIR/release-root" && cd "$T146_DIR" || exit 1
}
t146_teardown() { cd "$TESTBASE" >/dev/null 2>&1; rm -rf "$T146_DIR"; }

t146_setup
trap 't146_teardown' EXIT
PASS=0; FAIL=0
echo "--- T146: semver cross-exam, release script vs grammar function ---"
export T146_RELEASE_ROOT="$T146_DIR/release-root"

cat > harness.cjs <<'EOF'
'use strict';
// Drives both consumers per golden tag and prints one "CASE <id>: OK|FAIL"
// line plus a VERDICT table row each; the bash side turns the CASE lines into
// assert_contains checks.
const path = require('path');
const { spawnSync } = require('child_process');
const gosRoot = process.env.GOS_ROOT;
const core = require(path.join(gosRoot, 'bin', 'lib', 'ops', 'changelog-core.cjs'));
const script = path.join(gosRoot, 'scripts', 'release-validate.sh');
const releaseRoot = process.env.T146_RELEASE_ROOT;

// The T53 S-series golden inputs (S0-S6), reused verbatim so both consumers
// are cross-examined on exactly the same case list.
const CASES = [
  '1.2.3', 'v1.2.3', '0.0.0', '10.20.30',
  '1.0.0-alpha', '1.2.3-alpha.1', '1.2.3-0.3.7', '1.2.3-x.7.z.92',
  '1.2.3+build.5', '1.2.3+20130313144700', '1.2.3-rc.1+build.5',
  'v1.02.3', '1.2.03', '01.2.3', '1.02.3-alpha', '1.2.3-01',
  'V1.2.3', 'V1.2.3-alpha.1',
  '1.2', '1.2.3-', '1.2.3-alpha..1', '1.2.3.4', '1.2.3+build+meta',
  '1.2.3-alpha.01.x', '',
];

// Script verdict from its output contract: ACCEPT on the "ok semver:" line
// (the sandbox makes later stages abort, which is irrelevant here), REJECT on
// the fail message. The empty tag never reaches the semver stage — the usage
// gate rejects it (exit 2), recorded as REJECT.
function scriptVerdict(tag) {
  const r = spawnSync('bash', [script, tag], {
    env: Object.assign({}, process.env, {
      GOS_SELF_ROOT: gosRoot,
      GOS_RELEASE_ROOT: releaseRoot,
    }),
    encoding: 'utf8',
  });
  const out = String(r.stdout || '') + String(r.stderr || '');
  if (out.includes(`ok semver: '${tag}' ->`)) return 'ACCEPT';
  if (out.includes(`FAIL: semver: '${tag}' is not a valid semver tag`)) return 'REJECT';
  if (tag === '' && r.status === 2 && out.includes('usage:')) return 'REJECT';
  return 'ERROR:' + out.slice(0, 120).replace(/\s+/g, ' ');
}

function check(id, fn) {
  try {
    const d = fn();
    if (d === true) console.log(`CASE ${id}: OK`);
    else console.log(`CASE ${id}: FAIL ${String(d).slice(0, 240)}`);
  } catch (e) {
    console.log(`CASE ${id}: FAIL exception: ${e.message}`);
  }
}

CASES.forEach((tag, i) => {
  const id = 'X' + i;
  check(id, () => {
    const s = scriptVerdict(tag);
    const f = core.isOfficialSemver(tag) ? 'ACCEPT' : 'REJECT';
    console.log(`VERDICT ${JSON.stringify(tag)} script=${s} grammar=${f}`);
    if (s !== f) return `verdict drift: script=${s} grammar=${f}`;
    return true;
  });
});
EOF

set +e; HOUT="$(node harness.cjs 2>&1)"; HRC=$?; set -e

ALL_CASES="X0 X1 X2 X3 X4 X5 X6 X7 X8 X9 X10 X11 X12 X13 X14 X15 X16 X17 X18 X19 X20 X21 X22 X23 X24"
for c in $ALL_CASES; do
  assert_contains "case $c" "CASE $c: OK" "$HOUT"
done

HFAILS="$(printf '%s\n' "$HOUT" | grep -c ': FAIL' || true)"
echo "--- T146 summary: $PASS passed, $FAIL failed ---"
if [ "$T146_SELF" = "1" ]; then
  rm -rf "$TESTBASE"
fi
[ "$FAIL" -eq 0 ] && [ "$HFAILS" -eq 0 ] && [ "$HRC" -eq 0 ] && [ -n "$HOUT" ]
