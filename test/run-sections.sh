#!/usr/bin/env bash
# Section test runner — exports shared assert helpers + env (GOS/TESTBASE), runs
# test/sections/T*.test.sh in name order, counts ✓/✗ from output (sections bump
# their own PASS/FAIL copies; output counting is authoritative across processes).
# TESTBASE is an isolated base dir (sections' convention: sandbox dirs created
# inside it, removed by each section's own teardown; runner sweeps any abort
# leftovers). A non-empty absolute TESTBASE in the env is an enclosing-runner
# pin used verbatim; anything else gets the literal mktemp base under the repo.
# Usage:
#   bash test/run-sections.sh [name-filter]            # machine-state mode (default)
#   bash test/run-sections.sh --fresh [name-filter]    # clean git worktree (CI parity)
#   bash test/run-sections.sh --affected [--base <ref>] [files...]
#                                                      # map-blast closure ∩ section
#                                                      # anchors + gos-map:none set
#   bash test/run-sections.sh --tier pr  --base <ref>  # PR tier: affected
#                                                      # subset + invariant
#                                                      # enumeration + unmarked
#                                                      # map:none floor
#   bash test/run-sections.sh --tier main --base <ref> # main closeout:
#                                                      # map:none family +
#                                                      # invariants + affected
#                                                      # vs previous main
#   GOS_SECTIONS_ROSTER_ONLY=1   build the tier roster, print one section
#                                name per line and exit — no section runs
# Env:
#   GOS_SECTIONS_TREE_OVERRIDE=<sha>    run the suite against a pinned
#                                       worktree of <sha> checked out under
#                                       TESTBASE (manifest lands at
#                                       $TESTBASE/run-manifest.json)
set -uo pipefail

GOS_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODE="machine"
FRESH_FLAG=""
AFFECTED_FLAG=""
BASE_REF=""
TIER_FLAG=""
TIER=""
POSITIONAL=()
while [ $# -gt 0 ]; do
  case "$1" in
    --fresh)    MODE="fresh"; shift ;;
    --affected) MODE="affected"; shift ;;
    --tier)
      [ $# -ge 2 ] || { echo "✗ --tier: missing value (expected pr|main)" >&2; exit 1; }
      TIER_FLAG="$2"; MODE="affected"; shift 2 ;;
    --base)
      [ $# -ge 2 ] || { echo "✗ --base: missing value" >&2; exit 1; }
      BASE_REF="$2"; shift 2 ;;
    *)          POSITIONAL+=("$1"); shift ;;
  esac
done
set -- "${POSITIONAL[@]+"${POSITIONAL[@]}"}"

# ---- --fresh: rerun the whole suite inside a clean git worktree (CI parity).
# The worktree carries HEAD's tracked files only — no machine-local .gos state —
# so self-repo assertions see exactly what a fresh CI checkout sees.
if [ "$MODE" = "fresh" ]; then
  # Place the worktree OUTSIDE the repo: gate's project-root detection walks
  # ancestors, and a worktree nested inside the real repo would find the
  # machine-local task state one level up (exactly what --fresh must exclude).
  FRESH_WT="$(mktemp -d /tmp/gos-fresh-sections-XXXXXX)"
  rmdir "$FRESH_WT"
  if ! git -C "$GOS_ROOT" worktree add --detach -q "$FRESH_WT" HEAD; then
    echo "✗ --fresh: cannot create worktree" >&2; exit 1
  fi
  # CI parity: the sections job installs dependencies before running (acorn
 # for ). A fresh tree has no node_modules (gitignored).
  ( cd "$FRESH_WT" && npm install --no-audit --no-fund --loglevel=error >/dev/null 2>&1 ) || echo "⚠ fresh: npm install failed (network?)"
  # CI parity: the sections job trusts the tracked custom gate before running
  # (trust is opt-in and machine-local; a fresh tree starts untrusted).
  ( cd "$FRESH_WT" && node bin/gos.cjs gate trust check.sh >/dev/null 2>&1 ) || echo "⚠ fresh: gate trust step failed"
  echo "── fresh mode: clean worktree at $FRESH_WT (tree $(git -C "$FRESH_WT" rev-parse --short HEAD^{tree}))"
  ( cd "$FRESH_WT" && bash test/run-sections.sh "$@" )
  RC=$?
  git -C "$GOS_ROOT" worktree remove --force "$FRESH_WT" 2>/dev/null
  exit $RC
fi

export GOS="$GOS_ROOT/bin/gos.cjs"
export GOS_ROOT
# TESTBASE is deliberately not the repo root: an isolated base dir (absolute
# path) keeps sections from running with cwd=repo-root when their cd fails,
# which would let fixtures overwrite the real .gos/ Two ways to get one:
# (a) env pin — a non-empty ABSOLUTE TESTBASE that the enclosing runner
#     already created is used verbatim: never re-created, never deleted by
#     this runner (the pin's owner sweeps it), and an unusable pin (missing
#     dir, unwritable, the repo root itself) fails loudly — never a silent
#     literal fallback;
# (b) literal mktemp base under GOS_ROOT (unset/empty/relative TESTBASE),
#     created and swept by this runner on exit.
if [ -n "${TESTBASE:-}" ] && [ "${TESTBASE:0:1}" = "/" ]; then
  if [ ! -d "$TESTBASE" ]; then
    echo "✗ TESTBASE pin '$TESTBASE' is not a directory — the enclosing runner must create it; refusing literal fallback" >&2
    exit 1
  fi
  if [ ! -x "$TESTBASE" ] || [ ! -w "$TESTBASE" ]; then
    echo "✗ TESTBASE pin '$TESTBASE' is not writable — refusing literal fallback (unusable pin fails loudly)" >&2
    exit 1
  fi
else
  # literal base: pid-tagged so a nested runner's sweep can tell a live
  # enclosing runner's base from an abort leftover
  TESTBASE="$(mktemp -d "$GOS_ROOT/test-sections-base-$$-XXXXXX")"
  LITERAL_BASE=1
fi
export TESTBASE
TB_CANON="$(cd "$TESTBASE" 2>/dev/null && pwd -P)"
GR_CANON="$(cd "$GOS_ROOT" 2>/dev/null && pwd -P)"
if [ -z "$TB_CANON" ] || [ "$TB_CANON" = "$GR_CANON" ]; then
  echo "✗ TESTBASE '$TESTBASE' cannot serve as the section base (unenterable or the repo root itself) — refusing literal fallback" >&2
  exit 1
fi

# Phase B T9 [R3-F7]: default fake HOME — global-file sections (T15/T18…) may override
# with their own sandbox HOME; nothing here may touch the real ~/.config/gos/
export HOME="$TESTBASE/home"
mkdir -p "$HOME"
# fake HOME hides the real .gitconfig — pin git identity so sandbox commits work
export GIT_AUTHOR_NAME="gos-test" GIT_AUTHOR_EMAIL="gos-test@test.invalid"
export GIT_COMMITTER_NAME="gos-test" GIT_COMMITTER_EMAIL="gos-test@test.invalid"

# ---- GOS_SECTIONS_TREE_OVERRIDE: sections run against a pinned worktree.
# The override names the commit the suite must verify; the worktree helper
# (bin/lib/ops/auto/workers.cjs) checks a detached full checkout out under
# TESTBASE with node_modules hardlinked in, so a read-only workspace still
# yields a writable tree. Sections and the gos CLI come from that tree and
# the run manifest lands at $TESTBASE/run-manifest.json — the repo-root
# manifest belongs to literal runs only. Without the override nothing
# changes: live tree, repo-root manifest. The helper runs AFTER the fake
# HOME pin so its git child never reads the enclosing session's gitconfig.
GOS_SECTIONS_TREE_OVERRIDE="${GOS_SECTIONS_TREE_OVERRIDE:-}"
TREE_ROOT="$GOS_ROOT"
if [ -n "$GOS_SECTIONS_TREE_OVERRIDE" ]; then
  if ! printf '%s' "$GOS_SECTIONS_TREE_OVERRIDE" | grep -Eqx '[0-9a-f]{7,64}'; then
    echo "✗ GOS_SECTIONS_TREE_OVERRIDE must be a git commit hash (7-64 hex chars), got '$GOS_SECTIONS_TREE_OVERRIDE'" >&2
    exit 1
  fi
  TREE_ROOT="$(node -e '
    const path = require("path");
    const w = require(path.join(process.argv[1], "bin/lib/ops/auto/workers.cjs"));
    const r = w.prepareSectionWorktree(process.argv[1], { testBase: process.argv[2], pin: process.argv[3] });
    if (!r.ok) { process.stderr.write(`✗ ${r.reason}: ${r.detail || ""}\n`); process.exit(1); }
    process.stdout.write(r.path);
  ' "$GOS_ROOT" "$TESTBASE" "$GOS_SECTIONS_TREE_OVERRIDE")" || {
    echo "✗ sections tree override: the worktree helper refused to materialize '$GOS_SECTIONS_TREE_OVERRIDE' under '$TESTBASE' (reason above)" >&2
    exit 1
  }
  export GOS="$TREE_ROOT/bin/gos.cjs"
  export GOS_SECTIONS_TREE="$TREE_ROOT"
fi

# EXIT teardown: a pinned run retires its worktree registration (idempotent
# prefix prune + git worktree prune, so aborts never leak either), and a
# literal base carries its runner's pid sweep.
runner_teardown() {
  if [ -n "${GOS_SECTIONS_TREE_OVERRIDE:-}" ]; then
    node -e '
      const path = require("path");
      const w = require(path.join(process.argv[1], "bin/lib/ops/auto/workers.cjs"));
      w.sweepSectionWorktrees(process.argv[1], { testBase: process.argv[2] });
    ' "$GOS_ROOT" "$TESTBASE" >/dev/null 2>&1 || true
  fi
  if [ "${LITERAL_BASE:-0}" = "1" ]; then rm -rf "$TESTBASE"; fi
}
trap runner_teardown EXIT
# Phase U: headless determinism anchor — suite stdout is never a TTY,
# so without this pin the init dual-mode flips with the developer's terminal state
# (CI green / local red). Sections that need the interactive path MUST `env -u GOS_HEADLESS`
# (see -u-init : `script -qec` pty cases).
export GOS_HEADLESS=1
# Headless intent gate opt-in for the suite: sections that advance a task run
# under the runner's confirmation; the unconfirmed default is exercised with
# `env -u GOS_HEADLESS_CONFIRM` (see T35-u-init).
export GOS_HEADLESS_CONFIRM=1
# P15 /F10: sections pin en — locale-dependent output stays deterministic
# regardless of the developer's environment (goldens live in section ).
export GOS_LANG=en
# Runner-session GOS_AUTO_* env never crosses into sections. The registry
# (launcher ALL_GOS_AUTO_ENV) is the single source: every member is swept
# here, and any GOS_AUTO_* left after the sweep — a literal that drifted
# out of the registry — is named in a grep-able warning, not silence.
# Sections testing marker behavior set GOS_AUTO_SPAWNED / GOS_AUTO_SPAWN_ID
# explicitly per case.
GOS_AUTO_ENV_REGISTRY="$(node -e '
const path = require("path");
const reg = require(path.join(process.argv[1], "bin/lib/ops/auto/launcher.cjs")).ALL_GOS_AUTO_ENV;
if (!Array.isArray(reg) || !reg.length) process.exit(1);
process.stdout.write(reg.join("\n"));
' "$GOS_ROOT" 2>/dev/null)" || GOS_AUTO_ENV_REGISTRY=""
if [ -z "$GOS_AUTO_ENV_REGISTRY" ]; then
  echo "⚠ env-sweep-registry-unreadable — falling back to the session pair only" >&2
  GOS_AUTO_ENV_REGISTRY="GOS_AUTO_SPAWNED
GOS_AUTO_SPAWN_ID"
fi
while IFS= read -r gos_auto_var; do
  [ -n "$gos_auto_var" ] && unset "$gos_auto_var"
done <<< "$GOS_AUTO_ENV_REGISTRY"
GOS_AUTO_SURVIVORS="$(env | sed -n 's/^\(GOS_AUTO_[[:alnum:]_]*\)=.*/\1/p' | sort -u | tr '\n' ' ')"
if [ -n "${GOS_AUTO_SURVIVORS// /}" ]; then
  echo "⚠ env-sweep-survivors (unregistered GOS_AUTO_* left in the runner env): ${GOS_AUTO_SURVIVORS}" >&2
fi

assert_contains() {
  local label="$1" expected="$2" actual="$3"
  if [ -z "$expected" ]; then
    echo "  ✗ $label (empty pattern always matches — use assert_file/assert_eq)"
  elif echo "$actual" | grep -q "$expected"; then
    echo "  ✓ $label"
  else
    echo "  ✗ $label (expected: '$expected')"
    echo "    actual: ${actual:0:160}"
  fi
}

assert_exit() {
  local label="$1" expected="$2" actual="$3"
  if [ -n "${actual:-}" ] && [ "$actual" = "$expected" ]; then
    echo "  ✓ $label (exit $actual)"
  else
    echo "  ✗ $label (expected exit $expected, got '${actual:-<none>}')"
  fi
}

assert_file() {
  local label="$1" fpath="$2"
  if [ -n "$fpath" ] && [ -e "$fpath" ]; then
    echo "  ✓ $label"
  else
    echo "  ✗ $label (missing: '${fpath:-<none>}')"
  fi
}

assert_eq() {
  local label="$1" expected="$2" actual="$3"
  if [ "$expected" = "$actual" ]; then
    echo "  ✓ $label"
  else
    echo "  ✗ $label (expected: '$expected', got: '$actual')"
  fi
}

export -f assert_contains assert_exit assert_file assert_eq
export PASS=0 FAIL=0

FILTER="${1:-}"
[ "$MODE" = "affected" ] && FILTER=""
TOTAL_PASS=0
TOTAL_FAIL=0
RESULTS_JSON=""
FAILED_SECS=""
SKIPPED_SECS=""
RAN_NAMES=""
SELECTOR="full"

# Full-run log: every byte the runner prints is teed to a per-run file so a
# failure can be diagnosed from the artifact instead of re-running the suite.
# Pinned runs log under TESTBASE (the workspace may be read-only and the
# repo-root cache belongs to literal runs); the log path in the manifest
# carries the absolute path in that case.
if [ -n "$GOS_SECTIONS_TREE_OVERRIDE" ]; then
  LOGS_DIR="$TESTBASE/section-runs"
else
  LOGS_DIR="$GOS_ROOT/.gos/cache/section-runs"
fi
mkdir -p "$LOGS_DIR"
RUN_LOG="$LOGS_DIR/$(date -u +%Y%m%dT%H%M%SZ)-${SELECTOR}$RANDOM.log"
exec > >(tee "$RUN_LOG") 2>&1

# ---- --tier CI rosters: pr = affected subset ∪ invariant enumeration ∪
# unmarked map:none floor − marked sections off the input (a marked section
# whose file IS in the input keeps its slot); main = whole map:none family ∪
# invariants ∪ affected subset (the caller passes the previous-main diff as
# --base). Frozen enumerations: the invariant roster below and the
# gos-tier:main marker set (seeded on the heavy map:none sections) are
# decision-gated membership — changes land as code edits.
TIER_INVARIANTS="T46-module-structure T66-census-reconcile T85-security-depth T102-ai-trace T109-changelog-structural"

# head-comment marker probes (the same file-head shape as gos-map:none)
sec_has_marker() { head -c 400 "$1" 2>/dev/null | grep -qE '^#[[:space:]]*gos-tier:main'; }
sec_is_map_none() { head -c 400 "$1" 2>/dev/null | grep -qE '^#[[:space:]]*gos-map:none'; }

# roster-build validation: a gos-tier:main marker on a non-map:none section
# orphans it from both tiers; an invariant name off disk breaks the frozen
# roster — both fail loudly instead of silently shrinking coverage
tier_roster_validate() {
  local f name
  for f in "$TREE_ROOT"/test/sections/T*.test.sh; do
    name="$(basename "$f" .test.sh)"
    if sec_has_marker "$f" && ! sec_is_map_none "$f"; then
      echo "✗ --tier roster error: $name carries gos-tier:main but is not gos-map:none — it would run in no tier" >&2
      return 1
    fi
  done
  for name in $TIER_INVARIANTS; do
    [ -e "$TREE_ROOT/test/sections/$name.test.sh" ] || {
      echo "✗ --tier roster error: invariant section $name not found on disk" >&2
      return 1
    }
  done
  return 0
}

# filesystem map:none floor: every map:none section, minus gos-tier:main
# sections in the pr tier (they ride the main closeout)
tier_mapnone_floor() {
  local f
  for f in "$TREE_ROOT"/test/sections/T*.test.sh; do
    sec_is_map_none "$f" || continue
    if [ "$TIER" = "pr" ] && sec_has_marker "$f"; then continue; fi
    basename "$f" .test.sh
  done
}

# union of whitespace-separated name sets → one space-joined SELECTED line
sel_union() {
  printf '%s\n' "$@" | tr ' \t' '\n' | sort -u | sed '/^$/d' | tr '\n' ' ' | sed 's/ $//'
}

# ---- --affected: map-blast closure ∩ section anchors + the gos-map:none set.
# Fail-safe by construction: un-anchored sections always run; blast's mustRun
# already encodes cmd/fn section linkage via the testof edges.
SELECTED=""
if [ "$MODE" = "affected" ]; then
  SELECTOR="affected"
  if [ -n "$TIER_FLAG" ]; then
    case "$TIER_FLAG" in
      pr|main) TIER="$TIER_FLAG" ;;
      *) echo "✗ --tier: unknown tier '$TIER_FLAG' (expected pr|main)" >&2; exit 1 ;;
    esac
    SELECTOR="tier-$TIER"
    FILTER=""
    tier_roster_validate || exit 1
  fi
  if [ $# -ge 1 ]; then
    INPUT_FILES="$*"
  else
    BASE="${BASE_REF:-$(node -e "const c=require('./bin/lib/core/index.cjs');const s=c.readState();process.stdout.write(s.task_head||'HEAD')" 2>/dev/null || echo HEAD)}"
    INPUT_FILES="$(git -C "$GOS_ROOT" -c core.quotepath=off diff --name-only "$BASE" 2>/dev/null; git -C "$GOS_ROOT" -c core.quotepath=off ls-files --others --exclude-standard 2>/dev/null)"
  fi
  # Self-selection (all affected/tier modes): section files in the RAW input
  # re-inject their section NAMES into SELECTED — computed before both
  # empty-input exits so a test-only PR is validated by its own sections.
  # Paths never enter the blast argv (blast rejects .sh targets).
  SELF_SEL="$(printf '%s\n' $INPUT_FILES 2>/dev/null | grep -E '^test/sections/T[^/]*\.test\.sh$' | sed -e 's|^test/sections/||' -e 's|\.test\.sh$||' | sort -u)"
  SELECTED="$SELF_SEL"
  # Invariant union joins at this early point: a docs-only PR still runs the
  # invariant floor rather than exiting green with zero sections.
  if [ -n "$TIER" ]; then
    SELECTED="$(sel_union "$SELECTED" "$TIER_INVARIANTS")"
  fi
  if [ -z "$INPUT_FILES" ] && [ -z "$SELECTED" ]; then
    echo "── affected mode: empty input set (no diff vs base) — nothing to select"; exit 0
  fi
  # Pre-filter: blast only accepts scan-set files or file-anchor targets.
  # Anything else (unanchored data/docs) is reported as skipped — no section
  # declares it, so no section is impacted by it.
  INPUT_FILES="$(printf '%s\n' $INPUT_FILES | node -e '
let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
  const path=require("path");
  const engine=require(path.join(process.env.GOS_ROOT,"bin/lib/map/engine.cjs"));
  const known=engine.mapKnownKeys(engine.scanSources(process.env.GOS_ROOT));
  const anchored=new Set();
  try{const fs=require("fs");const sd=path.join(process.env.GOS_ROOT,"test/sections");
    for(const f of fs.readdirSync(sd).filter(x=>/^T.*\.test\.sh$/.test(x))){
      const head=fs.readFileSync(path.join(sd,f),"utf8").split("\n").slice(0,6);
      for(const l of head){const m=l.match(/^#\s*gos-map:file\s+(\S+)/);if(m)anchored.add(m[1]);}}}catch{}
  const out=[];const skipped=[];
  for(const l of s.split("\n").filter(Boolean)){
    if(known.has(l)||anchored.has(l))out.push(l);else skipped.push(l);}
  for(const x of skipped)console.error(`  ○ not in code graph or file anchors: ${x}`);
  process.stdout.write(out.join("\n"));
});' 2>"$GOS_ROOT/.gos/cache/affected-skipped.txt")" || true
  if [ -z "$INPUT_FILES" ]; then
    if [ -z "$SELECTED" ]; then
      echo "── affected mode: no graph-relevant inputs remain (see skip list)"; exit 0
    fi
    # Blast dies on zero argv by construction — with a pre-selected roster
    # (self-selected section files, invariants) the call is skipped and the
    # filesystem map:none floor joins SELECTED on this path too.
    SELECTED="$(sel_union "$SELECTED" "$(tier_mapnone_floor)")"
    echo "── affected mode: no graph-relevant inputs (blast skipped)"
  else
    export GOS_TIER="$TIER"
    # shellcheck disable=SC2086
    BLAST_JSON="$(node "$GOS" map blast --json $INPUT_FILES 2>/dev/null)" || { echo "✗ --affected: map blast failed (run: gos map scan)" >&2; exit 1; }
    BLAST_SEL="$(printf '%s' "$BLAST_JSON" | python3 -c "
import json, sys, glob, os, re
d = json.load(sys.stdin)['blast']
sel = {m['section'] for m in d.get('mustRun', [])}
rationale = {m['section']: 'blast: ' + ','.join(sorted(m.get('cmds') or ['fn'] )) for m in d.get('mustRun', [])}
# fail-safe: gos-map:none sections always run (behavior-contract tests outside static edges);
# in the pr tier gos-tier:main-marked sections ride the main closeout instead
tier = os.environ.get('GOS_TIER', '')
root = os.environ.get('GOS_ROOT', '.')
for f in sorted(glob.glob(os.path.join(root, 'test/sections/T*.test.sh'))):
    name = os.path.basename(f)[:-len('.test.sh')]
    head = open(f, encoding='utf-8', errors='replace').read(400)
    if re.search(r'^# gos-map:none', head, re.M):
        if tier == 'pr' and re.search(r'^#[ \\t]*gos-tier:main', head, re.M):
            rationale.setdefault(name, 'gos-tier:main (rides the main closeout)')
        else:
            sel.add(name); rationale.setdefault(name, 'gos-map:none (fail-safe)')
print(' '.join(sorted(sel)))
print('\\n'.join(f'{k}\\t{v}' for k, v in sorted(rationale.items())), file=sys.stderr)
" 2>"$GOS_ROOT/.gos/cache/affected-rationale.tsv")" || { echo "✗ --affected: selector parse failed" >&2; exit 1; }
    unset GOS_TIER
    # merge, never replace: the blast mustRun set and the map:none floor join
    # the EXISTING SELECTED — the invariant union is not dropped when blast
    # re-selects nothing it covers
    SELECTED="$(sel_union "$SELECTED" "$BLAST_SEL")"
  fi
  # pr tier strips gos-tier:main sections off the input (their files in the
  # input — self-selected above — keep their slots)
  if [ "$TIER" = "pr" ]; then
    MARKED_DROP=""
    for f in "$TREE_ROOT"/test/sections/T*.test.sh; do
      sec_has_marker "$f" || continue
      n="$(basename "$f" .test.sh)"
      printf '%s\n' "$SELF_SEL" | grep -qx "$n" || MARKED_DROP="$MARKED_DROP$n
"
    done
    if [ -n "$MARKED_DROP" ]; then
      SELECTED="$(printf '%s\n' $SELECTED | grep -Fvx -f <(printf '%s' "$MARKED_DROP") | tr '\n' ' ' | sed 's/ $//')"
    fi
  fi
  # invariant union re-asserts after the blast/floor merge
  if [ -n "$TIER" ]; then
    SELECTED="$(sel_union "$SELECTED" "$TIER_INVARIANTS")"
  fi
  echo "── affected mode: inputs ──"
  [ -n "$INPUT_FILES" ] && printf '%s\n' $INPUT_FILES | sed 's/^/  · /'
  if [ -n "$SELF_SEL" ]; then
    echo "── self-selected section files in diff ──"
    printf '%s\n' $SELF_SEL | sed 's/^/  ⊕ /'
  fi
  echo "── selected sections (rationale in .gos/cache/affected-rationale.tsv) ──"
  printf '%s\n' $SELECTED | sed 's/^/  · /'
  if [ -n "${GOS_SECTIONS_ROSTER_ONLY:-}" ]; then
    printf '%s\n' $SELECTED
    exit 0
  fi
fi

for f in "$TREE_ROOT"/test/sections/T*.test.sh; do
  name="$(basename "$f" .test.sh)"
  if [ -n "$FILTER" ] && [[ "$name" != *"$FILTER"* ]]; then continue; fi
  if [ -n "$SELECTED" ] && ! printf '%s' "$SELECTED" | grep -qw "$name"; then
    echo "── skip $name (not in affected closure)"
    continue
  fi
  RAN_NAMES="$RAN_NAMES$name
"
  echo "=== $name ==="
 # guard: sections must run FROM TESTBASE (never the repo root — fixture-contamination root fix)
  # REVIEW #1: capture section rc — a section aborted mid-script (set -e truncation, bash
  # error) must NEVER report green; runner counts ✓/✗ lines AND treats rc≠0 as a failure row.
  SEC_OUT="$(cd "$TESTBASE" && bash "$f" 2>&1)"
  SEC_RC=$?
  echo "$SEC_OUT"
  if [ "$SEC_RC" -ne 0 ]; then
    echo "  ✗ SECTION ABORTED (exit $SEC_RC) — assertions after the failure point may not have run"
 # Phase C: rc≠0 MUST count as a failure — the ABORTED line above is
    # echoed to runner stdout (not into SEC_OUT), so the X-count below misses it.
    # A section that dies mid-script with zero ✗ lines must never report green.
    TOTAL_FAIL=$((TOTAL_FAIL + 1))
  fi
  # cwd guard: the section base must still be enterable and resolve to the
  # base this runner pinned (env pin) or created (literal mktemp) — a section
  # that deleted or replaced it runs from an escaped cwd.
  if [ "$(cd "$TESTBASE" && pwd -P)" != "$TB_CANON" ]; then
    echo "  ✗ RUNNER GUARD FAILED: cwd escaped TESTBASE"; TOTAL_FAIL=$((TOTAL_FAIL+1))
  fi
  P="$(printf '%s\n' "$SEC_OUT" | grep -c '^  ✓' || true)"
  X="$(printf '%s\n' "$SEC_OUT" | grep -c '^  ✗' || true)"
  # SKIP result type: a section that cannot run on this host (no sandbox
  # engine, …) prints the sentinel `── SKIP <name>: <reason>` and exits 0.
  # A clean skip (exit 0, no ✗, no abort) is recorded with its reason, kept
  # out of failed_sections, and listed as skipped in the summary — never a
  # silent pass. Any ✗ line or non-zero exit still counts as a failure row.
  SKIP_REASON=""
  if [ "$SEC_RC" -eq 0 ] && [ "$X" -eq 0 ]; then
    SKIP_REASON="$(printf '%s\n' "$SEC_OUT" | grep "^── SKIP $name: " | head -n 1 | sed "s/^── SKIP $name: //")"
  fi
  echo "--- $name: $P passed, $X failed ---"
  TOTAL_PASS=$((TOTAL_PASS + P))
  TOTAL_FAIL=$((TOTAL_FAIL + X))
  SEC_FAIL=$((X))
  [ "$SEC_RC" -ne 0 ] && SEC_FAIL=$((SEC_FAIL + 1))
  if [ -n "$SKIP_REASON" ]; then
    RESULTS_JSON="$RESULTS_JSON$(python3 -c "import json,sys;print(json.dumps({sys.argv[1]: {'pass': int(sys.argv[2]), 'fail': int(sys.argv[3]), 'skip': sys.argv[4]}})[1:-1])" "$name" "$P" "$SEC_FAIL" "$SKIP_REASON"),"
    SKIPPED_SECS="$SKIPPED_SECS $name"
  else
    RESULTS_JSON="$RESULTS_JSON$(python3 -c "import json,sys;print(json.dumps({sys.argv[1]: {'pass': int(sys.argv[2]), 'fail': int(sys.argv[3])}})[1:-1])" "$name" "$P" "$SEC_FAIL"),"
    if [ "$SEC_FAIL" -gt 0 ]; then FAILED_SECS="$FAILED_SECS $name($SEC_FAIL)"; fi
  fi
done

# sweep: sections clean up via their own teardown; remove sandboxes leaked by
# aborts. Literal bases carry their runner's pid — a base owned by a LIVE
# runner (an enclosing suite, a concurrent invocation) is never a leak; bases
# without a readable pid are never deleted (unattributable, product-runner
# no-marker precedent). Pinned-run leftovers under THIS base's worktree
# prefix (an aborted override run) ride the same sweep: the helper's prune
# is idempotent and never touches another base's registration.
shopt -s nullglob
for leak in "$GOS_ROOT"/test-*-t[0-9]*; do rm -rf "$leak"; done
if [ -d "$TESTBASE/sections-tree" ]; then
  node -e '
    const path = require("path");
    const w = require(path.join(process.argv[1], "bin/lib/ops/auto/workers.cjs"));
    w.sweepSectionWorktrees(process.argv[1], { testBase: process.argv[2] });
  ' "$GOS_ROOT" "$TESTBASE" >/dev/null 2>&1 || true
fi
for base in "$GOS_ROOT"/test-sections-base-*; do
  [ "$base" = "$TESTBASE" ] && continue
  bpid="$(basename "$base" | sed -n 's/^test-sections-base-\([0-9][0-9]*\)-.*/\1/p')"
  [ -z "$bpid" ] && continue
  [ "$bpid" = "$$" ] && continue
  kill -0 "$bpid" 2>/dev/null && continue
  rm -rf "$base"
done
shopt -u nullglob

echo ""
echo "=== Sections total: $TOTAL_PASS passed, $TOTAL_FAIL failed ==="
[ -n "$FAILED_SECS" ] && echo "failed sections:${FAILED_SECS}"
[ -n "$SKIPPED_SECS" ] && echo "skipped sections:${SKIPPED_SECS}"
echo "full log: $RUN_LOG"

# run-manifest: overwrite-mode (never append — partial runs are snapshots,
# R4 plan r2 ). Component form {head_tree, patch_sha} — commit-advance tolerant ( fix).
# Tree provenance: a pinned run (GOS_SECTIONS_TREE_OVERRIDE) writes its
# manifest to $TESTBASE/run-manifest.json with tree_source "pinned" and the
# pin sha (head_tree resolves the pin, patch_sha hashes the pinned
# worktree's diff — a clean checkout, so typically the empty-diff sha); a
# literal run keeps the repo-root path with tree_source "live" and pin null.
RAN_SECS="$(printf '%s\n' "$RAN_NAMES" | python3 -c "import json,sys; print(json.dumps(sorted(l.strip() for l in sys.stdin if l.strip())))" 2>/dev/null || echo '[]')"
RESULTS_FINAL="$(printf '%s' "${RESULTS_JSON%,}" | python3 -c "import json,sys; s=sys.stdin.read().strip(); print('{'+s+'}' if s else '{}')" 2>/dev/null || echo '{}')"
FAILED_FINAL="$(printf '%s' "$FAILED_SECS" | python3 -c "import json,sys,re; s=sys.argv[1]; print(json.dumps(sorted(re.sub(r'\(\d+\)$','',x) for x in s.split())))" "$FAILED_SECS" 2>/dev/null || echo '[]')"
if [ -n "$GOS_SECTIONS_TREE_OVERRIDE" ]; then
  MANIFEST_PATH="$TESTBASE/run-manifest.json"
  TREE_SOURCE="pinned"
  TREE_PIN_JSON="\"$GOS_SECTIONS_TREE_OVERRIDE\""
  WTH_H="$(git -C "$GOS_ROOT" rev-parse "${GOS_SECTIONS_TREE_OVERRIDE}^{tree}" 2>/dev/null)"
  WTH_P="$(git -C "$TREE_ROOT" -c core.quotepath=off diff --no-color --no-ext-diff --no-textconv HEAD 2>/dev/null | sha256sum | cut -d' ' -f1)"
else
  MANIFEST_PATH="$GOS_ROOT/.gos/cache/run-manifest.json"
  TREE_SOURCE="live"
  TREE_PIN_JSON="null"
  WTH_H="$(git -C "$GOS_ROOT" rev-parse 'HEAD^{tree}' 2>/dev/null)"
  WTH_P="$(git -C "$GOS_ROOT" -c core.quotepath=off diff --no-color --no-ext-diff --no-textconv HEAD 2>/dev/null | sha256sum | cut -d' ' -f1)"
fi
mkdir -p "$(dirname "$MANIFEST_PATH")" 2>/dev/null || true
printf '{"schema_version":2,"selector":"%s","sections_run":%s,"failed_sections":%s,"results":%s,"log":"%s","head_tree":"%s","patch_sha":"%s","tree_source":"%s","pin":%s,"finished_at":"%s"}\n' \
  "$SELECTOR" "$RAN_SECS" "$FAILED_FINAL" "$RESULTS_FINAL" "${RUN_LOG#"$GOS_ROOT"/}" "${WTH_H:-unknown}" "${WTH_P:-unknown}" "$TREE_SOURCE" "$TREE_PIN_JSON" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$MANIFEST_PATH"

# Pinned teardown: retire this run's worktree (the EXIT trap repeats the
# idempotent prune for abort paths) — the manifest is already on disk, so
# the checkout it described can go.
if [ -n "$GOS_SECTIONS_TREE_OVERRIDE" ]; then
  node -e '
    const path = require("path");
    const w = require(path.join(process.argv[1], "bin/lib/ops/auto/workers.cjs"));
    w.sweepSectionWorktrees(process.argv[1], { testBase: process.argv[2] });
  ' "$GOS_ROOT" "$TESTBASE" >/dev/null 2>&1 || true
fi

[ "$TOTAL_FAIL" -eq 0 ] && exit 0 || exit 1
