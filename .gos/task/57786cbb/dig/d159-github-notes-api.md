# D-159 dig evidence — GitHub release-notes mechanics (official docs, fetched 2026-12-08)

Source pages:
- https://docs.github.com/en/rest/releases/releases (POST /repos/{owner}/{repo}/releases)
- https://docs.github.com/en/repositories/releasing-projects-on-github/automatically-generated-release-notes

## Excerpt 1 — create-release body parameter, `generate_release_notes`

> Whether to automatically generate the name and body for this release.
> If name is specified, the specified name will be used; otherwise, a name
> will be automatically generated. **If body is specified, the body will be
> pre-pended to the automatically generated notes.**
> Default: `false`

Verdict: a `--notes-file` body sits on TOP of the auto-generated section;
"What's Changed" + contributors + "Full Changelog" are APPENDED below it.

## Excerpt 2 — automatically-generated-release-notes, configuration options

> `changelog.categories[*].title` — Required. The title of a category of
>   changes in release notes.
> `changelog.categories[*].labels` — Required. Labels that qualify a pull
>   request for this category. Use `*` as a catch-all for pull requests
>   that didn't match any of the previous categories.
> Configuration file: `.github/release.yml` (or `.yaml`); a custom path can
> be passed via `configuration_file_path` on POST /releases/generate-notes.

Verdict: PR scenario grouping (per-scenario) is configured per repository via
label categories in `.github/release.yml`; GitHub renders the grouped list.
