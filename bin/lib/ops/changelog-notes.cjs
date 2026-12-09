// ops/changelog-notes — ORCA-style release-notes renderer over CHANGELOG.md
// version sections. Render layer only: a version section goes in, the manual
// top region of a release body comes out — optional headline block, curated
// ⭐ Highlights, 📝 Other changes with 🐛 Bug fixes / 🧰 Enhancements
// sub-groups, and the prev-release line. The PR listing, the contributors
// row and the Full Changelog link are GitHub auto-notes output
// (`gh release create --generate-notes`) and never rendered here.
//
// The module never touches stdout: renderNotes returns the rendered string
// or a named failure; the dispatch shell (bin/lib/task/changelog.cjs) owns
// printing and dying. parseChangelog is consumed read-only — the changelog
// add/lint/promote validators stay untouched.
//
// Gate set (each failure carries a literal-English reason): changelog-missing,
// no-header, invalid-tag, section-not-found, duplicate-tag, unreleased-request,
// nothing-to-render, headline-malformed, empty-flag-value, plus the
// highlights matcher verdicts highlights-unmatched and highlights-ambiguous.
// Entry-level validation and package-version checks are out of scope — the
// renderer never gates on bullet grammar.

'use strict';

const fs = require('node:fs');
const clcore = require('./changelog-core.cjs');

// A requested tag matches version sections after ONE leading lowercase 'v'
// is stripped from both sides; an uppercase 'V' or a second 'v' survives the
// strip and dies invalid-tag.
const UNRELEASED_REQUEST_RE = /^\[?\s*unreleased\s*\]?$/i;
// Paren-group classification for the render transform: `(#12)` and
// `(#12, #13)` groups are GitHub issue references and stay in the text;
// well-formed D-nn/R-nn token groups are trace refs stripped from rendered
// bullets; any other parenthesized prose stays untouched.
const ISSUE_REF_GROUP_RE = /^#\d+(?:\s*[,/]\s*#\d+)*$/;
const TRACE_WELL_FORMED_RE = /^(?:[DR]-\d+)(?:\s*[,/]\s*(?:[DR]-\d+))*$/;
const TRACE_GROUP_RE = /\(([^()]*)\)/g;
// The only category verb that lands under 🐛 Bug fixes; every other verb,
// conventional token, or non-verb-led bullet falls under 🧰 Enhancements.
const FIX_VERB_RE = /^Fix\b/;
const HEADLINE_MAX_CODEPOINTS = 120;

function notesFail(reason, message) {
  return { ok: false, reason, message };
}

// Present-but-effectively-empty flag values die before any file access —
// argv errors never depend on the changelog being readable.
const FLAG_NAMES = { headline: '--headline', highlights: '--highlights', prevUrlPrefix: '--prev-url-prefix' };

function emptyFlagValue(opts) {
  for (const k of Object.keys(FLAG_NAMES)) {
    const v = opts[k];
    if (v != null && String(v).trim() === '') {
      return notesFail('empty-flag-value', `${FLAG_NAMES[k]} is present but empty — pass a value or drop the flag`);
    }
  }
  return null;
}

// Single lowercase `^v` strip shared by request tags and section tags — the
// normalization duplicate-tag detection is judged after.
function normalizeTagToken(raw) {
  return String(raw == null ? '' : raw).trim().replace(/^v/, '');
}

// Whitespace-collapse + trim, the same normalization the validator applies
// when it computes a bullet's summary.
function collapseText(body) {
  return body.replace(/\s+/g, ' ').trim();
}

// Ref-stripped bullet body: well-formed trace-ref paren groups removed,
// issue-reference groups and prose groups kept verbatim.
function stripTraceGroups(body) {
  let out = '';
  let last = 0;
  const re = new RegExp(TRACE_GROUP_RE.source, 'g');
  let m;
  while ((m = re.exec(body)) !== null) {
    const inner = m[1].trim();
    if (ISSUE_REF_GROUP_RE.test(inner) || !TRACE_WELL_FORMED_RE.test(inner)) continue;
    out += body.slice(last, m.index) + ' ';
    last = m.index + m[0].length;
  }
  out += body.slice(last);
  return collapseText(out);
}

// Rendered bullet text: refs stripped unless --keep-refs, always collapsed.
function transformBody(body, keepRefs) {
  return keepRefs ? collapseText(body) : stripTraceGroups(body);
}

// The bullet marker is already off; classify on the raw body so the verb
// head the reader sees is the head the classifier saw.
function classifyBodies(bodies) {
  const bugfix = [];
  const enhancement = [];
  for (const body of bodies) {
    if (FIX_VERB_RE.test(body)) bugfix.push(body);
    else enhancement.push(body);
  }
  return { bugfix, enhancement };
}

function foldHeadline(raw) {
  return collapseText(String(raw == null ? '' : raw));
}

// Highlights matching corpus is the ref-stripped bullet text — constant,
// independent of --keep-refs, so a pick drafted from the default render
// still resolves when refs are retained.
function highlightsCorpus(entries) {
  return entries.map((entry) => stripTraceGroups(String(entry).replace(/^-[ \t]+/, '').trim()));
}

function renderNotes(text, rawTag, opts) {
  const o = opts == null ? {} : opts;
  const present = (k) => Object.prototype.hasOwnProperty.call(o, k) && o[k] != null;
  const headline = present('headline') ? String(o.headline) : null;
  const highlights = present('highlights') ? String(o.highlights) : null;
  const prevPrefix = present('prevUrlPrefix') ? String(o.prevUrlPrefix) : null;
  const keepRefs = o.keepRefs === true;

  const emptyFlag = emptyFlagValue({ headline, highlights, prevUrlPrefix: prevPrefix });
  if (emptyFlag) return emptyFlag;

  const tagArg = String(rawTag == null ? '' : rawTag).trim();
  if (UNRELEASED_REQUEST_RE.test(tagArg)) {
    return notesFail('unreleased-request', "'[Unreleased]' cannot be rendered — promote it to a version section first");
  }
  const tag = normalizeTagToken(tagArg);
  if (!tag || /^[vV]/.test(tag) || !clcore.isOfficialSemver(tag)) {
    return notesFail('invalid-tag', `'${tagArg || '(empty)'}' is not a release tag — expected official semver with an optional single lowercase 'v' prefix`);
  }

  const parsed = clcore.parseChangelog(text);
  if (!parsed.hasHeader) {
    return notesFail('no-header', 'the changelog has no top-level title — expected a `# ` heading');
  }

  const matches = parsed.versions.filter((v) => normalizeTagToken(v.tag) === tag);
  if (matches.length === 0) {
    const known = parsed.versions.map((v) => v.tag).join(', ');
    return notesFail('section-not-found', `no [${tag}] version section — known sections: ${known || 'none'}`);
  }
  if (matches.length > 1) {
    return notesFail('duplicate-tag', `[${tag}] appears ${matches.length} times after v-prefix normalization — deduplicate the version headings`);
  }
  const target = matches[0];
  if (target.entries.length === 0) {
    return notesFail('nothing-to-render', `[${target.tag}] carries no bullets — nothing to render`);
  }

  let headlineLine = null;
  if (headline !== null) {
    headlineLine = foldHeadline(headline);
    if (!headlineLine || headlineLine.startsWith('#') || [...headlineLine].length > HEADLINE_MAX_CODEPOINTS) {
      return notesFail('headline-malformed', `--headline must fold to one non-empty line without a leading '#' and cap at ${HEADLINE_MAX_CODEPOINTS} codepoints`);
    }
  }

  let picks = null;
  if (highlights !== null) {
    const corpus = highlightsCorpus(target.entries);
    const chosen = [];
    const seen = new Set();
    for (const rawToken of highlights.split('|')) {
      const token = rawToken.trim();
      if (!token) {
        return notesFail('empty-flag-value', '--highlights carries an empty token between "|" separators');
      }
      const hits = [];
      corpus.forEach((c, i) => { if (c.includes(token)) hits.push(i); });
      if (hits.length === 0) {
        return notesFail('highlights-unmatched', `highlights token '${token}' matches no bullet — available bullets:\n${corpus.map((c) => `  - ${c}`).join('\n')}`);
      }
      if (hits.length > 1) {
        return notesFail('highlights-ambiguous', `highlights token '${token}' matches ${hits.length} bullets — candidates:\n${hits.map((i) => `  - ${corpus[i]}`).join('\n')}`);
      }
      if (!seen.has(hits[0])) {
        seen.add(hits[0]);
        chosen.push(hits[0]);
      }
    }
    picks = chosen;
  }

  const bodies = target.entries.map((entry) => String(entry).replace(/^-[ \t]+/, '').trim());
  const groups = classifyBodies(bodies);
  const prev = parsed.versions[parsed.versions.indexOf(target) + 1] || null;
  const prevDisplay = prev ? `v${String(prev.tag).trim().replace(/^v/i, '')}` : null;

  const lines = [];
  if (headlineLine !== null) {
    lines.push(`## ${headlineLine}`, '');
  }
  if (picks !== null) {
    lines.push('### ⭐ Highlights', '');
    for (const i of picks) lines.push(`- ${transformBody(bodies[i], keepRefs)}`);
    lines.push('');
  }
  lines.push('### 📝 Other changes', '');
  if (groups.bugfix.length > 0) {
    lines.push('#### 🐛 Bug fixes', '');
    for (const body of groups.bugfix) lines.push(`- ${transformBody(body, keepRefs)}`);
    lines.push('');
  }
  if (groups.enhancement.length > 0) {
    lines.push('#### 🧰 Enhancements', '');
    for (const body of groups.enhancement) lines.push(`- ${transformBody(body, keepRefs)}`);
    lines.push('');
  }
  if (prev) {
    lines.push(prevPrefix !== null
      ? `**In case you missed it:** [${prevDisplay}](${prevPrefix}${prevDisplay}).`
      : `**In case you missed it:** the previous release, ${prevDisplay}.`);
  }
  return { ok: true, text: lines.join('\n').replace(/\n*$/, '\n') };
}

// Resolver-anchored read side: the path comes from the shared changelog
// resolver (project-layer `changelog_path` honored); a missing or unreadable
// file is the changelog-missing gate, not a thrown error.
function renderNotesFromDisk(rawTag, opts) {
  const o = opts == null ? {} : opts;
  const pre = emptyFlagValue({
    headline: o.headline != null ? String(o.headline) : null,
    highlights: o.highlights != null ? String(o.highlights) : null,
    prevUrlPrefix: o.prevUrlPrefix != null ? String(o.prevUrlPrefix) : null,
  });
  if (pre) return pre;
  let text;
  try {
    text = fs.readFileSync(clcore.resolveChangelogMd(), 'utf8');
  } catch (e) {
    const why = e && e.code === 'ENOENT' ? 'file missing' : `unreadable (${e && e.message ? e.message : e})`;
    return notesFail('changelog-missing', `no readable changelog at the resolved project location — ${why}`);
  }
  return renderNotes(text, rawTag, opts);
}

module.exports = {
  renderNotes,
  renderNotesFromDisk,
};
