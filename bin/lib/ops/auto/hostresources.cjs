// ops/auto/hostresources — declared host-resource grants for spawned
// sessions. A host resource is a concrete host facility (today: the docker
// daemon socket) that some workloads need for their own verification
// (testcontainers, podman-based builds). Nothing here is reachable by
// default: the user declares resources explicitly on `auto on`, the runner
// probes each declared resource before spending a spawn, and compose binds
// only what resolved. Undeclared or unavailable means the spawn sees exactly
// the sandbox it would have seen before this module existed.
'use strict';

const fs = require('fs');
const path = require('path');

// Closed vocabulary. A name outside this set refuses at the CLI, at the
// store boundary and at resolve time — never silently ignored.
const KNOWN_RESOURCES = Object.freeze(['docker']);

// Docker: on rootless hosts the daemon socket lives under the caller's
// XDG runtime dir and is owned by the same uid the sandbox runs as, so the
// uid socket is probed first; the classic root socket is the fallback.
// Honors an explicit DOCKER_HOST override pointing at a unix socket so a
// host with a non-standard daemon location can still declare the grant.
function dockerSocketCandidates(env) {
  const e = env || process.env;
  const out = [];
  const explicit = typeof e.DOCKER_HOST === 'string' ? e.DOCKER_HOST : '';
  if (explicit.startsWith('unix://')) out.push(explicit.slice('unix://'.length));
  const uid = typeof process.getuid === 'function' ? process.getuid() : null;
  const xdg = typeof e.XDG_RUNTIME_DIR === 'string' && e.XDG_RUNTIME_DIR.startsWith('/') ? e.XDG_RUNTIME_DIR : null;
  if (xdg) out.push(`${xdg}/docker.sock`);
  else if (uid != null) out.push(`/run/user/${uid}/docker.sock`);
  out.push('/var/run/docker.sock');
  return [...new Set(out)];
}

// Host resource grants bind their socket AT ITS HOST PATH (dest === src):
// a host docker client resolves its endpoint from its own configuration
// chain — `~/.docker/config.json` currentContext wins over DOCKER_HOST in
// every CLI since 19.03 — so the only bind a spawned client can be
// guaranteed to reach is the one at the path the host itself uses. No
// canonical in-sandbox path is imposed; compose creates the parent
// directory chain inside the sandbox.
function socketParentDirs(p) {
  const out = [];
  const parts = path.parse(p).dir.split('/').filter(Boolean);
  let cur = '';
  for (const seg of parts) { cur += '/' + seg; out.push(cur); }
  return out;
}

// Probe one resource kind. Returns { ok, kind, socketPath } when the
// facility is present, else { ok: false, kind, reason, detail }. Pure
// filesystem inspection — never starts, stops or configures a daemon.
function probe(kind, env) {
  if (!KNOWN_RESOURCES.includes(kind)) {
    return { ok: false, kind: String(kind), reason: 'unknown-resource', detail: `unknown host resource ${JSON.stringify(String(kind))} (known: ${KNOWN_RESOURCES.join(', ')})` };
  }
  if (kind === 'docker') {
    const tried = dockerSocketCandidates(env);
    for (const p of tried) {
      let st = null;
      try { st = fs.statSync(p); } catch { st = null; }
      if (st && st.isSocket()) return { ok: true, kind, socketPath: p };
    }
    return { ok: false, kind, reason: 'unavailable', detail: `no docker socket among ${tried.join(', ')}` };
  }
  return { ok: false, kind, reason: 'unknown-resource', detail: `unsupported host resource ${kind}` };
}

// Resolve a declared list into compose-ready grants. Fails closed on the
// first unknown name or unavailable resource — a declared grant that cannot
// be honored must pause the run before any spawn budget is spent, never
// degrade into a session that flounders looking for the facility.
function resolve(declared, env) {
  const list = Array.isArray(declared) ? declared : [];
  const names = [];
  for (const raw of list) {
    const n = String(raw);
    if (!names.includes(n)) names.push(n);
  }
  const unknown = names.filter((n) => !KNOWN_RESOURCES.includes(n));
  if (unknown.length) {
    return { ok: false, reason: 'unknown-resource', detail: `unknown host resource(s) ${unknown.join(', ')} (known: ${KNOWN_RESOURCES.join(', ')})` };
  }
  const grants = {};
  const probes = [];
  for (const kind of names) {
    const p = probe(kind, env);
    probes.push(p);
    if (!p.ok) {
      return { ok: false, reason: 'resource-unavailable', kind, detail: p.detail, probes };
    }
    grants[kind] = { kind, socketPath: p.socketPath, dest: p.socketPath };
  }
  return { ok: true, grants, probes };
}

// Parse one `--host-resource` flag value: either a single name or a
// comma-separated list. Empty tokens refuse rather than vanish.
function parseFlagValue(raw) {
  const text = String(raw == null ? '' : raw).trim();
  if (!text) return { ok: false, reason: 'empty', detail: '--host-resource needs a resource name' };
  const names = text.split(',').map((s) => s.trim());
  const bad = names.filter((n) => !n);
  if (bad.length) return { ok: false, reason: 'empty', detail: `--host-resource list has an empty name in ${JSON.stringify(text)}` };
  const unknown = names.filter((n) => !KNOWN_RESOURCES.includes(n));
  if (unknown.length) {
    return { ok: false, reason: 'unknown-resource', detail: `unknown host resource(s) ${unknown.join(', ')} (known: ${KNOWN_RESOURCES.join(', ')})` };
  }
  return { ok: true, names: [...new Set(names)] };
}

module.exports = {
  KNOWN_RESOURCES,
  dockerSocketCandidates,
  socketParentDirs,
  probe,
  resolve,
  parseFlagValue,
};
