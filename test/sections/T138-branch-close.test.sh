#!/usr/bin/env bash
# gos-map:none
# Branch close loop proof section -- the trunk-name single source and the
# root-aware lenient state read that the branch close loop builds on.
# Case map:
#   C1  single trunk definition -- the trunk list lives exactly once in core,
#       no strayed list/comparison/range literals remain in bin/, and
#       readStateAtRoot returns the lenient verdicts (missing state file,
#       null document root, unparsable JSON, schema-invalid, future schema,
#       valid state) while the plain read still exits non-zero on a null
#       document root and unparsable JSON
# Per case: sandbox HOME + XDG_DATA_HOME + a fixture dir under TESTBASE.
# Standalone-safe: self-provisions env when not under test/run-sections.sh.

T138_STANDALONE=0
if [ -z "${TESTBASE:-}" ]; then
  T138_STANDALONE=1
  T138_SELFROOT="$(cd "$(dirname "$0")/../.." && pwd)"
  export GOS="$T138_SELFROOT/bin/gos.cjs"
  export GOS_ROOT="$T138_SELFROOT"
  export TESTBASE="$(mktemp -d "$T138_SELFROOT/test-sections-base-XXXXXX")"
  export HOME="$TESTBASE/home"
  mkdir -p "$HOME"
  export GIT_AUTHOR_NAME="gos-test" GIT_AUTHOR_EMAIL="gos-test@test.invalid"
  export GIT_COMMITTER_NAME="gos-test" GIT_COMMITTER_EMAIL="gos-test@test.invalid"
  export GOS_HEADLESS=1 GOS_LANG=en
fi

T138_DIR="$TESTBASE/test-$(date +%s)-$RANDOM-t138"
mkdir -p "$T138_DIR" && cd "$T138_DIR" || exit 1

PASS=0
FAIL=0
t138_ok() { echo "  ✓ $1"; PASS=$((PASS+1)); }
t138_bad() { echo "  ✗ $1"; FAIL=$((FAIL+1)); }
t138_contains() {
  local label="$1" expected="$2" actual="$3"
  if printf '%s' "$actual" | grep -qF -- "$expected"; then t138_ok "$label"; else
    t138_bad "$label (expected: '$expected')"
    echo "    actual: $(printf '%s' "$actual" | head -c 200)"
  fi
}
t138_eq() {
  local label="$1" expected="$2" actual="$3"
  if [ "$expected" = "$actual" ]; then t138_ok "$label"; else t138_bad "$label (expected: '$expected', got: '$actual')"; fi
}
t138_grep() {
  local label="$1" pattern="$2" subject="$3"
  if printf '%s' "$subject" | grep -qF -- "$pattern"; then t138_ok "$label"; else
    t138_bad "$label (pattern not found: '$pattern')"; fi
}

t138_teardown() {
  cd "$TESTBASE" >/dev/null 2>&1
  rm -rf "$T138_DIR"
  if [ "$T138_STANDALONE" -eq 1 ]; then rm -rf "$TESTBASE"; fi
}
trap t138_teardown EXIT

echo "--- T138: branch close loop proofs (trunk single source, lenient root state read) ---"

# One case world per call: sandbox HOME + XDG_DATA_HOME + a fixture dir
# standing in for a project root.
t138_case() {
  T138_CASE="$T138_DIR/$1"
  mkdir -p "$T138_CASE/home" "$T138_CASE/xdg" "$T138_CASE/repo"
  export HOME="$T138_CASE/home"
  export XDG_DATA_HOME="$T138_CASE/xdg"
  cd "$T138_CASE/repo" || exit 1
}

# Lenient verdict for a project root: one-line JSON from readStateAtRoot.
t138_lenient() { # $1=project root
  node -e '
    const path = require("path");
    const s = require(path.join(process.env.GOS_ROOT, "bin/lib/core/state.cjs"));
    process.stdout.write(JSON.stringify(s.readStateAtRoot(process.argv[1], { lenient: true })));
  ' "$1"
}

# Exit code of the plain readState with cwd = the given project root.
t138_plain_exit() { # $1=project root
  (cd "$1" && node -e '
    const path = require("path");
    const s = require(path.join(process.env.GOS_ROOT, "bin/lib/core/state.cjs"));
    s.readState();
  ' >/dev/null 2>&1; echo $?)
}

echo "--- C1: single trunk definition + lenient root state read ---"
t138_case "c1"

n="$(grep -rn 'TRUNK_BRANCHES\|DEFAULT_BASE_BRANCH' "$GOS_ROOT/bin" | wc -l | tr -d ' ')"
t138_eq "no strayed trunk-list or publish-base constants in bin/" "0" "$n"
n="$(grep -rnE "\['main', 'master'\]" "$GOS_ROOT/bin" | wc -l | tr -d ' ')"
t138_eq "trunk list defined exactly once in bin/" "1" "$n"
n="$(grep -rnE "(===|!==) '(main|master)'" "$GOS_ROOT/bin" | wc -l | tr -d ' ')"
t138_eq "no literal trunk equality comparisons in bin/" "0" "$n"
n="$(grep -rnE "'(main|master)\.\.HEAD'" "$GOS_ROOT/bin" | wc -l | tr -d ' ')"
t138_eq "no literal trunk range literals in bin/" "0" "$n"
t138_grep "core state holds the frozen trunk list" \
  "TRUNK_BRANCH_NAMES = Object.freeze(['main', 'master'])" \
  "$(cat "$GOS_ROOT/bin/lib/core/state.cjs")"

# Lenient verdicts over fixture roots: each writes one state.json shape and
# reads it back through readStateAtRoot(root, { lenient: true }).
mkdir -p "$T138_CASE/empty-root"
t138_eq "lenient read: missing state file is no active task" \
  '{"ok":true,"state":null}' "$(t138_lenient "$T138_CASE/empty-root")"

mkdir -p "$T138_CASE/null-root/.gos"
printf 'null' > "$T138_CASE/null-root/.gos/state.json"
t138_eq "lenient read: null document root refuses as not-an-object" \
  '{"ok":false,"reason":"not-an-object"}' "$(t138_lenient "$T138_CASE/null-root")"
pe="$(t138_plain_exit "$T138_CASE/null-root")"
if [ "$pe" -ne 0 ]; then t138_ok "plain read still exits non-zero on a null document root (exit $pe)"; else
  t138_bad "plain read exited 0 on a null document root"; fi

mkdir -p "$T138_CASE/broken-root/.gos"
printf 'not json {{{' > "$T138_CASE/broken-root/.gos/state.json"
t138_eq "lenient read: unparsable JSON refuses as unparsable" \
  '{"ok":false,"reason":"unparsable"}' "$(t138_lenient "$T138_CASE/broken-root")"
pe="$(t138_plain_exit "$T138_CASE/broken-root")"
if [ "$pe" -ne 0 ]; then t138_ok "plain read still exits non-zero on unparsable JSON (exit $pe)"; else
  t138_bad "plain read exited 0 on unparsable JSON"; fi

mkdir -p "$T138_CASE/invalid-root/.gos"
printf '{"schema_version":6,"decisions":"x","requirements":[]}' > "$T138_CASE/invalid-root/.gos/state.json"
t138_eq "lenient read: schema violation refuses as invalid" \
  '{"ok":false,"reason":"invalid"}' "$(t138_lenient "$T138_CASE/invalid-root")"

mkdir -p "$T138_CASE/future-root/.gos"
printf '{"schema_version":99,"decisions":[],"requirements":[]}' > "$T138_CASE/future-root/.gos/state.json"
t138_eq "lenient read: newer schema refuses as future-schema" \
  '{"ok":false,"reason":"future-schema"}' "$(t138_lenient "$T138_CASE/future-root")"

mkdir -p "$T138_CASE/valid-root/.gos"
printf '{"schema_version":6,"decisions":[],"requirements":[]}' > "$T138_CASE/valid-root/.gos/state.json"
t138_contains "lenient read: valid state passes through as ok" '"ok":true' "$(t138_lenient "$T138_CASE/valid-root")"
t138_contains "lenient read: valid state carries the parsed object" '"decisions":[]' "$(t138_lenient "$T138_CASE/valid-root")"

echo "--- T138 summary: $PASS passed, $FAIL failed ---"
[ "$FAIL" -eq 0 ]
