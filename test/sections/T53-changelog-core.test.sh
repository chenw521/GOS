#!/usr/bin/env bash
# gos-map:fn bin/lib/ops/changelog-core.cjs#fn:parseChangelog bin/lib/ops/changelog-core.cjs#fn:validateEntry bin/lib/ops/changelog-core.cjs#fn:validateStructure bin/lib/ops/changelog-core.cjs#fn:promoteUnreleased bin/lib/ops/changelog-core.cjs#fn:isOfficialSemver
# changelog single-source validator core.
# Pure-module section: drives bin/lib/ops/changelog-core.cjs directly, no CLI and
# no task state. The add-generator and lint shell assert same-source
# consumption of this module in their own sections.
T53_DIR=""

t53_setup() {
  T53_DIR="$TESTBASE/test-$(date +%s)-$RANDOM-t53"
  mkdir -p "$T53_DIR" && cd "$T53_DIR" || exit 1
}
t53_teardown() { cd "$TESTBASE" >/dev/null 2>&1; rm -rf "$T53_DIR"; }

t53_setup
trap 't53_teardown' EXIT
PASS=0; FAIL=0
echo "--- T53: changelog-core validator module (R-05/R-06/R-08) ---"

cat > harness.cjs <<'EOF'
'use strict';
// Drives the module under test and prints one "CASE <id>: OK|FAIL" line per
// assertion group; the bash side turns each line into one assert_contains.
const path = require('path');
const core = require(path.join(process.env.GOS_ROOT, 'bin', 'lib', 'ops', 'changelog-core.cjs'));

const collectedErrors = []; // every rejection message seen, for the zero-CJK sweep

function check(id, fn) {
  try {
    const d = fn();
    if (d === true) console.log(`CASE ${id}: OK`);
    else console.log(`CASE ${id}: FAIL ${String(d).slice(0, 240)}`);
  } catch (e) {
    console.log(`CASE ${id}: FAIL exception: ${e.message}`);
  }
}

function entryReject(id, entry, expectSub) {
  check(id, () => {
    const r = core.validateEntry(entry);
    if (r.ok) return 'accepted but should be rejected';
    if (!r.errors.some((m) => m.includes(expectSub))) return `no error contains '${expectSub}': ${JSON.stringify(r.errors)}`;
    collectedErrors.push(...r.errors);
    return true;
  });
}

function structReject(id, doc, expectSub) {
  check(id, () => {
    const r = core.validateStructure(doc);
    if (r.ok) return 'accepted but should be rejected';
    if (!r.errors.some((m) => m.includes(expectSub))) return `no error contains '${expectSub}': ${JSON.stringify(r.errors)}`;
    collectedErrors.push(...r.errors);
    return true;
  });
}

const DOC_OK = [
  '# Changelog',
  '',
  'All notable changes to this project are documented in this file.',
  '',
  '## [Unreleased]',
  '',
  '- Add shared changelog validator module (D-42) [2026-09-18]',
  '- Fix date stamp stripping in promote (R-08) [2026-09-19]',
  '',
  '## [1.2.0] - 2026-09-01',
  '',
  '- Add lint command shell (R-06) [2026-09-01]',
  '',
  '## [1.1.0] - 2026-08-15',
  '',
  '- Add initial template set (R-02) [2026-08-15]',
  '',
].join('\n');

const DOC_NO_UNREL = [
  '# Changelog',
  '',
  'All notable changes to this project are documented in this file.',
  '',
  '## [1.2.0] - 2026-09-19',
  '',
  '- Add lint command shell (R-06) [2026-09-19]',
  '',
  '## [1.1.0] - 2026-08-15',
  '',
  '- Add initial template set (R-02) [2026-08-15]',
  '',
].join('\n');

// --- A: validateEntry -------------------------------------------------------

check('A0', () => {
  const legal = [
    '- Add shared changelog validator module (D-42) [2026-09-18]',
    '- Fix date stamp stripping in promote (R-08) [2026-09-19]',
    '- CI pin workflow actions to major versions (R-09, D-41) [2026-09-18]',
  ];
  const bad = legal.map((e) => core.validateEntry(e)).filter((r) => !r.ok);
  return bad.length === 0 ? true : `legal entries rejected: ${JSON.stringify(bad)}`;
});

// seven forbidden classes, each with its own fixture
entryReject('A1', '- Add DI-42 guard to the validator (R-05) [2026-09-18]', 'bare DI-');
entryReject('A2', '- Fix parse bug noted in T-53 review (R-06) [2026-09-18]', 'bare T-');
entryReject('A3', '- Change gate order to run semantic checks first (R-06) [2026-09-18] with circled mark \u2460 here', 'circled numeral');
entryReject('A4', '- Fix lint \u00A73 heading check (R-06) [2026-09-18]', 'section marker');
entryReject('A5', '- D-42 adds the shared validator (R-05) [2026-09-18]', 'decision id as grammatical subject');
entryReject('A6a', '- Add validator hardening after red team review (D-42) [2026-09-18]', 'process-narration');
entryReject('A6b', '- Change gate wiring in wave 2 of the rollout (D-43) [2026-09-18]', 'process-narration');
entryReject('A6c', '- P11 wires the registry into the CLI (D-42) [2026-09-18]', 'process-narration');
entryReject('A6d', '- Add \u9636\u6BB5 guard to the runner (D-43) [2026-09-18]', 'process-narration');
entryReject('A7', '- Add validator core module. Also wire lint to it (R-05) [2026-09-18]', 'multi-sentence');

// structural rejections
entryReject('SA', 'Add shared validator (D-42) [2026-09-18]', 'bullet line');
entryReject('SB', '- Makes the validator shared (D-42) [2026-09-18]', 'category verb');
entryReject('SC', '- Add shared validator module [2026-09-18]', 'trace refs');
entryReject('SD', '- Add shared validator (task T53) [2026-09-18]', 'malformed trace refs');
entryReject('SE', '- Add shared validator (D-42)', 'date stamp');
entryReject('SF', '- Add (D-42) [2026-09-18]', 'summary');

// --- V: validateStructure (two format checks, clock-free) ------------------

check('V0', () => {
  const r = core.validateStructure(DOC_OK);
  return r.ok ? true : `healthy doc rejected: ${JSON.stringify(r.errors)}`;
});

const DOC_TWO_TITLES = DOC_OK + '\n# Duplicate Title\n';
structReject('V1', DOC_TWO_TITLES, 'exactly one top-level');

const DOC_ASC_DATES = DOC_OK.replace('2026-09-01', '2026-08-15').replace('## [1.1.0] - 2026-08-15', '## [1.1.0] - 2026-09-01');
structReject('V2', DOC_ASC_DATES, 'newest-first');

// the clock obligation is retired: a doc whose newest stamp is stale (no
// bullet dated today, none in any version section) still passes format checks
check('V3', () => {
  const stale = DOC_OK + '\n- Add stale-stamped bullet (R-06) [2020-01-01]\n';
  const r = core.validateStructure(stale);
  return r.ok ? true : `clock leaked back into format checks: ${JSON.stringify(r.errors)}`;
});

check('V4', () => {
  const r = core.validateStructure(DOC_NO_UNREL);
  return r.ok ? true : `doc without an [Unreleased] section rejected: ${JSON.stringify(r.errors)}`;
});

const DOC_PROMOTE_TODAY = [
  '# Changelog',
  '',
  'All notable changes to this project are documented in this file.',
  '',
  '## [Unreleased]',
  '',
  '## [1.2.0] - 2026-09-19',
  '',
  '- Add lint command shell (R-06)',
  '',
  '## [1.1.0] - 2026-08-15',
  '',
  '- Add initial template set (R-02) [2026-08-15]',
  '',
].join('\n');

check('V4b', () => {
  const r = core.validateStructure(DOC_PROMOTE_TODAY);
  return r.ok ? true : `promote-shaped doc (empty [Unreleased], stamps stripped) rejected: ${JSON.stringify(r.errors)}`;
});

const DOC_BAD_DATE = DOC_OK.replace('## [1.2.0] - 2026-09-01', '## [1.2.0] - 20260901');
structReject('V5', DOC_BAD_DATE, 'valid date');

// no date input can move the verdict: the validator result is identical
// whatever a caller passes in the (now ignored) options position
check('V6', () => {
  const a = core.validateStructure(DOC_OK);
  const b = core.validateStructure(DOC_OK, { todayUtc: '2099-01-01' });
  return JSON.stringify(a) === JSON.stringify(b) ? true : `date input changed the verdict: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
});

// --- P: promoteUnreleased ---------------------------------------------------

check('P1', () => {
  const r = core.promoteUnreleased(DOC_OK, '1.3.0');
  if (!r.ok) return `promote failed: ${JSON.stringify(r)}`;
  const p = core.parseChangelog(r.text);
  const want = ['- Add shared changelog validator module (D-42)', '- Fix date stamp stripping in promote (R-08)'];
  if (p.versions[0].tag !== '1.3.0') return `new tag: ${p.versions[0].tag}`;
  if (p.versions[0].date !== core.utcToday()) return `new date: ${p.versions[0].date}`;
  if (JSON.stringify(p.versions[0].entries) !== JSON.stringify(want)) return `stamped entries not stripped: ${JSON.stringify(p.versions[0].entries)}`;
  if (p.unreleased.length !== 0) return `unreleased not empty: ${JSON.stringify(p.unreleased)}`;
  if (p.versions[1].tag !== '1.2.0' || p.versions[1].entries.length !== 1) return 'old latest version mangled';
  if (!r.text.includes('## [Unreleased]')) return 'unreleased heading dropped';
  return true;
});

check('P2', () => {
  const doc = '# Changelog\n\n## [Unreleased]\n\n## [1.0.0] - 2026-01-01\n\n- Add seed (D-1) [2026-01-01]\n';
  const r = core.promoteUnreleased(doc, '2.0.0');
  return (!r.ok && r.reason === 'nothing-to-release') ? true : JSON.stringify(r);
});

check('P3a', () => {
  const doc = '## [Unreleased]\n\n- Add x (D-1) [2026-09-18]\n\n## [1.0.0] - 2026-01-01\n\n- Add seed (D-1) [2026-01-01]\n';
  const r = core.promoteUnreleased(doc, '1.1.0');
  return (!r.ok && r.reason === 'no-header') ? true : JSON.stringify(r);
});

check('P3b', () => {
  const doc = '# Changelog\n\n## [1.0.0] - 2026-01-01\n\n- Add seed (D-1) [2026-01-01]\n';
  const r = core.promoteUnreleased(doc, '1.1.0');
  return (!r.ok && r.reason === 'no-header') ? true : JSON.stringify(r);
});

check('P4a', () => {
  const r = core.promoteUnreleased(DOC_OK, '1.2.0');
  return (!r.ok && r.reason === 'version-rollback') ? true : JSON.stringify(r);
});

check('P4b', () => {
  const r = core.promoteUnreleased(DOC_OK, '1.0.5');
  return (!r.ok && r.reason === 'version-rollback') ? true : JSON.stringify(r);
});

// Prerelease precedence: 1.2.0-rc.1 < 1.2.0, so promoting it against the
// same latest tag must be refused as rollback (mirrors release-validate.sh).
check('P4c', () => {
  const r = core.promoteUnreleased(DOC_OK, '1.2.0-rc.1');
  return (!r.ok && r.reason === 'version-rollback') ? true : JSON.stringify(r);
});

// Double-digit minor must not compare lexically (1.10.0 > 1.9.0).
check('P4d', () => {
  const doc = '# C\n\n## [Unreleased]\n\n- Add x (R-01) [2026-09-20]\n\n## [1.9.0] - 2026-09-01\n\n- Add y (R-01)\n';
  const ok = core.promoteUnreleased(doc, '1.10.0');
  if (!ok.ok) return JSON.stringify(ok);
  return ok.text.indexOf('## [1.10.0]') < ok.text.indexOf('## [1.9.0]') ? true : 'order wrong';
});

// v-prefix equivalence: v1.3.0 == 1.3.0 numerically, higher than 1.2.0.
check('P4e', () => {
  const r = core.promoteUnreleased(DOC_OK, 'v1.3.0');
  if (!r.ok) return JSON.stringify(r);
  return r.text.includes('## [v1.3.0]') || r.text.includes('## [1.3.0]') ? true : 'version section missing';
});

// --- Q: parseChangelog ------------------------------------------------------

check('Q1', () => {
  const p = core.parseChangelog(DOC_OK);
  if (!p.header.includes('# Changelog')) return 'header missing title';
  if (p.unreleased.length !== 2) return `unreleased count: ${p.unreleased.length}`;
  if (p.versions.length !== 2 || p.versions[0].tag !== '1.2.0' || p.versions[1].tag !== '1.1.0') return `tags: ${JSON.stringify(p.versions.map((v) => v.tag))}`;
  if (p.versions[0].date !== '2026-09-01' || p.versions[1].date !== '2026-08-15') return `dates: ${JSON.stringify(p.versions.map((v) => v.date))}`;
  if (!p.versions[1].entries[0].includes('R-02')) return 'version entries missing';
  return true;
});

check('Q2', () => {
  const p = core.parseChangelog(DOC_NO_UNREL);
  return (p.unreleased.length === 0) ? true : `unreleased should be empty: ${JSON.stringify(p.unreleased)}`;
});

// --- M: API surface + time source -------------------------------------------

check('M1', () => {
  const fns = ['parseChangelog', 'validateEntry', 'validateStructure', 'promoteUnreleased', 'utcToday'];
  const missing = fns.filter((k) => typeof core[k] !== 'function');
  return missing.length === 0 ? true : `not exported as functions: ${missing.join(', ')}`;
});

check('M2', () => /^\d{4}-\d{2}-\d{2}$/.test(core.utcToday()) ? true : `bad utcToday: ${core.utcToday()}`);

// --- S: isOfficialSemver (official semver grammar verdict) -------------------

check('S0', () => {
  const accept = ['1.2.3', 'v1.2.3', '0.0.0', '10.20.30'];
  const bad = accept.filter((t) => !core.isOfficialSemver(t));
  return bad.length === 0 ? true : `valid tags rejected: ${JSON.stringify(bad)}`;
});

check('S1', () => {
  const accept = ['1.0.0-alpha', '1.2.3-alpha.1', '1.2.3-0.3.7', '1.2.3-x.7.z.92'];
  const bad = accept.filter((t) => !core.isOfficialSemver(t));
  return bad.length === 0 ? true : `prerelease tags rejected: ${JSON.stringify(bad)}`;
});

check('S2', () => {
  const accept = ['1.2.3+build.5', '1.2.3+20130313144700', '1.2.3-rc.1+build.5'];
  const bad = accept.filter((t) => !core.isOfficialSemver(t));
  return bad.length === 0 ? true : `build-metadata tags rejected: ${JSON.stringify(bad)}`;
});

check('S3', () => {
  const reject = ['v1.02.3', '1.2.03', '01.2.3', '1.02.3-alpha', '1.2.3-01'];
  const bad = reject.filter((t) => core.isOfficialSemver(t));
  return bad.length === 0 ? true : `leading-zero tags accepted: ${JSON.stringify(bad)}`;
});

check('S4', () => {
  if (core.isOfficialSemver('V1.2.3')) return 'uppercase V accepted';
  if (core.isOfficialSemver('V1.2.3-alpha.1')) return 'uppercase V with prerelease accepted';
  return core.isOfficialSemver('v1.2.3') ? true : 'lowercase v rejected';
});

check('S5', () => {
  const reject = ['1.2', '1.2.3-', '1.2.3-alpha..1', '1.2.3.4', '1.2.3+build+meta', '1.2.3-alpha.01.x'];
  const bad = reject.filter((t) => core.isOfficialSemver(t));
  return bad.length === 0 ? true : `malformed tags accepted: ${JSON.stringify(bad)}`;
});

check('S6', () => {
  const bad = ['', null, undefined, 42, ['1.2.3'], {}].filter((t) => core.isOfficialSemver(t));
  return bad.length === 0 ? true : `non-string inputs accepted: ${JSON.stringify(bad)}`;
});

// --- D: batchAddsChangelogRecord today leg + bullet novelty ------------------
// Fixed dates throughout: the predicate receives `today` as an argument, so
// no assertion depends on the wall clock.

const D0_DOC = [
  '# Changelog',
  '',
  'All notable changes to this project are documented in this file.',
  '',
  '## [Unreleased]',
  '',
  '## [1.3.0] - 2026-12-08',
  '',
  '- Add release-day changelog gate (D-155) [2026-12-08]',
  '',
].join('\n');

const DELTA_BASE = [
  '# Changelog',
  '',
  'All notable changes to this project are documented in this file.',
  '',
  '## [Unreleased]',
  '',
  '- Fix archive sweep orphan edge (R-44) [2026-11-09]',
  '',
  '## [1.2.0] - 2026-10-20',
  '',
  '- Add lint command shell (R-06) [2026-10-01]',
  '',
].join('\n');

// promote shape over DELTA_BASE: [Unreleased] emptied into a brand-new
// version section, stamps stripped — every bullet still exists in base
const DELTA_RECYCLED = [
  '# Changelog',
  '',
  'All notable changes to this project are documented in this file.',
  '',
  '## [Unreleased]',
  '',
  '## [1.3.0] - 2026-11-10',
  '',
  '- Fix archive sweep orphan edge (R-44)',
  '',
  '## [1.2.0] - 2026-10-20',
  '',
  '- Add lint command shell (R-06) [2026-10-01]',
  '',
].join('\n');

// DELTA_RECYCLED plus one bullet that exists nowhere in base
const DELTA_HONEST = DELTA_RECYCLED.replace(
  '- Fix archive sweep orphan edge (R-44)',
  '- Fix archive sweep orphan edge (R-44)\n- Add release-day changelog gate (D-155)'
);

// same-day dated section satisfies the file-shape fallback
check('D0', () => {
  const r = core.batchAddsChangelogRecord(D0_DOC, null, { today: '2026-12-08' });
  return (r.ok === true && r.reason === null) ? true : JSON.stringify(r);
});

// today absent or empty: behavior identical to the pre-today-leg code, and
// the fail return carries no sectionDate field
check('D1', () => {
  const absent = core.batchAddsChangelogRecord(D0_DOC, null);
  if (absent.ok || absent.reason !== 'unreleased-nonempty') return `absent today: ${JSON.stringify(absent)}`;
  if ('sectionDate' in absent) return `absent today leaked sectionDate: ${JSON.stringify(absent)}`;
  const empty = core.batchAddsChangelogRecord(D0_DOC, null, { today: '' });
  if (empty.ok || empty.reason !== 'unreleased-nonempty') return `empty today: ${JSON.stringify(empty)}`;
  if ('sectionDate' in empty) return `empty today leaked sectionDate: ${JSON.stringify(empty)}`;
  return true;
});

// empty hand-dated section: the heading alone never satisfies the day leg
check('D2', () => {
  const empty = D0_DOC.replace('- Add release-day changelog gate (D-155) [2026-12-08]', '');
  const r = core.batchAddsChangelogRecord(empty, null, { today: '2026-12-08' });
  if (r.ok || r.reason !== 'unreleased-nonempty') return `verdict: ${JSON.stringify(r)}`;
  return r.sectionDate === '2026-12-08' ? true : `sectionDate: ${JSON.stringify(r)}`;
});

// section dated another day: the failing verdict quotes the date it saw
check('D3', () => {
  const stale = D0_DOC.replace('## [1.3.0] - 2026-12-08', '## [1.3.0] - 2026-12-07');
  const r = core.batchAddsChangelogRecord(stale, null, { today: '2026-12-08' });
  if (r.ok || r.reason !== 'unreleased-nonempty') return `verdict: ${JSON.stringify(r)}`;
  return r.sectionDate === '2026-12-07' ? true : `sectionDate: ${JSON.stringify(r)}`;
});

// the day leg is taskRefs-insensitive
check('D4', () => {
  const r = core.batchAddsChangelogRecord(D0_DOC, null, { today: '2026-12-08', taskRefs: ['R-99'] });
  return (r.ok === true && r.reason === null) ? true : JSON.stringify(r);
});

// with today set, a nonempty [Unreleased] still satisfies through the old leg
check('D5', () => {
  const doc = D0_DOC
    .replace('## [1.3.0] - 2026-12-08', '## [1.3.0] - 2026-12-07')
    .replace('## [Unreleased]', '## [Unreleased]\n\n- Add pending note (D-155) [2026-12-08]');
  const r = core.batchAddsChangelogRecord(doc, null, { today: '2026-12-08' });
  return (r.ok === true && r.reason === null) ? true : JSON.stringify(r);
});

// recycled bullets under a brand-new heading count for nothing
check('D6', () => {
  const r = core.batchAddsChangelogRecord(DELTA_RECYCLED, DELTA_BASE);
  return (!r.ok && r.reason === 'no-new-bullet') ? true : JSON.stringify(r);
});

// one genuinely-new bullet under the same heading satisfies the leg
check('D7', () => {
  const r = core.batchAddsChangelogRecord(DELTA_HONEST, DELTA_BASE);
  return (r.ok === true && r.reason === null) ? true : JSON.stringify(r);
});

// --- Z1: every rejection message is English (zero CJK) ----------------------

check('Z1', () => {
  if (collectedErrors.length < 10) return `too few collected errors: ${collectedErrors.length}`;
  const bad = collectedErrors.filter((m) => /[\u4e00-\u9fff]/.test(m));
  return bad.length === 0 ? true : `CJK in error messages: ${JSON.stringify(bad.slice(0, 3))}`;
});

// --- O: ordering golden cases — build metadata never affects precedence ----
// Official semver precedence ignores +build; the promote gate ranks strictly
// above the newest section, so an older tag must stay rejected even when the
// newest heading carries build metadata.

const orderDoc = (newest) => `# Changelog

## [Unreleased]

- Add x (D-1) [2026-12-08]

## [${newest}] - 2026-12-01

- Add y (D-1)
`;
const orderVerdict = (tag, newest) => {
  const r = core.promoteUnreleased(orderDoc(newest), tag);
  return r.ok ? 'ACCEPT' : `REJECT ${r.reason}`;
};

check('O0', () => orderVerdict('1.0.1', '1.2.3+build.5') === 'REJECT version-rollback' ? true : orderVerdict('1.0.1', '1.2.3+build.5'));
check('O1', () => orderVerdict('1.2.4', '1.2.3+build.5') === 'ACCEPT' ? true : orderVerdict('1.2.4', '1.2.3+build.5'));
check('O2', () => orderVerdict('1.2.3', '1.2.3+build.5') === 'REJECT version-rollback' ? true : orderVerdict('1.2.3', '1.2.3+build.5'));
check('O3', () => orderVerdict('1.3.0', '1.2.3+build.5') === 'ACCEPT' ? true : orderVerdict('1.3.0', '1.2.3+build.5'));
check('O4', () => orderVerdict('1.2.3-alpha', '1.2.3') === 'REJECT version-rollback' ? true : orderVerdict('1.2.3-alpha', '1.2.3'));
check('O5', () => orderVerdict('1.2.3-beta.2', '1.2.3-beta.11') === 'REJECT version-rollback' ? true : orderVerdict('1.2.3-beta.2', '1.2.3-beta.11'));
check('O6', () => orderVerdict('2.0.0', '1.9.9') === 'ACCEPT' ? true : orderVerdict('2.0.0', '1.9.9'));
check('O7', () => orderVerdict('1.2.3', '1.2.3') === 'REJECT version-rollback' ? true : orderVerdict('1.2.3', '1.2.3'));
EOF

set +e; HOUT="$(node harness.cjs 2>&1)"; HRC=$?; set -e

ALL_CASES="A0 A1 A2 A3 A4 A5 A6a A6b A6c A6d A7 SA SB SC SD SE SF V0 V1 V2 V3 V4 V4b V5 V6 P1 P2 P3a P3b P4a P4b P4c P4d P4e Q1 Q2 M1 M2 S0 S1 S2 S3 S4 S5 S6 D0 D1 D2 D3 D4 D5 D6 D7 O0 O1 O2 O3 O4 O5 O6 O7 Z1"
for c in $ALL_CASES; do
  assert_contains "case $c" "CASE $c: OK" "$HOUT"
done

# Z2: the module source itself must contain zero CJK (comments included)
CJK_HITS="$(grep -rlP '[\x{4e00}-\x{9fff}]' "$GOS_ROOT/bin/lib/ops/changelog-core.cjs" 2>/dev/null || true)"
if [ -z "$CJK_HITS" ]; then
  echo "  ✓ Z2 module source contains zero CJK"; PASS=$((PASS+1))
else
  echo "  ✗ Z2 CJK found in module source: $CJK_HITS"; FAIL=$((FAIL+1))
fi

HFAILS="$(printf '%s\n' "$HOUT" | grep -c ': FAIL' || true)"
echo "--- T53 summary: $PASS passed, $FAIL failed ---"
[ "$FAIL" -eq 0 ] && [ "$HFAILS" -eq 0 ] && [ "$HRC" -eq 0 ] && [ -n "$HOUT" ]
