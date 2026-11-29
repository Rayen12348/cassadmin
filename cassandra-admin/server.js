// ─────────────────────────────────────────────────────────────────────────────
//  CassAdmin — serveur d'administration web pour Apache Cassandra
//  Express + DataStax cassandra-driver. Toutes les requêtes CQL sont générées
//  côté serveur à partir de formulaires : l'utilisateur n'écrit jamais de CQL.
// ─────────────────────────────────────────────────────────────────────────────
import express from 'express';
import cassandra from 'cassandra-driver';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { types } = cassandra;
const sh = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT || 8088);
// Points de contact : IP réelles des conteneurs (adresses cohérentes avec nodetool / traces), repli sur localhost
async function contactPoints() {
  if (process.env.CASSANDRA_HOSTS) return process.env.CASSANDRA_HOSTS.split(',');
  try {
    const { stdout } = await sh('docker', ['inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', 'cass-node1', 'cass-node2', 'cass-node3']);
    const ips = stdout.split('\n').map((s) => s.trim()).filter(Boolean);
    if (ips.length) return ips;
  } catch {}
  return ['127.0.0.1'];
}
const CONTACT = await contactPoints();
const NODES = ['cass-node1', 'cass-node2', 'cass-node3']; // conteneurs Docker autorisés
const SYSTEM_KS = new Set(['system', 'system_auth', 'system_schema', 'system_distributed',
  'system_traces', 'system_views', 'system_virtual_schema']);

const CL = types.consistencies;
const CL_NAMES = { ONE: CL.one, TWO: CL.two, THREE: CL.three, QUORUM: CL.quorum, ALL: CL.all,
  LOCAL_QUORUM: CL.localQuorum, LOCAL_ONE: CL.localOne, ANY: CL.any, EACH_QUORUM: CL.eachQuorum };

const client = new cassandra.Client({
  contactPoints: CONTACT,
  localDataCenter: 'dc1',
  protocolOptions: { port: 9042 },
  socketOptions: { readTimeout: 12000, connectTimeout: 5000 },
  queryOptions: { consistency: CL.localQuorum, prepare: true },
  encoding: { set: Set, map: Map },
  policies: { reconnection: new cassandra.policies.reconnection.ConstantReconnectionPolicy(2000) },
});

// ─── Identifiants & types : validation stricte (aucune injection CQL possible) ──
const IDENT = /^[A-Za-z][A-Za-z0-9_]{0,47}$/;
const TYPE_RE = /^[a-z0-9_<>, ]{2,120}$/i;
const q = (n) => (/^[a-z_][a-z0-9_]*$/.test(n) ? n : '"' + String(n).replace(/"/g, '""') + '"');
function ident(n, what = 'identifiant') {
  if (!IDENT.test(n || '')) throw httpErr(400, `${what} invalide : « ${n} » (lettres, chiffres, _ ; commence par une lettre)`);
  return n;
}
function httpErr(status, message) { const e = new Error(message); e.status = status; return e; }

// ─── Journal des requêtes exécutées ─────────────────────────────────────────
const history = [];
let histId = 0;
function literal(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'string') return "'" + v.replace(/'/g, "''") + "'";
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Buffer.isBuffer(v)) return '0x' + v.toString('hex');
  if (v instanceof Date) return "'" + v.toISOString() + "'";
  if (v instanceof types.Uuid || v instanceof types.Long || v instanceof types.BigDecimal ||
      v instanceof types.Integer) return v.toString();
  if (v instanceof types.Tuple) return '(' + v.values().map(literal).join(', ') + ')';
  if (v instanceof types.LocalDate || v instanceof types.LocalTime || v instanceof types.InetAddress
      || v instanceof types.Duration) return "'" + v.toString() + "'";
  if (Array.isArray(v)) return '[' + v.map(literal).join(', ') + ']';
  if (v instanceof Set) return '{' + [...v].map(literal).join(', ') + '}';
  if (v instanceof Map) return '{' + [...v].map(([k, x]) => literal(k) + ': ' + literal(x)).join(', ') + '}';
  if (typeof v === 'object') return '{' + Object.entries(v).map(([k, x]) => literal(k) + ': ' + literal(x)).join(', ') + '}';
  return String(v);
}
function inline(cql, params = []) {
  let i = 0;
  return cql.replace(/\?/g, () => (i < params.length ? literal(params[i++]) : '?'));
}

async function run(cql, params = [], opts = {}, meta = {}) {
  const t0 = performance.now();
  const entry = { id: ++histId, at: new Date().toISOString(), cql: inline(cql, params),
    consistency: opts.consistencyName || 'LOCAL_QUORUM', source: meta.source || 'ui' };
  try {
    const res = await client.execute(cql, params, opts);
    entry.ok = true;
    entry.ms = +(performance.now() - t0).toFixed(1);
    entry.coordinator = res.info?.queriedHost || null;
    entry.rows = res.rowLength ?? null;
    return { res, entry };
  } catch (err) {
    entry.ok = false;
    entry.ms = +(performance.now() - t0).toFixed(1);
    entry.error = describeError(err);
    err.entry = entry;
    throw err;
  } finally {
    if (!meta.silent) { history.unshift(entry); if (history.length > 400) history.pop(); }
  }
}

function describeError(err) {
  let name = err.constructor?.name || 'Error';
  let hint = '';
  let msg = err.message || String(err);
  // Le driver enveloppe les erreurs serveur : on remonte l'exception Cassandra d'origine
  const inner = err.innerErrors ? Object.values(err.innerErrors).find((e) => e && e.code === 0x1000) : null;
  const una = err.code === 0x1000 ? err : inner;
  if (una) { name = 'UnavailableException'; msg = `${una.message}${una.required ? ` (requises : ${una.required}, vivantes : ${una.alive})` : ''}`; }
  else if (err.code === 0x1100) name = 'WriteTimeoutException';
  else if (err.code === 0x1200) name = 'ReadTimeoutException';
  if (/Cannot achieve consistency level/i.test(msg) || err.code === 0x1000)
    hint = "Pas assez de répliques vivantes pour le niveau de cohérence demandé (UnavailableException).";
  else if (/timed out|Timeout/i.test(msg))
    hint = "Les répliques n'ont pas répondu à temps (Read/WriteTimeout).";
  else if (/ALLOW FILTERING/i.test(msg))
    hint = "Cette recherche nécessite un parcours complet du cluster : activez « ALLOW FILTERING » ou filtrez sur la clé de partition.";
  else if (err instanceof cassandra.errors.NoHostAvailableError)
    hint = "Aucun nœud joignable : le cluster est-il démarré ?";
  return { name, message: msg.length > 600 ? msg.slice(0, 600) + '…' : msg, hint };
}

// ─── Conversion des valeurs Cassandra → JSON ────────────────────────────────
function toJSON(v) {
  if (v === null || v === undefined) return null;
  if (Buffer.isBuffer(v)) return '0x' + v.toString('hex');
  if (v instanceof Date) return v.toISOString();
  if (typeof v !== 'object') return v;
  if (v instanceof types.Row) return Object.fromEntries(v.keys().map((k) => [k, toJSON(v[k])]));
  if (v instanceof types.Tuple) return v.values().map(toJSON);
  if (Array.isArray(v)) return v.map(toJSON);
  if (v instanceof Set) return [...v].map(toJSON);
  if (v instanceof Map) return Object.fromEntries([...v].map(([k, x]) => [String(toJSON(k)), toJSON(x)]));
  if (v instanceof Float32Array) return [...v];
  if (typeof v.toString === 'function' && v.constructor !== Object) return v.toString();
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toJSON(x)]));
}

// ─── Conversion formulaire → valeur typée (selon le type CQL de la colonne) ──
function splitTop(s) { // découpe "a, map<b,c>, d" au premier niveau
  const out = []; let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '<') depth++; if (ch === '>') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
function parseMaybeJSON(raw) {
  if (typeof raw !== 'string') return raw;
  try { return JSON.parse(raw); } catch { throw httpErr(400, `JSON invalide : ${raw}`); }
}
function coerce(type, raw) {
  if (raw === null || raw === undefined) return null;
  let t = type.trim().toLowerCase();
  const fz = t.match(/^frozen<(.*)>$/); if (fz) t = fz[1];
  const coll = t.match(/^(list|set|map|tuple|vector)<(.*)>$/);
  if (coll) {
    const [, kind, inner] = coll;
    if (kind === 'list' || kind === 'set') {
      const arr = parseMaybeJSON(raw); if (!Array.isArray(arr)) throw httpErr(400, `Un tableau JSON est attendu pour ${type}`);
      const items = arr.map((x) => coerce(inner, x));
      return kind === 'set' ? new Set(items) : items;
    }
    if (kind === 'map') {
      const [kt, vt] = splitTop(inner); const obj = parseMaybeJSON(raw);
      if (typeof obj !== 'object' || Array.isArray(obj)) throw httpErr(400, `Un objet JSON est attendu pour ${type}`);
      const m = new Map(); for (const [k, x] of Object.entries(obj)) m.set(coerce(kt, k), coerce(vt, x)); return m;
    }
    if (kind === 'tuple') {
      const parts = splitTop(inner); const arr = parseMaybeJSON(raw);
      return types.Tuple.fromArray(arr.map((x, i) => coerce(parts[i], x)));
    }
    if (kind === 'vector') { const arr = parseMaybeJSON(raw); return new Float32Array(arr.map(Number)); }
  }
  const s = typeof raw === 'string' ? raw.trim() : raw;
  if (s === '' && !['text', 'varchar', 'ascii'].includes(t)) return null;
  const num = (x) => { const n = Number(x); if (Number.isNaN(n)) throw httpErr(400, `Nombre invalide : ${x}`); return n; };
  switch (t) {
    case 'int': case 'smallint': case 'tinyint': case 'float': case 'double': return num(s);
    case 'bigint': case 'counter': return types.Long.fromString(String(s));
    case 'varint': return types.Integer.fromString(String(s));
    case 'decimal': return types.BigDecimal.fromString(String(s));
    case 'boolean': return s === true || s === 'true' || s === '1';
    case 'uuid': return s === 'uuid()' ? types.Uuid.random() : types.Uuid.fromString(s);
    case 'timeuuid': return s === 'now()' ? types.TimeUuid.now() : types.TimeUuid.fromString(s);
    case 'timestamp': { const d = s === 'now()' ? new Date() : new Date(s); if (isNaN(d)) throw httpErr(400, `Date invalide : ${s}`); return d; }
    case 'date': return types.LocalDate.fromString(s);
    case 'time': return types.LocalTime.fromString(s);
    case 'inet': return types.InetAddress.fromString(s);
    case 'blob': return Buffer.from(String(s).replace(/^0x/i, ''), 'hex');
    case 'duration': return types.Duration.fromString(s);
    case 'text': case 'varchar': case 'ascii': return String(raw);
    default: return typeof s === 'string' && /^[\[{]/.test(s) ? parseMaybeJSON(s) : s; // UDT…
  }
}

// ─── Schéma ─────────────────────────────────────────────────────────────────
async function tableSchema(ks, table) {
  const sel = { prepare: true, consistency: CL.one };
  const [cols, tbl, idx] = await Promise.all([
    client.execute('SELECT column_name, kind, position, clustering_order, type FROM system_schema.columns WHERE keyspace_name=? AND table_name=?', [ks, table], sel),
    client.execute('SELECT * FROM system_schema.tables WHERE keyspace_name=? AND table_name=?', [ks, table], sel),
    client.execute('SELECT index_name, kind, options FROM system_schema.indexes WHERE keyspace_name=? AND table_name=?', [ks, table], sel),
  ]);
  if (!tbl.rowLength) throw httpErr(404, `Table ${ks}.${table} introuvable`);
  const order = { partition_key: 0, clustering: 1, static: 2, regular: 3 };
  const columns = cols.rows.map((r) => ({ name: r.column_name, kind: r.kind, position: r.position,
    order: r.clustering_order, type: r.type }))
    .sort((a, b) => order[a.kind] - order[b.kind] || a.position - b.position || a.name.localeCompare(b.name));
  const t = tbl.rows[0];
  return {
    keyspace: ks, table, columns,
    partitionKey: columns.filter((c) => c.kind === 'partition_key').map((c) => c.name),
    clustering: columns.filter((c) => c.kind === 'clustering').map((c) => ({ name: c.name, order: c.order })),
    indexes: idx.rows.map((r) => ({ name: r.index_name, kind: r.kind, target: toJSON(r.options)?.target })),
    options: {
      comment: t.comment, default_time_to_live: t.default_time_to_live, gc_grace_seconds: t.gc_grace_seconds,
      compaction: toJSON(t.compaction), compression: toJSON(t.compression), caching: toJSON(t.caching),
      bloom_filter_fp_chance: t.bloom_filter_fp_chance, speculative_retry: t.speculative_retry,
    },
  };
}

function keyColumns(schema) { return [...schema.partitionKey, ...schema.clustering.map((c) => c.name)]; }

function createTableCQL(ks, b) {
  const name = ident(b.name, 'Nom de table');
  if (!Array.isArray(b.columns) || !b.columns.length) throw httpErr(400, 'Ajoutez au moins une colonne');
  const cols = b.columns.map((c) => {
    ident(c.name, 'Nom de colonne');
    if (!TYPE_RE.test(c.type || '')) throw httpErr(400, `Type invalide : ${c.type}`);
    return `  ${q(c.name)} ${c.type}${c.static ? ' STATIC' : ''}`;
  });
  const pk = (b.partitionKey || []).map((n) => ident(n));
  if (!pk.length) throw httpErr(400, 'Choisissez au moins une colonne de clé de partition');
  const ck = (b.clustering || []).map((c) => ({ name: ident(c.name), order: c.order === 'DESC' ? 'DESC' : 'ASC' }));
  const pkStr = pk.length > 1 ? `(${pk.map(q).join(', ')})` : q(pk[0]);
  const key = [pkStr, ...ck.map((c) => q(c.name))].join(', ');
  let cql = `CREATE TABLE ${b.ifNotExists ? 'IF NOT EXISTS ' : ''}${q(ks)}.${q(name)} (\n${cols.join(',\n')},\n  PRIMARY KEY (${key})\n)`;
  const withs = [];
  if (ck.length) withs.push(`CLUSTERING ORDER BY (${ck.map((c) => `${q(c.name)} ${c.order}`).join(', ')})`);
  if (b.comment) withs.push(`comment = ${literal(String(b.comment))}`);
  if (b.ttl) withs.push(`default_time_to_live = ${Number(b.ttl) | 0}`);
  if (b.compaction) {
    const allowed = ['SizeTieredCompactionStrategy', 'LeveledCompactionStrategy', 'TimeWindowCompactionStrategy', 'UnifiedCompactionStrategy'];
    if (!allowed.includes(b.compaction)) throw httpErr(400, 'Stratégie de compaction inconnue');
    withs.push(`compaction = {'class': '${b.compaction}'}`);
  }
  if (withs.length) cql += '\nWITH ' + withs.join('\n AND ');
  return cql + ';';
}

function replicationCQL(b) {
  if (b.strategy === 'NetworkTopologyStrategy') {
    const dcs = Object.entries(b.dcs || { dc1: b.rf || 1 });
    dcs.forEach(([dc]) => ident(dc, 'Datacenter'));
    return `{'class': 'NetworkTopologyStrategy', ${dcs.map(([dc, n]) => `'${dc}': ${Number(n) | 0}`).join(', ')}}`;
  }
  return `{'class': 'SimpleStrategy', 'replication_factor': ${Number(b.rf) | 0 || 1}}`;
}

// ─── Docker / nodetool ──────────────────────────────────────────────────────
const cache = new Map();
async function cached(key, ttl, fn) {
  const c = cache.get(key);
  if (c && Date.now() - c.t < ttl) return c.v;
  const v = await fn(); cache.set(key, { t: Date.now(), v }); return v;
}
async function dockerStates() {
  try {
    const { stdout } = await sh('docker', ['inspect', '-f', '{{.Name}}|{{.State.Status}}|{{.State.StartedAt}}|{{.State.Health.Status}}', ...NODES]);
    return Object.fromEntries(stdout.trim().split('\n').map((l) => {
      const [n, status, startedAt, health] = l.split('|');
      return [n.replace(/^\//, ''), { status, startedAt, health }];
    }));
  } catch { return {}; }
}
async function nodetool(args, prefer) {
  const states = await dockerStates();
  const order = [prefer, ...NODES].filter((n, i, a) => n && a.indexOf(n) === i && states[n]?.status === 'running');
  let lastErr;
  for (const n of order) {
    try { const { stdout } = await sh('docker', ['exec', n, 'nodetool', ...args], { timeout: 20000 }); return { node: n, out: stdout }; }
    catch (e) { lastErr = e; }
  }
  throw lastErr || httpErr(503, 'Aucun nœud en cours d\'exécution');
}
function parseStatus(out) {
  const nodes = [];
  for (const line of out.split('\n')) {
    const m = line.match(/^([UD])([NLJM])\s+(\S+)\s+(\?|[\d.]+\s*\S+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s*$/);
    if (m) nodes.push({ status: m[1] === 'U' ? 'UP' : 'DOWN', state: { N: 'Normal', L: 'Leaving', J: 'Joining', M: 'Moving' }[m[2]],
      address: m[3], load: m[4], tokens: +m[5], owns: m[6], hostId: m[7], rack: m[8] });
  }
  return nodes;
}
function parseInfo(out) {
  const kv = {}; for (const l of out.split('\n')) { const i = l.indexOf(':'); if (i > 0) kv[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
  return { uptime: +kv['Uptime (seconds)'] || null, heap: kv['Heap Memory (MB)'] || null, load: kv['Load'] || null,
    gossip: kv['Gossip active'], nativeTransport: kv['Native Transport active'], dataCenter: kv['Data Center'], rack: kv['Rack'] };
}

// ─── Application Express ────────────────────────────────────────────────────
const app = express();
app.use(express.json({ limit: '8mb' }));
app.use(express.static(path.join(__dirname, 'public')));
const api = express.Router();
const wrap = (fn) => (req, res) => fn(req, res).catch((err) => {
  const status = err.status || 500;
  res.status(status).json({ error: err.entry?.error || describeError(err), cql: err.entry?.cql });
});
const clOf = (name) => { const n = String(name || 'LOCAL_QUORUM').toUpperCase(); if (!(n in CL_NAMES)) throw httpErr(400, 'Niveau de cohérence inconnu'); return { consistency: CL_NAMES[n], consistencyName: n }; };

// Cluster ---------------------------------------------------------------------
api.get('/cluster', wrap(async (req, res) => {
  for (let attempt = 1; ; attempt++) {
    try { return await clusterInfo(res); }
    catch (e) { if (attempt >= 3) throw e; await new Promise((r) => setTimeout(r, 300)); } // nœud en cours d'arrêt : on réessaie
  }
}));
async function clusterInfo(res) {
  const [local, states] = await Promise.all([
    client.execute('SELECT cluster_name, release_version, partitioner, cql_version, native_protocol_version FROM system.local', [], { consistency: CL.one }),
    dockerStates(),
  ]);
  const st = client.getState();
  const hosts = client.hosts.values().map((h) => {
    const rackNum = (h.rack || '').replace(/\D/g, '');
    const container = NODES.find((n) => n.endsWith(rackNum)) || null;
    return { address: h.address.split(':')[0], datacenter: h.datacenter, rack: h.rack, up: h.isUp(),
      version: h.cassandraVersion, hostId: h.hostId?.toString(), tokens: [...(h.tokens || [])].map(String), container,
      docker: container ? states[container] : null,
      openConnections: st.getOpenConnections(h), inFlight: st.getInFlightQueries(h) };
  }).sort((a, b) => (a.rack || '').localeCompare(b.rack || ''));
  const ksRes = await client.execute('SELECT keyspace_name FROM system_schema.keyspaces', [], { consistency: CL.one });
  const tRes = await client.execute('SELECT keyspace_name FROM system_schema.tables', [], { consistency: CL.one });
  const user = (r) => !SYSTEM_KS.has(r.keyspace_name);
  res.json({ ...toJSON(local.rows[0]), hosts,
    keyspaces: ksRes.rows.filter(user).length, tables: tRes.rows.filter(user).length,
    driver: cassandra.version });
}

api.get('/nodes', wrap(async (req, res) => {
  const data = await cached('nodes', 4000, async () => {
    const states = await dockerStates();
    let status = [], statusFrom = null;
    try { const r = await nodetool(['status']); status = parseStatus(r.out); statusFrom = r.node; } catch {}
    const infos = await Promise.all(NODES.map(async (n) => {
      if (states[n]?.status !== 'running') return [n, null];
      try { const { stdout } = await sh('docker', ['exec', n, 'nodetool', 'info'], { timeout: 20000 }); return [n, parseInfo(stdout)]; }
      catch { return [n, null]; }
    }));
    return { status, statusFrom, docker: states, info: Object.fromEntries(infos) };
  });
  res.json(data);
}));

api.post('/nodes/:name/:action', wrap(async (req, res) => {
  const { name, action } = req.params;
  if (!NODES.includes(name)) throw httpErr(400, 'Nœud inconnu');
  if (!['stop', 'start', 'restart'].includes(action)) throw httpErr(400, 'Action inconnue');
  const t0 = Date.now();
  await sh('docker', [action, ...(action === 'start' ? [] : ['-t', '15']), name], { timeout: 60000 });
  cache.delete('nodes');
  history.unshift({ id: ++histId, at: new Date().toISOString(), ok: true, ms: Date.now() - t0, source: 'labo',
    cql: `-- docker ${action} ${name}`, consistency: '—' });
  res.json({ ok: true, name, action });
}));

// Keyspaces -------------------------------------------------------------------
api.get('/keyspaces', wrap(async (req, res) => {
  const [ks, tb, vw] = await Promise.all([
    client.execute('SELECT keyspace_name, durable_writes, replication FROM system_schema.keyspaces', [], { consistency: CL.one }),
    client.execute('SELECT keyspace_name, table_name, comment FROM system_schema.tables', [], { consistency: CL.one }),
    client.execute('SELECT keyspace_name, view_name FROM system_schema.views', [], { consistency: CL.one }),
  ]);
  const out = ks.rows.map((r) => ({
    name: r.keyspace_name, system: SYSTEM_KS.has(r.keyspace_name), durableWrites: r.durable_writes,
    replication: toJSON(r.replication),
    tables: tb.rows.filter((t) => t.keyspace_name === r.keyspace_name).map((t) => ({ name: t.table_name, comment: t.comment }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    views: vw.rows.filter((t) => t.keyspace_name === r.keyspace_name).map((t) => t.view_name),
  })).sort((a, b) => a.system - b.system || a.name.localeCompare(b.name));
  res.json(out);
}));

api.post('/keyspaces', wrap(async (req, res) => {
  const b = req.body; ident(b.name, 'Nom de keyspace');
  const cql = `CREATE KEYSPACE ${b.ifNotExists ? 'IF NOT EXISTS ' : ''}${q(b.name)}\n  WITH replication = ${replicationCQL(b)}\n  AND durable_writes = ${b.durableWrites === false ? 'false' : 'true'};`;
  if (b.preview) return res.json({ cql });
  const { entry } = await run(cql, [], { prepare: false });
  res.json({ ok: true, cql, entry });
}));

api.patch('/keyspaces/:ks', wrap(async (req, res) => {
  const ks = ident(req.params.ks); const b = req.body;
  const cql = `ALTER KEYSPACE ${q(ks)}\n  WITH replication = ${replicationCQL(b)}\n  AND durable_writes = ${b.durableWrites === false ? 'false' : 'true'};`;
  if (b.preview) return res.json({ cql });
  const { entry } = await run(cql, [], { prepare: false });
  res.json({ ok: true, cql, entry });
}));

api.delete('/keyspaces/:ks', wrap(async (req, res) => {
  const ks = ident(req.params.ks);
  if (SYSTEM_KS.has(ks)) throw httpErr(403, 'Impossible de supprimer un keyspace système');
  const cql = `DROP KEYSPACE ${q(ks)};`;
  const { entry } = await run(cql, [], { prepare: false });
  res.json({ ok: true, cql, entry });
}));

// Tables ----------------------------------------------------------------------
api.get('/keyspaces/:ks/tables/:t', wrap(async (req, res) => {
  res.json(await tableSchema(req.params.ks, req.params.t));
}));

api.get('/keyspaces/:ks/tables/:t/count', wrap(async (req, res) => {
  const { ks, t } = req.params; ident(ks); ident(t);
  const { res: r, entry } = await run(`SELECT COUNT(*) AS n FROM ${q(ks)}.${q(t)}`, [], { consistency: CL.one, consistencyName: 'ONE', readTimeout: 20000 }, { silent: true });
  res.json({ count: Number(r.rows[0].n), ms: entry.ms });
}));

api.post('/keyspaces/:ks/tables', wrap(async (req, res) => {
  const ks = ident(req.params.ks);
  const cql = createTableCQL(ks, req.body);
  if (req.body.preview) return res.json({ cql });
  const { entry } = await run(cql, [], { prepare: false });
  res.json({ ok: true, cql, entry });
}));

api.delete('/keyspaces/:ks/tables/:t', wrap(async (req, res) => {
  const ks = ident(req.params.ks), t = ident(req.params.t);
  const cql = `DROP TABLE ${q(ks)}.${q(t)};`;
  const { entry } = await run(cql, [], { prepare: false });
  res.json({ ok: true, cql, entry });
}));

api.post('/keyspaces/:ks/tables/:t/truncate', wrap(async (req, res) => {
  const ks = ident(req.params.ks), t = ident(req.params.t);
  const cql = `TRUNCATE ${q(ks)}.${q(t)};`;
  const { entry } = await run(cql, [], { prepare: false, consistency: CL.all, consistencyName: 'ALL' });
  res.json({ ok: true, cql, entry });
}));

api.post('/keyspaces/:ks/tables/:t/columns', wrap(async (req, res) => {
  const ks = ident(req.params.ks), t = ident(req.params.t);
  const { name, type } = req.body; ident(name, 'Nom de colonne');
  if (!TYPE_RE.test(type || '')) throw httpErr(400, 'Type invalide');
  const cql = `ALTER TABLE ${q(ks)}.${q(t)} ADD ${q(name)} ${type};`;
  const { entry } = await run(cql, [], { prepare: false });
  res.json({ ok: true, cql, entry });
}));

api.delete('/keyspaces/:ks/tables/:t/columns/:c', wrap(async (req, res) => {
  const ks = ident(req.params.ks), t = ident(req.params.t), c = ident(req.params.c);
  const cql = `ALTER TABLE ${q(ks)}.${q(t)} DROP ${q(c)};`;
  const { entry } = await run(cql, [], { prepare: false });
  res.json({ ok: true, cql, entry });
}));

api.patch('/keyspaces/:ks/tables/:t/options', wrap(async (req, res) => {
  const ks = ident(req.params.ks), t = ident(req.params.t); const b = req.body; const w = [];
  if (b.comment !== undefined) w.push(`comment = ${literal(String(b.comment))}`);
  if (b.ttl !== undefined) w.push(`default_time_to_live = ${Number(b.ttl) | 0}`);
  if (b.gcGrace !== undefined) w.push(`gc_grace_seconds = ${Number(b.gcGrace) | 0}`);
  if (!w.length) throw httpErr(400, 'Aucune option à modifier');
  const cql = `ALTER TABLE ${q(ks)}.${q(t)} WITH ${w.join(' AND ')};`;
  const { entry } = await run(cql, [], { prepare: false });
  res.json({ ok: true, cql, entry });
}));

api.post('/keyspaces/:ks/tables/:t/indexes', wrap(async (req, res) => {
  const ks = ident(req.params.ks), t = ident(req.params.t), c = ident(req.body.column);
  const sai = req.body.kind !== 'legacy';
  const name = `${t}_${c}_idx`;
  const cql = `CREATE INDEX IF NOT EXISTS ${q(name)} ON ${q(ks)}.${q(t)} (${q(c)})${sai ? " USING 'sai'" : ''};`;
  const { entry } = await run(cql, [], { prepare: false });
  res.json({ ok: true, cql, entry });
}));

api.delete('/keyspaces/:ks/indexes/:i', wrap(async (req, res) => {
  const ks = ident(req.params.ks), i = ident(req.params.i);
  const cql = `DROP INDEX ${q(ks)}.${q(i)};`;
  const { entry } = await run(cql, [], { prepare: false });
  res.json({ ok: true, cql, entry });
}));

// Lignes (CRUD) ---------------------------------------------------------------
const OPS = { '=': '=', '<': '<', '<=': '<=', '>': '>', '>=': '>=', 'IN': 'IN', 'CONTAINS': 'CONTAINS', 'CONTAINS KEY': 'CONTAINS KEY' };
function buildWhere(schema, filters = []) {
  const parts = [], params = [];
  for (const f of filters) {
    const col = schema.columns.find((c) => c.name === f.column);
    if (!col) throw httpErr(400, `Colonne inconnue : ${f.column}`);
    const op = OPS[f.op]; if (!op) throw httpErr(400, `Opérateur inconnu : ${f.op}`);
    if (op === 'IN') {
      const vals = String(f.value).split(',').map((s) => s.trim()).filter(Boolean);
      parts.push(`${q(col.name)} IN (${vals.map(() => '?').join(', ')})`);
      vals.forEach((v) => params.push(coerce(col.type, v)));
    } else if (op === 'CONTAINS' || op === 'CONTAINS KEY') {
      const inner = col.type.replace(/^frozen<|>$/g, '').match(/<(.*)>$/)?.[1] || 'text';
      const [kt, vt] = splitTop(inner);
      parts.push(`${q(col.name)} ${op} ?`);
      params.push(coerce(op === 'CONTAINS KEY' ? kt : (vt || kt), f.value));
    } else {
      parts.push(`${q(col.name)} ${op} ?`); params.push(coerce(col.type, f.value));
    }
  }
  return { where: parts.length ? ' WHERE ' + parts.join(' AND ') : '', params };
}

api.post('/keyspaces/:ks/tables/:t/query', wrap(async (req, res) => {
  const ks = ident(req.params.ks), t = ident(req.params.t);
  const schema = await tableSchema(ks, t);
  const b = req.body || {};
  const { where, params } = buildWhere(schema, b.filters);
  const cols = (b.columns?.length ? b.columns.map((c) => ident(c)) : null);
  const tokenExpr = `token(${schema.partitionKey.map(q).join(', ')})`;
  const extras = b.withToken || b.withWritetime;
  const selectList = cols ? cols.map(q).join(', ') : extras ? schema.columns.map((c) => q(c.name)).join(', ') : '*';
  let cql = `SELECT ${selectList}${b.withToken ? `, ${tokenExpr} AS "__token"` : ''}${b.withWritetime ? schema.columns.filter((c) => c.kind === 'regular' && !/^(list|set|map)</.test(c.type)).map((c) => `, writetime(${q(c.name)}) AS "__wt_${c.name}"`).join('') : ''} FROM ${q(ks)}.${q(t)}${where}`;
  if (b.limit) cql += ` LIMIT ${Math.min(Number(b.limit) | 0, 100000)}`;
  if (b.allowFiltering) cql += ' ALLOW FILTERING';
  const opts = { fetchSize: Math.min(Number(b.pageSize) || 25, 5000), pageState: b.pageState || undefined,
    traceQuery: !!b.trace, ...clOf(b.consistency) };
  const { res: r, entry } = await run(cql, params, opts);
  let trace = null;
  if (b.trace && r.info.traceId) {
    await new Promise((ok) => setTimeout(ok, 400));
    try { trace = toJSON(await client.metadata.getTrace(r.info.traceId, CL.one)); } catch (e) { trace = { error: e.message }; }
  }
  res.json({ schema, rows: r.rows.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, toJSON(v)]))),
    pageState: r.pageState || null, cql: entry.cql, ms: entry.ms, coordinator: entry.coordinator, consistency: entry.consistency, trace });
}));

function splitValues(schema, values) {
  const cols = [], params = [];
  for (const [k, v] of Object.entries(values || {})) {
    const col = schema.columns.find((c) => c.name === k); if (!col) throw httpErr(400, `Colonne inconnue : ${k}`);
    if (v === undefined) continue;
    cols.push(col); params.push(coerce(col.type, v));
  }
  return { cols, params };
}

api.post('/keyspaces/:ks/tables/:t/rows', wrap(async (req, res) => {
  const ks = ident(req.params.ks), t = ident(req.params.t);
  const schema = await tableSchema(ks, t);
  const b = req.body;
  for (const k of keyColumns(schema)) if (b.values?.[k] === undefined || b.values[k] === null || b.values[k] === '')
    throw httpErr(400, `La colonne de clé « ${k} » est obligatoire`);
  if (schema.columns.some((c) => c.type === 'counter')) {
    // table de compteurs : INSERT interdit → UPDATE … SET c = c + ?
    const keys = keyColumns(schema); const counters = schema.columns.filter((c) => c.type === 'counter' && b.values[c.name] !== undefined && b.values[c.name] !== '');
    const cql = `UPDATE ${q(ks)}.${q(t)} SET ${counters.map((c) => `${q(c.name)} = ${q(c.name)} + ?`).join(', ')} WHERE ${keys.map((k) => `${q(k)} = ?`).join(' AND ')}`;
    const params = [...counters.map((c) => coerce('counter', b.values[c.name])), ...keys.map((k) => coerce(schema.columns.find((c) => c.name === k).type, b.values[k]))];
    const { entry } = await run(cql, params, clOf(b.consistency));
    return res.json({ ok: true, cql: entry.cql, entry });
  }
  const { cols, params } = splitValues(schema, Object.fromEntries(Object.entries(b.values).filter(([, v]) => v !== '' || true)));
  let cql = `INSERT INTO ${q(ks)}.${q(t)} (${cols.map((c) => q(c.name)).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
  if (b.ifNotExists) cql += ' IF NOT EXISTS';
  if (b.ttl) cql += ` USING TTL ${Number(b.ttl) | 0}`;
  const { res: r, entry } = await run(cql, params, clOf(b.consistency));
  const applied = b.ifNotExists ? r.rows?.[0]?.['[applied]'] : true;
  res.json({ ok: true, applied, cql: entry.cql, entry });
}));

api.post('/keyspaces/:ks/tables/:t/rows/import', wrap(async (req, res) => {
  const ks = ident(req.params.ks), t = ident(req.params.t);
  const schema = await tableSchema(ks, t);
  const rows = req.body.rows || []; let ok = 0; const errors = [];
  const t0 = Date.now();
  const tasks = rows.map((row, i) => async () => {
    try {
      const vals = Object.fromEntries(Object.entries(row).filter(([k, v]) => schema.columns.some((c) => c.name === k) && v !== '' && v !== null));
      const { cols, params } = splitValues(schema, vals);
      await client.execute(`INSERT INTO ${q(ks)}.${q(t)} (${cols.map((c) => q(c.name)).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, params, { prepare: true });
      ok++;
    } catch (e) { if (errors.length < 20) errors.push({ line: i + 1, message: e.message }); }
  });
  // exécution concurrente limitée (64 requêtes en vol)
  let idx = 0; await Promise.all(Array.from({ length: 64 }, async () => { while (idx < tasks.length) await tasks[idx++](); }));
  history.unshift({ id: ++histId, at: new Date().toISOString(), ok: errors.length === 0, ms: Date.now() - t0, source: 'import',
    cql: `-- IMPORT : ${ok}/${rows.length} lignes insérées dans ${ks}.${t} (requêtes préparées INSERT, 64 en parallèle)`, consistency: 'LOCAL_QUORUM' });
  res.json({ ok, total: rows.length, errors, ms: Date.now() - t0 });
}));

api.put('/keyspaces/:ks/tables/:t/rows', wrap(async (req, res) => {
  const ks = ident(req.params.ks), t = ident(req.params.t);
  const schema = await tableSchema(ks, t);
  const b = req.body; const keys = keyColumns(schema);
  const sets = Object.entries(b.values || {}).filter(([k]) => !keys.includes(k));
  if (!sets.length) throw httpErr(400, 'Rien à modifier');
  const setParts = [], params = [];
  for (const [k, v] of sets) {
    const col = schema.columns.find((c) => c.name === k); if (!col) throw httpErr(400, `Colonne inconnue : ${k}`);
    if (col.type === 'counter') { setParts.push(`${q(k)} = ${q(k)} + ?`); params.push(coerce('counter', v)); }
    else { setParts.push(`${q(k)} = ?`); params.push(coerce(col.type, v)); }
  }
  const keyParams = keys.map((k) => coerce(schema.columns.find((c) => c.name === k).type, b.key[k]));
  let cql = `UPDATE ${q(ks)}.${q(t)}${b.ttl ? ` USING TTL ${Number(b.ttl) | 0}` : ''} SET ${setParts.join(', ')} WHERE ${keys.map((k) => `${q(k)} = ?`).join(' AND ')}`;
  if (b.ifExists) cql += ' IF EXISTS';
  const { res: r, entry } = await run(cql, [...params, ...keyParams], clOf(b.consistency));
  const applied = b.ifExists ? r.rows?.[0]?.['[applied]'] : true;   // LWT : false si la ligne n'existe pas
  res.json({ ok: true, applied, cql: entry.cql, entry });
}));

api.delete('/keyspaces/:ks/tables/:t/rows', wrap(async (req, res) => {
  const ks = ident(req.params.ks), t = ident(req.params.t);
  const schema = await tableSchema(ks, t);
  const b = req.body; const keys = b.partitionOnly ? schema.partitionKey : keyColumns(schema);
  const cols = (b.columns || []).map((c) => q(ident(c)));
  const params = keys.map((k) => coerce(schema.columns.find((c) => c.name === k).type, b.key[k]));
  const cql = `DELETE ${cols.join(', ')}${cols.length ? ' ' : ''}FROM ${q(ks)}.${q(t)} WHERE ${keys.map((k) => `${q(k)} = ?`).join(' AND ')}`;
  const { entry } = await run(cql, params, clOf(b.consistency));
  res.json({ ok: true, cql: entry.cql, entry });
}));

api.get('/keyspaces/:ks/tables/:t/export', wrap(async (req, res) => {
  const ks = ident(req.params.ks), t = ident(req.params.t);
  const schema = await tableSchema(ks, t);
  const rows = []; let pageState;
  do {
    const r = await client.execute(`SELECT * FROM ${q(ks)}.${q(t)}`, [], { fetchSize: 1000, pageState, consistency: CL.one });
    r.rows.forEach((row) => rows.push(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, toJSON(v)]))));
    pageState = r.pageState;
  } while (pageState && rows.length < 50000);
  if (req.query.format === 'csv') {
    const names = schema.columns.map((c) => c.name);
    const cell = (v) => { if (v === null || v === undefined) return ''; const s = typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    res.type('text/csv').attachment(`${ks}.${t}.csv`).send([names.join(','), ...rows.map((r) => names.map((n) => cell(r[n])).join(','))].join('\n'));
  } else res.type('application/json').attachment(`${ks}.${t}.json`).send(JSON.stringify(rows, null, 2));
}));

// Réplicas : où vit cette partition ? ----------------------------------------
api.post('/keyspaces/:ks/tables/:t/replicas', wrap(async (req, res) => {
  const ks = ident(req.params.ks), t = ident(req.params.t);
  const schema = await tableSchema(ks, t);
  const params = schema.partitionKey.map((k) => coerce(schema.columns.find((c) => c.name === k).type, req.body.key[k]));
  const cql = `SELECT token(${schema.partitionKey.map(q).join(', ')}) AS tk FROM ${q(ks)}.${q(t)} WHERE ${schema.partitionKey.map((k) => `${q(k)} = ?`).join(' AND ')} LIMIT 1`;
  const { res: r } = await run(cql, params, { consistency: CL.one, consistencyName: 'ONE' }, { silent: true });
  if (!r.rowLength) throw httpErr(404, 'Partition introuvable');
  const tokenStr = r.rows[0].tk.toString();
  // Source de vérité : nodetool getendpoints (calculé par Cassandra elle-même)
  const keyStr = schema.partitionKey.map((k) => String(req.body.key[k])).join(':');
  const { out } = await nodetool(['getendpoints', ks, t, keyStr]);
  const ips = out.split('\n').map((s) => s.trim()).filter((s) => /^\d+\.\d+\.\d+\.\d+$/.test(s));
  const hosts = client.hosts.values();
  // propriétaire primaire = premier nœud dont un token est >= token de la partition (sens horaire)
  const tk = BigInt(tokenStr); let owner = null, best = null, min = null;
  for (const h of hosts) for (const x of h.tokens || []) { const v = BigInt(x);
    if (v >= tk && (best === null || v < best)) { best = v; owner = h; }
    if (min === null || v < min.v) min = { v, h }; }
  owner = owner || min?.h;
  const ownerIp = owner?.address.split(':')[0];
  ips.sort((a, b) => (b === ownerIp) - (a === ownerIp));
  const replicas = ips.map((ip) => { const h = hosts.find((x) => x.address.split(':')[0] === ip);
    return { address: ip, rack: h?.rack, datacenter: h?.datacenter, up: h ? h.isUp() : false,
      container: NODES.find((n) => n.endsWith((h?.rack || '').replace(/\D/g, ''))) }; });
  res.json({ token: tokenStr, replicas, cql: inline(cql, params) + `;\n-- nodetool getendpoints ${ks} ${t} ${keyStr}` });
}));

// Console CQL (mode expert, facultatif) --------------------------------------
api.post('/cql', wrap(async (req, res) => {
  const { query, consistency, trace } = req.body;
  if (!query || typeof query !== 'string') throw httpErr(400, 'Requête vide');
  const stmts = query.split(/;\s*(?:\n|$)/).map((s) => s.trim()).filter(Boolean);
  const results = [];
  for (const s of stmts) {
    const { res: r, entry } = await run(s, [], { prepare: false, traceQuery: !!trace, fetchSize: 200, ...clOf(consistency) }, { source: 'console' });
    let tr = null;
    if (trace && r.info.traceId) { await new Promise((ok) => setTimeout(ok, 400)); try { tr = toJSON(await client.metadata.getTrace(r.info.traceId, CL.one)); } catch {} }
    results.push({ cql: s, ms: entry.ms, coordinator: entry.coordinator,
      columns: r.columns?.map((c) => c.name) || [], rows: (r.rows || []).map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, toJSON(v)]))), trace: tr });
  }
  res.json({ results });
}));

// Laboratoire de pannes ------------------------------------------------------
let labReady = false;
async function ensureLab() {
  if (labReady) return;
  await client.execute("CREATE KEYSPACE IF NOT EXISTS labo_pannes WITH replication = {'class': 'NetworkTopologyStrategy', 'dc1': 3}");
  await client.execute('CREATE TABLE IF NOT EXISTS labo_pannes.essais (capteur text, instant timeuuid, valeur double, PRIMARY KEY (capteur, instant)) WITH CLUSTERING ORDER BY (instant DESC)');
  labReady = true;
}
api.post('/lab/test', wrap(async (req, res) => {
  await ensureLab();
  const { op } = req.body; const cl = clOf(req.body.consistency);
  const alive = client.hosts.values().filter((h) => h.isUp()).length;
  const need = { ONE: 1, LOCAL_ONE: 1, TWO: 2, THREE: 3, QUORUM: 2, LOCAL_QUORUM: 2, EACH_QUORUM: 2, ALL: 3, ANY: 1 }[cl.consistencyName];
  try {
    let out;
    if (op === 'write') {
      const v = +(Math.random() * 40).toFixed(2);
      const { entry } = await run('INSERT INTO labo_pannes.essais (capteur, instant, valeur) VALUES (?, ?, ?)', ['capteur-42', types.TimeUuid.now(), v], { ...cl }, { source: 'labo' });
      out = { entry, detail: `valeur ${v} écrite` };
    } else {
      const { res: r, entry } = await run('SELECT capteur, instant, valeur FROM labo_pannes.essais WHERE capteur = ? LIMIT 5', ['capteur-42'], { ...cl }, { source: 'labo' });
      out = { entry, detail: `${r.rowLength} ligne(s) lue(s)`, rows: r.rows.map((x) => ({ instant: x.instant.getDate().toISOString(), valeur: x.valeur })) };
    }
    res.json({ ok: true, alive, need, ...out });
  } catch (err) {
    res.json({ ok: false, alive, need, entry: err.entry, error: err.entry?.error || describeError(err) });
  }
}));

// Journal -------------------------------------------------------------------
api.get('/history', (req, res) => res.json(history));
api.delete('/history', (req, res) => { history.length = 0; res.json({ ok: true }); });

app.use('/api', api);
app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

async function connect() {
  for (;;) {
    try { await client.connect(); console.log(`✔ Connecté au cluster Cassandra (${client.hosts.length} nœuds)`); return; }
    catch (e) { console.log('… cluster indisponible, nouvelle tentative dans 3 s :', e.message.slice(0, 80)); await new Promise((r) => setTimeout(r, 3000)); }
  }
}
await connect();
const HOST = process.env.HOST || '127.0.0.1'; // 0.0.0.0 dans un conteneur Docker
app.listen(PORT, HOST, () => console.log(`✔ CassAdmin prêt sur http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`));
