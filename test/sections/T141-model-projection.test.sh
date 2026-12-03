#!/usr/bin/env bash
# gos-map:fn bin/lib/ops/model-projection.cjs#fn:project bin/lib/ops/model-projection.cjs#fn:detectProjectionHosts bin/lib/ops/model-projection.cjs#fn:renderAgentMaster bin/lib/ops/model-projection.cjs#fn:removeProjectionArtifacts bin/lib/ops/setup.cjs#fn:cmdSetup
# gos-map:cmd setup,teardown
# Model routing projection: setup renders a managed code-reviewer agent file
# with the resolved model into the opencode agents dir; a legacy symlink to
# the shipped master is migrated; a user-owned file is never written; a
# managed file with a stale model is re-rendered with a stale-model notice;
# teardown removes managed files and legacy symlinks only. Fake HOME +
# OPENCODE_CONFIG_DIR throughout — the real config tree is never touched.
T141_DIR=""

t141_setup() {
  T141_DIR="$TESTBASE/test-$(date +%s)-$RANDOM-t141"
  mkdir -p "$T141_DIR/home/.config/opencode" || exit 1
  export HOME="$T141_DIR/home"
  export OPENCODE_CONFIG_DIR="$T141_DIR/home/.config/opencode"
  printf '{ "provider": { "acme": { "models": { "fast-1": {}, "strong-9.5": {} } } } }' > "$OPENCODE_CONFIG_DIR/opencode.json"
}

t141_teardown() {
  cd "$TESTBASE" >/dev/null 2>&1
  rm -rf "$T141_DIR"
}

MASTER="$GOS_ROOT/skills/gos-review/agents/code-reviewer.md"

t141_setup
# Resolved after setup: OPENCODE_CONFIG_DIR is exported by t141_setup.
AGENT="$OPENCODE_CONFIG_DIR/agents/code-reviewer.md"
cd "$T141_DIR" || exit 1
trap 't141_teardown' EXIT
PASS=0; FAIL=0
echo "--- T141: model projection (render, migrate, user-owned guard, stale model, teardown) ---"

MASTER_SHA_BEFORE=$(sha256sum "$MASTER" | cut -d' ' -f1)

# --- P1: fresh setup renders the managed agent file with the strong model
set +e; OUT=$(node "$GOS" setup 2>&1); RC=$?; set -e
assert_exit "setup exits 0 on the opencode host" 0 "$RC"
assert_file "setup rendered agents/code-reviewer.md" "$AGENT"
assert_contains "rendered file carries the managed marker" "gos:managed" "$(cat "$AGENT")"
assert_contains "rendered file carries the strong model" "model: acme/strong-9.5" "$(cat "$AGENT")"
assert_contains "setup output names the render" "code-reviewer.md rendered" "$OUT"

# --- P2: a legacy symlink to the shipped master is replaced by the render
rm -f "$AGENT"
ln -s "$MASTER" "$AGENT"
set +e; OUT=$(node "$GOS" setup 2>&1); RC=$?; set -e
assert_exit "setup over the legacy symlink exits 0" 0 "$RC"
if [ -L "$AGENT" ]; then
  echo "  ✗ legacy symlink survived setup"; FAIL=$((FAIL+1))
else
  echo "  ✓ legacy symlink replaced by a regular file"; PASS=$((PASS+1))
fi
assert_contains "migrated file carries the managed marker" "gos:managed" "$(cat "$AGENT")"
assert_contains "migrated file carries the strong model" "model: acme/strong-9.5" "$(cat "$AGENT")"
assert_contains "migration notice names the legacy symlink" "legacy symlink migrated" "$OUT"

# --- P3: a user-owned file (no marker) is never written
rm -f "$AGENT"
printf -- '---\nname: code-reviewer\nmodel: my-own-pick\n---\n\nmy own reviewer\n' > "$AGENT"
USER_SHA=$(sha256sum "$AGENT" | cut -d' ' -f1)
set +e; OUT=$(node "$GOS" setup 2>&1); RC=$?; set -e
assert_exit "setup with a user-owned agent file exits 0" 0 "$RC"
assert_eq "user-owned file is byte-identical after setup" "$USER_SHA" "$(sha256sum "$AGENT" | cut -d' ' -f1)"
assert_contains "user-owned notice explains the skip" "user-owned" "$OUT"

# --- P4: a managed file with a stale model is re-rendered with the notice
printf -- '---\nname: code-reviewer\ndescription: |\n  stale copy\nmodel: prov/old-model\n---\n<!-- gos:managed -->\n\nbody\n' > "$AGENT"
set +e; OUT=$(node "$GOS" setup 2>&1); RC=$?; set -e
assert_exit "setup over a managed stale file exits 0" 0 "$RC"
assert_contains "stale file re-rendered to the strong model" "model: acme/strong-9.5" "$(cat "$AGENT")"
assert_contains "stale model notice names the transition" "stale model" "$OUT"
assert_contains "re-rendered file keeps the managed marker" "gos:managed" "$(cat "$AGENT")"

# --- P5: teardown removes the managed file, keeps nothing product-owned behind
set +e; OUT=$(node "$GOS" teardown 2>&1); RC=$?; set -e
assert_exit "teardown exits 0" 0 "$RC"
if [ -e "$AGENT" ]; then
  echo "  ✗ teardown left the managed agent file behind"; FAIL=$((FAIL+1))
else
  echo "  ✓ teardown removed the managed agent file"; PASS=$((PASS+1))
fi
assert_contains "teardown reports the removal count" "Removed" "$OUT"

# --- P6: teardown removes a legacy symlink too, but keeps an alien symlink
ln -s "$MASTER" "$AGENT"
set +e; OUT=$(node "$GOS" teardown >/dev/null 2>&1); RC=$?; set -e
if [ -e "$AGENT" ] || [ -L "$AGENT" ]; then
  echo "  ✗ teardown left the legacy symlink behind"; FAIL=$((FAIL+1))
else
  echo "  ✓ teardown removed the legacy symlink"; PASS=$((PASS+1))
fi
printf 'user content\n' > "$T141_DIR/user-target.md"
ln -s "$T141_DIR/user-target.md" "$AGENT"
set +e; node "$GOS" teardown >/dev/null 2>&1; set -e
if [ -L "$AGENT" ] && [ -e "$T141_DIR/user-target.md" ]; then
  echo "  ✓ teardown keeps an alien symlink and its target"; PASS=$((PASS+1))
else
  echo "  ✗ teardown must not remove a user-owned symlink"; FAIL=$((FAIL+1))
fi

# --- P7: the shipped master is never mutated by projection runs
assert_eq "shipped master unchanged across all legs" "$MASTER_SHA_BEFORE" "$(sha256sum "$MASTER" | cut -d' ' -f1)"
assert_contains "shipped master keeps the inherit template default" "model: inherit" "$(cat "$MASTER")"

t141_teardown
echo "--- T141 summary: $PASS passed, $FAIL failed ---"
