// ops/model-projection — host adapter registry for model routing projection.
// Requires only core: config.cjs will require this module in a later wave, so
// the dependency stays one-directional (a cycle here yields half-built
// exports). resolveModel is INJECTED by the caller (setup.cjs holds the
// staffing config); this module stays leaf-shaped and never spawns probes —
// host detection is config-dir existence only.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const core = require('../core/index.cjs');

// Marker line inside a setup-rendered agent file — the ownership boundary:
// files carrying it are re-rendered or removed by setup/teardown, files
// without it are user-owned and never written.
const MANAGED_MARKER = '<!-- gos:managed -->';
const AGENT_NAME = 'code-reviewer';

// host → adapter: how the host's agent directory resolves. One adapter per
// host family; a host absent here is announced unreachable, never guessed.
const PROJECTION_ADAPTERS = {
  opencode: {
    configDir: ({ home, env }) => (env && env.OPENCODE_CONFIG_DIR) || path.join(home, '.config', 'opencode'),
    agentsDir: ({ home, env }) => path.join((env && env.OPENCODE_CONFIG_DIR) || path.join(home, '.config', 'opencode'), 'agents'),
  },
};

// Hosts detected by config-dir presence. No spawn probes — a slow or
// absent host binary must not gate setup.
function detectProjectionHosts({ home, env } = {}) {
  const h = home || os.homedir();
  const e = env || process.env;
  const hosts = [];
  for (const [name, adapter] of Object.entries(PROJECTION_ADAPTERS)) {
    try { if (fs.existsSync(adapter.configDir({ home: h, env: e }))) hosts.push(name); } catch { /* unreadable home — skip */ }
  }
  return hosts;
}

// Reachable = an adapter exists for the host. claude (no agents-dir adapter)
// is announced unreachable, not silently dropped.
function projectionReachable(host) {
  return Object.prototype.hasOwnProperty.call(PROJECTION_ADAPTERS, String(host));
}

// Render the shipped agent master for dispatch: frontmatter `model:` set to
// the resolved model, managed marker inserted right after the frontmatter.
// Returns null when the master has no recognizable frontmatter/model line.
function renderAgentMaster(masterText, model) {
  const lines = String(masterText).split('\n');
  let dashes = 0;
  let modelIdx = -1;
  let frontmatterEnd = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] === '---') {
      dashes++;
      if (dashes === 2) { frontmatterEnd = i; break; }
      continue;
    }
    if (dashes === 1 && /^model:/.test(lines[i])) modelIdx = i;
  }
  if (modelIdx === -1 || frontmatterEnd === -1) return null;
  lines[modelIdx] = `model: ${model}`;
  lines.splice(frontmatterEnd + 1, 0, MANAGED_MARKER);
  return lines.join('\n');
}

// Projection writes only absent, marker-bearing, or legacy-symlink targets —
// a user-owned file (no marker) and a symlink pointing elsewhere are
// notices, never writes. Returns per-host result rows for the caller to
// summarize.
function project({ home, env, skillsSrc, resolveModel } = {}) {
  const h = home || os.homedir();
  const e = env || process.env;
  const masterPath = path.join(skillsSrc, 'gos-review', 'agents', `${AGENT_NAME}.md`);
  const rows = [];
  let masterText = null;
  try { masterText = fs.readFileSync(masterPath, 'utf8'); } catch { /* announced below */ }
  for (const host of detectProjectionHosts({ home: h, env: e })) {
    if (!projectionReachable(host)) {
      console.log(`⚠ model routing unreachable on ${host}: no projection adapter (opencode only) — in-session dispatch runs the session model`);
      rows.push({ host, action: 'unreachable' });
      continue;
    }
    if (masterText == null) {
      console.log(`⚠ ${host}: shipped ${AGENT_NAME} master not found at ${masterPath} — nothing projected`);
      rows.push({ host, action: 'master-missing' });
      continue;
    }
    const resolved = resolveModel(AGENT_NAME) || { model: 'inherit', tier: 'inherit' };
    const rendered = renderAgentMaster(masterText, resolved.model);
    if (rendered == null) {
      console.log(`⚠ ${host}: ${AGENT_NAME} master has no frontmatter model line — nothing projected`);
      rows.push({ host, action: 'master-malformed' });
      continue;
    }
    const adapter = PROJECTION_ADAPTERS[host];
    const target = path.join(adapter.agentsDir({ home: h, env: e }), `${AGENT_NAME}.md`);
    try { fs.mkdirSync(path.dirname(target), { recursive: true }); } catch (err) {
      console.log(`⚠ ${host}: cannot create ${path.dirname(target)}: ${err.message}`);
      rows.push({ host, action: 'mkdir-failed' });
      continue;
    }
    let st = null;
    try { st = fs.lstatSync(target); } catch { /* absent — fresh write */ }
    if (st && st.isSymbolicLink()) {
      let migrated = false;
      try { migrated = fs.realpathSync(target) === fs.realpathSync(masterPath); } catch { /* dangling or alien */ }
      if (!migrated) {
        console.log(`⚠ ${host}: ${target} is a symlink to somewhere else — projection skipped (user-owned)`);
        rows.push({ host, action: 'alien-symlink' });
        continue;
      }
      try { fs.unlinkSync(target); } catch (err) {
        console.log(`⚠ ${host}: cannot replace the legacy symlink: ${err.message}`);
        rows.push({ host, action: 'unlink-failed' });
        continue;
      }
      fs.writeFileSync(target, rendered, 'utf8');
      console.log(`✓ ${host}: ${AGENT_NAME}.md legacy symlink migrated to a setup-rendered file (model: ${resolved.model}, tier: ${resolved.tier})`);
      rows.push({ host, action: 'migrated', model: resolved.model });
      continue;
    }
    if (st && !st.isFile()) {
      console.log(`⚠ ${host}: ${target} exists and is not a regular file — projection skipped`);
      rows.push({ host, action: 'non-regular' });
      continue;
    }
    if (st) {
      let prev = '';
      try { prev = fs.readFileSync(target, 'utf8'); } catch (err) {
        console.log(`⚠ ${host}: cannot read ${target}: ${err.message} — projection skipped`);
        rows.push({ host, action: 'read-failed' });
        continue;
      }
      if (!prev.includes(MANAGED_MARKER)) {
        console.log(`⚠ ${host}: ${target} is user-owned (no ${MANAGED_MARKER} marker) — projection skipped`);
        rows.push({ host, action: 'user-owned' });
        continue;
      }
      const m = /^model: (.*)$/m.exec(prev);
      const prevModel = m ? m[1].trim() : null;
      fs.writeFileSync(target, rendered, 'utf8');
      if (prevModel !== null && prevModel !== resolved.model) {
        console.log(`⚠ stale model — re-rendered ${AGENT_NAME}.md for ${host}: ${prevModel} → ${resolved.model}`);
      } else {
        console.log(`✓ ${host}: ${AGENT_NAME}.md re-rendered (model: ${resolved.model}, unchanged)`);
      }
      rows.push({ host, action: prevModel !== resolved.model ? 're-rendered' : 'unchanged', model: resolved.model });
      continue;
    }
    fs.writeFileSync(target, rendered, 'utf8');
    console.log(`✓ ${host}: ${AGENT_NAME}.md rendered (model: ${resolved.model}, tier: ${resolved.tier})`);
    rows.push({ host, action: 'rendered', model: resolved.model });
  }
  return { rows, masterPath };
}

// Teardown sweep: remove rendered agent files this module owns — marker-
// bearing regular files, and legacy symlinks pointing at the shipped master.
// Anything else (user-owned copies, alien symlinks) survives.
function removeProjectionArtifacts({ home, env, skillsSrc } = {}) {
  const h = home || os.homedir();
  const e = env || process.env;
  const masterPath = skillsSrc ? path.join(skillsSrc, 'gos-review', 'agents', `${AGENT_NAME}.md`) : null;
  let removed = 0;
  for (const adapter of Object.values(PROJECTION_ADAPTERS)) {
    const target = path.join(adapter.agentsDir({ home: h, env: e }), `${AGENT_NAME}.md`);
    let st = null;
    try { st = fs.lstatSync(target); } catch { continue; }
    try {
      if (st.isSymbolicLink()) {
        if (masterPath && fs.realpathSync(target) === fs.realpathSync(masterPath)) { fs.unlinkSync(target); removed++; }
        continue;
      }
      if (st.isFile() && fs.readFileSync(target, 'utf8').includes(MANAGED_MARKER)) { fs.unlinkSync(target); removed++; }
    } catch { /* unreadable or alien target — leave it */ }
  }
  return removed;
}

module.exports = { PROJECTION_ADAPTERS, MANAGED_MARKER, AGENT_NAME, detectProjectionHosts, projectionReachable, renderAgentMaster, project, removeProjectionArtifacts };
