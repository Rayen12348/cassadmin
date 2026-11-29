import { $, esc, api, setCrumbs, hl, fmtCell, fail, globalCL, schemaChanged } from '../core.js';

const SNIPPETS = [
  ['Create · keyspace', `CREATE KEYSPACE IF NOT EXISTS ecole\n  WITH replication = {'class': 'NetworkTopologyStrategy', 'dc1': 3};`],
  ['Create · table', `CREATE TABLE IF NOT EXISTS ecole.etudiants (\n  classe text,\n  matricule int,\n  nom text,\n  moyenne decimal,\n  modules set<text>,\n  PRIMARY KEY (classe, matricule)\n);`],
  ['Create · INSERT', `INSERT INTO ecole.etudiants (classe, matricule, nom, moyenne, modules)\nVALUES ('GL3', 1001, 'Sarra Gharbi', 15.75, {'Big Data', 'NoSQL'});\nINSERT INTO ecole.etudiants (classe, matricule, nom, moyenne, modules)\nVALUES ('GL3', 1002, 'Amine Trabelsi', 13.20, {'Big Data', 'Cloud'})\nUSING TTL 86400;`],
  ['Read · par partition', `SELECT * FROM ecole.etudiants WHERE classe = 'GL3';`],
  ['Read · plage clustering', `SELECT nom, moyenne FROM ecole.etudiants\nWHERE classe = 'GL3' AND matricule >= 1001 AND matricule < 1100;`],
  ['Update', `UPDATE ecole.etudiants SET moyenne = 16.5, modules = modules + {'Spark'}\nWHERE classe = 'GL3' AND matricule = 1001;`],
  ['Update · LWT', `UPDATE ecole.etudiants SET moyenne = 17 WHERE classe = 'GL3' AND matricule = 1001\nIF moyenne = 16.5;`],
  ['Delete · colonne', `DELETE modules FROM ecole.etudiants WHERE classe = 'GL3' AND matricule = 1002;`],
  ['Delete · ligne', `DELETE FROM ecole.etudiants WHERE classe = 'GL3' AND matricule = 1002;`],
  ['Agrégats', `SELECT COUNT(*), AVG(montant), MAX(montant) FROM boutique.commandes_par_client;`],
  ['token() & writetime()', `SELECT client_id, token(client_id), nom, writetime(nom) FROM boutique.clients LIMIT 5;`],
  ['Index SAI', `SELECT nom, email FROM boutique.clients WHERE ville = 'Sfax' LIMIT 10;`],
  ['Série temporelle', `SELECT instant, temperature, humidite FROM iot.mesures_capteurs\nWHERE capteur_id = 'serre-tunis-01' AND jour = '${new Date().toISOString().slice(0, 10)}' LIMIT 8;`],
  ['BATCH', `BEGIN BATCH\n  INSERT INTO ecole.etudiants (classe, matricule, nom) VALUES ('GL2', 2001, 'Ines Ayari');\n  INSERT INTO ecole.etudiants (classe, matricule, nom) VALUES ('GL2', 2002, 'Omar Sassi');\nAPPLY BATCH;`],
  ['Nettoyage', `DROP KEYSPACE IF EXISTS ecole;`],
];

export async function consoleView(el) {
  setCrumbs([{ label: 'Console CQL' }]);
  el.innerHTML = `<div class="fade-in"><div class="page-head"><div><div class="eyebrow">Mode expert · facultatif</div><h1>Console CQL</h1>
    <p>Toute l'interface fonctionne sans écrire de requête ; cette console est destinée à l'apprentissage du langage CQL. Exemples CRUD prêts à l'emploi à droite.</p></div></div>
    <div class="split" style="grid-template-columns:minmax(0,1.6fr) minmax(0,1fr)"><div>
      <div class="card" style="padding:0;overflow:hidden">
        <div style="position:relative;height:250px;background:var(--code-bg)">
          <pre class="cql" id="hlay" aria-hidden="true" style="position:absolute;inset:0;border:0;border-radius:0;margin:0;pointer-events:none;overflow:hidden;font-size:13.5px;padding:16px 18px"></pre>
          <textarea id="ed" spellcheck="false" style="position:absolute;inset:0;width:100%;height:100%;background:transparent;color:transparent;caret-color:#fff;border:0;border-radius:0;font:13.5px/1.65 var(--mono);padding:16px 18px;resize:none;white-space:pre-wrap;word-break:break-word;box-shadow:none">SELECT * FROM boutique.produits WHERE categorie = 'livres';</textarea></div>
        <div class="row" style="padding:10px 14px;border-top:1px solid var(--border);background:rgba(255,255,255,.03)"><span class="small faint">Ctrl + Entrée pour exécuter · plusieurs instructions séparées par « ; »</span><span class="spacer"></span>
          <label class="check"><input type="checkbox" id="tr"> Tracer</label><button class="btn primary" id="run">▶ Exécuter</button></div></div>
      <div id="out" style="margin-top:16px"></div></div>
    <div class="card"><h2>Exemples CRUD</h2><div style="display:flex;flex-direction:column;gap:6px">${SNIPPETS.map(([n, q], i) => `<button class="btn ghost" style="justify-content:flex-start;white-space:normal;text-align:left" data-s="${i}"><span class="badge ${n.startsWith('Create') ? 'ok' : n.startsWith('Read') ? 'cy' : n.startsWith('Update') ? 'pk' : n.startsWith('Delete') || n === 'Nettoyage' ? 'err' : ''}">${esc(n.split(' · ')[0])}</span> ${esc(n.split(' · ')[1] || '')}</button>`).join('')}</div></div></div></div>`;
  const ed = $('#ed', el), lay = $('#hlay', el);
  const sync = () => { lay.innerHTML = hl(ed.value) + '\n'; lay.scrollTop = ed.scrollTop; };
  ed.addEventListener('input', sync); ed.addEventListener('scroll', () => (lay.scrollTop = ed.scrollTop)); sync();
  ed.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run(); } if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '  '); } });
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (b) { ed.value = SNIPPETS[+b.dataset.s][1]; sync(); ed.focus(); } });
  $('#run', el).onclick = run;
  async function run() {
    const out = $('#out', el); out.innerHTML = '<div class="card"><span class="loader"></span> Exécution…</div>';
    try {
      const r = await api('/cql', { body: { query: ed.value, consistency: globalCL(), trace: $('#tr', el).checked } });
      out.innerHTML = r.results.map((x) => `<div class="card" style="margin-bottom:12px"><pre class="cql" style="margin-bottom:10px">${hl(x.cql)}</pre>
        <div class="querymeta" style="margin:0 0 10px"><span class="badge ok">OK</span><span>Durée <b>${x.ms} ms</b></span><span>Coordinateur <b>${esc((x.coordinator || '').split(':')[0])}</b></span><span>Lignes <b>${x.rows.length}</b></span></div>
        ${x.rows.length ? `<div class="table-wrap" style="max-height:360px"><table class="data"><thead><tr>${Object.keys(x.rows[0]).map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${x.rows.map((row) => `<tr>${Object.values(row).map((v) => { const f = fmtCell(v); return `<td class="${f.cls || ''}">${f.html}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
        ${x.trace ? `<div class="small muted" style="margin-top:10px">Trace : ${x.trace.events.length} événements sur ${new Set(x.trace.events.map((e) => e.source)).size} nœud(s), ${x.trace.duration} µs</div>` : ''}</div>`).join('');
      if (/\b(CREATE|DROP|ALTER)\b/i.test(ed.value)) schemaChanged();
    } catch (e) { out.innerHTML = `<div class="callout err"><b>${esc(e.info?.name || 'Erreur')}</b> — ${esc(e.message)}${e.info?.hint ? `<br>💡 ${esc(e.info.hint)}` : ''}</div>`; }
  }
}
