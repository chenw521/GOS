#!/usr/bin/env bash
# Release-template pin freshness: every `@chenw521/gos@<pin>` occurrence in
# the seeded release workflow template must equal this repo's package.json
# version. The pin rides the release commit that carries the subcommand the
# template invokes — a drifted pin makes fresh-seeded repositories run a CLI
# that lacks (or predates) the pinned behavior. This check is the mechanical
# equality leg; that the pinned version is PUBLISHED is a release-time
# procedural check in the ship checklist, not a build-time truth.
# Usage: bash test/checks/release-notes-pin.sh   (exit 0 = pass, 1 = drift)
set -uo pipefail

GOS_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TPL="$GOS_ROOT/templates/git/node/release.yml.tpl"
PKG="$GOS_ROOT/package.json"

fail=0
die() { echo "release-notes-pin: FAIL — $1"; fail=1; }

[ -f "$TPL" ] || die "release workflow template missing: templates/git/node/release.yml.tpl"
[ -f "$PKG" ] || die "package.json missing at the repo root"

pkg_version="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("version",""))' "$PKG" 2>/dev/null)" || pkg_version=""
[ -n "$pkg_version" ] || die "package.json carries no version string"

pins="$(grep -oE '@chenw521/gos@[0-9]+\.[0-9]+\.[0-9]+[^ "'"'"']*' "$TPL" 2>/dev/null | sort -u || true)"
if [ -z "$pins" ]; then
  die "template carries no '@chenw521/gos@<pin>' invocation — the seeded release workflow must invoke the CLI through the pinned scoped package"
fi

extra="$(printf '%s\n' "$pins" | grep -vc "gos@$pkg_version$" || true)"
if [ "$extra" -ne 0 ]; then
  drifted="$(printf '%s\n' "$pins" | grep -v "gos@$pkg_version$" | tr '\n' ' ')"
  die "pin drift: template pins $drifted but package.json version is $pkg_version — bump the template pin(s) in the same commit that carries the subcommand, or re-version the release"
fi

count="$(grep -c "npx -y @chenw521/gos@$pkg_version" "$TPL" || true)"
[ "$count" -ge 1 ] || die "no 'npx -y @chenw521/gos@$pkg_version' invocation found — the template must run the CLI through the version-matching pin"

if [ "$fail" -eq 0 ]; then
  echo "release-notes-pin: all checks passed (pin gos@$pkg_version == package.json version, $count invocation(s))"
fi
exit "$fail"
