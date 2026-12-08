// task/changelog — `gos changelog` command family: the single-track
// CHANGELOG.md writer plus its structure linter.
//
// `add` is a template-instantiated entry generator, never free text. The
// generated bullet contract (enforced by ops/changelog-core.validateEntry,
// consumed same-source so generator and linter can never drift):
//   `- <CategoryVerb> <one-sentence user summary> (<D-nn/R-nn refs>) [YYYY-MM-DD]`
// Deterministic defaults:
//   - CategoryVerb: --type value, else 'Add'; must be one of
//     changelog-core.CATEGORY_VERBS (fail-closed, full list on miss).
//   - user summary: --summary arg > task-scoped state.json cache
//     (changelog_user_summary) > interactive TTY ask; none available and
//     non-TTY/headless → refuse (no silent fallback). First successful value
//     is cached task-scoped in state.json.
//   - trace refs: --refs "D-nn,R-nn" override, else derived from the active
//     task = covered decisions then active requirements (state order),
//     '/'-joined; empty derivation → refuse (fail-closed).
//   - date stamp: changelog-core.utcToday() — the single UTC time source.
// Write safety: the changelog location resolves through the single
// root-anchored resolver in ops/changelog-core ( — never process cwd, so
// subdir invocations can no longer bootstrap a foreign CHANGELOG); a missing
// file bootstraps from templates/git/CHANGELOG.md.tpl resolved off
// GOS_SELF_ROOT (a decoy ./templates in the target repo cannot shadow the
// master); the CHANGELOG.md + state.json read-modify-write runs under a
// dedicated O_EXCL lockfile (.gos/cache/changelog.lock, shared implementation
// in ops/changelog-core) with bounded wait-retry so concurrent adds serialize
// instead of dying or losing entries; file replacement is
// temp-write + atomic rename. The family is read-class at dispatch level and
// mutates under its own internal lock (the concerns pattern — the shared
// .gos/.lock is die-on-contention and must not gate concurrent adds).
// .changes.md is sealed read-only history: this module never touches it.
// `lint` is the post-hoc enforcement sweep — read-only, no lock, exits 1
// listing every violation individually (English).
// `promote <tag> [--dry-run]` is the release path: it folds [Unreleased]
// into a new version section (ops/changelog-core.promoteUnreleased) after a
// gate ladder (missing file / no header / no [Unreleased] / multi-
// [Unreleased] / non-semver tag / idempotence short-circuit / ordering /
// nothing-to-release / per-entry validator / package.json version match).
// Promote is state-free at dispatch: no active task, no summary resolution —
// the tag argument and the changelog file carry all context. The idempotence
// short-circuit (already promoted today, [Unreleased] empty) sits BEFORE the
// ordering leg: compareTag treats tag equality as a rollback, so an
// ordering-first layout would make the already-promoted rerun exit 1.
// --dry-run runs the ladder read-only and never acquires the lock; a real
// promote re-reads and re-gates under the dedicated changelog lock (same
// pattern as add) so a file changed while waiting is re-verified before the
// write.
// `notes <tag> [flags]` is the read-only release-notes renderer: it turns a
// promoted version section into the ORCA-style manual top region of a
// release body (ops/changelog-notes owns the gates, the layout and the
// highlights matcher; this shell owns argv parsing and stdout purity — the
// rendered markdown is the only stdout content, GitHub auto notes append
// the PR listing via `gh release create --generate-notes` downstream).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const core = require('../core/index.cjs');
const clcore = require('../ops/changelog-core.cjs');
const notes = require('../ops/changelog-notes.cjs');

const TEMPLATE_MASTER = path.join(core.GOS_SELF_ROOT, 'templates', 'git', 'CHANGELOG.md.tpl');

function cmdChangelog(args) {
  const sub = String((args || [])[0] || '').toLowerCase();
  if (sub === 'add') {
    cmdChangelogAdd((args || []).slice(1)).catch((e) => {
      core.die(`changelog add: ${e && e.message ? e.message : e}`);
    });
    return;
  }
  if (sub === 'lint') {
    cmdChangelogLint();
    return;
  }
  if (sub === 'promote') {
    cmdChangelogPromote((args || []).slice(1));
    return;
  }
  if (sub === 'notes') {
    cmdChangelogNotes((args || []).slice(1));
    return;
  }
  core.die('Usage: gos changelog add [--summary "<one sentence>"] [--type <verb>] [--refs "D-nn,R-nn"] | gos changelog lint | gos changelog promote <tag> [--dry-run] | gos changelog notes <tag> [--headline "<text>"] [--highlights "tok|tok"] [--keep-refs] [--prev-url-prefix <prefix>]');
}

// Fail-closed order: active-state gate → summary resolution (arg > cache >
// TTY ask; exhausted non-TTY → refuse) → verb/refs contract → shared
// validator → bootstrap/insert under the changelog lock. The TTY ask runs
// BEFORE the lock is taken: waiting on a human while holding the write lock
// would block every other add for the whole prompt duration.
async function cmdChangelogAdd(rest) {
  const opts = parseAddArgs(rest);

  core.readState._mode = 'write';
  const st = core.readState();
  if (!st) core.die(`${core.CONTRACTS.state_semantics.noActiveTask} \`gos init\` first.`);

  let summary = null;
  if (typeof opts.summary === 'string' && opts.summary.trim()) {
    summary = opts.summary.trim();
  } else if (typeof st.changelog_user_summary === 'string' && st.changelog_user_summary.trim()) {
    summary = st.changelog_user_summary.trim();
  } else if (!core.isHeadlessEnv() && process.stdin.isTTY) {
    console.log('changelog add: no --summary and no cached summary for this task.');
    const ans = await core.ask('One-sentence user-facing summary of this task: ');
    if (typeof ans === 'string' && ans.trim()) summary = ans.trim();
  }
  if (summary == null) {
    core.die('changelog add: no user summary available — pass --summary "<one sentence>" or run once from an interactive terminal to cache it for this task (non-interactive has no fallback)');
  }

  // If the summary already opens with a category verb, do not stack another
  // one on top ("Add Fix ..." reads as a duplication artifact). A Conventional
  // Commits token (e.g. "feat:" / "fix(ops):") passes through verbatim so the
  // bullet derives a well-formed aggregate subject at push time.
  let verb = opts.type || null;
  const conventional = typeof verb === 'string' && /^(feat|fix|docs|refactor|test|chore|ci|build|perf|revert)(\([a-z0-9-]+\))?:$/.test(verb);
  if (!verb) {
    const first = String(summary).split(/\s+/)[0];
    verb = clcore.CATEGORY_VERBS.includes(first) ? '' : 'Add';
  }
  if (verb && !conventional && !clcore.CATEGORY_VERBS.includes(verb)) {
    core.die(`changelog add: --type '${verb}' is not a category verb or conventional token (feat:|fix(ops):…) — allowed verbs: ${clcore.CATEGORY_VERBS.join(', ')}`);
  }
  const refsArg = opts.refs ? parseRefsArg(opts.refs) : null;

  clcore.acquireChangelogLock();
  try {
    const st2 = core.readState();
    if (!st2) core.die(`${core.CONTRACTS.state_semantics.noActiveTask} \`gos init\` first.`);
    const derived = refsArg ? { refs: refsArg } : deriveTraceRefs(st2);
    if (derived.tooBroad) {
      core.die(`changelog add: ${derived.refs.length}+ trace refs derivable (too broad for one entry) — pass --refs "D-nn,R-nn" (max 4) naming the refs this change actually belongs to`);
    }
    const refs = derived.refs;
    if (!refs.length) {
      core.die('changelog add: no trace refs derivable from the active task (no covered decisions, no active requirements) — pass --refs "D-nn,R-nn" explicitly');
    }
    const entry = `- ${[verb, summary].filter(Boolean).join(' ')} (${refs.join('/')}) [${clcore.utcToday()}]`;
    const verdict = clcore.validateEntry(entry);
    if (!verdict.ok) {
      console.error('✗ changelog add: generated entry rejected by the shared validator — rewrite the summary:');
      for (const e of verdict.errors) console.error(`  ✗ ${e}`);
      process.exit(1);
    }

    let text;
    let bootstrapped = false;
    try {
      text = fs.readFileSync(clcore.resolveChangelogMd(), 'utf8');
    } catch {
      text = loadChangelogSkeleton();
      bootstrapped = true;
    }
    const parsed = clcore.parseChangelog(text);
    if (!parsed.hasHeader) {
      core.die(`changelog add: CHANGELOG.md lacks a top-level '# ' title — restore the Keep a Changelog header or delete the file so add can bootstrap it (master: ${path.relative(core.GOS_SELF_ROOT, TEMPLATE_MASTER)})`);
    }
    if (!parsed.hasUnreleasedHeading) {
      core.die("changelog add: CHANGELOG.md has no '## [Unreleased]' section — add the heading (Keep a Changelog skeleton) or delete the file so add can bootstrap it");
    }
    const ins = insertUnreleasedTop(text, entry);
    if (!ins.ok) core.die(`changelog add: cannot insert entry — ${ins.reason}`);
    core.writeAtomicText(clcore.resolveChangelogMd(), ins.text);
    if (bootstrapped) console.log('✓ bootstrapped CHANGELOG.md from the Keep a Changelog master template');
    if (st2.changelog_user_summary !== summary) {
      st2.changelog_user_summary = summary;
      core.writeState(st2);
    }
    console.log('✓ changelog entry written to CHANGELOG.md [Unreleased]:');
    console.log(`  ${entry}`);
  } finally {
    clcore.releaseChangelogLock();
  }
}

// Post-hoc enforcement over CHANGELOG.md using the same changelog-core
// validators the add generator pre-writes with — one validator, zero drift.
// Zone discriminant: [Unreleased] is the add-generated zone, so every entry
// gets full validateEntry; versioned sections are promote products plus
// hand-written history, so they get the structural format checks only and are
// never entry-validated. A missing file is an advisory, not a failure —
// obligations start once the file exists, and the next `add` bootstraps it.
// Lint is format-only and state-free: the batch-record obligation (did this
// batch add a changelog record?) is a structural-delta question enforced by
// the ship ritual and the gate's changelog obligation leg, not by lint.
function cmdChangelogLint() {
  let text;
  try {
    text = fs.readFileSync(clcore.resolveChangelogMd(), 'utf8');
  } catch {
    console.log("⚠ changelog lint: CHANGELOG.md not found — obligations start once the file exists; the next 'gos changelog add' bootstraps it from the Keep a Changelog master template (advisory, not blocking)");
    process.exit(0);
  }

  const violations = [];

  for (const err of clcore.validateStructure(text).errors) {
    violations.push(err);
  }

  const parsed = clcore.parseChangelog(text);
  const lineOfFirst = new Map();
  text.split(/\r?\n/).forEach((l, i) => {
    const m = l.match(/^[ \t]*-[ \t]+(\S.*)$/);
    if (!m) return;
    const norm = `- ${m[1].trim()}`;
    if (!lineOfFirst.has(norm)) lineOfFirst.set(norm, i + 1);
  });
  for (const entry of parsed.unreleased) {
    const verdict = clcore.validateEntry(entry);
    if (verdict.ok) continue;
    const at = lineOfFirst.get(entry);
    const loc = at ? `CHANGELOG.md:${at}` : 'CHANGELOG.md';
    for (const e of verdict.errors) violations.push(`${loc}: [Unreleased] entry '${entry}' — ${e}`);
  }

  if (violations.length) {
    console.error(`✗ changelog lint: ${violations.length} violation(s) in CHANGELOG.md:`);
    for (const v of violations) console.error(`  ✗ ${v}`);
    process.exit(1);
  }
  const n = parsed.unreleased.length;
  console.log(`✓ changelog lint: CHANGELOG.md clean — structural format checks pass, ${n} [Unreleased] ${n === 1 ? 'entry' : 'entries'} validated, ${parsed.versions.length} version section(s) checked structurally`);
  process.exit(0);
}

// `promote` gate ladder — the shared gate function behind both the read-only
// pass and the under-lock re-check. Every rejection dies with a named English
// reason and leaves the file untouched; the idempotence short-circuit prints
// and exits 0; success returns the parsed document. Gate order is fixed:
// file-shape gates first (missing/header/unreleased/multi), then the tag
// grammar, then idempotence BEFORE ordering (compareTag verdicts equality as
// a rollback), then content presence, per-entry validation, and the
// package.json version match resolved off the changelog project root (never
// process cwd). Success returns the parsed document plus the promoted text
// computed by the ordering probe — the real promote writes exactly that text
// under the lock.

const PROMOTE_USAGE = 'gos changelog promote <tag> [--dry-run]';

function parsePromoteArgs(rest) {
  let tag = null;
  let dryRun = false;
  for (const a of rest) {
    if (a === '--dry-run') { dryRun = true; continue; }
    if (String(a).startsWith('--')) {
      core.die(`changelog promote: unknown argument '${a}' — usage: ${PROMOTE_USAGE}`);
    }
    if (tag !== null) {
      core.die(`changelog promote: exactly one positional <tag> is allowed (got '${a}' after '${tag}') — usage: ${PROMOTE_USAGE}`);
    }
    tag = a;
  }
  if (tag == null) core.die(`Usage: ${PROMOTE_USAGE}`);
  return { tag: String(tag), dryRun };
}

function promoteGates(text, tag, canonicalTag) {
  const parsed = clcore.parseChangelog(text);
  if (!parsed.hasHeader) {
    core.die("changelog promote: no-header — CHANGELOG.md lacks a top-level '# ' title — restore the Keep a Changelog header first");
  }
  if (!parsed.hasUnreleasedHeading) {
    core.die("changelog promote: no-unreleased — CHANGELOG.md has no '## [Unreleased]' section — nothing accumulates without it");
  }
  const unreleasedHeadings = text.split(/\r?\n/).filter((l) => clcore.UNRELEASED_RE.test(l)).length;
  if (unreleasedHeadings > 1) {
    core.die(`changelog promote: multi-unreleased — ${unreleasedHeadings} '## [Unreleased]' headings found (exactly one allowed) — merge them first`);
  }
  if (!clcore.isOfficialSemver(tag)) {
    core.die(`changelog promote: invalid-tag '${tag}' — not an official semver release tag (an uppercase 'V' prefix is rejected, never normalized — pass e.g. 1.2.3 or v1.2.3)`);
  }
  const newest = parsed.versions[0];
  if (newest && newest.tag === canonicalTag && parsed.unreleased.length === 0 && newest.date === clcore.utcToday()) {
    console.log(`✓ changelog promote: already-promoted — [${canonicalTag}] is the newest section dated ${newest.date} with [Unreleased] empty (nothing to do)`);
    process.exit(0);
  }
  // Ordering + content presence ride the pure promoteUnreleased verdict: it
  // owns the semver comparator that mirrors scripts/release-validate.sh, so
  // the gate and the writer share one verdict source (zero drift). At this
  // point the header gates above already passed, so its verdicts here are
  // 'version-rollback' (tag not strictly above the newest section — equality
  // included, which is why this leg sits AFTER the idempotence short-circuit)
  // or 'nothing-to-release'.
  const probe = clcore.promoteUnreleased(text, canonicalTag);
  if (!probe.ok) {
    if (probe.reason === 'nothing-to-release') {
      core.die('changelog promote: nothing-to-release — [Unreleased] holds no entries to fold into a version section');
    }
    const newestTag = newest ? newest.tag : 'none';
    core.die(`changelog promote: ${probe.reason} — ${canonicalTag} does not sort strictly above the newest section [${newestTag}] — promote only moves forward`);
  }
  const bad = [];
  for (const entry of parsed.unreleased) {
    const verdict = clcore.validateEntry(entry);
    if (!verdict.ok) bad.push({ entry, errors: verdict.errors });
  }
  if (bad.length) {
    console.error(`✗ changelog promote: invalid-entry — ${bad.length} [Unreleased] ${bad.length === 1 ? 'entry' : 'entries'} fail the shared validator — promote never launders invalid entries into the lint-exempt zone:`);
    for (const b of bad) {
      for (const e of b.errors) console.error(`  ✗ ${b.entry} — ${e}`);
    }
    process.exit(1);
  }
  const pkgPath = path.join(clcore.changelogProjectRoot(), 'package.json');
  let pkgRaw = null;
  try {
    pkgRaw = fs.readFileSync(pkgPath, 'utf8');
  } catch {
    core.die(`changelog promote: no-package-json — ${pkgPath} not found — the release tag must be checked against the package manifest; add a package.json with a version field first`);
  }
  let pkgVersion = null;
  try {
    const obj = JSON.parse(pkgRaw);
    pkgVersion = obj && typeof obj.version === 'string' ? obj.version : null;
  } catch (e) {
    core.die(`changelog promote: package-json-unreadable — ${pkgPath} does not parse (${e.message}) — fix the manifest, then re-run`);
  }
  if (pkgVersion == null) {
    core.die(`changelog promote: package-json-unreadable — ${pkgPath} carries no version string — the release tag must equal the manifest version`);
  }
  if (canonicalTag !== pkgVersion) {
    core.die(`changelog promote: package-version-mismatch — tag ${canonicalTag} != package.json version ${pkgVersion} — the release tag must equal the manifest version exactly`);
  }
  return { parsed, promotedText: probe.text };
}

function cmdChangelogPromote(rest) {
  const opts = parsePromoteArgs(rest);
  const canonicalTag = opts.tag.replace(/^v/, '');

  const changelogPath = clcore.resolveChangelogMd();
  let text;
  try {
    text = fs.readFileSync(changelogPath, 'utf8');
  } catch {
    core.die(`changelog promote: changelog-missing — ${changelogPath} not found — run 'gos changelog add' first to bootstrap it`);
  }
  const gates = promoteGates(text, opts.tag, canonicalTag);

  if (opts.dryRun) {
    const n = gates.parsed.unreleased.length;
    console.log(`✓ changelog promote (dry-run): gates pass — [Unreleased] holds ${n} promotable ${n === 1 ? 'entry' : 'entries'}; no lock taken, nothing written`);
    process.exit(0);
  }

  clcore.acquireChangelogLock();
  let nPromoted = 0;
  try {
    let lockText;
    try {
      lockText = fs.readFileSync(changelogPath, 'utf8');
    } catch {
      core.die(`changelog promote: changelog-missing — ${changelogPath} vanished while waiting on the changelog lock`);
    }
    const lockGates = promoteGates(lockText, opts.tag, canonicalTag);
    core.writeAtomicText(changelogPath, lockGates.promotedText);
    nPromoted = lockGates.parsed.unreleased.length;
  } finally {
    clcore.releaseChangelogLock();
  }
  console.log(`✓ changelog promote: [Unreleased] folded into ## [${canonicalTag}] - ${clcore.utcToday()} — ${nPromoted} ${nPromoted === 1 ? 'entry' : 'entries'} promoted, date stamps stripped`);
}

// `notes <tag>` is the read-only release-notes renderer face: argv parsed
// fail-closed (unknown flag / extra positional / missing flag value die),
// the render gates live in ops/changelog-notes, and stdout carries ONLY the
// rendered markdown — no ✓ banner, no diagnostics; every rejection is a
// named reason on stderr via core.die.
const NOTES_USAGE = 'gos changelog notes <tag> [--headline "<text>"] [--highlights "tok|tok"] [--keep-refs] [--prev-url-prefix <prefix>]';

function parseNotesArgs(rest) {
  let tag = null;
  const opts = { headline: null, highlights: null, keepRefs: false, prevUrlPrefix: null };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--keep-refs') { opts.keepRefs = true; continue; }
    if (a === '--headline' || a === '--highlights' || a === '--prev-url-prefix') {
      const v = rest[++i];
      if (v == null || v.startsWith('--')) {
        core.die(`changelog notes: ${a} requires a value — usage: ${NOTES_USAGE}`);
      }
      if (a === '--headline') opts.headline = v;
      else if (a === '--highlights') opts.highlights = v;
      else opts.prevUrlPrefix = v;
      continue;
    }
    if (String(a).startsWith('--')) {
      core.die(`changelog notes: unknown argument '${a}' — usage: ${NOTES_USAGE}`);
    }
    if (tag !== null) {
      core.die(`changelog notes: exactly one positional <tag> is allowed (got '${a}' after '${tag}') — usage: ${NOTES_USAGE}`);
    }
    tag = a;
  }
  if (tag == null) core.die(`Usage: ${NOTES_USAGE}`);
  return { tag: String(tag), opts };
}

function cmdChangelogNotes(rest) {
  const { tag, opts } = parseNotesArgs(rest);
  const verdict = notes.renderNotesFromDisk(tag, opts);
  if (!verdict.ok) {
    core.die(`changelog notes: ${verdict.reason} — ${verdict.message}`);
  }
  process.stdout.write(verdict.text);
}

function parseAddArgs(rest) {
  const out = { summary: null, type: null, refs: null };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a !== '--summary' && a !== '--type' && a !== '--refs') {
      core.die(`changelog add: unknown argument '${a}' (flags: --summary, --type, --refs)`);
    }
    const v = rest[++i];
    if (v == null || v.startsWith('--')) {
      const hint = a === '--summary' ? '"<one sentence>"'
        : a === '--type' ? '<category verb like Add, Fix, ...>'
          : '"D-42,R-05"';
      core.die(`changelog add: ${a} requires a value — ${hint}`);
    }
    if (a === '--summary') out.summary = v;
    else if (a === '--type') out.type = v;
    else out.refs = v;
  }
  return out;
}

function parseRefsArg(raw) {
  const refs = [];
  for (const tok of String(raw).split(/[,/\s]+/).filter(Boolean)) {
    if (!/^[DR]-\d+$/.test(tok)) {
      core.die(`changelog add: --refs token '${tok}' is malformed — only D-nn/R-nn tokens separated by ',' or '/' are allowed`);
    }
    if (!refs.includes(tok)) refs.push(tok);
  }
  if (!refs.length) core.die('changelog add: --refs is empty — pass tokens like "D-42,R-05"');
  return refs;
}

// Covered decisions first, then active requirements, in state order; both
// id shapes are re-checked so a hand-edited state cannot smuggle garbage
// into the generated parenthetical.
function deriveTraceRefs(stateL) {
  const refs = [];
  const push = (id) => {
    if (/^[DR]-\d+$/.test(String(id)) && !refs.includes(id)) refs.push(id);
  };
  for (const d of stateL.decisions || []) {
    if (d && d.id && d.status === 'covered') push(d.id);
  }
  for (const r of stateL.requirements || []) {
    if (r && r.id && (r.status || 'active') === 'active') push(r.id);
  }
  // A derived ref list that spans the whole registry (12 decisions + 20
  // requirements) is noise, not traceability — cap it and demand an explicit
  // --refs when the task's surface is too broad to summarize.
  if (refs.length > 4) return { tooBroad: true, refs: refs.slice(0, 4) };
  return { refs };
}

function loadChangelogSkeleton() {
  try {
    return fs.readFileSync(TEMPLATE_MASTER, 'utf8');
  } catch (e) {
    core.die(`changelog add: CHANGELOG.md missing and the master template is unreadable (${e.message}) — expected ${TEMPLATE_MASTER}`);
  }
}

// Insert as the first bullet of [Unreleased]: skip the single blank line
// under the heading, then splice the entry (plus a separating blank unless
// another bullet follows directly).
function insertUnreleasedTop(text, entry) {
  const lines = String(text).split(/\r?\n/);
  const idx = lines.findIndex((l) => /^##\s*\[\s*Unreleased\s*\]/i.test(l));
  if (idx === -1) return { ok: false, reason: "no '## [Unreleased]' heading" };
  let at = idx + 1;
  if (lines[at] === '') at += 1;
  const bulletFollows = at < lines.length && /^[ \t]*- /.test(lines[at]);
  lines.splice(at, 0, ...(bulletFollows ? [entry] : [entry, '']));
  return { ok: true, text: lines.join('\n') };
}

module.exports = { cmdChangelog, cmdChangelogAdd };
