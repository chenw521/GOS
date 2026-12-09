#!/usr/bin/env bash
# gos-map:fn bin/lib/ops/changelog-notes.cjs#fn:renderNotes bin/lib/ops/changelog-notes.cjs#fn:renderNotesFromDisk bin/lib/ops/changelog-notes.cjs#fn:stripTraceGroups bin/lib/ops/changelog-notes.cjs#fn:highlightsCorpus
# gos-map:cmd changelog
# gos changelog notes <tag> — ORCA-style release-notes renderer over a
# promoted version section (render module contract; the CLI dispatch face
# lands with the dispatch wiring and is asserted by the D leg below).
# Covers: the frozen layout goldens (headline / highlights /
# empty-group / keep-refs / prev-link variants), every named gate rejection
# with exit 1 + zero stdout (split-stream capture), tag normalization
# (`notes vX` ≡ `notes x`, section-side v tolerance, uppercase-V and
# non-semver die invalid-tag), duplicate-tag judged after normalization, the
# highlights matcher failure modes, the multi-line headline fold, and the
# read-only guard over the source changelog. The changelog add/lint/promote
# contract-untouched leg is the full suite run (those sections stay green
# unchanged), not a nested rerun here.
T147_DIR=""

# --- self-bootstrap: allow direct `bash test/sections/T147-*.test.sh` runs ---
T147_SELF=0
if [ -z "${GOS:-}" ]; then
  T147_SELF=1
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

t147_new() {
  T147_DIR="$TESTBASE/test-$(date +%s)-$RANDOM-t147"
  mkdir -p "$T147_DIR" && cd "$T147_DIR" || exit 1
  git init -q . && git commit -q --allow-empty -m t147-seed
}

t147_teardown() { cd "$TESTBASE" >/dev/null 2>&1; rm -rf "$T147_DIR"; }

# Main golden fixture: promoted-style section (no date stamps) with one
# bugfix verb, an issue-ref group to keep, a trace-ref group to strip, a
# Docs verb, a conventional-token bullet, and a previous section for the
# missed-it line.
t147_fixture_main() {
  printf '# Changelog\n\n## [Unreleased]\n\n## [1.2.3] - 2026-06-01\n\n- Fix changelog promote same-day collision on release day (R-47)\n- Add the release notes renderer for curated manual top regions (#12)\n- Add the seeded release workflow notes step (D-159, R-01)\n- Docs the release guide promote section\n- fix(core): harden the notes dispatch path\n\n## [1.2.2] - 2026-05-01\n\n- Add the previous section bullet (R-47)\n' > CHANGELOG.md
}

t147_fixture_vheading() {
  printf '# Changelog\n\n## [Unreleased]\n\n## [v1.2.3] - 2026-06-01\n\n- Fix changelog promote same-day collision on release day (R-47)\n- Add the release notes renderer for curated manual top regions (#12)\n- Add the seeded release workflow notes step (D-159, R-01)\n- Docs the release guide promote section\n- fix(core): harden the notes dispatch path\n\n## [1.2.2] - 2026-05-01\n\n- Add the previous section bullet (R-47)\n' > CHANGELOG.md
}

t147_fixture_dup() {
  printf '# Changelog\n\n## [1.2.3] - 2026-06-01\n\n- Add first landing (R-47)\n\n## [v1.2.3] - 2026-06-02\n\n- Add second landing (R-47)\n' > CHANGELOG.md
}

t147_fixture_onlyfix() {
  printf '# Changelog\n\n## [1.0.0] - 2026-04-01\n\n- Fix a crash when the lock breaks (R-47)\n' > CHANGELOG.md
}

t147_fixture_onlyenh() {
  printf '# Changelog\n\n## [1.0.0] - 2026-04-01\n\n- Add a solo enhancement bullet (R-47)\n' > CHANGELOG.md
}

t147_fixture_empty() {
  printf '# Changelog\n\n## [1.0.0] - 2026-04-01\n' > CHANGELOG.md
}

t147_snap() { md5sum CHANGELOG.md 2>/dev/null | cut -d' ' -f1; }

# Split-stream drivers: stdout lands in T147_OUT, stderr in T147_ERR, rc in
# T147_RC — byte-exact stdout asserts and zero-stdout gates both readable.
t147_render() {  # t147_render <tag> <opts-json> — renderNotes over ./CHANGELOG.md
  T147_RC=0; T147_OUT=""; T147_ERR=""
  set +e
  T147_OUT=$(node -e '
    const m = require(process.env.GOS_ROOT + "/bin/lib/ops/changelog-notes.cjs");
    const fs = require("node:fs");
    const r = m.renderNotes(fs.readFileSync("CHANGELOG.md", "utf8"), process.argv[1], JSON.parse(process.argv[2]));
    if (r.ok) process.stdout.write(r.text);
    else { process.stderr.write("changelog notes: " + r.reason + " — " + r.message + "\n"); process.exit(1); }
  ' "$1" "$2" 2>"$T147_DIR/err")
  T147_RC=$?
  set -e
  T147_ERR="$(cat "$T147_DIR/err" 2>/dev/null)"
}

t147_render_disk() {  # t147_render_disk <tag> <opts-json> — renderNotesFromDisk in cwd
  T147_RC=0; T147_OUT=""; T147_ERR=""
  set +e
  T147_OUT=$(node -e '
    const m = require(process.env.GOS_ROOT + "/bin/lib/ops/changelog-notes.cjs");
    const r = m.renderNotesFromDisk(process.argv[1], JSON.parse(process.argv[2]));
    if (r.ok) process.stdout.write(r.text);
    else { process.stderr.write("changelog notes: " + r.reason + " — " + r.message + "\n"); process.exit(1); }
  ' "$1" "$2" 2>"$T147_DIR/err")
  T147_RC=$?
  set -e
  T147_ERR="$(cat "$T147_DIR/err" 2>/dev/null)"
}

# Gate leg shorthand: exit 1, zero stdout, named reason on stderr.
t147_gate() {  # t147_gate <label> <reason> <tag> <opts-json>
  local label="$1" reason="$2" tag="$3" opts="$4"
  t147_render "$tag" "$opts"
  assert_exit "$label rc" 1 "$T147_RC"
  assert_eq "$label zero stdout" "" "$T147_OUT"
  assert_contains "$label reason" "$reason" "$T147_ERR"
}

PASS=0; FAIL=0
echo "--- T147: gos changelog notes (ORCA release-notes renderer) ---"

DEFAULT_BODY=$(cat <<'EOF'
### 📝 Other changes

#### 🐛 Bug fixes

- Fix changelog promote same-day collision on release day

#### 🧰 Enhancements

- Add the release notes renderer for curated manual top regions (#12)
- Add the seeded release workflow notes step
- Docs the release guide promote section
- fix(core): harden the notes dispatch path

**In case you missed it:** the previous release, v1.2.2.
EOF
)

# ===== G: golden layout =====
t147_new
t147_fixture_main
SNAP="$(t147_snap)"
t147_render "1.2.3" '{}'
assert_exit "G1 default render rc" 0 "$T147_RC"
assert_eq "G2 default layout byte-exact" "$DEFAULT_BODY" "$T147_OUT"
assert_eq "G3 render is read-only" "$SNAP" "$(t147_snap)"
t147_render "v1.2.3" '{}'
assert_exit "G4 notes vX rc" 0 "$T147_RC"
assert_eq "G5 notes vX ≡ notes x" "$DEFAULT_BODY" "$T147_OUT"
t147_teardown

t147_new
t147_fixture_vheading
t147_render "1.2.3" '{}'
assert_exit "G6 section-side v tolerance rc" 0 "$T147_RC"
assert_eq "G7 [v1.2.3] heading renders the same golden" "$DEFAULT_BODY" "$T147_OUT"
t147_teardown

t147_new
t147_fixture_main
t147_render "1.2.3" '{"headline":"Sharper release notes for curated top regions"}'
GOLD_HEADLINE=$(cat <<'EOF'
## Sharper release notes for curated top regions

### 📝 Other changes

#### 🐛 Bug fixes

- Fix changelog promote same-day collision on release day

#### 🧰 Enhancements

- Add the release notes renderer for curated manual top regions (#12)
- Add the seeded release workflow notes step
- Docs the release guide promote section
- fix(core): harden the notes dispatch path

**In case you missed it:** the previous release, v1.2.2.
EOF
)
assert_exit "G8 headline rc" 0 "$T147_RC"
assert_eq "G9 headline block byte-exact" "$GOLD_HEADLINE" "$T147_OUT"
t147_render "1.2.3" '{"headline":"Curated release notes\nfor the manual top region"}'
assert_contains "G10 multi-line headline folds" "## Curated release notes for the manual top region" "$T147_OUT"
t147_teardown

t147_new
t147_fixture_main
t147_render "1.2.3" '{"highlights":"curated manual top regions|same-day collision"}'
GOLD_HIGHLIGHTS=$(cat <<'EOF'
### ⭐ Highlights

- Add the release notes renderer for curated manual top regions (#12)
- Fix changelog promote same-day collision on release day

### 📝 Other changes

#### 🐛 Bug fixes

- Fix changelog promote same-day collision on release day

#### 🧰 Enhancements

- Add the release notes renderer for curated manual top regions (#12)
- Add the seeded release workflow notes step
- Docs the release guide promote section
- fix(core): harden the notes dispatch path

**In case you missed it:** the previous release, v1.2.2.
EOF
)
assert_exit "G11 highlights rc" 0 "$T147_RC"
assert_eq "G12 highlights layout byte-exact (picks repeat, token order kept)" "$GOLD_HIGHLIGHTS" "$T147_OUT"
t147_teardown

t147_new
t147_fixture_main
t147_render "1.2.3" '{"keepRefs":true}'
GOLD_KEEPREFS=$(cat <<'EOF'
### 📝 Other changes

#### 🐛 Bug fixes

- Fix changelog promote same-day collision on release day (R-47)

#### 🧰 Enhancements

- Add the release notes renderer for curated manual top regions (#12)
- Add the seeded release workflow notes step (D-159, R-01)
- Docs the release guide promote section
- fix(core): harden the notes dispatch path

**In case you missed it:** the previous release, v1.2.2.
EOF
)
assert_exit "G13 keep-refs rc" 0 "$T147_RC"
assert_eq "G14 keep-refs layout byte-exact" "$GOLD_KEEPREFS" "$T147_OUT"
t147_teardown

t147_new
t147_fixture_main
t147_render "1.2.3" '{"keepRefs":true,"highlights":"seeded release workflow notes"}'
assert_exit "G15 keep-refs pick rc" 0 "$T147_RC"
assert_contains "G16 pick matches on ref-stripped corpus under keepRefs" "Add the seeded release workflow notes step (D-159, R-01)" "$T147_OUT"
t147_render "1.2.3" '{"prevUrlPrefix":"https://example.com/x/y/releases/tag/"}'
GOLD_PREVLINK=$(cat <<'EOF'
### 📝 Other changes

#### 🐛 Bug fixes

- Fix changelog promote same-day collision on release day

#### 🧰 Enhancements

- Add the release notes renderer for curated manual top regions (#12)
- Add the seeded release workflow notes step
- Docs the release guide promote section
- fix(core): harden the notes dispatch path

**In case you missed it:** [v1.2.2](https://example.com/x/y/releases/tag/v1.2.2).
EOF
)
assert_exit "G17 prev-link rc" 0 "$T147_RC"
assert_eq "G18 prev-link layout byte-exact" "$GOLD_PREVLINK" "$T147_OUT"
t147_teardown

t147_new
t147_fixture_main
t147_render "1.2.2" '{}'
GOLD_NOPREV=$(cat <<'EOF'
### 📝 Other changes

#### 🧰 Enhancements

- Add the previous section bullet
EOF
)
assert_exit "G19 last section rc" 0 "$T147_RC"
assert_eq "G20 no prev section omits the missed-it line" "$GOLD_NOPREV" "$T147_OUT"
t147_teardown

t147_new
t147_fixture_onlyfix
t147_render "1.0.0" '{}'
GOLD_ONLYFIX=$(cat <<'EOF'
### 📝 Other changes

#### 🐛 Bug fixes

- Fix a crash when the lock breaks
EOF
)
assert_exit "G21 only-fix rc" 0 "$T147_RC"
assert_eq "G22 empty 🧰 sub-group renders no heading" "$GOLD_ONLYFIX" "$T147_OUT"
t147_teardown

t147_new
t147_fixture_onlyenh
t147_render "1.0.0" '{}'
GOLD_ONLYENH=$(cat <<'EOF'
### 📝 Other changes

#### 🧰 Enhancements

- Add a solo enhancement bullet
EOF
)
assert_exit "G23 only-enhancement rc" 0 "$T147_RC"
assert_eq "G24 empty 🐛 sub-group renders no heading" "$GOLD_ONLYENH" "$T147_OUT"
t147_teardown

t147_new
printf '# Changelog\n\n## [1.0.0] - 2026-04-01\n\n- Add a thing (R-47)\n\n## [V0.9.0] - 2026-03-01\n\n- Add an older thing (R-47)\n' > CHANGELOG.md
t147_render "1.0.0" '{}'
assert_exit "G25 uppercase-V prev section rc" 0 "$T147_RC"
assert_contains "G26 prev display normalizes an uppercase-V heading" "the previous release, v0.9.0." "$T147_OUT"
t147_teardown

# ===== T: tag gates =====
t147_new
t147_fixture_main
t147_gate "T1 non-semver tag" "invalid-tag" "not-semver" '{}'
t147_gate "T2 uppercase-V tag" "invalid-tag" "V1.2.3" '{}'
t147_gate "T3 double-v tag" "invalid-tag" "vv1.2.3" '{}'
t147_gate "T4 section-not-found" "section-not-found" "9.9.9" '{}'
t147_teardown

t147_new
t147_fixture_dup
t147_gate "T5 duplicate-tag after normalization" "duplicate-tag" "1.2.3" '{}'
t147_teardown

t147_new
t147_fixture_main
t147_gate "T6 unreleased-request bare" "unreleased-request" "Unreleased" '{}'
t147_gate "T7 unreleased-request bracketed" "unreleased-request" "[Unreleased]" '{}'
t147_teardown

t147_new
t147_fixture_empty
t147_gate "T8 nothing-to-render" "nothing-to-render" "1.0.0" '{}'
t147_teardown

t147_new
printf '## [1.0.0] - 2026-04-01\n\n- Add no title anywhere (R-47)\n' > CHANGELOG.md
t147_gate "T9 no-header" "no-header" "1.0.0" '{}'
t147_teardown

t147_new
t147_render_disk "1.0.0" '{}'
assert_exit "T10 changelog-missing rc (disk wrapper)" 1 "$T147_RC"
assert_eq "T11 changelog-missing zero stdout" "" "$T147_OUT"
assert_contains "T12 changelog-missing reason" "changelog-missing" "$T147_ERR"
t147_teardown

# ===== H: headline grammar gates =====
t147_new
t147_fixture_main
t147_gate "H1 #-leading headline" "headline-malformed" "1.2.3" '{"headline":"# not a headline"}'
H121="$(node -e 'process.stdout.write("a".repeat(121))')"
t147_gate "H2 over-120-codepoint headline" "headline-malformed" "1.2.3" "{\"headline\":\"$H121\"}"
t147_render "1.2.3" "{\"headline\":\"$(node -e 'process.stdout.write("a".repeat(120))')\"}"
assert_exit "H3 exactly-120-codepoint headline accepted" 0 "$T147_RC"
t147_gate "H4 whitespace-only headline" "empty-flag-value" "1.2.3" '{"headline":"   "}'
t147_gate "H5 empty headline value" "empty-flag-value" "1.2.3" '{"headline":""}'
t147_gate "H6 empty highlights value" "empty-flag-value" "1.2.3" '{"highlights":""}'
t147_gate "H7 empty prev-url-prefix value" "empty-flag-value" "1.2.3" '{"prevUrlPrefix":""}'
t147_teardown

t147_new
t147_fixture_main
t147_gate "H8 empty positional tag dies invalid-tag" "invalid-tag" "" '{}'

# ===== M: highlights matcher failure modes =====
t147_new
t147_fixture_main
t147_render "1.2.3" '{"highlights":"no such bullet anywhere"}'
assert_exit "M1 zero-hit token rc" 1 "$T147_RC"
assert_eq "M2 zero-hit zero stdout" "" "$T147_OUT"
assert_contains "M3 zero-hit reason" "highlights-unmatched" "$T147_ERR"
assert_contains "M4 zero-hit lists available bullets" "matches no bullet" "$T147_ERR"
assert_contains "M5 zero-hit corpus quoted" "Fix changelog promote same-day collision on release day" "$T147_ERR"
t147_render "1.2.3" '{"highlights":"release"}'
assert_exit "M6 ambiguous token rc" 1 "$T147_RC"
assert_contains "M7 ambiguous reason" "highlights-ambiguous" "$T147_ERR"
assert_contains "M8 ambiguous lists candidates" "matches 4 bullets" "$T147_ERR"
t147_render "1.2.3" '{"highlights":"same-day collision||curated manual top regions"}'
assert_exit "M9 empty token between separators rc" 1 "$T147_RC"
assert_contains "M10 empty token reason" "empty-flag-value" "$T147_ERR"
t147_render "1.2.3" '{"highlights":"same-day collision|   "}'
assert_exit "M11 whitespace token rc" 1 "$T147_RC"
assert_contains "M12 whitespace token reason" "empty-flag-value" "$T147_ERR"
t147_render "1.2.3" '{"highlights":"same-day collision|same-day collision"}'
assert_exit "M13 duplicate token rc" 0 "$T147_RC"
HL_BLOCK=$(printf '%s\n' "$T147_OUT" | sed -n '/^### ⭐ Highlights$/,/^### 📝 Other changes$/p' | grep -c '^- Fix changelog promote same-day collision on release day$' || true)
assert_eq "M14 duplicate token renders one pick in Highlights" "1" "$HL_BLOCK"
t147_teardown

# ===== D: CLI dispatch face (gos changelog notes — stdout purity + argv gates) =====
# The read-class 📍 cwd banner is the CLI's only sanctioned stderr content on
# success — stderr beyond the banner is diagnostics.
t147_new
t147_fixture_main
set +e
T147_OUT=$(GOS_HEADLESS=1 node "$GOS" changelog notes 1.2.3 2>"$T147_DIR/err"); T147_RC=$?
set -e
T147_ERR="$(cat "$T147_DIR/err" 2>/dev/null)"
assert_exit "D1 CLI notes rc" 0 "$T147_RC"
assert_eq "D2 CLI stdout byte-exact golden (no banner)" "$DEFAULT_BODY" "$T147_OUT"
assert_eq "D3 CLI stderr is the 📍 banner only" "📍 $T147_DIR" "$T147_ERR"
set +e
T147_OUT=$(GOS_HEADLESS=1 node "$GOS" changelog notes 1.2.3 --headline "" 2>"$T147_DIR/err"); T147_RC=$?
set -e
T147_ERR="$(cat "$T147_DIR/err" 2>/dev/null)"
assert_exit "D4 CLI empty --headline rc" 1 "$T147_RC"
assert_eq "D5 CLI empty --headline zero stdout" "" "$T147_OUT"
assert_contains "D6 CLI empty --headline reason" "empty-flag-value" "$T147_ERR"
set +e
T147_OUT=$(GOS_HEADLESS=1 node "$GOS" changelog notes 1.2.3 --bogus 2>"$T147_DIR/err"); T147_RC=$?
set -e
T147_ERR="$(cat "$T147_DIR/err" 2>/dev/null)"
assert_exit "D7 CLI unknown flag rc" 1 "$T147_RC"
assert_eq "D8 CLI unknown flag zero stdout" "" "$T147_OUT"
assert_contains "D9 CLI unknown flag reason" "unknown argument" "$T147_ERR"
set +e
T147_OUT=$(GOS_HEADLESS=1 node "$GOS" changelog notes 1.2.3 extra 2>"$T147_DIR/err"); T147_RC=$?
set -e
assert_exit "D10 CLI extra positional rc" 1 "$T147_RC"
set +e
T147_OUT=$(GOS_HEADLESS=1 node "$GOS" changelog notes 2>"$T147_DIR/err"); T147_RC=$?
set -e
T147_ERR="$(cat "$T147_DIR/err" 2>/dev/null)"
assert_exit "D11 CLI missing tag rc" 1 "$T147_RC"
assert_contains "D12 CLI missing tag usage" "Usage: gos changelog notes <tag>" "$T147_ERR"
set +e
T147_OUT=$(GOS_HEADLESS=1 node "$GOS" changelog notes 1.2.3 --headline 2>"$T147_DIR/err"); T147_RC=$?
set -e
T147_ERR="$(cat "$T147_DIR/err" 2>/dev/null)"
assert_exit "D13 CLI missing flag value rc" 1 "$T147_RC"
assert_contains "D14 CLI missing flag value reason" "requires a value" "$T147_ERR"
HELP_OUT="$(GOS_HEADLESS=1 node "$GOS" help changelog 2>/dev/null)"
assert_contains "D15 help changelog lists notes sub" 'notes <tag>' "$HELP_OUT"
assert_contains "D16 help changelog lists the notes flag set" 'prev-url-prefix <prefix>' "$HELP_OUT"
t147_teardown

echo "--- T147 summary: $PASS passed, $FAIL failed ---"
if [ "$T147_SELF" = "1" ]; then
  rm -rf "$TESTBASE"
fi
[ "$FAIL" -eq 0 ]
