#!/usr/bin/env bash
# gos-map:fn bin/lib/core/fsio.cjs#fn:expandGlobBraces bin/lib/core/fsio.cjs#fn:globToRegex
# gos-map:cmd gate,plan
# Glob matcher dialect: single-level brace groups fan out to one anchored
# regex per alternative, a trailing slash on the whole entry means the
# directory and everything under it, bare names stay exact, ** still crosses
# separators, nested groups and over-64 expansions die loudly, and the
# wildcard grammar keeps its old meaning.
# Consumer legs ride the same matcher: the semantic allowlist vetoes every
# expanded pattern that is a catch-all, plan Files lists split on commas
# outside brace groups only, and a gates.json protect rule with a brace
# group matches modified and renamed paths.
T140_DIR=""

t140_teardown() { cd "$TESTBASE" >/dev/null 2>&1; rm -rf "$T140_DIR"; }

T140_DIR="$TESTBASE/test-$(date +%s)-$RANDOM-t140"
mkdir -p "$T140_DIR" && cd "$T140_DIR" || exit 1
trap 't140_teardown' EXIT
PASS=0; FAIL=0
echo "--- T140: glob matcher (brace expansion, directory prefix, wildcard grammar) ---"

# probe helper: node -e body printing one verdict line; anything else fails
t140_probe() {
  node -e "
const core=require('$GOS_ROOT/bin/lib/core/index.cjs');
const g=(p)=>core.globToRegex(p);
let problems=[];
$1
if(problems.length){console.log('T140-FAIL '+problems.join(' | '));process.exit(1);}
console.log('T140-OK');
" 2>&1
}

# leg 1: brace group matches each alternative, rejects the rest
OUT=$(t140_probe "
if(!g('bin/lib/nav/{help,status}.cjs').test('bin/lib/nav/help.cjs')) problems.push('brace group misses help.cjs');
if(!g('bin/lib/nav/{help,status}.cjs').test('bin/lib/nav/status.cjs')) problems.push('brace group misses status.cjs');
if(g('bin/lib/nav/{help,status}.cjs').test('bin/lib/nav/other.cjs')) problems.push('brace group matches other.cjs');
")
assert_contains "brace group fans out to both alternatives" "T140-OK" "$OUT"

# leg 2: trailing slash on the whole entry is a directory-prefix match
OUT=$(t140_probe "
if(!g('bin/lib/core/').test('bin/lib/core/fsio.cjs')) problems.push('dir prefix misses fsio.cjs');
if(!g('bin/lib/core/').test('bin/lib/core/locales/en.cjs')) problems.push('dir prefix misses locales/en.cjs');
if(g('bin/lib/core').test('bin/lib/core/fsio.cjs')) problems.push('bare name matched a descendant');
if(g('bin/lib/core/').test('bin/lib/corex')) problems.push('dir prefix leaked past the slash boundary');
")
assert_contains "trailing slash means descendants, bare name stays exact" "T140-OK" "$OUT"

# leg 3: wildcard grammar keeps its old meaning
OUT=$(t140_probe "
if(!g('**').test('a/b/c')) problems.push('** no longer crosses separators');
if(!g('.gos/**').test('.gos/cache/x.json')) problems.push('zone globstar no longer matches nested paths');
if(!g('*.lock').test('x.lock')) problems.push('*.lock misses a top-level lock file');
if(g('*.lock').test('a/b.lock')) problems.push('*.lock crossed a separator');
if(!g('bin/lib/nav/*.cjs').test('bin/lib/nav/help.cjs')) problems.push('single star misses a sibling file');
if(g('bin/lib/nav/*.cjs').test('bin/lib/nav/sub/help.cjs')) problems.push('single star crossed a separator');
if(!g('a?c').test('abc')) problems.push('? stopped matching one char');
if(g('a?c').test('ac')) problems.push('? matched zero chars');
")
assert_contains "wildcard grammar unchanged (star, globstar, question)" "T140-OK" "$OUT"

# leg 4: sibling brace groups compose
OUT=$(t140_probe "
if(!g('a{b,c}d{e,f}').test('abdf')) problems.push('sibling groups missed abdf');
if(!g('a{b,c}d{e,f}').test('acde')) problems.push('sibling groups missed acde');
if(g('a{b,c}d{e,f}').test('adx')) problems.push('sibling groups matched a non-member');
")
assert_contains "sibling brace groups compose" "T140-OK" "$OUT"

# leg 5: unbalanced braces stay literal (old escape behavior)
OUT=$(t140_probe "
if(!g('a{b').test('a{b')) problems.push('unbalanced open brace not treated literally');
if(!g('a}b').test('a}b')) problems.push('stray close brace not treated literally');
if(!g('a{b}c').test('abc')) problems.push('empty alternative did not drop the group');
")
assert_contains "unbalanced braces stay literal, empty group collapses" "T140-OK" "$OUT"

# leg 6: nested groups and overflow die loudly (exit 1, named message)
set +e; OUT=$(node -e "require('$GOS_ROOT/bin/lib/core/index.cjs').globToRegex('a{b{c,d}}')" 2>&1); RC=$?; set -e
assert_exit "nested brace group dies" 1 "$RC"
assert_contains "nested refusal names the nesting rule" "nested brace groups are not supported" "$OUT"
set +e; OUT=$(node -e "require('$GOS_ROOT/bin/lib/core/index.cjs').globToRegex('{'+Array.from({length:65},(_,i)=>'p'+i).join(',')+'}')" 2>&1); RC=$?; set -e
assert_exit "65-way brace group dies" 1 "$RC"
assert_contains "overflow refusal names the cap" "brace expansion overflow" "$OUT"
set +e; OUT=$(node -e "require('$GOS_ROOT/bin/lib/core/index.cjs').globToRegex('{'+Array.from({length:64},(_,i)=>'p'+i).join(',')+'}').test('p0')" 2>&1); RC=$?; set -e
assert_exit "64-way brace group stays under the cap" 0 "$RC"
set +e; OUT=$(node -e "require('$GOS_ROOT/bin/lib/core/index.cjs').globToRegex('{a,b}{a,b}{a,b}{a,b}{a,b}{a,b}{a,b}')" 2>&1); RC=$?; set -e
assert_exit "chained groups past the cap die (2^7)" 1 "$RC"
assert_contains "chained overflow names the cap" "brace expansion overflow" "$OUT"

# leg 7: expandGlobBraces is exported and composes with plain patterns
OUT=$(t140_probe "
const e=core.expandGlobBraces('bin/lib/nav/{help,status}.cjs');
if(e.length!==2||e[0]!=='bin/lib/nav/help.cjs'||e[1]!=='bin/lib/nav/status.cjs') problems.push('expandGlobBraces output wrong: '+JSON.stringify(e));
if(core.expandGlobBraces('plain/path.cjs').length!==1) problems.push('plain pattern expanded');
")
assert_contains "expandGlobBraces exports the one-level fan-out" "T140-OK" "$OUT"

# ---- consumer legs: semantic allowlist veto, plan Files split, protect rule ----
# errexit is on from here down (leg 6 left it on): every probe that may exit
# non-zero runs inside a set +e / set -e pair and is judged on its exit code.

# leg 8: an allowlist entry whose brace expansion holds a catch-all dies at
# load (exit 1) and the refusal names the offending expanded pattern
set +e; OUT=$(node -e "require('$GOS_ROOT/bin/lib/ops/gate.cjs').loadSemanticAllowlist({semantic:{allowlist:['{*,**}']}})" 2>&1); RC=$?; set -e
assert_exit "allowlist entry {*,**} dies at load" 1 "$RC"
assert_contains "too-broad refusal keeps the contract wording" "pattern too broad" "$OUT"
assert_contains "refusal names the expanded pattern, not the entry" "expanded pattern '\*\*' rejected" "$OUT"

# leg 9: the veto runs on every expanded pattern — a catch-all at every depth
# and the bare literals die naming the pattern; entries missing a depth or
# scoped to a directory pass and keep working
set +e; OUT=$(t140_probe "
const gate=require('$GOS_ROOT/bin/lib/ops/gate.cjs');
const realDie=core.die; let refusal=null; core.die=(m)=>{refusal=String(m);throw new Error('died');};
const verdict=(entry)=>{refusal=null;try{gate.loadSemanticAllowlist({semantic:{allowlist:[entry]}});return 'pass';}catch(e){return refusal?'die':'throw';}};
const diesNaming=(entry,expanded)=>{const v=verdict(entry);if(v!=='die')problems.push(entry+' should die, got '+v);else if(refusal.indexOf(\"expanded pattern '\"+expanded+\"' rejected\")===-1)problems.push(entry+' refusal names the wrong pattern: '+refusal);};
const passes=(entry)=>{if(verdict(entry)!=='pass')problems.push(entry+' should pass, got '+refusal);};
diesNaming('{*,**}','**');
diesNaming('{docs,src,**}','**');
diesNaming('{x,*}','*');
diesNaming('/*','/*');
diesNaming('**/','**/');
diesNaming('*/','*/');
passes('a/');
passes('src/{a,b}/**');
passes('backend/{a,b}/**');
passes('{a,b}/**');
passes('src/{a,b}/{c,d}/*.cjs');
core.die=realDie;
const al=gate.loadSemanticAllowlist({semantic:{allowlist:['src/{a,b}/**']}});
if(al.patterns.indexOf('src/{a,b}/**')===-1)problems.push('passing entry dropped from the pattern list');
if(!gate.semanticAllowlisted('src/a/x.cjs',al))problems.push('brace entry no longer allowlists src/a/x.cjs');
if(gate.semanticAllowlisted('src/c/x.cjs',al))problems.push('brace entry leaked to src/c/x.cjs');
"); RC=$?; set -e
assert_exit "allowlist veto verdict table (exit 0 = no problems)" 0 "$RC"
assert_contains "veto runs on every expanded pattern; narrow brace entries pass" "T140-OK" "$OUT"

# leg 10: an entry the expansion refuses (nested group) dies at load with the
# matcher's own rule wording instead of surfacing later as a stack trace
set +e; OUT=$(node -e "require('$GOS_ROOT/bin/lib/ops/gate.cjs').loadSemanticAllowlist({semantic:{allowlist:['a{b{c,d}}']}})" 2>&1); RC=$?; set -e
assert_exit "nested brace group in an allowlist entry dies at load" 1 "$RC"
assert_contains "load-time refusal keeps the matcher rule wording" "nested brace groups are not supported" "$OUT"

# leg 11: plan Files entries split on commas outside braces only — a brace
# group reaches the snapshot intact and diff-hit matches through it. Task
# headings are built from a variable: no line of this section may read as a
# markdown heading.
T140_PLAN="$T140_DIR/plan-split"
mkdir -p "$T140_PLAN/.gos/task/p0"
(cd "$T140_PLAN" && git init -q .)
printf '%s\n' '{"schema_version":6,"level":1,"current_stage":"PLAN","completed_stages":["INTENT"],"intent":{"summary":"glob matcher fixture","confirmed":true},"task_head":"abc123def0123456789abcdef0123456789abcde","spec_path":".gos/task/p0/spec.md","plan_path":".gos/task/p0/plan.md","requirements":[],"decisions":[],"observable_truths":[],"gaps":[],"checkpoints":[],"approvals":{}}' > "$T140_PLAN/.gos/state.json"
T140_H='####'
{
  printf '%s\n' '# Plan' '' "$T140_H T1: brace group and directory entries" '- **Covers**: R-01' '- **Files**: `bin/lib/nav/{help,status}.cjs`, `bin/lib/core/`'
  printf '%s\n' '' "$T140_H T2: decorated entries" '- **Covers**: R-01' '- **Files**: `docs/{a,b}.md:31`, `src/x.cjs`'
} > "$T140_PLAN/.gos/task/p0/plan.md"
set +e; OUT=$(cd "$T140_PLAN" && node -e "
const core=require('$GOS_ROOT/bin/lib/core/index.cjs');
const gate=require('$GOS_ROOT/bin/lib/ops/gate.cjs');
const ps=require('$GOS_ROOT/bin/lib/task/plansnap.cjs');
let problems=[];
const want=['bin/lib/nav/{help,status}.cjs','bin/lib/core/'];
const parsed=ps.parsePlanMd();
if(!parsed||parsed.length!==2) problems.push('plan did not parse into two tasks');
else {
  if(parsed[0].files!=='bin/lib/nav/{help,status}.cjs, bin/lib/core/') problems.push('parsed Files = '+JSON.stringify(parsed[0].files));
  if(parsed[1].files!=='docs/{a,b}.md, src/x.cjs') problems.push('decorated parsed Files = '+JSON.stringify(parsed[1].files));
  const tasks=ps.buildPlanSnapshotTasks(parsed);
  if(JSON.stringify(tasks[0].files)!==JSON.stringify(want)) problems.push('snapshot files = '+JSON.stringify(tasks[0].files));
  const direct=ps.buildPlanSnapshotTasks([{id:'T3',covers:[],files:'bin/lib/nav/{help,status}.cjs, bin/lib/core/'}]);
  if(JSON.stringify(direct[0].files)!==JSON.stringify(want)) problems.push('direct snapshot files = '+JSON.stringify(direct[0].files));
  const hit=gate.diffHitCheck(['bin/lib/nav/status.cjs','docs/b.md'],tasks,gate.loadSemanticAllowlist(core.readState()),null);
  if(hit.failures.length) problems.push('diff-hit failures: '+hit.failures.map((f)=>f.code+' '+f.evidence.join(' ; ')).join(' || '));
}
if(problems.length){console.log('T140-FAIL '+problems.join(' | '));process.exit(1);}
console.log('T140-OK');
" 2>&1); RC=$?; set -e
assert_exit "plan Files brace-aware split + diff-hit (exit 0 = no problems)" 0 "$RC"
assert_contains "brace group survives parsing and the snapshot; diff-hit matches status.cjs" "T140-OK" "$OUT"

# leg 12: a trailing-slash plan Files entry declares every path under the
# directory at the diff-hit consumer, and nothing past the slash boundary
set +e; OUT=$(t140_probe "
const gate=require('$GOS_ROOT/bin/lib/ops/gate.cjs');
const tasks=[{id:'T4',covers:[],files:['bin/lib/core/']}];
const allow=gate.loadSemanticAllowlist({});
const hit=gate.diffHitCheck(['bin/lib/core/new.cjs'],tasks,allow,null);
if(hit.failures.length) problems.push('directory entry did not declare bin/lib/core/new.cjs: '+hit.failures.map((f)=>f.code).join(','));
const miss=gate.diffHitCheck(['bin/lib/corex/new.cjs'],tasks,allow,null);
if(!miss.failures.some((f)=>f.code==='undeclared-diff-file')) problems.push('directory entry leaked past the slash boundary');
"); RC=$?; set -e
assert_exit "directory-prefix plan entry at diff-hit (exit 0 = no problems)" 0 "$RC"
assert_contains "bin/lib/core/ plan entry declares bin/lib/core/new.cjs only" "T140-OK" "$OUT"

# legs 13-14: a gates.json protect rule with a brace group runs through the
# CLI on a stateless tree (the config layer rides every check set): the
# modified file under the group is evidence, the sibling outside it is not,
# and a staged rename line still matches
T140_PROTECT="$T140_DIR/protect"
mkdir -p "$T140_PROTECT/backend/a" "$T140_PROTECT/backend/b" "$T140_PROTECT/backend/c" "$T140_PROTECT/.gos"
(
  cd "$T140_PROTECT" || exit 1
  git init -q .
  echo a > backend/a/x.cjs; echo b > backend/b/old.cjs; echo c > backend/c/x.cjs
  git add -A && git commit -q -m base
  echo a2 > backend/a/x.cjs; echo c2 > backend/c/x.cjs
  git mv backend/b/old.cjs backend/b/new.cjs
)
printf '%s\n' '{"protect":["backend/{a,b}/**"]}' > "$T140_PROTECT/.gos/gates.json"
set +e; OUT=$(cd "$T140_PROTECT" && node "$GOS" gate flip 2>&1); RC=$?; set -e
assert_exit "protect rule with a brace group fails the gate" 1 "$RC"
assert_contains "modified file under the brace group is protect evidence" "evidence: backend/a/x\.cjs (protect: backend/{a,b}/\*\*)" "$OUT"
assert_eq "sibling outside the group stays out of the evidence" "0" "$(printf '%s\n' "$OUT" | grep -c 'backend/c/x\.cjs (protect' || true)"
assert_contains "renamed porcelain line still matches the protect rule" "evidence: backend/b/old\.cjs -> backend/b/new\.cjs (protect: backend/{a,b}/\*\*)" "$OUT"

t140_teardown
echo "--- T140 summary: $PASS passed, $FAIL failed ---"
