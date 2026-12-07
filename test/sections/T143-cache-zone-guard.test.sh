#!/usr/bin/env bash
# gos-map:fn bin/lib/ops/gitseed.cjs#fn:seedGitignoreLines bin/lib/ops/gitseed.cjs#fn:gitignoreHasLock bin/lib/ops/gitseed.cjs#fn:gitignoreZoneLines bin/lib/task/init.cjs#fn:seedGosIgnore bin/lib/task/commit.cjs#fn:cmdCommit
# gos-map:cmd brownfield,init,commit
# .gos/.gitignore seed: the machine lock plus the cache/logs zones are
# ignored from birth. Fresh init writes the full text when the file is
# absent and appends only what an existing file lacks; the append helper
# never repeats a line and never adds a zone line when any existing line
# touches that zone (negations included), so a later seed line cannot flip
# a user negation; brownfield creates the full text, appends the missing
# lines beside an effective .lock line without --overwrite, repairs a
# lock-less file through the same helper when forced, and reports a
# zone-not-ignored advisory when the withheld zone seed leaves the file
# with nothing but negations under that zone.
# Stage-advance add guard (each leg drops the seeded zone lines first, so
# the guard is under test, not the seed): untracked cache/logs files stay
# out of the advance commit while tracked zone files keep flowing, the
# tracked re-add carries the spawn baseline, and a git that rejects
# exclusion pathspecs keeps the plain per-path sweep as the floor.
# Env: GOS (CLI path), GOS_ROOT, TESTBASE (sandbox base), assert helpers sourced by runner
T143_DIR=""

t143_setup() {
  T143_DIR="$TESTBASE/test-$(date +%s)-$RANDOM-t143"
  mkdir -p "$T143_DIR" || exit 1
  cd "$T143_DIR" || exit 1
}

t143_repo() {  # fresh git repo with one empty commit at $T143_DIR/<name>
  mkdir -p "$T143_DIR/$1"
  git init -q -b main "$T143_DIR/$1" || exit 1
  git -C "$T143_DIR/$1" commit -q --allow-empty -m t143-seed || exit 1
}

t143_bf() {  # t143_bf <repo> [args...] -> stdout ONLY in $OUT (stderr to file), rc in $RC
  local repo="$1"; shift
  OUT=$( cd "$T143_DIR/$repo" && node "$GOS" brownfield "$@" 2>"$T143_DIR/stderr.txt" ); RC=$?
}

t143_bf_human() {  # t143_bf_human <repo> [args...] -> human output in $OUT, rc in $RC
  local repo="$1"; shift
  OUT=$( cd "$T143_DIR/$repo" && node "$GOS" brownfield "$@" 2>&1 ); RC=$?
}

t143_init() {  # t143_init <repo> [args...] -> output in $OUT, rc in $RC
  local repo="$1"; shift
  OUT=$( cd "$T143_DIR/$repo" && node "$GOS" init "$@" 2>&1 ); RC=$?
}

t143_row() {  # t143_row <json> <asset> <field> — print a row field (lists as JSON)
  printf '%s' "$1" | python3 -c "
import json,sys
d=json.loads(sys.stdin.read())
r=[x for x in d['assets'] if x['asset']=='''$2'''][0]
v=r.get('''$3''')
print(v if not isinstance(v,(list,dict)) else json.dumps(v))"
}

t143_has() {  # t143_has <json> <asset> <field> — True when the row carries the field
  printf '%s' "$1" | python3 -c "
import json,sys
d=json.loads(sys.stdin.read())
r=[x for x in d['assets'] if x['asset']=='''$2'''][0]
print('''$3''' in r)"
}

t143_count() { grep -cxF -- "$1" "$2" 2>/dev/null || true; }   # exact-line count in a file

t143_lines() { printf '%s\n' "$@"; }   # expected multi-line text, newline-safe under \$(...)

t143_commit() {  # t143_commit <repo> [args...] -> output in $OUT, rc in $RC
  local repo="$1"; shift
  OUT=$( cd "$T143_DIR/$repo" && node "$GOS" commit "$@" 2>&1 ); RC=$?
}

t143_unseed_zones() {  # t143_unseed_zones <repo> — drop the seeded cache/logs lines from the sandbox ignore file
  local gi="$T143_DIR/$1/.gos/.gitignore"
  grep -vxF -e 'cache/**' -e 'logs/**' "$gi" > "$gi.unseed" || true
  mv "$gi.unseed" "$gi"
}

t143_track_zone() {  # t143_track_zone <repo> <zone-relative-path> <content> — force-track one zone file in its own commit
  mkdir -p "$(dirname "$T143_DIR/$1/$2")"
  printf '%s\n' "$3" > "$T143_DIR/$1/$2"
  git -C "$T143_DIR/$1" add -f "$2" && git -C "$T143_DIR/$1" commit -q -m "seed $2"
}

t143_git() { git -C "$T143_DIR/$1" "${@:2}" 2>/dev/null; }   # git inside one sandbox repo, stderr dropped

t143_spawn_commit() {  # t143_spawn_commit <repo> <dirty-baseline-json> -> output in $OUT, rc in $RC
  # The dirty baseline rides a marker session only; cmdCommit is driven directly so the leg stays on the add sweep.
  local repo="$1" baseline="$2"
  OUT=$( cd "$T143_DIR/$repo" && GOS_AUTO_SPAWNED=1 GOS_AUTO_DIRTY_BASELINE="$baseline" node -e "
    const commit = require(process.env.GOS_ROOT + '/bin/lib/task/commit.cjs');
    commit.cmdCommit(['intent'], {});
  " 2>&1 ); RC=$?
}

t143_teardown() { cd "$TESTBASE" >/dev/null 2>&1; rm -rf "$T143_DIR"; }

t143_setup
trap 't143_teardown' EXIT
PASS=0; FAIL=0
echo "--- T143: cache zone guard (seed legs: gitignore lines from init + brownfield; add-guard legs: advance commit vs the zones) ---"
FULL="$(t143_lines '.lock' 'cache/**' 'logs/**')"

# --- S1: append helper (pure function) ---
OUT=$(node -e "
const g=require('$GOS_ROOT/bin/lib/ops/gitseed.cjs');
const bad=[];
const eq=(a,b,m)=>{ if(a!==b) bad.push(m+': '+JSON.stringify(a)); };
const full='.lock\ncache/**\nlogs/**\n';
eq(g.seedGitignoreLines(''), full, 'empty body gets the full seed');
eq(g.seedGitignoreLines(full), full, 'complete file is returned unchanged');
eq(g.seedGitignoreLines('.lock\n'), full, 'lock-only body gains both zone lines');
eq(g.seedGitignoreLines('*.lock\n'), '*.lock\ncache/**\nlogs/**\n', '*.lock counts as the lock line (no .lock duplicate)');
eq(g.seedGitignoreLines('/.lock\n'), '/.lock\ncache/**\nlogs/**\n', '/.lock counts as the lock line (no .lock duplicate)');
eq(g.seedGitignoreLines('node_modules/'), 'node_modules/\n.lock\ncache/**\nlogs/**\n', 'missing final newline is added before the append');
eq(g.seedGitignoreLines('*.lock\r\n'), '*.lock\r\ncache/**\nlogs/**\n', 'CR-terminated lock line is recognised');
eq(g.seedGitignoreLines('cache/\n'), 'cache/\n.lock\nlogs/**\n', 'bare cache/ counts as touching the zone');
eq(g.seedGitignoreLines('/cache/**\n'), '/cache/**\n.lock\nlogs/**\n', 'anchored cache/** counts as touching the zone');
eq(g.seedGitignoreLines('**/cache/\n'), '**/cache/\n.lock\nlogs/**\n', '**/cache/ counts as touching the zone');
eq(g.seedGitignoreLines('!cache/keep.lock\n'), '!cache/keep.lock\n.lock\nlogs/**\n', 'a negation counts as touching the zone');
eq(g.seedGitignoreLines('!logs/x\n'), '!logs/x\n.lock\ncache/**\n', 'the logs zone is checked on its own');
eq(g.seedGitignoreLines('.gos/cache/\n'), '.gos/cache/\n.lock\ncache/**\nlogs/**\n', 'a line outside the zone does not block the seed');
eq(g.seedGitignoreLines('# cache/**\n'), '# cache/**\n.lock\ncache/**\nlogs/**\n', 'a commented-out line does not touch the zone');
eq(g.seedGitignoreLines('.lock\ncache/**\n'), '.lock\ncache/**\nlogs/**\n', 'only the missing zone line is appended');
if(bad.length){console.log('T143-FAIL '+bad.join(' | '));process.exit(1);}
console.log('T143-OK');
" 2>&1)
assert_contains "S1a seedGitignoreLines appends only missing lines, never beside a zone-touching line" "T143-OK" "$OUT"
OUT=$(node -e "
const g=require('$GOS_ROOT/bin/lib/ops/gitseed.cjs');
const bad=[];
const t=(c,m)=>{ if(!c) bad.push(m); };
t(g.gitignoreHasLock('.lock\n'),'literal .lock is an effective lock line');
t(g.gitignoreHasLock('# .lock\n*.lock\n'),'*.lock is an effective lock line');
t(!g.gitignoreHasLock('# .lock\ncache/**\n'),'commented .lock is not a lock line');
t(g.gitignoreZoneLines('!cache/keep.lock\n','cache').join()==='!cache/keep.lock','negation is a zone-touching line');
t(g.gitignoreZoneLines('!cache/keep.lock\n','cache').length===1,'zone lines come back as a list');
t(g.gitignoreZoneLines('!logs/keep\n','cache').length===0,'logs line does not touch the cache zone');
t(g.gitignoreZoneLines('cache/**\n!cache/keep.lock\n','cache').length===2,'exclusion and negation both touch the zone');
t(JSON.stringify(g.GOSIGNORE_SEED_LINES)===JSON.stringify(['.lock','cache/**','logs/**']),'seed lines are the three frozen entries');
t(g.GOSIGNORE_SEED_TEXT==='.lock\ncache/**\nlogs/**\n','seed text is the newline-terminated seed lines');
t(!g.GOSIGNORE_SEED_LINES.some((l)=>/^cache\/$|^logs\/$/.test(l)),'no bare directory exclusion in the seed');
if(bad.length){console.log('T143-FAIL '+bad.join(' | '));process.exit(1);}
console.log('T143-OK');
" 2>&1)
assert_contains "S1b lock/zone predicates and the frozen seed constants" "T143-OK" "$OUT"

# --- S2: fresh init writes the three lines (absent file) and never stages them ---
t143_repo fresh
t143_init fresh 1 "t143 fresh init"
assert_exit "S2a fresh init exits 0" 0 "$RC"
assert_file "S2b init creates .gos/.gitignore" "$T143_DIR/fresh/.gos/.gitignore"
assert_eq "S2c fresh init writes exactly the three seed lines" "$FULL" "$(cat "$T143_DIR/fresh/.gos/.gitignore")"
assert_contains "S2d init output names the seeded ignore file" "seeded .gos/.gitignore" "$OUT"
for p in .gos/cache/x.json .gos/logs/y.log .gos/.lock; do
  git -C "$T143_DIR/fresh" check-ignore -q "$p"; assert_exit "S2e git ignores $p after init" 0 "$?"
done
assert_eq "S2f init never stages the ignore file" "" "$(git -C "$T143_DIR/fresh" diff --cached --name-only -- .gos/.gitignore)"
cp "$T143_DIR/fresh/.gos/.gitignore" "$T143_DIR/fresh.before"
t143_init fresh --force 1 "t143 re-init"
assert_exit "S2g re-init with --force exits 0" 0 "$RC"
cmp -s "$T143_DIR/fresh.before" "$T143_DIR/fresh/.gos/.gitignore"; assert_exit "S2h re-init leaves a complete ignore file byte-identical (no duplicate lines)" 0 "$?"
assert_eq "S2i re-init does not announce a seed for a complete file" "" "$(printf '%s\n' "$OUT" | grep 'gitignore' || true)"

# --- S3: init on an existing lock-only file appends the zone lines ---
t143_repo lockonly
mkdir -p "$T143_DIR/lockonly/.gos"
printf '.lock\n' > "$T143_DIR/lockonly/.gos/.gitignore"
t143_init lockonly 1 "t143 lock-only init"
assert_exit "S3a init beside a lock-only ignore file exits 0" 0 "$RC"
assert_eq "S3b init keeps .lock and appends both zone lines" "$FULL" "$(cat "$T143_DIR/lockonly/.gos/.gitignore")"

# --- S4: brownfield create path writes all three lines ---
t143_repo bfcreate
t143_bf bfcreate --json
assert_exit "S4a brownfield on a fresh repo exits 0" 0 "$RC"
assert_eq "S4b .gos/.gitignore row created" "created" "$(t143_row "$OUT" .gos/.gitignore status)"
assert_eq "S4b2 created file carries no advisory field" "False" "$(t143_has "$OUT" .gos/.gitignore advisories)"
assert_eq "S4c brownfield writes exactly the three seed lines" "$FULL" "$(cat "$T143_DIR/bfcreate/.gos/.gitignore")"
for p in .gos/cache/x.json .gos/logs/y.log .gos/.lock; do
  git -C "$T143_DIR/bfcreate" check-ignore -q "$p"; assert_exit "S4d git ignores $p after brownfield" 0 "$?"
done
cp "$T143_DIR/bfcreate/.gos/.gitignore" "$T143_DIR/bfcreate.before"
t143_bf bfcreate --json
assert_eq "S4e re-run reports kept_identical for the complete file" "kept_identical" "$(t143_row "$OUT" .gos/.gitignore status)"
cmp -s "$T143_DIR/bfcreate.before" "$T143_DIR/bfcreate/.gos/.gitignore"; assert_exit "S4f re-run leaves the file byte-identical" 0 "$?"

# --- S5: lock-only file gains the zone lines on a plain (non-forced) brownfield run ---
t143_repo locknote
mkdir -p "$T143_DIR/locknote/.gos"
printf '.lock\n# user note\n' > "$T143_DIR/locknote/.gos/.gitignore"
t143_bf locknote --json
assert_exit "S5a brownfield beside a lock-only ignore file exits 0" 0 "$RC"
assert_eq "S5b .gos/.gitignore row created (appended)" "created" "$(t143_row "$OUT" .gos/.gitignore status)"
assert_eq "S5b2 plain append carries no advisory field" "False" "$(t143_has "$OUT" .gos/.gitignore advisories)"
assert_eq "S5c user lines stay first, zone lines follow" "$(t143_lines '.lock' '# user note' 'cache/**' 'logs/**')" "$(cat "$T143_DIR/locknote/.gos/.gitignore")"
assert_eq "S5d .lock line intact" "1" "$(t143_count '.lock' "$T143_DIR/locknote/.gos/.gitignore")"
cmp -s <(printf '.lock\n# user note\n') "$T143_DIR/locknote/.gos/.gitignore.gos-bak"; assert_exit "S5e engine backup holds the user's original bytes" 0 "$?"
assert_eq "S5f no override entry for a plain append" "" "$(printf '%s' "$OUT" | python3 -c "
import json,sys
d=json.loads(sys.stdin.read())
print(' '.join(e['asset'] for e in d.get('overrides',[]) if e['asset']=='.gos/.gitignore'))")"
cp "$T143_DIR/locknote/.gos/.gitignore" "$T143_DIR/locknote.before"
t143_bf locknote --json
assert_eq "S5g second run reports kept_identical" "kept_identical" "$(t143_row "$OUT" .gos/.gitignore status)"
cmp -s "$T143_DIR/locknote.before" "$T143_DIR/locknote/.gos/.gitignore"; assert_exit "S5h second run leaves the file byte-identical" 0 "$?"

# --- S6: a user negation keeps its line and blocks the zone seed ---
t143_repo negation
mkdir -p "$T143_DIR/negation/.gos"
printf '.lock\n!cache/keep.lock\n' > "$T143_DIR/negation/.gos/.gitignore"
t143_bf negation --json
assert_exit "S6a brownfield beside a zone negation exits 0" 0 "$RC"
assert_eq "S6b negation line kept, cache seed withheld, logs seed appended" "$(t143_lines '.lock' '!cache/keep.lock' 'logs/**')" "$(cat "$T143_DIR/negation/.gos/.gitignore")"
assert_eq "S6c no cache/** line lands" "0" "$(t143_count 'cache/**' "$T143_DIR/negation/.gos/.gitignore")"
assert_contains "S6d row carries the cache-zone advisory" "cache zone not ignored" "$(t143_row "$OUT" .gos/.gitignore advisories)"
assert_eq "S6d2 the advisory field is present" "True" "$(t143_has "$OUT" .gos/.gitignore advisories)"
assert_eq "S6d3 exactly one advisory (cache only)" "1" "$(t143_row "$OUT" .gos/.gitignore advisories | python3 -c 'import json,sys; print(len(json.load(sys.stdin)))')"
t143_bf_human negation
assert_contains "S6e human report prints the cache-zone advisory" "cache zone not ignored" "$OUT"
assert_eq "S6f logs zone got its line, so no logs advisory" "" "$(printf '%s\n' "$OUT" | grep 'logs zone not ignored' || true)"

# --- S7: no advisory when the file's own non-negation line already excludes the zone ---
t143_repo covered
mkdir -p "$T143_DIR/covered/.gos"
printf '.lock\ncache/\n!cache/keep.lock\n' > "$T143_DIR/covered/.gos/.gitignore"
t143_bf_human covered
assert_exit "S7a brownfield beside a user-managed zone exits 0" 0 "$RC"
assert_eq "S7b no advisory when a non-negation line under the zone exists" "" "$(printf '%s\n' "$OUT" | grep 'zone not ignored' || true)"
assert_eq "S7c the user's zone lines are kept and the cache seed still withheld" "$(t143_lines '.lock' 'cache/' '!cache/keep.lock' 'logs/**')" "$(cat "$T143_DIR/covered/.gos/.gitignore")"

# --- S8: lock-less repair (forced) goes through the same helper ---
t143_repo nolock
mkdir -p "$T143_DIR/nolock/.gos"
printf 'node_modules/\n' > "$T143_DIR/nolock/.gos/.gitignore"
t143_bf nolock --json
assert_eq "S8a unforced run keeps a lock-less file as kept_conflict" "kept_conflict" "$(t143_row "$OUT" .gos/.gitignore status)"
cmp -s <(printf 'node_modules/\n') "$T143_DIR/nolock/.gos/.gitignore"; assert_exit "S8b unforced run leaves the file byte-identical" 0 "$?"
t143_bf nolock --overwrite
assert_exit "S8c forced run exits 0" 0 "$RC"
assert_eq "S8d forced repair appends lock and both zone lines after the user line" "$(t143_lines 'node_modules/' '.lock' 'cache/**' 'logs/**')" "$(cat "$T143_DIR/nolock/.gos/.gitignore")"
cmp -s <(printf 'node_modules/\n') "$T143_DIR/nolock/.gos/.gitignore.gos-bak"; assert_exit "S8e engine backup holds the user's original bytes" 0 "$?"

# --- S9: single source — the seed lines are not restated in brownfield.cjs or init.cjs ---
assert_eq "S9a seed lines live in gitseed.cjs only" "" "$(grep -n "'cache/\*\*'\|\"cache/\*\*\"" "$GOS_ROOT/bin/lib/ops/brownfield.cjs" "$GOS_ROOT/bin/lib/task/init.cjs" || true)"
grep -n "cache/\*\*" "$GOS_ROOT/bin/lib/ops/gitseed.cjs" >/dev/null; assert_exit "S9b gitseed.cjs carries the cache zone seed line" 0 "$?"

# --- S10: add guard — untracked zone files stay out of the advance commit, the rest of .gos/ lands ---
t143_repo guard-untracked
t143_init guard-untracked 1 "t143 untracked zone guard"
assert_exit "S10a init exits 0" 0 "$RC"
t143_unseed_zones guard-untracked
assert_eq "S10b zone seed lines removed (only the lock line stays)" ".lock" "$(cat "$T143_DIR/guard-untracked/.gos/.gitignore")"
git -C "$T143_DIR/guard-untracked" check-ignore -q .gos/cache/x.json; assert_exit "S10c precondition: an untracked zone file is no longer ignored" 1 "$?"
mkdir -p "$T143_DIR/guard-untracked/.gos/cache" "$T143_DIR/guard-untracked/.gos/logs"
printf '{}\n' > "$T143_DIR/guard-untracked/.gos/cache/x.json"
printf 'line\n' > "$T143_DIR/guard-untracked/.gos/logs/y.log"
t143_commit guard-untracked intent
assert_exit "S10d commit intent exits 0 beside untracked zone files" 0 "$RC"
assert_contains "S10e the advance commit landed" "Committed INTENT" "$OUT"
assert_eq "S10f untracked .gos/cache files stay out of the index" "" "$(t143_git guard-untracked ls-files .gos/cache)"
assert_eq "S10g untracked .gos/logs files stay out of the index" "" "$(t143_git guard-untracked ls-files .gos/logs)"
assert_eq "S10h .gos/state.json and .gos/.gitignore are committed" "$(t143_lines .gos/.gitignore .gos/state.json)" "$(t143_git guard-untracked ls-tree -r --name-only HEAD -- .gos/state.json .gos/.gitignore)"
assert_eq "S10i the committed ignore file is the unseeded one" ".lock" "$(t143_git guard-untracked show HEAD:.gos/.gitignore)"

# --- S11: tracked zone files keep flowing — modification and removal, with the sibling zone absent ---
t143_repo guard-tracked
t143_init guard-tracked 1 "t143 tracked zone guard"
assert_exit "S11a init exits 0" 0 "$RC"
t143_unseed_zones guard-tracked
t143_track_zone guard-tracked .gos/cache/keep.lock '{"v":1}'
t143_track_zone guard-tracked .gos/cache/gone.tmp 'gone'
printf '{"v":2}\n' > "$T143_DIR/guard-tracked/.gos/cache/keep.lock"
rm "$T143_DIR/guard-tracked/.gos/cache/gone.tmp"
assert_eq "S11b precondition: .gos/logs is absent beside the tracked cache files" "" "$(ls -d "$T143_DIR/guard-tracked/.gos/logs" 2>/dev/null)"
t143_commit guard-tracked intent
assert_exit "S11c commit intent exits 0 beside modified tracked zone files" 0 "$RC"
assert_eq "S11d the tracked cache modification lands in the advance commit" '{"v":2}' "$(t143_git guard-tracked show HEAD:.gos/cache/keep.lock)"
assert_eq "S11e the removed tracked zone file leaves the advance commit" "" "$(t143_git guard-tracked ls-tree -r --name-only HEAD -- .gos/cache/gone.tmp)"
assert_eq "S11f exactly the tracked cache file is committed under the zones" ".gos/cache/keep.lock" "$(t143_git guard-tracked ls-tree -r --name-only HEAD -- .gos/cache .gos/logs)"

# --- S12: the tracked re-add carries the spawn baseline — a foreign dirty tracked zone file stays out ---
t143_repo guard-baseline
t143_init guard-baseline 1 "t143 baseline zone guard"
assert_exit "S12a init exits 0" 0 "$RC"
t143_unseed_zones guard-baseline
t143_track_zone guard-baseline .gos/cache/foreign.json '{"v":1}'
t143_track_zone guard-baseline .gos/cache/mine.lock '{"v":1}'
printf '{"v":2}\n' > "$T143_DIR/guard-baseline/.gos/cache/foreign.json"
printf '{"v":2}\n' > "$T143_DIR/guard-baseline/.gos/cache/mine.lock"
t143_spawn_commit guard-baseline '[".gos/cache/foreign.json"]'
assert_exit "S12b marker-session advance exits 0" 0 "$RC"
assert_contains "S12c the spawn baseline guard is active" "spawn baseline guard" "$OUT"
assert_eq "S12d the foreign dirty tracked zone file stays out of the commit" '{"v":1}' "$(t143_git guard-baseline show HEAD:.gos/cache/foreign.json)"
assert_eq "S12e the foreign file stays dirty in the worktree" " M .gos/cache/foreign.json" "$(t143_git guard-baseline status --porcelain -- .gos/cache/foreign.json)"
assert_eq "S12f the own tracked zone modification still lands" '{"v":2}' "$(t143_git guard-baseline show HEAD:.gos/cache/mine.lock)"

# --- S13: a git that rejects exclusion pathspecs keeps the plain per-path sweep as the floor ---
T143_REAL_GIT="$(command -v git)"
export T143_REAL_GIT
mkdir -p "$T143_DIR/shim"
cat > "$T143_DIR/shim/git" <<'T143SHIM'
#!/bin/sh
for a in "$@"; do
  case "$a" in ':(exclude)'*) echo "fatal: pathspec magic unsupported by this git (T143 shim)" >&2; exit 128 ;; esac
done
exec "$T143_REAL_GIT" "$@"
T143SHIM
chmod +x "$T143_DIR/shim/git"
t143_repo guard-fallback
t143_init guard-fallback 1 "t143 fallback zone guard"
assert_exit "S13a init exits 0" 0 "$RC"
t143_unseed_zones guard-fallback
t143_track_zone guard-fallback .gos/cache/keep.lock '{"v":1}'
printf '{"v":2}\n' > "$T143_DIR/guard-fallback/.gos/cache/keep.lock"
printf '{}\n' > "$T143_DIR/guard-fallback/.gos/cache/x.json"
OUT=$( cd "$T143_DIR/guard-fallback" && PATH="$T143_DIR/shim:$PATH" node "$GOS" commit intent 2>&1 ); RC=$?
assert_exit "S13b commit intent exits 0 on a git that rejects exclusion pathspecs" 0 "$RC"
assert_eq "S13c the tracked zone modification lands in the advance commit" '{"v":2}' "$(t143_git guard-fallback show HEAD:.gos/cache/keep.lock)"
assert_eq "S13d the plain per-path sweep ran: the untracked zone file is swept in (floor)" ".gos/cache/x.json" "$(t143_git guard-fallback ls-tree -r --name-only HEAD -- .gos/cache/x.json)"
assert_eq "S13e .gos/state.json is committed" ".gos/state.json" "$(t143_git guard-fallback ls-tree -r --name-only HEAD -- .gos/state.json)"
unset T143_REAL_GIT

t143_teardown
echo "--- T143 done ---"
