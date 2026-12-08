# Release workflow skeleton for user repositories (Node layer) — dual trigger:
#   1. manual workflow_dispatch with a tag input (recommended);
#   2. optional tag push (commented out below — uncomment to enable).
# validate gates the release path with the gos changelog promote dry-run;
# promote folds [Unreleased] into the version section, commits CHANGELOG.md
# back, and creates the GitHub Release. Publish stays a stub: build chains
# and npm credentials belong to this repository — fill it in before relying
# on it. Irreversible actions (release creation, publish) always run after
# validation, and publish runs last.
name: Release

on:
  workflow_dispatch:
    inputs:
      tag:
        description: 'Tag to release (e.g. v1.2.3)'
        required: true
        type: string
  # push:
  #   tags: ['v*']

permissions:
  contents: read

jobs:
  validate:
    name: Validate release preconditions
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      # Pin the gos version so CI runs the same CLI as local development;
      # bump this pin whenever you upgrade gos.
      - name: Dry-run the changelog promote gate
        env:
          GOS_RELEASE_TAG: ${{ inputs.tag }}
        run: npx -y @chenw521/gos@1.0.0 changelog promote "$GOS_RELEASE_TAG" --dry-run

  promote:
    name: Promote changelog and create GitHub Release
    needs: validate
    runs-on: ubuntu-latest
    permissions:
      contents: write
    env:
      GOS_RELEASE_TAG: ${{ inputs.tag }}
    # Cancellation after the promote commit but before publish leaves the
    # CHANGELOG promoted and the tarball unpublished: re-dispatching the same
    # tag then fails version-rollback (the section already exists). Finish
    # that release by hand — publish, and create the GitHub Release from the
    # committed section — or revert the promote commit first.
    steps:
      - uses: actions/checkout@v5
      - name: Promote [Unreleased] into the version section
        run: npx -y @chenw521/gos@1.0.0 changelog promote "$GOS_RELEASE_TAG"
      - name: Commit changelog and create GitHub Release
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          tag="${GOS_RELEASE_TAG#v}"
          vtag="v$tag"
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add CHANGELOG.md
          git commit -m "chore(release): promote $vtag"
          git push
          awk -v h="## [$tag]" 'index($0, h) == 1 {sec = 1; next} sec && /^## / {exit} sec {print}' \
            CHANGELOG.md > release-notes.md
          # The release tag must point at the promote commit (the tree that
          # carries the promoted CHANGELOG), not the checkout SHA.
          promoted_sha="$(git rev-parse HEAD)"
          [ -s release-notes.md ] || { echo "release notes extraction came up empty — no '## [$tag]' section in CHANGELOG.md"; exit 1; }
          gh release create "$vtag" --target "$promoted_sha" --title "$vtag" \
            --notes-file release-notes.md

  publish:
    name: Publish to npm
    needs: promote
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - name: Publish
        run: echo "TODO: npm publish machinery belongs to this repository (build, NPM_TOKEN, publish) — fill it in; it runs last, after validate and promote"
