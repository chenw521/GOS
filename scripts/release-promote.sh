#!/usr/bin/env bash
# Thin entry point for the self-repo release workflow
# (.github/workflows/release.yml, promote stage). Everything real lives in
# the delegated subcommand: the precondition gate (semver shape, tag ==
# package.json version, ordering above the newest section, entry
# validation), the changelog lock, and the named failure reasons
# (changelog-missing, no-header, no-unreleased, multi-unreleased,
# invalid-tag, nothing-to-release, invalid-entry, no-package-json,
# package-version-mismatch, version-rollback, already-promoted). The
# GOS_SELF_ROOT / GOS_RELEASE_ROOT overrides the old helper accepted are
# retired — the subcommand resolves the changelog root itself (git toplevel
# → nearest .gos/ ancestor → cwd), which is this repo root for the
# workflow.
set -eu

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.."
exec node bin/gos.cjs changelog promote "$@"
