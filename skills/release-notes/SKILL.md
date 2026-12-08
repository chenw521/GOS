---
name: release-notes
description: "Use when preparing a release: a version section has landed in CHANGELOG.md (after gos changelog promote) and the release workflow or `gos changelog notes` is about to run — drafts headline and highlights candidates under a hard evidence protocol, then emits the exact argv for the human to paste."
---

# release-notes

A release body has two halves: a curated manual top region (headline +
highlights, drafted here, chosen by a human, rendered deterministically by
`gos changelog notes`) and GitHub auto notes (PR listing, contributors,
compare link). This skill owns the only non-deterministic steps. It never
renders output itself, never writes files, and touches the network only to
resolve PRs it cites.

## Trigger

- Release preparation: a promoted version section exists and the release
  workflow (or a manual `gh release create`) is about to run — draft BEFORE
  the workflow dispatch, because its inputs carry the picks.
- The human asks for release notes, a headline, or highlights for a tag.

## Inputs

- **Tag**: the promoted version tag (official semver; one optional lowercase
  `v` prefix).
- **Section text**: the target `## [<tag>]` section in CHANGELOG.md. The
  matching corpus is the ref-stripped bullet text — trace-ref paren groups
  removed, whitespace collapsed, issue references like `(#12)` kept. This is
  exactly what the renderer matches against.
- **PR scope**: the merged PRs in the release range, listed with
  `gh pr list --state merged --json number,title,url` (or the compare range).
  Every PR cited must be resolved with `gh` in this drafting session.

## Evidence protocol (hard precondition)

Every candidate carries evidence. A candidate with any unverifiable evidence
is disqualified — drop it, never present it.

1. **Quotes**: each evidence quote is an exact substring of the target
   section's ref-stripped bullet text. Copy it from the section, never from
   memory, a commit subject, or a PR title.
2. **PR citations**: every PR number mentioned was resolved via `gh` in this
   session (title and URL fetched, and it falls inside the release range).
3. **No invention**: no fabricated prose, no change counts as a headline, no
   features the section does not list.

## Selection protocol

1. Draft at least **two headline candidates**: descriptive, user-view, one
   line, at most 120 characters, no leading `#`, no emoji.
2. Draft at least **two highlights sets** of 2–4 picks. Each pick is a
   substring token that matches exactly ONE section bullet — search the
   ref-stripped bullet text to verify before presenting; a token matching
   zero or multiple bullets is disqualified (and the renderer fails closed
   on it anyway).
3. Present candidates **one question at a time**: headline first, then the
   highlights sets. Every candidate is shown with its evidence lines; the
   human selects.

## Output protocol

Emit the exact argv string for the human to paste into the CLI or the
workflow dispatch inputs:

```
--headline "<chosen headline>" --highlights "<tok1>|<tok2>" --prev-url-prefix <releases-url-prefix>
```

- Include `--prev-url-prefix` only when the human supplies the repo's
  releases URL prefix; omit the flag otherwise.
- For workflow dispatch, the same values go into the `headline`,
  `highlights`, and `prev-url-prefix` input fields, one per field, without
  shell quoting.
- The `|` separator is part of the highlights value; tokens never contain
  `|`, and empty inputs are omitted entirely (never passed as empty strings).

## Worked example (dry walkthrough)

Section bullets (ref-stripped):

```
- Fix changelog promote same-day collision on release day
- Add the release notes renderer for curated manual top regions (#12)
- Add the seeded release workflow notes step
```

Headline candidates (presented first, one question, evidence attached):

1. "Release notes become a curated, gated render" — quotes:
   `release notes renderer` and `curated manual top regions` (both exact
   substrings, verified).
2. "Promotion-day notes, curated and fail-closed" — quote:
   `same-day collision on release day` (exact substring, verified).

Human picks 1.

Highlights sets (tokens match-checked unique before presenting):

- Set A: `curated manual top regions` (unique hit, bullet 2) +
  `same-day collision` (unique hit, bullet 1).
- Set B: `seeded release workflow notes` (unique hit, bullet 3) +
  `curated manual top regions` (unique hit, bullet 2).

Human picks A.

Emitted argv (paste-ready):

```
--headline "Release notes become a curated, gated render" --highlights "curated manual top regions|same-day collision" --prev-url-prefix https://github.com/example/example/releases/tag/
```

## Common mistakes

- Quoting a PR title or commit subject as evidence — only section text
  counts; the renderer can only ever match section text.
- Presenting a single candidate and asking "ok?" — two minimum, one question
  at a time, human decides.
- Shipping a pick without match-checking it — a stale token dies the render
  loudly at release time instead of quietly.
- Passing empty strings for skipped inputs — absent inputs omit their blocks
  by design.
