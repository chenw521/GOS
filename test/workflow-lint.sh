#!/usr/bin/env bash
# Structural lint for .github/workflows/*.yml (red-team : grep-based
# checks stand in for a non-existent external workflow linter — zero extra
# dependencies, works offline). Per workflow it asserts:
#   1. an `on:` trigger key exists;
#   2. `jobs:` exists and declares at least one job id;
#   3. the `needs:` graph is acyclic (Kahn peeling);
#   4. `permissions` grants `contents: read` — either at top level (applies to
#      every job that does not override it) or in every job block.
# The seeded release template (templates/git/node/release.yml.tpl) is rendered
# through the real gitseed renderer and linted like any workflow, plus the
# template contracts:
#   5. validate/promote invoke the pinned scoped package
#      (`npx -y @chenw521/gos@<pin>` — the bare npm name `gos` is an
#      unrelated third-party package and must never appear); --dry-run only
#      in validate, real promote only in promote;
#   6. the promote job needs validate, carries job-level `contents: write`,
#      receives the tag through an env indirection (never a direct
#      `${{ inputs.tag }}` outside an env value), commits CHANGELOG.md back,
#      renders the release notes through `gos changelog notes` with the
#      optional-input if-guards, and creates the GitHub Release with
#      --generate-notes;
#   7. publish stays an echo TODO stub gated on promote (publish machinery
#      belongs to the user repository);
#   8. every dispatch input travels ONLY through env values: a `${{ inputs.* }}`
#      occurrence anywhere except a `KEY: ${{ inputs.x }}` value line is a
#      violation (asserted per workflow, both self and rendered template).
# Usage: bash test/workflow-lint.sh    (exit 0 = pass, 1 = violation)
set -uo pipefail

GOS_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WF_DIR="$GOS_ROOT/.github/workflows"
TPL="$GOS_ROOT/templates/git/node/release.yml.tpl"
GSEED="$GOS_ROOT/bin/lib/ops/gitseed.cjs"

fail=0
found=0

# Sandbox for the rendered template. An enclosing runner's TESTBASE is used
# when exported; otherwise the base is created under .gos/cache and swept on
# exit (never the shared /tmp).
LINT_SB=""
sweep() { [ -n "$LINT_SB" ] && rm -rf "$LINT_SB"; }
if [ -n "${TESTBASE:-}" ] && [ -d "$TESTBASE" ]; then
  LINT_SB="$(mktemp -d "$TESTBASE/workflow-lint-XXXXXX")"
else
  LINT_SB="$(mktemp -d "$GOS_ROOT/.gos/cache/workflow-lint-XXXXXX")"
fi
trap sweep EXIT

# Emit one job id per line for a workflow (ids = 2-space-indented keys under
# the top-level `jobs:` mapping).
wf_jobs() {
  awk '
    /^jobs:/ { injobs = 1; next }
    injobs && /^[^ \t]/ { injobs = 0 }
    injobs && /^  [A-Za-z0-9_-]+:/ {
      id = $1; sub(/:$/, "", id); print id
    }
  ' "$1"
}

# Emit "job dep" edges from `needs:` values (inline scalar, inline [list],
# or block-style list items under `needs:`).
wf_edges() {
  awk '
    /^jobs:/ { injobs = 1; next }
    injobs && /^[^ \t]/ { injobs = 0 }
    injobs && /^  [A-Za-z0-9_-]+:/ {
      cur = $1; sub(/:$/, "", cur); inneeds = 0; next
    }
    injobs && cur != "" && /^    needs:/ {
      inneeds = 1
      v = $0; sub(/^    needs:/, "", v); gsub(/[\[\], \t]/, " ", v)
      n = split(v, a, / +/)
      for (i = 1; i <= n; i++) if (a[i] != "") print cur, a[i]
      next
    }
    injobs && inneeds && /^ +- / {
      v = $0; sub(/^ +- /, "", v); gsub(/[\[\],]/, "", v); gsub(/ /, "", v)
      if (v != "") print cur, v
      next
    }
    injobs && /^    [A-Za-z0-9_-]+:/ { inneeds = 0 }
  ' "$1"
}

# Print the body lines of one job block (the 2-space-indented key `job`
# under `jobs:` up to the next job key or end of the jobs mapping).
job_block() {
  awk -v job="$1" '
    /^jobs:/ { injobs = 1; next }
    injobs && /^[^ \t]/ { injobs = 0 }
    injobs && /^  [A-Za-z0-9_-]+:/ {
      cur = $1; sub(/:$/, "", cur); injob = (cur == job); next
    }
    injob { print }
  ' "$2"
}

# Kahn peeling over jobs+edges; returns 1 when the needs graph has a cycle
# (a dep that never resolves keeps its job stranded — that is a failure too).
needs_has_cycle() {
  local jobs_file="$1" edges_file="$2"
  local -A deps=() done=()
  local j d ok progress total=0
  while IFS= read -r j; do
    [ -n "$j" ] || continue
    deps["$j"]=""; total=$((total + 1))
  done < "$jobs_file"
  while IFS= read -r j d; do
    [ -n "$j" ] || continue
    deps["$j"]="${deps[$j]:-} $d"
  done < "$edges_file"
  progress=1
  while (( progress )); do
    progress=0
    for j in "${!deps[@]}"; do
      [ -n "${done[$j]:-}" ] && continue
      ok=1
      for d in ${deps[$j]}; do
        [ -z "${done[$d]:-}" ] && { ok=0; break; }
      done
      if (( ok )); then done["$j"]=1; progress=1; fi
    done
  done
  (( ${#done[@]} < total ))
}

# Run the four structural checks over one workflow file; FAIL lines carry
# the given label (a repo-relative path or an explicit template marker).
lint_one() {
  local wf="$1" label="$2"

  if ! grep -Eq '^on:' "$wf"; then
    echo "FAIL $label: missing 'on:' trigger key"
    fail=1
  fi

  local jobs_file edges_file job_count
  jobs_file="$(mktemp)"; edges_file="$(mktemp)"
  wf_jobs "$wf" > "$jobs_file"
  wf_edges "$wf" > "$edges_file"
  job_count="$(grep -c . "$jobs_file" || true)"
  if [ "$job_count" -lt 1 ]; then
    echo "FAIL $label: 'jobs:' missing or no job ids declared"
    fail=1
  else
    if needs_has_cycle "$jobs_file" "$edges_file"; then
      echo "FAIL $label: 'needs:' graph contains a cycle (or an unresolvable dep)"
      fail=1
    fi
  fi
  rm -f "$jobs_file" "$edges_file"

  if grep -q '^permissions:' "$wf" && \
     awk '/^permissions:/{f=1;next} f && /^[^ \t]/{f=0} f && /contents: read/{ok=1} END{exit !ok}' "$wf"; then
    : # top-level contents: read covers every job that does not override it
  else
    local bad_jobs
    bad_jobs="$(awk '
      /^jobs:/ { injobs = 1; next }
      injobs && /^[^ \t]/ { injobs = 0 }
      injobs && /^  [A-Za-z0-9_-]+:/ {
        if (cur != "" && (perm == 0 || cr == 0)) print cur
        cur = $1; sub(/:$/, "", cur); perm = 0; cr = 0; next
      }
      injobs && cur != "" && /^ +permissions:/ { perm = 1 }
      injobs && cur != "" && /contents: read/ { cr = 1 }
      END { if (cur != "" && (perm == 0 || cr == 0)) print cur }
    ' "$wf")"
    if [ -n "$bad_jobs" ]; then
      echo "FAIL $label: job(s) without 'permissions: contents: read':$(printf '\n  %s' $bad_jobs)"
      fail=1
    fi
  fi

  # Dispatch inputs reach the shell only through env values: every
  # `${{ inputs.* }}` occurrence must be a `KEY: ${{ inputs.x }}` value
  # line. Anything else (inside run: bodies, plain expressions) is a
  # shell-injection surface and fails here.
  local bad_inputs
  bad_inputs="$(grep -n '\${{ inputs\.' "$wf" | grep -vE '^[0-9]+:[[:space:]]*[A-Z_][A-Z0-9_]*: \$\{\{ inputs\.[A-Za-z0-9_-]+ \}\}[[:space:]]*$' || true)"
  if [ -n "$bad_inputs" ]; then
    echo "FAIL $label: dispatch input outside an env value line (env indirection only):"
    printf '  %s\n' $bad_inputs
    fail=1
  fi
}

for wf in "$WF_DIR"/*.yml; do
  [ -e "$wf" ] || continue
  found=1
  rel="${wf#"$GOS_ROOT"/}"
  lint_one "$wf" "$rel"
done

if (( ! found )); then
  echo "FAIL: no workflow files found under .github/workflows/"
  exit 1
fi

# --- seeded release template: render through the real gitseed renderer,
# lint like any workflow, then assert the template contracts ---
if [ ! -f "$TPL" ]; then
  echo "FAIL templates/git/node/release.yml.tpl: master missing"
  fail=1
elif [ ! -f "$GSEED" ]; then
  echo "FAIL templates/git/node/release.yml.tpl: gitseed renderer missing ($GSEED)"
  fail=1
else
  rendered="$LINT_SB/release.yml"
  if ! GSEED="$GSEED" RENDER_OUT="$rendered" node -e "
    const g = require(process.env.GSEED);
    const out = g.render({ codeowner: '@octocat', repo: 'octocat/widget' })['.github/workflows/release.yml'];
    if (!out) { console.error('render produced no .github/workflows/release.yml'); process.exit(1); }
    require('fs').writeFileSync(process.env.RENDER_OUT, out);
  "; then
    echo "FAIL templates/git/node/release.yml.tpl: gitseed render failed"
    fail=1
  else
    lint_one "$rendered" "templates/git/node/release.yml.tpl (rendered)"

    vb="$(job_block validate "$rendered")"
    pb="$(job_block promote "$rendered")"
    ub="$(job_block publish "$rendered")"
    if [ -z "$vb" ] || [ -z "$pb" ] || [ -z "$ub" ]; then
      echo "FAIL templates/git/node/release.yml.tpl: validate/promote/publish job blocks must all be declared"
      fail=1
    else
      # Contract: pinned scoped invocation — dry-run in validate, real
      # promote + notes render in promote, the bare third-party name nowhere.
      if [ "$(grep -c 'npx -y @chenw521/gos@' "$rendered" || true)" -eq 3 ] \
         && printf '%s\n' "$vb" | grep -qF 'changelog promote "$GOS_RELEASE_TAG" --dry-run' \
         && printf '%s\n' "$pb" | grep -qF 'changelog promote "$GOS_RELEASE_TAG"' \
         && printf '%s\n' "$pb" | grep -qF 'changelog notes "$GOS_RELEASE_TAG"' \
         && ! printf '%s\n' "$pb" | grep -qF -- '--dry-run' \
         && ! grep -qE 'npx gos' "$rendered"; then
        : # ok
      else
        echo "FAIL templates/git/node/release.yml.tpl: pinned scoped invocation contract violated (need 3x 'npx -y @chenw521/gos@': dry-run in validate, promote + notes in promote; never bare 'npx gos')"
        fail=1
      fi

      # Contract: promote job writes back — needs validate, job-level
      # contents: write, CHANGELOG.md commit+push, notes render with the
      # optional-input if-guards, GitHub Release creation with
      # --generate-notes.
      if printf '%s\n' "$pb" | grep -qF 'needs: validate' \
         && printf '%s\n' "$pb" | grep -q '^    permissions:$' \
         && printf '%s\n' "$pb" | grep -q '^      contents: write$' \
         && printf '%s\n' "$pb" | grep -qF 'git add CHANGELOG.md' \
         && printf '%s\n' "$pb" | grep -qF 'git commit' \
         && printf '%s\n' "$pb" | grep -qF 'git push' \
         && printf '%s\n' "$pb" | grep -qF 'gh release create' \
         && printf '%s\n' "$pb" | grep -qF -- '--generate-notes' \
         && printf '%s\n' "$pb" | grep -qF 'if [ -n "$GOS_NOTES_HEADLINE" ]' \
         && printf '%s\n' "$pb" | grep -qF 'if [ -n "$GOS_NOTES_HIGHLIGHTS" ]' \
         && printf '%s\n' "$pb" | grep -qF 'if [ -n "$GOS_NOTES_PREV_URL_PREFIX" ]' \
         && printf '%s\n' "$pb" | grep -qF 'release-notes.md'; then
        : # ok
      else
        echo "FAIL templates/git/node/release.yml.tpl: promote job contract violated (needs: validate, job-level 'contents: write', CHANGELOG.md commit+push, notes render with env-gated optional-input guards, gh release create --generate-notes)"
        fail=1
      fi

      # Contract: publish stays an echo TODO stub gated on promote.
      if printf '%s\n' "$ub" | grep -qF 'echo "TODO' \
         && printf '%s\n' "$ub" | grep -qF 'needs: promote'; then
        : # ok
      else
        echo "FAIL templates/git/node/release.yml.tpl: publish must stay an echo TODO stub with 'needs: promote'"
        fail=1
      fi

      # Contract: the tag input travels only through an env indirection —
      # every `inputs.tag` occurrence must be an env value line, and both
      # gos jobs must declare one.
      bad_tag="$(grep -n 'inputs\.tag' "$rendered" | grep -vE '^[0-9]+:[[:space:]]*[A-Z_][A-Z0-9_]*: \$\{\{ inputs.tag \}\}$' || true)"
      n_indirect="$(grep -cE '^[[:space:]]*GOS_RELEASE_TAG: \$\{\{ inputs.tag \}\}$' "$rendered" || true)"
      if [ -z "$bad_tag" ] && [ "$n_indirect" -ge 2 ]; then
        : # ok
      else
        echo "FAIL templates/git/node/release.yml.tpl: tag input must travel only through 'GOS_RELEASE_TAG: \${{ inputs.tag }}' env values (>=2, one per gos job); direct or other uses: ${bad_tag:-none}"
        fail=1
      fi
    fi
  fi
fi

if (( fail )); then
  echo "workflow-lint: FAIL"
  exit 1
fi
echo "workflow-lint: all checks passed"
