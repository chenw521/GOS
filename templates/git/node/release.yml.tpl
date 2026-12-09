# Release workflow skeleton for user repositories (Node layer) — dual trigger:
#   1. manual workflow_dispatch with a tag input (recommended);
#   2. optional tag push (commented out below — uncomment to enable).
# validate gates the release path with the gos changelog promote dry-run;
# promote folds [Unreleased] into the version section, renders the manual
# top region of the release notes with `gos changelog notes`, commits
# CHANGELOG.md back, and creates the GitHub Release (GitHub auto notes
# append the grouped PR listing via --generate-notes; PR grouping lives in
# .github/release.yml). Publish stays a stub: build chains and npm
# credentials belong to this repository — fill it in before relying on it.
# Irreversible actions (release creation, publish) always run after
# validation, and publish runs last.
name: Release

on:
  workflow_dispatch:
    inputs:
      tag:
        description: 'Tag to release (e.g. v1.2.3)'
        required: true
        type: string
      headline:
        description: 'Release headline (optional; draft with the release-notes agent skill before dispatching)'
        required: false
        type: string
      highlights:
        description: 'Highlights picks, "|"-separated unique-substring tokens (optional; from the release-notes skill)'
        required: false
        type: string
      prev-url-prefix:
        description: 'Releases URL prefix for the previous-release link (optional, e.g. https://github.com/owner/repo/releases/tag/)'
        required: false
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
      # Headline and highlights are curated by the release-notes agent skill
      # BEFORE this workflow is dispatched — that pre-dispatch moment is the
      # skill's trigger. An unfilled optional input omits its whole flag, so
      # the default release path renders headless (headline/highlights
      # blocks simply absent from the notes).
      - name: Render the manual top region of the release notes
        env:
          GOS_NOTES_HEADLINE: ${{ inputs.headline }}
          GOS_NOTES_HIGHLIGHTS: ${{ inputs.highlights }}
          GOS_NOTES_PREV_URL_PREFIX: ${{ inputs.prev-url-prefix }}
        run: |
          notes_args=()
          if [ -n "$GOS_NOTES_HEADLINE" ]; then notes_args+=(--headline "$GOS_NOTES_HEADLINE"); fi
          if [ -n "$GOS_NOTES_HIGHLIGHTS" ]; then notes_args+=(--highlights "$GOS_NOTES_HIGHLIGHTS"); fi
          if [ -n "$GOS_NOTES_PREV_URL_PREFIX" ]; then notes_args+=(--prev-url-prefix "$GOS_NOTES_PREV_URL_PREFIX"); fi
          npx -y @chenw521/gos@1.0.0 changelog notes "$GOS_RELEASE_TAG" "${notes_args[@]}" > release-notes.md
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
          # The release tag must point at the promote commit (the tree that
          # carries the promoted CHANGELOG), not the checkout SHA.
          promoted_sha="$(git rev-parse HEAD)"
          [ -s release-notes.md ] || { echo "release notes render produced an empty file — check the render step log for a named gate rejection (missing section, duplicate tag, malformed headline)"; exit 1; }
          gh release create "$vtag" --target "$promoted_sha" --title "$vtag" \
            --notes-file release-notes.md --generate-notes

  publish:
    name: Publish to npm
    needs: promote
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - name: Publish
        run: echo "TODO: npm publish machinery belongs to this repository (build, NPM_TOKEN, publish) — fill it in; it runs last, after validate and promote"
