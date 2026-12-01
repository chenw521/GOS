#!/usr/bin/env bash
# gos-map:fn bin/lib/task/commit.cjs#fn:cmdCommit
# gos-map:cmd commit
# commit generator guard bundle + ADD_PATHS expansion + landed-branch guard
# Cases: A=empty-commit guard (duplicate run) B=CJK subject guard
#        C=--subject english escape hatch D=git-failure state rollback
#        E=ADD_PATHS static assertions F=no --allow-empty
#        L=landed-branch commit guard (L1 ship wording at Lv3
#          L2 verify wording at Lv2 L3 DONE without completed_at
#          L4 DONE with completed_at L5 squash-merged refused
#          L6 fresh unrecorded auto/<task-id> passes L7 fresh hand-named passes
#          L8 recorded branch moved past its claim tip, all contained, refused
#          L9 pinned develop base decides L10 unknown verdict warns and passes
#          L11 no network verb in the injected runner L12 refreeze still legal)
T51_DIR=""

t51_setup() {
  T51_DIR="$TESTBASE/test-$(date +%s)-$RANDOM-t51"
  mkdir -p "$T51_DIR" && cd "$T51_DIR" || exit 1
}

t51_teardown() { cd "$TESTBASE" >/dev/null 2>&1; rm -rf "$T51_DIR"; }

t51_state_field() { python3 -c "import json;print(json.load(open('.gos/state.json'))['$1'])" 2>/dev/null; }
t51_state_sha() { sha256sum .gos/state.json 2>/dev/null | cut -d' ' -f1; }

t51_setup
trap 't51_teardown' EXIT
PASS=0; FAIL=0
echo "--- T51: commit guard bundle + ADD_PATHS ---"

# --- A: duplicate run with a fully settled worktree → exit 1, HEAD and stage frozen ---
t51_setup
git init -q . && git commit -q --allow-empty -m root
node "$GOS" init 1 "t51 dup run" >/dev/null 2>&1
node "$GOS" commit intent >/dev/null 2>&1
git add -A && git commit -q -m settle
HEAD_A0=$(git rev-parse HEAD); SHA_A0=$(t51_state_sha); STAGE_A0=$(t51_state_field current_stage)
set +e; AOUT=$(node "$GOS" commit intent 2>&1); ARC=$?; set -e
assert_exit "A1 no changes → exit 1" 1 "$ARC"
assert_contains "A2 error says no changes to commit" "no changes to commit" "$AOUT"
assert_eq "A3 HEAD unchanged" "$HEAD_A0" "$(git rev-parse HEAD)"
assert_eq "A4 state.stage unchanged" "$STAGE_A0" "$(t51_state_field current_stage)"
assert_eq "A5 state file untouched (byte-identical)" "$SHA_A0" "$(t51_state_sha)"

# --- B: CJK intent summary without --subject → exit 1, no state advance ---
t51_teardown; t51_setup
git init -q . && git commit -q --allow-empty -m root
node "$GOS" init 1 "中文意图空壳提交回归" >/dev/null 2>&1
HEAD_B0=$(git rev-parse HEAD); SHA_B0=$(t51_state_sha); STAGE_B0=$(t51_state_field current_stage)
set +e; BOUT=$(node "$GOS" commit intent 2>&1); BRC=$?; set -e
assert_exit "B1 CJK subject without --subject → exit 1" 1 "$BRC"
assert_contains "B2 error suggests --subject escape hatch" '\-\-subject' "$BOUT"
assert_eq "B3 HEAD unchanged" "$HEAD_B0" "$(git rev-parse HEAD)"
assert_eq "B4 state.stage not advanced" "$STAGE_B0" "$(t51_state_field current_stage)"
assert_eq "B5 state file untouched" "$SHA_B0" "$(t51_state_sha)"

# --- C: --subject english escape hatch succeeds (english intent: boundary
# forbids CJK state content once the store is tracked by the commit flip) ---
t51_teardown; t51_setup
git init -q . && git commit -q --allow-empty -m root
node "$GOS" init 1 "english intent escape hatch t51" >/dev/null 2>&1
HEAD_C0=$(git rev-parse HEAD); STAGE_C0=$(t51_state_field current_stage)
set +e; COUT=$(node "$GOS" commit intent --subject "english escape subject t51" 2>&1); CRC=$?; set -e
assert_exit "C1 --subject english → exit 0" 0 "$CRC"
if [ "$(git rev-parse HEAD)" != "$HEAD_C0" ]; then
  echo "  ✓ C2 HEAD advanced (real commit created)"; PASS=$((PASS+1))
else
  echo "  ✗ C2 HEAD did not advance"; FAIL=$((FAIL+1))
fi
assert_contains "C3 commit subject uses the explicit english text" "english escape subject t51" "$(git log -1 --format=%s)"
if [ "$(t51_state_field current_stage)" != "$STAGE_C0" ]; then
  echo "  ✓ C4 state.stage advanced"; PASS=$((PASS+1))
else
  echo "  ✗ C4 state.stage stuck at $STAGE_C0"; FAIL=$((FAIL+1))
fi

# --- D: git commit failure (pre-commit hook) → exit 1 + state write rolled back ---
t51_teardown; t51_setup
git init -q . && git commit -q --allow-empty -m root
printf '#!/bin/sh\nexit 1\n' > .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit
node "$GOS" init 1 "t51 rollback probe" >/dev/null 2>&1
HEAD_D0=$(git rev-parse HEAD); SHA_D0=$(t51_state_sha); STAGE_D0=$(t51_state_field current_stage)
set +e; DOUT=$(node "$GOS" commit intent 2>&1); DRC=$?; set -e
assert_exit "D1 git failure → exit 1 (no silent advance)" 1 "$DRC"
assert_contains "D2 rollback announced" "rolled back" "$DOUT"
assert_eq "D3 HEAD unchanged" "$HEAD_D0" "$(git rev-parse HEAD)"
assert_eq "D4 state.stage not advanced" "$STAGE_D0" "$(t51_state_field current_stage)"
assert_eq "D5 state file restored to pre-run bytes" "$SHA_D0" "$(t51_state_sha)"

# --- E: ADD_PATHS contains the five new entries (static) ---
for p in '.github/' 'CHANGELOG.md' '.changes.md' 'hooks/' 'scripts/'; do
  if grep -qF "'$p'" "$GOS_ROOT/bin/lib/task/commit.cjs"; then
    echo "  ✓ E ADD_PATHS has $p"; PASS=$((PASS+1))
  else
    echo "  ✗ E ADD_PATHS missing $p"; FAIL=$((FAIL+1))
  fi
done

# --- F: --allow-empty confined to the single stage-advance exemption site (static) ---
N_EMPTY=$(grep -c 'allow-empty' "$GOS_ROOT/bin/lib/task/commit.cjs" || true)
assert_eq "F1 allow-empty occurrences = 1 (stage-advance exemption only)" "1" "$N_EMPTY"
N_EXEMPT=$(grep -c "const advancing" "$GOS_ROOT/bin/lib/task/commit.cjs" || true)
assert_eq "F2 exemption keyed on current-stage match" "1" "$N_EXEMPT"

# --- M: unreadable global gitconfig must not flip the repo probe — the
# sandbox masks ~/.gitconfig and bare git dies fatal on it; commit still lands ---
t51_setup
git init -q . && git commit -q --allow-empty -m root
printf '.gos/state.json\n.gos/.lock\n.gos/cache/\n' > .gitignore
git add .gitignore && git commit -q -m ignore
export GIT_AUTHOR_NAME=t51 GIT_AUTHOR_EMAIL=t51@invalid GIT_COMMITTER_NAME=t51 GIT_COMMITTER_EMAIL=t51@invalid
node "$GOS" init 1 "t51 masked gitconfig" >/dev/null 2>&1
MH="$T51_DIR/mhome"; mkdir -p "$MH"; : > "$MH/.gitconfig"; chmod 000 "$MH/.gitconfig"
set +e; MOUT=$(HOME="$MH" node "$GOS" commit intent 2>&1); MRC=$?; set -e
assert_exit "M1 advance succeeds despite unreadable ~/.gitconfig" 0 "$MRC"
if echo "$MOUT" | grep -q "not a git repo"; then assert_contains "M2 no silent skip" "never-present" "not-a-git-repo-skip"; else assert_eq "M2 no silent skip" "0" "0"; fi
assert_contains "M3 stage advanced" "BUILD" "$(t51_state_field current_stage)"
N_ISO=$(grep -c "GIT_CONFIG_GLOBAL" "$GOS_ROOT/bin/lib/task/commit.cjs" || true)
if [ "$N_ISO" -lt 1 ]; then assert_eq "M4 commit isolates git from global config (sandbox EACCES fatal guard)" "1+" "0"; else assert_eq "M4 commit isolates git from global config (sandbox EACCES fatal guard)" "0" "0"; fi
t51_teardown; t51_setup

# --- G: stage-advance exemption — clean-tree FIRST advance succeeds, duplicate blocked ---
t51_setup
git init -q . && git commit -q --allow-empty -m root
printf '.gos/state.json\n.gos/.lock\n.gos/cache/\n' > .gitignore
git add .gitignore && git commit -q -m ignore
node "$GOS" init 1 "t51 advance" >/dev/null 2>&1
set +e; GOUT=$(node "$GOS" commit intent 2>&1); GRC=$?; set -e
assert_exit "G1 clean-tree first advance commit succeeds" 0 "$GRC"
assert_contains "G2 stage advanced past INTENT (Lv1 flow)" "BUILD" "$(t51_state_field current_stage)"
HEAD_G0=$(git rev-parse HEAD)
set +e; GOUT2=$(node "$GOS" commit intent 2>&1); GRC2=$?; set -e
assert_exit "G3 duplicate advance after progress → exit 1" 1 "$GRC2"
assert_contains "G4 duplicate says no changes to commit" "no changes to commit" "$GOUT2"
assert_eq "G5 HEAD unchanged by duplicate" "$HEAD_G0" "$(git rev-parse HEAD)"
t51_teardown; t51_setup

# --- H: advance write ordering — one `commit think` carries its own advance;
# a same-stage re-run is refused instead of sweeping residue into a duplicate ---
t51_teardown; t51_setup
git init -q . && git commit -q --allow-empty -m root
node "$GOS" init 2 "t51 advance ordering" >/dev/null 2>&1
HSP=$(python3 -c "import json;print(json.load(open('.gos/state.json'))['spec_path'])")
mkdir -p "$(dirname "$HSP")"; printf '# Spec\n\nminimal ordering spec\n' > "$HSP"
node "$GOS" approve think >/dev/null 2>&1
HRC=0; node "$GOS" commit think >/dev/null 2>&1 || HRC=$?
assert_exit "H1 commit think exits 0" 0 "$HRC"
HS=$(git show HEAD:.gos/state.json | python3 -c "import json,sys;s=json.load(sys.stdin);print('%s|%s' % (s.get('current_stage'), ','.join(s.get('completed_stages',[]))))")
assert_contains "H2 advance rides in its own commit (destination past THINK, INTENT backfilled)" "BUILD|INTENT,THINK" "$HS"
HN=$(git status --porcelain -- .gos/state.json | wc -l | tr -d ' ')
assert_eq "H3 no dirty state residue after the advance commit" "0" "$HN"
H0=$(git rev-list --count HEAD)
set +e; node "$GOS" commit think >/dev/null 2>&1; HRC2=$?; set -e
assert_exit "H4 same-stage re-run (settled advance) → exit 1" 1 "$HRC2"
assert_eq "H5 no duplicate advance commit" "$H0" "$(git rev-list --count HEAD)"
t51_teardown

# --- J: destination derives from the committed stage; multi-stage jumps are
# refused by adjacency (a jump would strand the skipped stages' artifacts) ---
t51_setup
git init -q . && git commit -q --allow-empty -m root
node "$GOS" init 2 "t51 destination" >/dev/null 2>&1
JSP=$(python3 -c "import json;print(json.load(open('.gos/state.json'))['spec_path'])")
mkdir -p "$(dirname "$JSP")"; printf '# Spec\n\nminimal destination spec\n' > "$JSP"
node "$GOS" approve think >/dev/null 2>&1
set +e; node "$GOS" commit verify >/dev/null 2>&1; JRC=$?; set -e
assert_exit "J1 multi-stage jump (verify from INTENT) refused" 1 "$JRC"
JS=$(git show HEAD:.gos/state.json 2>/dev/null | python3 -c "import json,sys;s=json.load(sys.stdin);print(s.get('current_stage'))" 2>/dev/null || echo none)
assert_eq "J2 refused jump leaves current_stage untouched" "INTENT" "$(t51_state_field current_stage)"
JRC2=0; node "$GOS" commit think >/dev/null 2>&1 || JRC2=$?
assert_exit "J3 adjacent commit think succeeds" 0 "$JRC2"
JS2=$(git show HEAD:.gos/state.json | python3 -c "import json,sys;s=json.load(sys.stdin);print('%s|%s' % (s.get('current_stage'), ','.join(s.get('completed_stages',[]))))")
assert_contains "J4 destination is past the committed stage with backfill" "BUILD|INTENT,THINK" "$JS2"
t51_teardown

# ===== L: landed-branch commit guard =====
# cmdCommit is driven from a node heredoc with deps.gitRunner injected (the
# recording runner writes every argv it sees to ./guard-verbs.json); the
# fixture repos sit under per-case sandbox HOME + XDG_DATA_HOME so a fetch
# pin written for one case never leaks into another.

t51_setup

t51_case() { # $1=name -- sandbox HOME + XDG_DATA_HOME + repo on main
  T51_CASE="$T51_DIR/g-$1"
  mkdir -p "$T51_CASE/home" "$T51_CASE/xdg" "$T51_CASE/repo"
  export HOME="$T51_CASE/home"
  export XDG_DATA_HOME="$T51_CASE/xdg"
  cd "$T51_CASE/repo" || exit 1
  git init -q -b main .
  git commit -q --allow-empty -m A
  printf '.gos/state.json\n.gos/.lock\n.gos/cache/\n' > .gitignore
  git add .gitignore && git commit -q -m gi
}

t51_record_branch() { # $1=encoded-name $2=tip-or-null $3=base-or-null $4=baseTip-or-null
  node -e '
    const fs = require("fs");
    const p = ".gos/state.json";
    const s = JSON.parse(fs.readFileSync(p, "utf8"));
    const v = (x) => (x === "null" ? null : x);
    s.work_branch = { name: process.argv[1], tip: v(process.argv[2]), mode: "claimed", base: v(process.argv[3]), baseTip: v(process.argv[4]) };
    fs.writeFileSync(p, JSON.stringify(s, null, 2));
  ' "$1" "$2" "$3" "$4"
}

t51_patch_stage() { # $1=current_stage $2=completed_at-or-null
  node -e '
    const fs = require("fs");
    const p = ".gos/state.json";
    const s = JSON.parse(fs.readFileSync(p, "utf8"));
    s.current_stage = process.argv[1];
    if (process.argv[2] !== "null") s.completed_at = process.argv[2];
    fs.writeFileSync(p, JSON.stringify(s, null, 2));
  ' "$1" "$2"
}

t51_landed_branch() { # $1=branch $2=base-branch -- cut $1 from $2, one own
                      # commit at the claim, grow one commit past it, then
                      # ff-merge everything into the base and return to $1:
                      # the tip sits in the base and past its claim-time tip;
                      # leaves T51_CLAIM_TIP / T51_BASE_TIP
  git checkout -q -b "$1" "$2"
  git commit -q --allow-empty -m "$1-claim"
  T51_CLAIM_TIP="$(git rev-parse HEAD)"
  git commit -q --allow-empty -m "$1-tip"
  T51_BASE_TIP="$(git rev-parse "$2")"
  git checkout -q "$2" && git merge -q --ff-only "$1"
  git checkout -q "$1"
}

t51_drive() { # $@... -- run cmdCommit with the recording injected runner
  printf '[]' > guard-verbs.json
  G51_ARGS="$*" node <<'T51DRIVE'
const fs = require('fs');
const { cmdCommit } = require(process.env.GOS_ROOT + '/bin/lib/task/commit.cjs');
const { spawnSync } = require('child_process');
const verbs = [];
const gitRunner = (args) => {
  verbs.push(args.join(' '));
  fs.writeFileSync('guard-verbs.json', JSON.stringify(verbs));
  return spawnSync('git', args, { encoding: 'utf8' });
};
cmdCommit(process.env.G51_ARGS.split(' ').filter(Boolean), { gitRunner });
T51DRIVE
}

t51_write_pin() { # $1=base-branch -- write a fetch pin naming $1
  node -e '
    const delivery = require(process.env.GOS_ROOT + "/bin/lib/ops/auto/delivery.cjs");
    const pin = {
      remote: "origin",
      base: process.argv[1],
      carriedOnRemote: false,
      remoteUrl: "https://example.invalid/gos-t51-pin.git",
      configKeys: {},
      credentialHelper: null,
      hooksSha256: "a".repeat(64),
      pinnedAtIso: new Date().toISOString(),
    };
    const r = delivery.writeFetchPin(pin, process.cwd());
    if (!r.ok) { console.error("pin write failed: " + JSON.stringify(r)); process.exit(1); }
  ' "$1"
}

# --- L1: ship wording row at Lv3, refusal hygiene (state + index frozen) ---
t51_case ship-row
node "$GOS" init 3 "t51 landed ship guard" >/dev/null 2>&1
t51_landed_branch feat/shipguard main
t51_record_branch "feat%2Fshipguard" "$T51_CLAIM_TIP" main "$T51_BASE_TIP"
t51_patch_stage SHIP null
SHA_L1="$(t51_state_sha)"; IDX_L1="$(git diff --cached)"
set +e; LOUT=$(t51_drive ship 2>&1); LRC=$?; set -e
assert_exit "L1 ship on a landed branch exits 4" 4 "$LRC"
assert_contains "L1 marker line present" "gos: branch-landed" "$LOUT"
assert_contains "L1 ship wording row" "ship refused" "$LOUT"
assert_contains "L1 refusal names gos archive" "gos archive" "$LOUT"
assert_eq "L1 state.json byte-identical after refusal" "$SHA_L1" "$(t51_state_sha)"
assert_eq "L1 staged set byte-identical after refusal" "$IDX_L1" "$(git diff --cached)"
VERBS_L1="$(cat guard-verbs.json 2>/dev/null || printf '[]')"
t51_teardown

# --- L2: verify wording row at Lv2 ---
t51_setup; t51_case verify-row
node "$GOS" init 2 "t51 landed verify guard" >/dev/null 2>&1
t51_landed_branch feat/verifyguard main
t51_record_branch "feat%2Fverifyguard" "$T51_CLAIM_TIP" main "$T51_BASE_TIP"
t51_patch_stage VERIFY null
set +e; LOUT=$(t51_drive verify 2>&1); LRC=$?; set -e
assert_exit "L2 verify on a landed branch exits 4" 4 "$LRC"
assert_contains "L2 marker line present" "gos: branch-landed" "$LOUT"
assert_contains "L2 verify wording row" "verify refused" "$LOUT"
t51_teardown

# --- L3: DONE without completed_at names gos archive ---
t51_setup; t51_case done-row
node "$GOS" init 2 "t51 landed done guard" >/dev/null 2>&1
t51_landed_branch feat/doneguard main
t51_record_branch "feat%2Fdoneguard" "$T51_CLAIM_TIP" main "$T51_BASE_TIP"
t51_patch_stage DONE null
set +e; LOUT=$(t51_drive verify 2>&1); LRC=$?; set -e
assert_exit "L3 commit at DONE without completed_at exits 4" 4 "$LRC"
assert_contains "L3 marker line present" "gos: branch-landed" "$LOUT"
assert_contains "L3 DONE wording row" "without completed_at" "$LOUT"
assert_contains "L3 refusal names gos archive" "gos archive" "$LOUT"
t51_teardown

# --- L4: DONE with completed_at names gos branch close --apply ---
t51_setup; t51_case archived-row
node "$GOS" init 2 "t51 landed archived guard" >/dev/null 2>&1
t51_landed_branch feat/archguard main
t51_record_branch "feat%2Farchguard" "$T51_CLAIM_TIP" main "$T51_BASE_TIP"
t51_patch_stage DONE "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
set +e; LOUT=$(t51_drive verify 2>&1); LRC=$?; set -e
assert_exit "L4 commit at DONE with completed_at exits 4" 4 "$LRC"
assert_contains "L4 marker line present" "gos: branch-landed" "$LOUT"
assert_contains "L4 archived wording row" "the task is archived" "$LOUT"
assert_contains "L4 refusal names branch close --apply with the base" "gos branch close --apply --base main" "$LOUT"
t51_teardown

# --- L5: squash-merged branch is refused (tree facts, not ancestry) ---
t51_setup; t51_case squash-row
node "$GOS" init 1 "t51 squash landed guard" >/dev/null 2>&1
git checkout -q -b feat/squashy
echo squash-work > squash.txt && git add squash.txt && git commit -q -m sq-work
SQ_CLAIM="$(git rev-parse HEAD)"
SQ_BASE="$(git rev-parse main)"
git checkout -q main
git merge --squash feat/squashy >/dev/null && git commit -q -m "squash sq-work"
git checkout -q feat/squashy
t51_record_branch "feat%2Fsquashy" "$SQ_CLAIM" main "$SQ_BASE"
set +e; LOUT=$(t51_drive intent 2>&1); LRC=$?; set -e
assert_exit "L5 squash-merged branch refused" 4 "$LRC"
assert_contains "L5 marker line present" "gos: branch-landed" "$LOUT"
t51_teardown

# --- L6: fresh unrecorded auto/<task-id> with no commit passes ---
t51_setup; t51_case fresh-auto
node "$GOS" init 1 "t51 fresh auto branch pass" >/dev/null 2>&1
TID="$(node -e 'const core=require(process.env.GOS_ROOT+"/bin/lib/core/index.cjs");const s=JSON.parse(require("fs").readFileSync(".gos/state.json","utf8"));console.log(core.currentTaskId(s))')"
git checkout -q -b "auto/$TID"
HEAD_L6="$(git rev-parse HEAD)"
set +e; LOUT=$(t51_drive intent 2>&1); LRC=$?; set -e
assert_exit "L6 fresh unrecorded auto/<task-id> passes" 0 "$LRC"
if echo "$LOUT" | grep -q "branch-landed"; then
  echo "  ✗ L6 no refusal marker on a fresh branch"; FAIL=$((FAIL+1))
else
  echo "  ✓ L6 no refusal marker on a fresh branch"; PASS=$((PASS+1))
fi
assert_eq "L6 HEAD advanced (commit created)" "0" "$([ "$(git rev-parse HEAD)" != "$HEAD_L6" ] && echo 0 || echo 1)"
t51_teardown

# --- L7: fresh unrecorded hand-named branch with no commit passes ---
t51_setup; t51_case fresh-hand
node "$GOS" init 1 "t51 fresh hand branch pass" >/dev/null 2>&1
git checkout -q -b feat/handfresh
HEAD_L7="$(git rev-parse HEAD)"
set +e; LOUT=$(t51_drive intent 2>&1); LRC=$?; set -e
assert_exit "L7 fresh unrecorded hand-named branch passes" 0 "$LRC"
assert_eq "L7 HEAD advanced (commit created)" "0" "$([ "$(git rev-parse HEAD)" != "$HEAD_L7" ] && echo 0 || echo 1)"
t51_teardown

# --- L8: recorded branch moved past its claim-time tip, every commit
#         contained in the base, is refused ---
t51_setup; t51_case moved-claim
node "$GOS" init 1 "t51 moved claim guard" >/dev/null 2>&1
t51_landed_branch feat/moved main
t51_record_branch "feat%2Fmoved" "$T51_CLAIM_TIP" main "$T51_BASE_TIP"
set +e; LOUT=$(t51_drive intent 2>&1); LRC=$?; set -e
assert_exit "L8 recorded branch moved past its claim tip with all commits contained is refused" 4 "$LRC"
assert_contains "L8 marker line present" "gos: branch-landed" "$LOUT"
t51_teardown

# --- L9: a pinned develop base decides when no trunk name resolves ---
t51_setup; t51_case pin-develop
node "$GOS" init 1 "t51 pinned develop guard" >/dev/null 2>&1
git branch -m main develop
t51_landed_branch feat/pinland develop
t51_record_branch "feat%2Fpinland" "$T51_CLAIM_TIP" null null
t51_write_pin develop
set +e; LOUT=$(t51_drive intent 2>&1); LRC=$?; set -e
assert_exit "L9 commit on a landed branch over the pinned develop base exits 4" 4 "$LRC"
assert_contains "L9 marker line present" "gos: branch-landed" "$LOUT"
assert_contains "L9 refusal row names the pinned base develop" "develop" "$LOUT"
t51_teardown

# --- L10: an unknown verdict passes with a warning ---
t51_setup; t51_case unknown-pass
node "$GOS" init 1 "t51 unknown verdict pass" >/dev/null 2>&1
git checkout -q -b feat/unk
SHA_U1="$(git rev-parse main)"
git commit -q --allow-empty -m unk-own
git remote add origin https://example.invalid/t51u.git
git remote add fork https://example.invalid/t51f.git
git update-ref refs/remotes/origin/main "$SHA_U1"
git update-ref refs/remotes/fork/main "$(git rev-parse HEAD)"
HEAD_L10="$(git rev-parse HEAD)"
set +e; LOUT=$(t51_drive intent 2>&1); LRC=$?; set -e
assert_exit "L10 ambiguous base reads unknown and passes" 0 "$LRC"
assert_contains "L10 warning names the unreadable base" "could not read the base" "$LOUT"
assert_eq "L10 HEAD advanced (commit created)" "0" "$([ "$(git rev-parse HEAD)" != "$HEAD_L10" ] && echo 0 || echo 1)"
t51_teardown

# --- L11: the injected runner records no network verb on the refusal path
#          (the verb log saved from the L1 refusal drive) ---
if grep -qE '^(fetch|push|pull|ls-remote)( |$)' <<<"$VERBS_L1"; then
  echo "  ✗ L11 no network verb in the injected runner"; FAIL=$((FAIL+1))
elif grep -qE '"rev-parse' <<<"$VERBS_L1"; then
  echo "  ✓ L11 no network verb in the injected runner"; PASS=$((PASS+1))
else
  echo "  ✗ L11 verb log is empty (the guard never ran)"; FAIL=$((FAIL+1))
fi

# --- L12: gos commit think --refreeze on a landed branch still exits 0 ---
t51_setup; t51_case refreeze-legal
node "$GOS" init 3 "t51 refreeze on landed" >/dev/null 2>&1
t51_landed_branch feat/refreezy main
t51_record_branch "feat%2Frefreezy" "$T51_CLAIM_TIP" main "$T51_BASE_TIP"
RSP="$(python3 -c "import json;print(json.load(open('.gos/state.json'))['spec_path'])")"
mkdir -p "$(dirname "$RSP")"; printf '# Spec\n\nrefreeze landed spec\n' > "$RSP"
set +e; LOUT=$(t51_drive think --refreeze 2>&1); LRC=$?; set -e
assert_exit "L12 refreeze on a landed branch exits 0 (no commit created)" 0 "$LRC"
t51_teardown

echo "--- T51 summary: $PASS passed, $FAIL failed ---"
[ "$FAIL" -eq 0 ]
