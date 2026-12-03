#!/usr/bin/env bash
# gos-map:fn bin/lib/core/fsio.cjs#fn:expandGlobBraces bin/lib/core/fsio.cjs#fn:globToRegex
# gos-map:cmd gate,plan
# Glob matcher dialect: single-level brace groups fan out to one anchored
# regex per alternative, a trailing slash on the whole entry means the
# directory and everything under it, bare names stay exact, ** still crosses
# separators, nested groups and over-64 expansions die loudly, and the
# wildcard grammar keeps its old meaning.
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

t140_teardown
echo "--- T140 summary: $PASS passed, $FAIL failed ---"
