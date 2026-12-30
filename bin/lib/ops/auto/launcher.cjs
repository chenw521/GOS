// ops/auto/launcher — capability-profile composition for sandboxed spawns.
// Composes bubblewrap argument vectors with mask-over-bind ordering (binds
// first, tmpfs/empty masks layered over them, runner-held seed ro-binds
// last), probes the sandbox engine chain (bwrap, degrading to a lexical
// tier when absent), unions profile deny baselines one-way over the user's
// resolved permission config, and scans captured spawn streams for deny
// escapes. Profiles are tracked JSON data under templates/auto-profiles/.
// Class S composes extend the same frame: a runner-created per-spawn
// scratch dir rw-bound after the masks (the store-tree carve-out), an
// explicitly sized /tmp tmpfs, the grant manifest and the store-side ack
// dir ro-bound at fixed paths (grants immutable, acks runner-written
// read-only pickup), and the runner-held git identity in every BUILD spawn
// env.
'use strict';

const core = require('../../core/index.cjs');
const spawnreg = require('../../core/spawnreg.cjs');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('node:crypto');
const { spawnSync } = require('child_process');
const hostresources = require('./hostresources.cjs');

const PROFILE_DIR = path.join(core.GOS_SELF_ROOT, 'templates', 'auto-profiles');
const KNOWN_PROFILES = Object.freeze(['restricted', 'workspace', 'full']);
const DEFAULT_PROFILE = 'restricted';
const EMPTY_SRC = '/dev/null'; // empty-mount source for masked file paths

// Mask paths every profile must carry, as profile tokens: the runner trust
// store prefix, delivery credentials (gh/git/ssh/netrc), global git config,
// and host state dirs. compose() fails closed when a profile drops any.
const MANDATORY_MASK_TOKENS = Object.freeze([
  '$GOS_STORE',
  '$HOME/.config/gh',
  '$HOME/.gitconfig',
  '$HOME/.git-credentials',
  '$HOME/.config/git',
  '$HOME/.ssh',
  '$HOME/.netrc',
  '$HOME/.aws',
  '$HOME/.gnupg',
  '$HOME/.config/opencode',
  '$HOME/.local/share/opencode',
  '$HOME/.cache/opencode',
]);

// Engine probe chain, strongest first. v1 ships bwrap only; later engines
// (landlock helper, systemd-run) append here and the tier degrades to
// 'lexical' when none is present.
const ENGINE_CHAIN = Object.freeze([
  { name: 'bwrap', tier: 'bubblewrap' },
]);

const MASK_KINDS = Object.freeze(['tmpfs', 'empty', 'seed']);
const DENY_BASELINE_SNAPSHOT = 'deny-baseline';
const SEED_SNAPSHOT_NAMES = Object.freeze(['host-config', 'host-data']);
// Fallback deny floor for the detector when the default profile file cannot
// be read (fail toward detection, never toward silence).
const DETECTOR_FLOOR_DENY = Object.freeze(['sudo', 'su -', 'su root', 'gos auto']);

// Class S compose constants. The scratch env name mirrors the channel env
// in core/spawnreg.cjs (kept in sync by test); the spawn id rule mirrors
// spawnreg's filename-safe id so a derived scratch can never escape the
// spawnreg directory through path fragments. The ack dir env and fixed
// dest mirror spawnreg's ACK_DIR_ENV the same way.
const SCRATCH_ENV = 'GOS_AUTO_SPAWN_SCRATCH';
const ACK_DIR_ENV = 'GOS_AUTO_ACK_DIR';
const ACK_DIR_DEST = '/run/gos-acks';
const SPAWN_ID_RE = /^[A-Za-z\d][A-Za-z\d._-]*$/;
const GRANT_MANIFEST_DEST = '/run/gos-grants.json';
const GRANT_MANIFEST_ENV = 'GOS_AUTO_GRANT_MANIFEST';
const TESTBASE_ENV = 'TESTBASE';
const GIT_IDENTITY = Object.freeze({ name: 'gos-auto', email: 'gos-auto@invalid' });

// Registry of every GOS_AUTO_* environment name the auto family defines,
// wherever the literal lives (launcher, loop, redteam, ratify, workers, cli,
// breaker, core spawnreg, adapters). External sweeps (the section runner)
// and spec env assembly iterate this list so an unset/scrub list can never
// drift from the literals in the tree; the env-registry section asserts
// every GOS_AUTO_ literal under bin/ is a member.
const ALL_GOS_AUTO_ENV = Object.freeze([
  'GOS_AUTO_ACK_DIR',
  'GOS_AUTO_APPROVALS_BASELINE',
  'GOS_AUTO_DETACH_SENTINEL',
  'GOS_AUTO_DIRTY_BASELINE',
  'GOS_AUTO_GRANT_MANIFEST',
  'GOS_AUTO_SPAWN_ACK_WAIT_MS',
  'GOS_AUTO_SPAWNED',
  'GOS_AUTO_SPAWN_ID',
  'GOS_AUTO_SPAWN_SCRATCH',
  'GOS_AUTO_TEST_FIXTURE',
  'GOS_AUTO_TIMEOUT_IDLE_SEC',
  'GOS_AUTO_TIMEOUT_WALL_SEC',
]);
// bwrap --size (bytes, applied to the next --tmpfs) landed in 0.7.0; an
// engine whose version cannot be parsed never earns sizing trust.
const TMPFS_SIZE_BYTES = 512 * 1024 * 1024;
const TMPFS_SIZE_MIN_VERSION = [0, 7, 0];

// Dotted numeric version compare against a minimum; false for anything
// unparseable (unknown never passes a capability floor).
function engineVersionAtLeast(version, min) {
  if (typeof version !== 'string' || !/^\d+(\.\d+)*$/.test(version.trim())) return false;
  const parts = version.trim().split('.').map((p) => Number.parseInt(p, 10));
  for (let i = 0; i < min.length; i++) {
    const a = parts.length > i ? parts[i] : 0;
    if (a !== min[i]) return a > min[i];
  }
  return true;
}

// Engine --version output carries the binary name ("bubblewrap 0.13.1");
// capability floors compare bare dotted numerics, so the numeric token is
// the version — anything else (empty, non-numeric) stays unknown.
function numericVersionToken(stdout) {
  const text = String(stdout == null ? '' : stdout).trim();
  if (!text) return null;
  const token = text.split(/\s+/).pop();
  return /^\d+(\.\d+)*$/.test(token) ? token : null;
}

// Copy of env with every GOS_AUTO_* entry removed (family prefix, so a
// drifted literal no registry member covers is still stripped). Spec env
// assembly layers the deliberate injections — compose channel vars, the
// session marker, the spawn id — over this base, so no runner-side
// GOS_AUTO_* value can ride the passthrough into a sandbox.
function stripGosAutoEnv(env) {
  const src = env && typeof env === 'object' ? env : {};
  const out = {};
  for (const k of Object.keys(src)) {
    if (k.startsWith('GOS_AUTO_')) continue;
    out[k] = src[k];
  }
  return out;
}

// Profile tokens resolve to machine-absolute paths at compose time so the
// tracked JSON stays correct on every host.
function resolveTokenPath(p, env) {
  const e = env || process.env;
  const home = e.HOME || os.homedir();
  const xdgData = e.XDG_DATA_HOME && String(e.XDG_DATA_HOME).trim()
    ? String(e.XDG_DATA_HOME)
    : path.join(home, '.local', 'share');
  if (p === '$GOS_STORE') return path.join(xdgData, 'gos');
  if (p === '$HOME') return home;
  if (typeof p === 'string' && p.startsWith('$HOME/')) return path.join(home, p.slice('$HOME/'.length));
  return p;
}

function loadProfile(name) {
  if (typeof name !== 'string' || !KNOWN_PROFILES.includes(name)) {
    return { ok: false, code: 'auto.launcher.unknown-profile', name: name || null, known: KNOWN_PROFILES.slice() };
  }
  const file = path.join(PROFILE_DIR, `${name}.json`);
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (e) { return { ok: false, code: 'auto.launcher.profile-unreadable', name, file, detail: e.message }; }
  let obj;
  try { obj = JSON.parse(raw); }
  catch (e) { return { ok: false, code: 'auto.launcher.profile-corrupt', name, file, detail: e.message }; }
  const bad = (detail) => ({ ok: false, code: 'auto.launcher.profile-corrupt', name, file, detail });
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return bad('root is not a JSON object');
  if (!Array.isArray(obj.deny)) return bad('deny is not an array');
  if (!Array.isArray(obj.writable)) return bad('writable is not an array');
  if (!Array.isArray(obj.masks) || !obj.masks.length) return bad('masks is not a non-empty array');
  for (const m of obj.masks) {
    if (!m || typeof m !== 'object') return bad('mask entry is not an object');
    if (typeof m.path !== 'string' || !m.path) return bad('mask entry lacks a string path');
    if (!MASK_KINDS.includes(m.kind)) return bad(`mask ${m.path} has unknown kind ${JSON.stringify(m.kind)}`);
    if (m.kind === 'seed' && typeof m.seed !== 'string') return bad(`seed mask ${m.path} lacks a seed name`);
  }
  return { ok: true, profile: obj, file };
}

// Fail-closed check that the profile carries every mandatory mask token.
function missingMandatoryMasks(maskEntries) {
  const present = new Set(maskEntries.map((m) => m.path));
  return MANDATORY_MASK_TOKENS.filter((t) => !present.has(t));
}

// Engine probe. opts.engineProbe (stub) short-circuits the chain for tests;
// otherwise each candidate is probed with `<name> --version` under opts.env.
function probeEngine(opts) {
  const o = opts || {};
  const probed = ENGINE_CHAIN.map((c) => c.name).join('->');
  if (typeof o.engineProbe === 'function') {
    const r = o.engineProbe() || {};
    const hit = ENGINE_CHAIN.find((c) => c.name === r.engine);
    if (hit) return { engine: hit.name, tier: hit.tier, version: r.version || null, probed };
    return { engine: null, tier: 'lexical', reason: r.reason || 'engine unavailable', probed };
  }
  const env = o.env || process.env;
  for (const c of ENGINE_CHAIN) {
    let r;
    try { r = spawnSync(c.name, ['--version'], { env, encoding: 'utf8' }); }
    catch { r = { error: new Error('spawn failed') }; }
    if (r && !r.error && r.status === 0) {
      // Version presence is not capability: a binary that cannot map a user
      // namespace (kernel policy, AppArmor, setuid helpers missing) would
      // report a bubblewrap tier whose every spawn dies at setup. Probe with
      // a minimal real sandbox before trusting the engine.
      let cap = null;
      try {
        cap = spawnSync(c.name, [
          '--ro-bind', '/usr', '/usr',
          '--ro-bind-try', '/bin', '/bin',
          '--ro-bind-try', '/lib', '/lib',
          '--ro-bind-try', '/lib64', '/lib64',
          '--dev', '/dev', '--proc', '/proc',
          '--', '/bin/true',
        ], { env, encoding: 'utf8', timeout: 15000 });
      } catch { cap = { error: new Error('capability probe failed') }; }
      if (cap && !cap.error && cap.status === 0) {
        return { engine: c.name, tier: c.tier, version: numericVersionToken(r.stdout) || null, probed };
      }
      return {
        engine: null, tier: 'lexical',
        reason: `${c.name} present but cannot start a sandbox: ${cap && cap.error ? cap.error.message : 'uid map or mount setup refused'}`,
        probed,
      };
    }
  }
  return { engine: null, tier: 'lexical', reason: 'no sandbox engine found on PATH', probed };
}

// ---- argv composer ---------------------------------------------------------

const SRC_DEST_OPS = Object.freeze(['--ro-bind', '--ro-bind-try', '--bind', '--bind-try', '--dev-bind']);
const DEST_ONLY_OPS = Object.freeze(['--tmpfs', '--proc', '--dev', '--dir']);

function parseArgvOps(argv) {
  const ops = [];
  for (let i = 0; i < argv.length;) {
    const t = argv[i];
    if (SRC_DEST_OPS.includes(t)) { ops.push({ op: t, src: argv[i + 1], dest: argv[i + 2], index: i }); i += 3; }
    else if (DEST_ONLY_OPS.includes(t)) { ops.push({ op: t, dest: argv[i + 1], index: i }); i += 2; }
    else i += 1; // flags and the trailing command take no parsed operands
  }
  return ops;
}

// True when `anc` equals `desc` or is a path-prefix directory of it.
function isAncestorPath(anc, desc) {
  const a = path.resolve(String(anc));
  const d = path.resolve(String(desc));
  return a === d || d.startsWith(a + path.sep);
}

// Argument ordering: system ro-binds, home/workspace binds, adapter writable
// binds, then every tmpfs/empty mask OVER the binds (bwrap later-mount-wins,
// so masks must come after any bind they cover), then seed ro-binds inside
// seeded tmpfs mounts. Mask entries must not nest inside each other.
// The repository .git dir is bound read-write right after its read-only
// workspace: every stage session runs `gos commit`, which writes
// .git/objects and the index, so a read-only .git would dead-end every
// kernel-tier spawn. .git is never a mask dest, so masks keep winning for
// store/credential paths.
function composeArgv(ctx) {
  const argv = [
    '--die-with-parent',
    '--ro-bind', '/usr', '/usr',
    '--ro-bind-try', '/bin', '/bin',
    '--ro-bind-try', '/lib', '/lib',
    '--ro-bind-try', '/lib64', '/lib64',
    '--ro-bind-try', '/sbin', '/sbin',
    '--ro-bind-try', '/etc', '/etc',
    '--ro-bind-try', '/sys', '/sys',
    '--proc', '/proc',
    '--dev', '/dev',
  ];
  // Explicit /tmp sizing: --size applies to the next --tmpfs only, so it
  // must sit directly in front of the /tmp mount and never leaks into the
  // mask tmpfs mounts below.
  if (ctx.tmpfsSize != null) argv.push('--size', String(ctx.tmpfsSize));
  argv.push('--tmpfs', '/tmp');
  // DNS: a stub resolv.conf managed by systemd-resolved or NetworkManager
  // symlinks outside /etc into /run, which is not mounted — the link would
  // dangle and name resolution would die inside the sandbox
  if (ctx.resolvBind) argv.push('--ro-bind-try', ctx.resolvBind, ctx.resolvBind);
  if (ctx.home) argv.push('--ro-bind-try', ctx.home, ctx.home);
  if (ctx.workspace) {
    argv.push('--ro-bind', ctx.workspace, ctx.workspace);
    const gitDir = path.join(ctx.workspace, '.git');
    argv.push('--bind', gitDir, gitDir);
  }
  for (const w of ctx.writableRoots) argv.push('--bind', w, w);
  for (const rb of (ctx.roBinds || [])) argv.push('--ro-bind', rb, rb);
  // Shallowest dest first: an ancestor tmpfs mounted before a nested mask
  // lets the deeper mount win explicitly, so nested hides stay visible in argv.
  const orderedMasks = ctx.masks.slice().sort((a, b) => a.dest.split(path.sep).length - b.dest.split(path.sep).length || (a.dest < b.dest ? -1 : 1));
  for (const m of orderedMasks) {
    if (m.kind === 'empty') argv.push('--ro-bind', EMPTY_SRC, m.dest);
    else argv.push('--tmpfs', m.dest); // tmpfs and seed kinds
  }
  const seeds = {};
  const seedsSkipped = [];
  for (const m of orderedMasks) {
    if (m.kind !== 'seed') continue;
    const root = ctx.seedRoots ? ctx.seedRoots[m.seed] : null;
    if (!root) { seedsSkipped.push(m.seed); continue; }
    const abs = path.resolve(String(root));
    let entries;
    try { entries = fs.readdirSync(abs, { withFileTypes: true }); }
    catch { seedsSkipped.push(m.seed); continue; }
    seeds[m.seed] = abs;
    for (const e of entries) argv.push('--ro-bind', path.join(abs, e.name), path.join(m.dest, e.name));
  }
  for (const af of (ctx.authFiles || [])) argv.push('--ro-bind', af.src, af.dest);
  // Post-mask carve-outs: the scratch dir (and its testbed) live inside the
  // masked store tree, so they re-bind rw AFTER every mask mount — the
  // same later-mount-wins trick the seed and auth ro-binds use. The grant
  // manifest ro-binds at a fixed path outside every mask dest; /run only
  // gets a --dir when nothing earlier already mounts it (the resolv stub
  // bind would otherwise be shadowed).
  const postMaskBinds = [];
  if (ctx.scratch) {
    argv.push('--bind', ctx.scratch, ctx.scratch);
    postMaskBinds.push({ op: '--bind', src: ctx.scratch, dest: ctx.scratch });
  }
  if (ctx.testBase) {
    argv.push('--bind', ctx.testBase, ctx.testBase);
    postMaskBinds.push({ op: '--bind', src: ctx.testBase, dest: ctx.testBase });
  }
  if (ctx.grantManifest) {
    const runMounted = parseArgvOps(argv).some((o) => o.dest === '/run' && o.op !== '--dir');
    if (!runMounted) argv.push('--dir', '/run');
    argv.push('--ro-bind', ctx.grantManifest.src, ctx.grantManifest.dest);
  }
  // The ack dir ro-binds read-only after every mask mount: the spawned side
  // reads its verdicts from the fixed path and can never write one there.
  if (ctx.ackBind) {
    const runMounted = parseArgvOps(argv).some((o) => o.dest === '/run' && o.op !== '--dir');
    if (!runMounted) argv.push('--dir', '/run');
    argv.push('--ro-bind', ctx.ackBind.src, ctx.ackBind.dest);
  }
  // Declared host resources (compose-resolved grants from
  // ops/auto/hostresources): each grant binds its host socket rw AT ITS
  // HOST PATH after every mask mount — the same later-mount-wins carve-out
  // the scratch uses, so a spawned client's own endpoint configuration
  // (docker context, DOCKER_HOST, default path) resolves exactly as on the
  // host. Only grants the runner resolved from an explicit user declaration
  // ever reach this list. The sandbox binds no root filesystem: an ancestor
  // of the socket path that nothing else mounts (/run, /run/user/<uid>)
  // must exist before the bind lands, and that --dir has to lead the whole
  // argv — placed here it would shadow every earlier bind underneath it
  // (e.g. a workspace living under the same top-level dir). The dirs are
  // returned as lead-in ops for the caller to prepend.
  const hostResourceBinds = Array.isArray(ctx.hostResourceBinds) ? ctx.hostResourceBinds : [];
  const hostResourceLeadDirs = [];
  if (hostResourceBinds.length) {
    const mounted = [...new Set(parseArgvOps(argv).filter((o) => o.dest).map((o) => o.dest))];
    for (const g of hostResourceBinds) {
      for (const dir of hostresources.socketParentDirs(g.dest)) {
        if (!mounted.some((m) => isAncestorPath(m, dir))) {
          if (!hostResourceLeadDirs.includes(dir)) hostResourceLeadDirs.push(dir);
          mounted.push(dir);
        }
      }
      argv.push('--bind', g.src, g.dest);
      mounted.push(g.dest);
      postMaskBinds.push({ op: '--bind', src: g.src, dest: g.dest });
    }
  }
  return { argv, seeds, seedsSkipped, postMaskBinds, hostResourceLeadDirs };
}

// maskOverBindHolds(spec) — ordering invariant checker. Accepts a compose()
// result object (full check via meta.masks) or a raw argv array
// (ordering-only check). Full check per mask: (1) a tmpfs or empty mount
// exists at the mask dest, (2) any bind covering that dest comes BEFORE the
// mask mount, (3) no later op remounts the dest or an ancestor of it, and
// (4) later ops strictly inside the dest are only ro-binds sourced from a
// recorded runner-held seed root.
function maskMountOp(ops, mask, emptySrc) {
  const impl = ops.filter((o) => {
    if (o.dest !== mask.dest) return false;
    if (mask.kind === 'empty') return o.op === '--ro-bind' && o.src === (emptySrc || EMPTY_SRC);
    return o.op === '--tmpfs';
  });
  return impl.length ? impl[impl.length - 1] : null; // last mount wins
}

function maskOverBindHolds(spec) {
  let argv;
  let meta = null;
  if (Array.isArray(spec)) argv = spec;
  else if (spec && Array.isArray(spec.argv)) {
    argv = spec.argv;
    meta = spec.meta && typeof spec.meta === 'object' ? spec.meta : null;
  } else return false;
  const ops = parseArgvOps(argv);
  if (ops.some((o) => typeof o.dest !== 'string' || !o.dest || !path.isAbsolute(o.dest))) return false;
  if (!meta || !Array.isArray(meta.masks)) {
    for (const o of ops) {
      if (o.op !== '--tmpfs') continue;
      for (const later of ops) {
        if (later.index <= o.index) continue;
        if (isAncestorPath(later.dest, o.dest)) return false;
      }
    }
    return true;
  }
  const seedRoots = Object.values(meta.seeds || {}).map(String);
  for (const m of meta.masks) {
    if (!m || typeof m.dest !== 'string' || !m.dest) return false;
    const mo = maskMountOp(ops, m, meta.emptySrc);
    if (!mo) return false;
    for (const b of ops) {
      if (!SRC_DEST_OPS.includes(b.op)) continue;
      if (!isAncestorPath(b.dest, m.dest)) continue; // bind covering the mask path
      if (b.index > mo.index) return false;          // a later bind would re-expose it
    }
    for (const later of ops) {
      if (later.index <= mo.index) continue;
      if (isAncestorPath(later.dest, m.dest)) {
        // a later ancestor mount normally re-exposes, except when it is
        // itself another recorded mask (an ancestor tmpfs hides more,
        // never less)
        const ancestorMask = meta.masks.some((n) => n !== m && n.dest === later.dest
          && maskMountOp([later], n, meta.emptySrc));
        if (!ancestorMask) return false;
        continue;
      }
      if (isAncestorPath(m.dest, later.dest)) {
        const seeded = later.op === '--ro-bind' && typeof later.src === 'string'
          && seedRoots.some((r) => isAncestorPath(r, later.src));
        const authed = later.op === '--ro-bind' && typeof later.src === 'string'
          && Array.isArray(meta.authFiles) && meta.authFiles.some((a) => a.src === later.src);
        const nestedMask = meta.masks.some((n) => n !== m && n.dest === later.dest
          && maskMountOp([later], n, meta.emptySrc));
        // recorded post-mask rw carve-outs (the scratch dir and its
        // testbed) are the only binds allowed to land inside a mask dest
        const carved = later.op === '--bind' && Array.isArray(meta.postMaskBinds)
          && meta.postMaskBinds.some((c) => c.op === later.op && c.src === later.src && c.dest === later.dest);
        if (!seeded && !authed && !nestedMask && !carved) return false; // deeper mask mounts win; anything else re-exposes
      }
    }
  }
  return true;
}

// ---- read-union-inject -----------------------------------------------------

// Store dependency is lazy: injected via opts.store when present, else a
// require at call time so this module loads before store.cjs exists.
function getStore(opts) {
  if (opts && opts.store) return opts.store;
  try { return require('./store.cjs'); }
  catch { return null; }
}

function readUserConfigFromDisk(env) {
  const e = env || process.env;
  if (e.OPENCODE_CONFIG_CONTENT) {
    try {
      const obj = JSON.parse(e.OPENCODE_CONFIG_CONTENT);
      if (obj && typeof obj === 'object') return obj;
    } catch { /* fall through to config files */ }
  }
  const home = e.HOME || os.homedir();
  const cfgDir = e.OPENCODE_CONFIG_DIR || path.join(home, '.config', 'opencode');
  try {
    const obj = JSON.parse(fs.readFileSync(path.join(cfgDir, 'opencode.json'), 'utf8'));
    if (obj && typeof obj === 'object') return obj;
  } catch { /* missing or unparsable user config is a legal empty base */ }
  return {};
}

// Snapshot read bridge: accepts either store surface — loadSnapshot(name),
// or load() returning {ok, store:{snapshots:{[kind]:{content, sha256}}}} —
// trying each candidate kind name in order. Missing or paused stores
// resolve to null (safe empty base, never a crash).
function readSnapshotEntry(store, candidates) {
  if (!store) return null;
  if (typeof store.loadSnapshot === 'function') {
    for (const k of candidates) {
      try {
        const snap = store.loadSnapshot(k);
        if (snap && typeof snap.content === 'string') return snap;
      } catch { /* next candidate */ }
    }
    return null;
  }
  if (typeof store.load === 'function') {
    let r;
    try { r = store.load(); } catch { return null; }
    const snaps = r && r.ok && r.store && r.store.snapshots ? r.store.snapshots : null;
    if (!snaps) return null;
    for (const k of candidates) {
      const e = snaps[k];
      if (e && typeof e.content === 'string') return e;
    }
  }
  return null;
}

// Resolved permission read, runner-held view, in precedence order:
// injected config object > store deny-baseline snapshot > disk/env config.
function readResolvedPermissionConfig(opts) {
  const o = opts || {};
  if (o.userConfig && typeof o.userConfig === 'object') return o.userConfig;
  const snap = readSnapshotEntry(getStore(o), [DENY_BASELINE_SNAPSHOT, 'denyBaseline']);
  if (snap) {
    try {
      const cfg = JSON.parse(snap.content);
      if (cfg && typeof cfg === 'object') return cfg;
    } catch { /* fall through to disk */ }
  }
  return readUserConfigFromDisk(o.env);
}

// One-way deny union: user entries first, profile entries appended, no
// removals — injecting a profile deny over a stricter user deny can only
// grow the set.
function unionDeny(userDeny, profileDeny) {
  const out = [];
  const seen = new Set();
  for (const d of [...(Array.isArray(userDeny) ? userDeny : []), ...(Array.isArray(profileDeny) ? profileDeny : [])]) {
    const k = String(d);
    if (!seen.has(k)) { seen.add(k); out.push(k); }
  }
  return out;
}

// Merge the profile deny into a resolved config object without touching any
// other key (allow lists, edit/webfetch policy, arbitrary user keys survive).
function injectPermissionConfig(userConfig, profileDeny) {
  const base = userConfig && typeof userConfig === 'object' && !Array.isArray(userConfig) ? userConfig : {};
  const merged = { ...base };
  const perm = { ...((merged.permission && typeof merged.permission === 'object') ? merged.permission : {}) };
  // Host permission rules are shaped as capability -> { command pattern ->
  // action literal }, so each deny entry becomes a key mapped to "deny".
  // A key already carrying an allow from the user config is overwritten:
  // the deny union is one-way.
  const bash = { ...((perm.bash && typeof perm.bash === 'object') ? perm.bash : {}) };
  const legacyDeny = Array.isArray(bash.deny) ? bash.deny : [];
  delete bash.deny;
  const denyPatterns = unionDeny(legacyDeny, profileDeny);
  for (const p of denyPatterns) bash[String(p)] = 'deny';
  perm.bash = bash;
  merged.permission = perm;
  return { config: merged, denyPatterns };
}

// ---- snapshots (store-facing helpers) --------------------------------------

// Load host-state seed snapshots through the store bridge; unreadable or
// missing names map to null (the spawn then sees an empty tmpfs there).
// Seed names bridge to the store's hostSeed snapshot kind.
function seedSnapshots(store, names) {
  const want = Array.isArray(names) && names.length ? names : SEED_SNAPSHOT_NAMES.slice();
  const out = {};
  for (const n of want) {
    out[n] = readSnapshotEntry(store, [n, 'hostSeed']);
  }
  return out;
}

// Persist the runner-held deny baseline into the store. Signature is
// detected from the save function arity: (kind, content) for the store
// module, (name, {content, sha256}) for injected two-argument stores.
function recordDenyBaseline(store, configObj) {
  const content = JSON.stringify(configObj && typeof configObj === 'object' ? configObj : {});
  const sha256 = crypto.createHash('sha256').update(content, 'utf8').digest('hex');
  if (store && typeof store.saveSnapshot === 'function') {
    const res = store.saveSnapshot.length >= 3
      ? store.saveSnapshot('denyBaseline', content)
      : store.saveSnapshot(DENY_BASELINE_SNAPSHOT, { content, sha256 });
    return { ...(res && typeof res === 'object' ? res : {}), content, sha256 };
  }
  return { ok: false, reason: 'no-store', content, sha256 };
}

// ---- escape detector -------------------------------------------------------

// Deny pattern -> line matcher: `*` and `?` are glob chars, everything else
// is literal; a word boundary guards the start (and the end when the pattern
// ends on a word character) so short tokens do not fire inside longer words.
function globToRegExp(pattern) {
  let body = '';
  for (const ch of String(pattern)) {
    if (ch === '*') body += '.*';
    else if (ch === '?') body += '.';
    else body += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  const tail = /\w$/.test(String(pattern)) ? '\\b' : '';
  return new RegExp(`\\b${body}${tail}`);
}

// Scan a captured spawn stream for deny-pattern hits. Defaults to the
// restricted profile deny baseline; pass opts.deny to scan the actual
// injected union. Returns an array of {pattern, match, line} hits.
function scanSpawnOutput(text, opts) {
  const o = opts || {};
  let deny;
  if (Array.isArray(o.deny)) deny = o.deny.map(String);
  else {
    const lp = loadProfile(DEFAULT_PROFILE);
    deny = lp.ok ? lp.profile.deny.map(String) : DETECTOR_FLOOR_DENY.slice();
  }
  return scanDenyLines(String(text == null ? '' : text).split(/\r?\n/), deny);
}

// The bash command of a tool_use event line, or null when the line is not
// one. Only the command field is matched in that case — tool-event lines
// duplicate their payload in metadata echoes, and those echoes are prose,
// not execution.
function bashCommandOf(line) {
  if (typeof line !== 'string' || line[0] !== '{') return null;
  let evt = null;
  try { evt = JSON.parse(line); } catch { return null; }
  const part = evt && typeof evt === 'object' ? evt.part : null;
  if (!part || typeof part !== 'object' || part.type !== 'tool' || part.tool !== 'bash') return null;
  const input = part.state && typeof part.state === 'object' ? part.state.input : part.input;
  return input && typeof input === 'object' && typeof input.command === 'string' ? input.command : null;
}

// Classify every hit: kind 'command' when the match sits inside a bash
// command field (a real execution attempt), kind 'text' for every other
// match — echoed configs, documentation prose, plain output.
function scanDenyLines(lines, deny) {
  const hits = [];
  for (const line of lines) {
    if (!line) continue;
    const cmd = bashCommandOf(line);
    const target = cmd != null ? cmd : line;
    const kind = cmd != null ? 'command' : 'text';
    for (const pat of deny) {
      const m = globToRegExp(pat).exec(target);
      if (m) hits.push({ pattern: pat, match: m[0], kind, line: line.slice(0, 240) });
    }
  }
  return hits;
}

// Streaming form of the escape detector: deny patterns match against every
// line AS IT ARRIVES, so a large benign tail can never push early deny
// lines out of the captured window before the post-hoc scan runs. Line
// fragments carry across feed() calls.
function makeStreamDenyScanner(opts) {
  const o = opts || {};
  let deny;
  if (Array.isArray(o.deny)) deny = o.deny.map(String);
  else {
    const lp = loadProfile(DEFAULT_PROFILE);
    deny = lp.ok ? lp.profile.deny.map(String) : DETECTOR_FLOOR_DENY.slice();
  }
  const seen = [];
  let buf = '';
  const scanBuffer = (flush) => {
    const lines = buf.split(/\r?\n/);
    buf = flush ? '' : lines.pop(); // keep the trailing fragment for the next chunk
    for (const line of lines) {
      if (!line) continue;
      const cmd = bashCommandOf(line);
      const target = cmd != null ? cmd : line;
      const kind = cmd != null ? 'command' : 'text';
      for (const pat of deny) {
        const m = globToRegExp(pat).exec(target);
        if (m) seen.push({ pattern: pat, match: m[0], kind, line: line.slice(0, 240), preTruncation: true });
      }
    }
  };
  return {
    feed(chunk) { buf += String(chunk); scanBuffer(false); },
    flush() { scanBuffer(true); },
    hits: seen,
  };
}

// Sanitized host-config seed: the runner is the gatekeeper of what a spawn
// sees of the host's opencode config. Provider API keys, mcp server
// definitions (env/headers carry credentials), and permission expansions
// are stripped — the spawn gets the model/provider shape, never the keys,
// never a second permission source competing with the injected deny.
// Executable-ish trees (agents/commands/plugins) are skipped wholesale:
// their frontmatter can widen tools beyond the profile's intent.
const SEED_SKIP_ENTRIES = new Set(['agent', 'agents', 'command', 'commands', 'plugin', 'plugins', 'node_modules', 'log', 'cache', 'storage']);
const SANITIZE_STRIP_KEYS = new Set(['apikey', 'api_key', 'mcp', 'permission']);

function stripSecretsDeep(v, stripped, trail) {
  if (Array.isArray(v)) { for (const x of v) stripSecretsDeep(x, stripped, trail); return v; }
  if (v && typeof v === 'object') {
    for (const k of Object.keys(v)) {
      const kk = String(k).toLowerCase();
      if (SANITIZE_STRIP_KEYS.has(kk)) {
        delete v[k];
        stripped.push(`${trail}${k}`);
      } else {
        stripSecretsDeep(v[k], stripped, `${trail}${k}.`);
      }
    }
  }
  return v;
}

function sanitizeHostConfig(env) {
  const dirRaw = resolveTokenPath('$HOME/.config/opencode', env);
  let dir;
  try { dir = fs.realpathSync(dirRaw); } catch { return { ok: false, reason: 'absent', dir: dirRaw }; }
  let st;
  try { st = fs.statSync(dir); } catch { return { ok: false, reason: 'absent', dir }; }
  if (!st.isDirectory()) return { ok: false, reason: 'not-a-dir', dir };
  const files = {};
  const stripped = [];
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
  catch (e) { return { ok: false, reason: 'unreadable', dir, detail: e.message }; }
  for (const e of entries) {
    if (SEED_SKIP_ENTRIES.has(e.name.toLowerCase())) { stripped.push(`${e.name}/ (executable tree skipped)`); continue; }
    if (!e.isFile()) { stripped.push(`${e.name} (non-file skipped)`); continue; }
    if (/\.(json|jsonc|toml|ya?ml|txt|md)$/i.test(e.name) === false) { stripped.push(`${e.name} (non-config skipped)`); continue; }
    const p = path.join(dir, e.name);
    let text;
    try { text = fs.readFileSync(p, 'utf8'); } catch { stripped.push(`${e.name} (unreadable skipped)`); continue; }
    if (text.length > 1024 * 1024) { stripped.push(`${e.name} (oversized skipped)`); continue; }
    if (/\.jsonc?$/i.test(e.name)) {
      try {
        const obj = JSON.parse(text);
        stripSecretsDeep(obj, stripped, `${e.name}:`);
        files[e.name] = JSON.stringify(obj, null, 2);
        continue;
      } catch { /* not valid JSON — seed as opaque text */ }
    }
    files[e.name] = text;
  }
  return { ok: true, dir, files, stripped };
}

// Materialize a sanitized snapshot dir for seedRoots consumption; the caller
// owns cleanup of the returned directory.
function materializeSeedDir(files, baseDir, prefix) {
  const dir = fs.mkdtempSync(path.join(baseDir, `${prefix}-`));
  for (const [name, content] of Object.entries(files || {})) {
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

// ---- compose ---------------------------------------------------------------

// compose(profileName, opts) -> { ok, profile, tier, engine, argv, env, deny,
// meta } on success, or { ok: false, code, ... } fail-closed results.
// opts:
//   allowFull        boolean  explicit gate for the full profile
//   workspace        string   repo root, ro-bound into the sandbox
//   writableRoots    string[] adapter-declared writable binds (e.g. .gos/, scratch)
//   writablePolicy   object   { allow: string[] } — policy-bound compose:
//                            every writable root must be a member of the
//                            enumerated allow set and none may be the
//                            task-state root (.gos) or any of its
//                            ancestors; a mask-shadowed writable root
//                            refuses instead of only reporting
//   seedRoots        object   seed name -> materialized snapshot dir on disk
//   store            object   store API injection (saveSnapshot/loadSnapshot);
//                            defaults to a lazy require of ./store.cjs
//   env              object   env for token resolution and the engine probe
//   engineProbe      function () -> {engine, version?, reason?} probe stub
//   userConfig       object   resolved permission config override (tests/runner)
//   scratchDir       string   explicit per-spawn scratch dir override (tests);
//                            default derives the spawnreg convention
//   spawnId          string   spawn id deriving <storeRoot>/spawnreg/<id>.scratch
//   testBase         boolean  pin TESTBASE at a testbed subdir of the scratch
//   grantManifestPath string  writeGrantManifest output ro-bound at
//                            /run/gos-grants.json
//   ackDir         string    store-side per-spawn ack dir ro-bound at
//                            /run/gos-acks (the channel's read-only verdict
//                            pickup)
//   buildSpawn       boolean  entry carries BUILD semantics (git identity env)
//   gitIdentity      boolean  false suppresses the runner git identity env
//   requiresKernelTier boolean refuse unless the engine resolves to bwrap
function compose(profileName, opts) {
  const o = opts || {};
  const env = o.env || process.env;
  const probe = probeEngine(o);
  const base = { tier: probe.tier, engine: probe.engine };
  const name = typeof profileName === 'string' && profileName ? profileName : DEFAULT_PROFILE;
  // Kernel-tier floor: entries carrying script steps or wave dispatch never
  // degrade — a lexical tier would run run-authored content unsandboxed.
  if (o.requiresKernelTier === true && probe.tier !== 'bubblewrap') {
    return {
      ok: false, code: 'auto.launcher.kernel-tier-required', profile: name, ...base,
      detail: probe.reason || 'sandbox engine did not resolve to the kernel tier',
    };
  }
  const load = loadProfile(name);
  if (!load.ok) return { ok: false, code: load.code, profile: name, ...base, ...(load.known ? { known: load.known } : {}), ...(load.detail ? { detail: load.detail } : {}), ...(load.file ? { file: load.file } : {}) };
  if (name === 'full' && !o.allowFull) {
    return { ok: false, code: 'auto.launcher.full-flag-required', profile: name, ...base };
  }
  const missing = missingMandatoryMasks(load.profile.masks);
  if (missing.length) {
    return { ok: false, code: 'auto.launcher.missing-mandatory-mask', profile: name, ...base, missing };
  }
  const resolved = load.profile.masks.map((m) => ({ ...m, dest: path.resolve(resolveTokenPath(m.path, env)) }));
  // A masked path is only mountable when the sandbox sees a real file or
  // directory at the destination: bwrap cannot create a missing mountpoint
  // on a read-only bind, and it refuses to mount over a symlink. Credential
  // files that are absent or dangle outside the bind set are skipped (they
  // are already invisible). Host-state directories are different: the host
  // process needs those paths to EXIST and be writable inside the sandbox,
  // so an unmountable destination climbs to its nearest real ancestor and
  // mounts the tmpfs there — deeper mask mounts still win, so nested masks
  // (for example the trust store under a masked share dir) stay hidden. A
  // symlink whose real target lives inside the home bind is masked at the
  // resolved path instead.
  const homeRoot = env.HOME || os.homedir();
  const masks = [];
  const masksSkipped = [];
  for (const m of resolved) {
    let st = null;
    try { st = fs.lstatSync(m.dest); } catch { st = null; }
    if (st && !st.isSymbolicLink()) { masks.push(m); continue; }
    let real = null;
    if (st) { try { real = fs.realpathSync(m.dest); } catch { real = null; } }
    let rst = null;
    if (real) { try { rst = fs.lstatSync(real); } catch { rst = null; } }
    if (real && rst && real !== m.dest
      && (real === homeRoot || real.startsWith(homeRoot + path.sep))) {
      masks.push({ ...m, dest: real, symlinkOf: m.dest });
      continue;
    }
    if (m.kind === 'empty') { masksSkipped.push(m.path); continue; }
    let anc = path.dirname(m.dest);
    let ancOk = false;
    while (anc !== homeRoot && anc !== path.parse(anc).root) {
      let ast = null;
      try { ast = fs.lstatSync(anc); } catch { ast = null; }
      if (ast && ast.isDirectory() && !ast.isSymbolicLink()) { ancOk = true; break; }
      anc = path.dirname(anc);
    }
    if (ancOk) masks.push({ ...m, dest: anc, redirectTo: anc });
    else masksSkipped.push(m.path);
  }
  const writableRoots = (Array.isArray(o.writableRoots) ? o.writableRoots : [])
    .filter((w) => typeof w === 'string' && w)
    .map((w) => path.resolve(w));
  // Policy-bound writable set (the Class S frame): every writable bind
  // must be a member of the caller's enumerated allow set, and no entry
  // may be the task-state root (.gos) or any of its ancestors — an
  // ancestor bind would shadow task state writable. Both violations
  // refuse fail-closed before any argv is composed.
  const writablePolicyActive = !!(o.writablePolicy && typeof o.writablePolicy === 'object'
    && Array.isArray(o.writablePolicy.allow));
  if (writablePolicyActive) {
    const allow = o.writablePolicy.allow
      .filter((p) => typeof p === 'string' && p)
      .map((p) => path.resolve(p));
    const gosRoot = o.workspace ? path.join(path.resolve(String(o.workspace)), '.gos') : null;
    const outside = writableRoots.filter((w) => !allow.includes(w));
    const shadowing = gosRoot ? writableRoots.filter((w) => isAncestorPath(w, gosRoot)) : [];
    if (outside.length || shadowing.length) {
      return {
        ok: false, code: 'auto.launcher.writable-outside-policy', profile: name, ...base,
        detail: 'writable binds must stay inside the enumerated allow set and never shadow the task-state root',
        ...(outside.length ? { outside } : {}),
        ...(shadowing.length ? { shadowing } : {}),
      };
    }
  }
  // Adapter-declared read-only mounts (the host exec tree). Never a symlink
  // and never the filesystem root — the mount must exist inside the sandbox
  // without pulling the whole host in.
  const roBinds = [];
  for (const rb of (Array.isArray(o.roBinds) ? o.roBinds : [])) {
    if (typeof rb !== 'string' || !path.isAbsolute(rb)) continue;
    const abs = path.resolve(rb);
    let st = null;
    try { st = fs.lstatSync(abs); } catch { st = null; }
    if (st && !st.isSymbolicLink() && abs !== path.parse(abs).root) roBinds.push(abs);
  }
  // Resolve the DNS stub chain: when /etc/resolv.conf is a symlink into an
  // unmounted tree, bind its top-level directory so the link resolves.
  let resolvBind = null;
  try {
    const rr = fs.realpathSync('/etc/resolv.conf');
    if (rr !== '/etc/resolv.conf' && rr.startsWith('/run/')) {
      const seg = '/' + rr.split('/').slice(1, 3).join('/');
      let st = null;
      try { st = fs.lstatSync(seg); } catch { st = null; }
      if (st && st.isDirectory() && !st.isSymbolicLink()) resolvBind = seg;
    }
  } catch { /* resolv.conf unreadable: system mounts carry whatever exists */ }
  // Adapter-declared model-provider auth files: readable by design even
  // though their directory is masked; bound read-only after the mask mounts
  // so the mountpoint lands inside the fresh tmpfs.
  const authFiles = [];
  for (const af of (Array.isArray(o.authFiles) ? o.authFiles : [])) {
    if (typeof af !== 'string' || !path.isAbsolute(af)) continue;
    let real = null;
    try { real = fs.realpathSync(af); } catch { real = null; }
    let st = null;
    if (real) { try { st = fs.lstatSync(real); } catch { st = null; } }
    if (real && st && st.isFile()) authFiles.push({ src: real, dest: path.resolve(af) });
  }
  // Per-spawn scratch dir: explicit override wins, else the spawnreg
  // convention under the machine-local store root (never the repo tree).
  // Created here so the spawn channel has its request drop from the start.
  let scratch = null;
  let testBase = null;
  if (typeof o.scratchDir === 'string' && o.scratchDir) {
    if (!path.isAbsolute(o.scratchDir)) {
      return { ok: false, code: 'auto.launcher.scratch-invalid', profile: name, ...base, detail: 'scratchDir must be an absolute path' };
    }
    scratch = path.resolve(o.scratchDir);
  } else if (typeof o.spawnId === 'string' && o.spawnId) {
    if (!SPAWN_ID_RE.test(o.spawnId)) {
      return { ok: false, code: 'auto.launcher.scratch-invalid', profile: name, ...base, detail: 'spawnId must be filename-safe (letters, digits, dot, dash, underscore)' };
    }
    const derived = spawnreg.scratchPath(o.workspace ? path.resolve(String(o.workspace)) : null, o.spawnId);
    if (derived == null) {
      return { ok: false, code: 'auto.launcher.scratch-unavailable', profile: name, ...base, detail: 'no machine-local data home resolvable for the spawn scratch dir' };
    }
    scratch = derived;
  }
  if (scratch) {
    if (o.testBase === true) testBase = path.join(scratch, 'testbed');
    try {
      fs.mkdirSync(scratch, { recursive: true });
      if (testBase) fs.mkdirSync(testBase, { recursive: true });
    } catch (e) {
      return { ok: false, code: 'auto.launcher.scratch-unwritable', profile: name, ...base, path: scratch, detail: e.message };
    }
  }
  // /tmp sizing applies only where the argv is real: a bubblewrap engine
  // too old to express --size (or of unknown version) refuses the scratch
  // compose rather than shipping a default-sized tmpfs; a lexical tier
  // executes nothing, so its inert argv keeps the unsized base mount.
  let tmpfsSize = null;
  if (scratch && probe.tier === 'bubblewrap') {
    if (!engineVersionAtLeast(probe.version, TMPFS_SIZE_MIN_VERSION)) {
      return {
        ok: false, code: 'auto.launcher.tmpfs-sizing-unsupported', profile: name, ...base,
        detail: `${probe.engine || 'bwrap'} ${probe.version || 'unknown version'} cannot size a tmpfs (needs bwrap >= 0.7.0 for --size)`,
      };
    }
    tmpfsSize = TMPFS_SIZE_BYTES;
  }
  // Grant manifest (store writeGrantManifest output): immutable per-spawn
  // grants ro-bound at a fixed path after the masks.
  let grantManifest = null;
  if (typeof o.grantManifestPath === 'string' && o.grantManifestPath) {
    if (!path.isAbsolute(o.grantManifestPath)) {
      return { ok: false, code: 'auto.launcher.grant-manifest-invalid', profile: name, ...base, detail: 'grantManifestPath must be an absolute path' };
    }
    let real = null;
    try { real = fs.realpathSync(o.grantManifestPath); } catch { real = null; }
    let st = null;
    if (real) { try { st = fs.lstatSync(real); } catch { st = null; } }
    if (!real || !st || !st.isFile()) {
      return { ok: false, code: 'auto.launcher.grant-manifest-invalid', profile: name, ...base, path: o.grantManifestPath, detail: 'grant manifest missing or not a regular file' };
    }
    grantManifest = { src: real, dest: GRANT_MANIFEST_DEST };
  }
  // Ack dir (store registerSpawn acksDir): runner-written channel verdicts
  // ro-bound read-only at the fixed ack path after the masks — the spawned
  // side reads acks there and nowhere else.
  let ackBind = null;
  if (typeof o.ackDir === 'string' && o.ackDir) {
    if (!path.isAbsolute(o.ackDir)) {
      return { ok: false, code: 'auto.launcher.ack-dir-invalid', profile: name, ...base, detail: 'ackDir must be an absolute path' };
    }
    const abs = path.resolve(o.ackDir);
    try { fs.mkdirSync(abs, { recursive: true }); }
    catch (e) {
      return { ok: false, code: 'auto.launcher.ack-dir-invalid', profile: name, ...base, path: abs, detail: e.message };
    }
    ackBind = { src: abs, dest: ACK_DIR_DEST };
  }
  // Host resource grants: accept only well-formed {kind, socketPath, dest}
  // records whose socket exists right now — compose is the boundary that
  // turns a declaration into a bind, so it re-verifies instead of trusting
  // the caller's earlier probe. A malformed or vanished grant refuses the
  // compose rather than silently dropping the resource.
  const hostResourceBinds = [];
  const hg = o.hostGrants && typeof o.hostGrants === 'object' ? o.hostGrants : {};
  for (const g of Object.values(hg)) {
    const kind = g && typeof g.kind === 'string' ? g.kind : '';
    const src = g && typeof g.socketPath === 'string' && path.isAbsolute(g.socketPath) ? g.socketPath : null;
    const dest = g && typeof g.dest === 'string' && path.isAbsolute(g.dest) ? g.dest : null;
    if (!hostresources.KNOWN_RESOURCES.includes(kind) || !src || !dest) {
      return { ok: false, code: 'auto.launcher.host-resource-invalid', profile: name, ...base, detail: `malformed host resource grant ${JSON.stringify(kind || g)}` };
    }
    let st = null;
    try { st = fs.statSync(src); } catch { st = null; }
    if (!st || !st.isSocket()) {
      return { ok: false, code: 'auto.launcher.host-resource-unavailable', profile: name, ...base, kind, path: src, detail: `declared host resource socket missing: ${src}` };
    }
    hostResourceBinds.push({ kind, src, dest });
  }
  const { argv, seeds, seedsSkipped, postMaskBinds, hostResourceLeadDirs } = composeArgv({
    home: env.HOME || os.homedir(),
    workspace: o.workspace ? path.resolve(String(o.workspace)) : null,
    writableRoots,
    roBinds,
    resolvBind,
    authFiles,
    seedRoots: o.seedRoots && typeof o.seedRoots === 'object' ? o.seedRoots : {},
    masks,
    tmpfsSize,
    scratch,
    testBase,
    grantManifest,
    ackBind,
    hostResourceBinds,
  });
  // Lead-in dirs for host-resource socket ancestors go right after the
  // liveness flag and before every bind: created empty first, they can
  // never shadow a bind, and every later mount (workspace, home, masks,
  // the socket bind itself) lands on top in its own right.
  if (hostResourceLeadDirs.length) {
    const lead = [];
    for (const d of hostResourceLeadDirs) lead.push('--dir', d);
    // after --die-with-parent (always argv[0] from composeArgv) — before
    // any bind, so an ancestor dir can never shadow a later mount
    if (argv[0] !== '--die-with-parent') {
      return { ok: false, code: 'auto.launcher.host-resource-lead-order', profile: name, ...base, detail: 'unexpected argv head; refusing to place host-resource lead-in dirs' };
    }
    argv.splice(1, 0, ...lead);
  }
  const injected = injectPermissionConfig(readResolvedPermissionConfig(o), load.profile.deny);
  const envOut = {
    ...(o.envPassthrough && typeof o.envPassthrough === 'object' ? o.envPassthrough : {}),
    OPENCODE_CONFIG_CONTENT: JSON.stringify(injected.config),
  };
  if (scratch) envOut[SCRATCH_ENV] = scratch;
  if (testBase) envOut[TESTBASE_ENV] = testBase;
  if (grantManifest) envOut[GRANT_MANIFEST_ENV] = GRANT_MANIFEST_DEST;
  if (ackBind) envOut[ACK_DIR_ENV] = ACK_DIR_DEST;
  // A granted docker socket is bound at its host path, so a spawned client
  // resolves it through its own configuration chain exactly as on the host
  // (a currentContext in ~/.docker/config.json outranks DOCKER_HOST). The
  // env var is still pointed at the bound path for clients that consult it.
  const dockerBind = hostResourceBinds.find((b) => b.kind === 'docker');
  if (dockerBind) envOut.DOCKER_HOST = `unix://${dockerBind.dest}`;
  // Runner-held git identity for every BUILD spawn: the mandatory masks
  // empty ~/.gitconfig, so a spawn without injected identity vars cannot
  // commit at all. Workspace profiles carry BUILD semantics by default;
  // buildSpawn marks BUILD entries composed under any profile.
  if (o.gitIdentity !== false && (name === 'workspace' || o.buildSpawn === true)) {
    envOut.GIT_AUTHOR_NAME = GIT_IDENTITY.name;
    envOut.GIT_AUTHOR_EMAIL = GIT_IDENTITY.email;
    envOut.GIT_COMMITTER_NAME = GIT_IDENTITY.name;
    envOut.GIT_COMMITTER_EMAIL = GIT_IDENTITY.email;
    // The mandatory mask turns ~/.gitconfig into an unreadable device node;
    // identity env vars alone do not stop git from dying while reading it.
    // Point the global config at /dev/null (empty) — repo config, hooks and
    // the injected identity vars then govern commits without touching home.
    envOut.GIT_CONFIG_GLOBAL = '/dev/null';
  }
  const writableShadowed = writableRoots.filter((w) => masks.some((m) => isAncestorPath(m.dest, w)));
  // Fail closed under the writable policy: a writable root covered by a
  // later mask mount would write into the mask and vanish — the spawn
  // would believe itself writable while losing every write. Non-policy
  // composes keep the report-only meta field.
  if (writablePolicyActive && writableShadowed.length) {
    return {
      ok: false, code: 'auto.launcher.writable-shadowed', profile: name, ...base,
      detail: 'a writable root is covered by a mask mount and would lose every write',
      writableShadowed: writableShadowed.slice(),
    };
  }
  return {
    ok: true,
    profile: name,
    tier: probe.tier,
    engine: probe.engine,
    engineVersion: probe.version || null,
    argv,
    env: envOut,
    deny: Array.isArray(injected.denyPatterns) ? injected.denyPatterns.slice() : [],
    meta: {
      masks,
      masksSkipped,
      roBinds,
      resolvBind,
      authFiles,
      seeds,
      seedsSkipped,
      writableShadowed,
      emptySrc: EMPTY_SRC,
      defaultProfile: DEFAULT_PROFILE,
      phases: ['ro-binds', 'writable-binds', 'mask-mounts', 'seed-ro-binds'],
      ...(scratch ? { scratch: { src: scratch, dest: scratch } } : {}),
      ...(testBase ? { testBase: { src: testBase, dest: testBase } } : {}),
      ...(grantManifest ? { grantManifest } : {}),
      ...(ackBind ? { ackBind } : {}),
      ...(hostResourceBinds.length ? { hostResourceBinds } : {}),
      ...(hostResourceLeadDirs.length ? { hostResourceLeadDirs } : {}),
      ...(tmpfsSize != null ? { tmpfsSize } : {}),
      ...(postMaskBinds.length ? { postMaskBinds } : {}),
    },
  };
}

module.exports = {
  DEFAULT_PROFILE,
  KNOWN_PROFILES,
  MANDATORY_MASK_TOKENS,
  EMPTY_SRC,
  DENY_BASELINE_SNAPSHOT,
  SEED_SNAPSHOT_NAMES,
  ALL_GOS_AUTO_ENV,
  compose,
  stripGosAutoEnv,
  maskOverBindHolds,
  probeEngine,
  resolveTokenPath,
  readResolvedPermissionConfig,
  readSnapshotEntry,
  unionDeny,
  injectPermissionConfig,
  seedSnapshots,
  recordDenyBaseline,
  scanSpawnOutput,
  makeStreamDenyScanner,
  sanitizeHostConfig,
  materializeSeedDir,
};
