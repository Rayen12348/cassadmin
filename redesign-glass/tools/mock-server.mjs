// Mock CassAdmin API — serves the real public/ folder with fake cluster data (for visual testing only)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.argv[2];
const PORT = +(process.argv[3] || 8099);
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

// deterministic pseudo-random tokens
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const randTok = () => (BigInt(Math.floor((rnd() * 2 - 1) * 2 ** 52)) * 2048n).toString();
const racks = ['rack1', 'rack2', 'rack3'];
const down = new Set((process.env.DOWN || '').split(',').filter(Boolean));
const hosts = () => racks.map((r, i) => ({
  address: `172.30.0.${i + 2}`, datacenter: 'dc1', rack: r, up: !down.has(`cass-node${i + 1}`), version: '5.0.9',
  tokens: TOK[i], container: `cass-node${i + 1}`, docker: { status: down.has(`cass-node${i + 1}`) ? 'exited' : 'running' },
}));
const TOK = racks.map(() => Array.from({ length: 16 }, randTok));

const KS = [
  ['boutique', ['clients', 'commandes_par_client', 'produits', 'vues_produit']],
  ['ecole', ['etudiants']], ['iot', ['mesures_capteurs']], ['labo_pannes', ['essais']],
  ['reseau_social', ['messages_par_conversation']], ['universite', ['etudiants']],
].map(([name, t]) => ({ name, system: false, durableWrites: true,
  replication: { class: 'org.apache.cassandra.locator.NetworkTopologyStrategy', dc1: '3' },
  tables: t.map((n) => ({ name: n, comment: n === 'produits' ? 'Catalogue produits — partitionné par catégorie' : '' })), views: [] }))
  .concat(['system', 'system_auth', 'system_schema'].map((name) => ({ name, system: true, durableWrites: true,
    replication: { class: 'org.apache.cassandra.locator.LocalStrategy' }, tables: [{ name: 'local' }, { name: 'peers_v2' }], views: [] })));

const schema = (ks, table) => ({
  keyspace: ks, table,
  columns: [
    { name: 'categorie', kind: 'partition_key', position: 0, order: 'none', type: 'text' },
    { name: 'produit_id', kind: 'clustering', position: 0, order: 'asc', type: 'uuid' },
    { name: 'nom', kind: 'regular', position: -1, order: 'none', type: 'text' },
    { name: 'prix', kind: 'regular', position: -1, order: 'none', type: 'decimal' },
    { name: 'stock', kind: 'regular', position: -1, order: 'none', type: 'int' },
    { name: 'tags', kind: 'regular', position: -1, order: 'none', type: 'set<text>' },
    { name: 'maj', kind: 'regular', position: -1, order: 'none', type: 'timestamp' },
  ],
  partitionKey: ['categorie'], clustering: [{ name: 'produit_id', order: 'asc' }],
  indexes: [{ name: 'produits_nom_idx', kind: 'COMPOSITES', target: 'nom' }],
  options: { comment: 'Catalogue produits — partitionné par catégorie', default_time_to_live: 0, gc_grace_seconds: 864000,
    compaction: { class: 'org.apache.cassandra.db.compaction.SizeTieredCompactionStrategy', max_threshold: '32', min_threshold: '4' },
    compression: { chunk_length_in_kb: '16', class: 'org.apache.cassandra.io.compress.LZ4Compressor' },
    caching: { keys: 'ALL', rows_per_partition: 'NONE' }, bloom_filter_fp_chance: 0.01, speculative_retry: '99p' },
});
const prods = [
  ['informatique', 'Clavier mécanique', 89.9, 42, ['gaming', 'usb']], ['informatique', 'Souris sans fil', 34.5, 120, ['bureau']],
  ['informatique', 'Écran 27" 4K', 329, 15, ['ecran', 'uhd']], ['maison', 'Lampe LED design', 45, 60, ['deco']],
  ['maison', 'Bouilloire inox', 29.99, 80, ['cuisine']], ['sport', 'Tapis de yoga', 24.9, 200, ['fitness', 'eco']],
  ['sport', 'Haltères 2×5 kg', 39, 34, ['fitness']], ['livres', 'Cassandra: The Definitive Guide', 49.5, 12, ['nosql', 'o-reilly']],
];
const uuid = (i) => `${(0x3f2a9c10 + i * 7919).toString(16)}-8b1e-4c2d-9a7f-0c4e5d6b7a8${i}`;
const rows = prods.map(([c, n, p, s, t], i) => ({ categorie: c, produit_id: uuid(i), nom: n, prix: p, stock: s, tags: t,
  maj: new Date(Date.UTC(2026, 10, 24, 14, i * 7)).toISOString(), __token: randTok() }));

const now = Date.now();
const history = [
  ['SELECT capteur, instant, valeur FROM labo_pannes.essais WHERE capteur = \'capteur-42\' LIMIT 5', 4.7, true],
  ['INSERT INTO labo_pannes.essais (capteur, instant, valeur) VALUES (\'capteur-42\', b7c6e340-e818-11f1-8931-a44948517449, 39.94)', 3.5, true],
  ['SELECT * FROM boutique.produits WHERE categorie = \'informatique\' LIMIT 25', 2.1, true],
  ['UPDATE boutique.produits SET stock = 41 WHERE categorie = \'informatique\' AND produit_id = 3f2a9c10-8b1e-4c2d-9a7f-0c4e5d6b7a80', 3.2, true],
  ['SELECT * FROM boutique.clients WHERE ville = \'Tunis\'', 1.4, false],
  ['CREATE KEYSPACE universite WITH replication = {\'class\': \'NetworkTopologyStrategy\', \'dc1\': 3}', 112, true],
].map(([cql, ms, ok], i) => ({ id: 40 - i, at: new Date(now - (i + 1) * 95000).toISOString(), ok, ms, cql, consistency: 'QUORUM',
  coordinator: '172.30.0.2:9042', source: 'ui', ...(ok ? {} : { error: { name: 'InvalidRequest', message: 'Cannot execute this query as it might involve data filtering and thus may have unpredictable performance. If you want to execute this query despite the performance unpredictability, use ALLOW FILTERING' } }) }));

const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
const body = (req) => new Promise((ok) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch { ok({}); } }); });
const entry = (cql) => ({ cql, ms: 3.1, consistency: 'QUORUM', coordinator: '172.30.0.2:9042', ok: true, at: new Date().toISOString() });

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'); const p = u.pathname;
  if (p.startsWith('/api/')) {
    const a = p.slice(4); const b = req.method === 'GET' ? {} : await body(req); let m;
    if (a === '/cluster') return send(res, 200, { cluster_name: 'BigDataCluster', release_version: '5.0.9', partitioner: 'org.apache.cassandra.dht.Murmur3Partitioner', cql_version: '3.4.7', native_protocol_version: '5', hosts: hosts(), keyspaces: 6, tables: 9, driver: '4.8.0' });
    if (a === '/nodes') return send(res, 200, { statusFrom: 'cass-node1', status: hosts().map((h, i) => ({ rack: h.rack, load: ['412.6 KiB', '398.1 KiB', '421.0 KiB'][i], owns: ['33.9%', '31.4%', '34.7%'][i] })),
      info: Object.fromEntries(hosts().map((h, i) => [h.container, h.up ? { load: '410 KiB', heap: `${[312, 287, 330][i]} / 768`, uptime: 5400 + i * 600 } : null])) });
    if ((m = a.match(/^\/nodes\/([^/]+)\/(stop|start)$/))) { m[2] === 'stop' ? down.add(m[1]) : down.delete(m[1]); return send(res, 200, { ok: true }); }
    if (a === '/keyspaces') return send(res, 200, KS);
    if (a === '/history') return send(res, 200, history);
    if ((m = a.match(/^\/keyspaces\/([^/]+)\/tables\/([^/]+)$/))) return send(res, 200, schema(m[1], m[2]));
    if (a.endsWith('/count')) return send(res, 200, { count: 1248, ms: 6 });
    if (a.endsWith('/query')) {
      const s = schema('boutique', 'produits');
      if ((b.filters || []).some((f) => f.column === 'nom') && !b.allowFiltering) return send(res, 400, { error: { name: 'InvalidRequest', message: 'Cannot execute this query as it might involve data filtering — use ALLOW FILTERING', hint: 'Filtrez sur la clé de partition ou activez ALLOW FILTERING.' }, cql: 'SELECT * FROM boutique.produits WHERE nom = ?' });
      const eq = (b.filters || []).filter((f) => f.op === '=');
      const r = rows.filter((x) => eq.every((f) => String(x[f.column]) === String(f.value))).slice(0, b.pageSize || 25).map(({ __token, ...x }) => (b.withToken ? { ...x, __token } : x));
      return send(res, 200, { schema: s, rows: r, pageState: null, cql: `SELECT *${b.withToken ? ', token("categorie") AS "__token"' : ''} FROM "boutique"."produits" LIMIT ${b.pageSize || 25}`, ms: 4.2, coordinator: '172.30.0.2:9042', consistency: b.consistency || 'QUORUM', trace: null });
    }
    if (a.endsWith('/replicas')) return send(res, 200, { token: TOK[1][5], replicas: hosts().map((h) => ({ address: h.address, rack: h.rack, datacenter: 'dc1', up: h.up, container: h.container })), cql: 'SELECT token(categorie) FROM boutique.produits WHERE categorie = \'informatique\' LIMIT 1;' });
    if (a === '/lab/test') {
      const alive = hosts().filter((h) => h.up).length; const need = { ONE: 1, QUORUM: 2, ALL: 3 }[b.consistency] || 1;
      return alive >= need ? send(res, 200, { ok: true, alive, need, entry: entry('SELECT …'), detail: b.op === 'write' ? 'valeur 21.4 écrite' : '5 ligne(s) lue(s)' })
        : send(res, 200, { ok: false, alive, need, error: { name: 'UnavailableException', message: `Not enough replicas available for query at consistency ${b.consistency} (${need} required but only ${alive} alive)` } });
    }
    if (a.endsWith('/rows') && (req.method === 'PUT' || req.method === 'DELETE')) {
      const k = Object.entries(b.key || {}).map(([c, v]) => `${c} = '${v}'`).join(' AND ');
      const cql = req.method === 'PUT'
        ? `UPDATE boutique.produits SET ${Object.keys(b.values || {}).map((c) => c + ' = ?').join(', ')} WHERE ${k}${b.ifExists ? ' IF EXISTS' : ''}`
        : `DELETE ${(b.columns || []).join(', ')} FROM boutique.produits WHERE ${k}`;
      const exists = rows.some((x) => Object.entries(b.key || {}).every(([c, v]) => String(x[c]) === String(v)));
      return send(res, 200, { ok: true, applied: b.ifExists ? exists : true, cql, entry: entry(cql) });
    }
    if (a === '/cql') return send(res, 200, { results: [{ cql: b.query, ms: 2.4, coordinator: '172.30.0.2:9042', rows: rows.slice(0, 4).map(({ __token, tags, ...x }) => x) }] });
    if (req.method !== 'GET') return send(res, 200, { ok: true, cql: b.preview ? 'CREATE TABLE boutique.exemple (\n  id uuid PRIMARY KEY\n);' : undefined });
    return send(res, 404, { error: { message: 'mock: route inconnue ' + a } });
  }
  let f = path.join(ROOT, path.normalize(p));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(f).pipe(res);
}).listen(PORT, () => console.log('mock on', PORT));
