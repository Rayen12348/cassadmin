import { $, $$, esc, api, setCrumbs, cqlBlock, toast, fail, schemaChanged } from '../core.js';
import { typePicker, readType } from '../widgets.js';

const TEMPLATES = {
  'Série temporelle IoT': { name: 'releves_meteo', comment: 'Relevés météo par station et par jour', compaction: 'TimeWindowCompactionStrategy', ttl: 604800, cols: [
    ['station_id', 'text', 'pk'], ['jour', 'date', 'pk'], ['instant', 'timestamp', 'ckdesc'], ['temperature', 'float', ''], ['vent_kmh', 'float', ''], ['alertes', 'set<text>', '']] },
  'Messagerie': { name: 'messages_par_conversation', comment: 'Fil de discussion, messages récents en premier', cols: [
    ['conversation_id', 'uuid', 'pk'], ['envoye_le', 'timeuuid', 'ckdesc'], ['auteur', 'text', ''], ['contenu', 'text', ''], ['reactions', 'map<text, int>', ''], ['titre_conversation', 'text', 'static']] },
  'Profil utilisateur': { name: 'utilisateurs', comment: 'Profil par identifiant', cols: [
    ['user_id', 'uuid', 'pk'], ['pseudo', 'text', ''], ['email', 'text', ''], ['date_naissance', 'date', ''], ['langues', 'list<text>', ''], ['preferences', 'map<text, text>', '']] },
  'Compteurs': { name: 'likes_par_article', comment: 'Compteurs distribués', cols: [['article_id', 'uuid', 'pk'], ['likes', 'counter', ''], ['partages', 'counter', '']] },
};
const ROLES = [['', 'Normale'], ['pk', '◆ Partition'], ['ckasc', '↑ Clustering ASC'], ['ckdesc', '↓ Clustering DESC'], ['static', 'Static']];

export async function createTable(el, ks) {
  setCrumbs([{ label: ks, href: `#/ks/${ks}` }, { label: 'Nouvelle table' }]);
  let cols = [['id', 'uuid', 'pk'], ['nom', 'text', ''], ['cree_le', 'timestamp', '']];
  el.innerHTML = `<div class="fade-in"><div class="page-head"><div><div class="eyebrow">Assistant · ${esc(ks)}</div><h1>Créer une table</h1>
    <p>En Cassandra, on modélise <b>à partir des requêtes</b> : la clé de partition doit correspondre à ce que vous filtrerez, les colonnes de clustering à l'ordre de lecture souhaité.</p></div>
    <div class="templates"><span class="small muted" style="align-self:center">Modèles :</span>${Object.keys(TEMPLATES).map((n) => `<button class="btn sm" data-tpl="${esc(n)}">${esc(n)}</button>`).join('')}</div></div>
    <div class="split"><div class="card">
      <div class="form-grid"><label class="field">Nom de la table<input id="tname" value="ma_table" autocomplete="off"></label>
        <label class="field">Commentaire<input id="tcom" placeholder="optionnel"></label>
        <label class="field">Compaction<select id="tcomp"><option value="">(par défaut — UnifiedCompaction)</option><option>SizeTieredCompactionStrategy</option><option>LeveledCompactionStrategy</option><option>TimeWindowCompactionStrategy</option></select></label>
        <label class="field">TTL par défaut (s)<input id="tttl" type="number" min="0" placeholder="0 = jamais"></label></div>
      <hr class="sep"><div class="row" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">Colonnes & clé primaire</h2><button class="btn sm" id="addc">＋ Colonne</button></div>
      <div class="colline" style="background:transparent;border:0;padding-top:0;padding-bottom:0"><span></span><span class="small faint">Nom</span><span class="small faint">Type</span><span class="small faint">Rôle dans la clé</span></div>
      <div class="coldesigner" id="cols"></div>
      <div class="small faint" style="margin-top:8px">L'ordre des lignes définit l'ordre des composantes de la clé (▲▼ pour réordonner).</div>
      <hr class="sep"><div class="row end"><a class="btn ghost" href="#/ks/${esc(ks)}">Annuler</a><button class="btn primary" id="go">Créer la table</button></div></div>
    <div><div class="card" style="margin-bottom:16px"><h3>Clé primaire</h3><div id="kv"></div><div id="kexp" class="small muted" style="margin-top:10px"></div></div>
      <div class="card"><h3>CQL généré en direct</h3><div id="pv"></div></div></div></div></div>`;
  const C = $('#cols', el);
  const render = () => {
    C.innerHTML = cols.map(([n, ty, role], i) => `<div class="colline ${role.startsWith('ck') ? 'ck' : role}" data-i="${i}"><span class="handle">${i + 1}</span>
      <input class="cn mono" value="${esc(n)}" placeholder="nom">${typePicker(ty)}
      <select class="cr">${ROLES.map(([v, l]) => `<option value="${v}" ${v === role ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <button class="rowbtn" data-up title="Monter">▲</button><button class="rowbtn" data-down title="Descendre">▼</button><button class="rowbtn del" data-rm title="Retirer">✕</button></div>`).join('');
    preview();
  };
  const sync = () => { cols = $$('.colline[data-i]', C).map((l) => [$('.cn', l).value.trim(), readType(l), $('.cr', l).value]); };
  const body = () => ({ name: $('#tname', el).value.trim(), comment: $('#tcom', el).value, compaction: $('#tcomp', el).value || undefined, ttl: $('#tttl', el).value || undefined,
    columns: cols.filter((c) => c[0]).map(([name, type, role]) => ({ name, type, static: role === 'static' })),
    partitionKey: cols.filter((c) => c[2] === 'pk').map((c) => c[0]),
    clustering: cols.filter((c) => c[2].startsWith('ck')).map((c) => ({ name: c[0], order: c[2] === 'ckdesc' ? 'DESC' : 'ASC' })) });
  async function preview() {
    const b = body();
    $('#kv', el).innerHTML = `<div class="keyviz">PRIMARY KEY ( <span class="grp pk"><span class="lbl">partition</span>${b.partitionKey.map(esc).join(', ') || '<i>?</i>'}</span>${b.clustering.length ? `, <span class="grp ck"><span class="lbl">clustering</span>${b.clustering.map((c) => `${esc(c.name)} ${c.order === 'DESC' ? '↓' : '↑'}`).join(', ')}</span>` : ''} )</div>`;
    $('#kexp', el).innerHTML = b.partitionKey.length ? `Requête efficace : <code>WHERE ${b.partitionKey.map((k) => `${esc(k)} = ?`).join(' AND ')}${b.clustering[0] ? ` AND ${esc(b.clustering[0].name)} &gt; ?` : ''}</code> → une seule partition lue, ${b.clustering.length ? `lignes déjà triées par ${b.clustering.map((c) => esc(c.name)).join(', ')}` : 'une ligne par partition'}.`
      : '<span style="color:var(--red)">⚠︎ Choisissez au moins une colonne « Partition ».</span>';
    const r = await fetch(`/api/keyspaces/${ks}/tables`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...b, preview: true }) }).then((r) => r.json());
    $('#pv', el).innerHTML = r.cql ? cqlBlock(r.cql) : `<div class="callout err small">${esc(r.error?.message)}</div>`;
  }
  C.addEventListener('input', () => { sync(); $$('.colline[data-i]', C).forEach((l, i) => { l.className = `colline ${cols[i][2].startsWith('ck') ? 'ck' : cols[i][2]}`; }); preview(); });
  C.addEventListener('change', () => { sync(); preview(); });
  C.addEventListener('click', (e) => {
    const l = e.target.closest('.colline'); if (!l || !e.target.matches('button')) return; sync(); const i = +l.dataset.i;
    if (e.target.matches('[data-rm]')) cols.splice(i, 1);
    if (e.target.matches('[data-up]') && i > 0) [cols[i - 1], cols[i]] = [cols[i], cols[i - 1]];
    if (e.target.matches('[data-down]') && i < cols.length - 1) [cols[i + 1], cols[i]] = [cols[i], cols[i + 1]];
    render();
  });
  ['#tname', '#tcom', '#tttl'].forEach((s) => $(s, el).addEventListener('input', preview)); $('#tcomp', el).addEventListener('change', preview);
  $('#addc', el).onclick = () => { sync(); cols.push([`colonne_${cols.length + 1}`, 'text', '']); render(); $$('.cn', C).at(-1).select(); };
  el.addEventListener('click', (e) => { const n = e.target.dataset?.tpl; if (!n) return; const tp = TEMPLATES[n];
    cols = tp.cols.map((c) => [...c]); $('#tname', el).value = tp.name; $('#tcom', el).value = tp.comment || ''; $('#tcomp', el).value = tp.compaction || ''; $('#tttl', el).value = tp.ttl || ''; render(); });
  $('#go', el).onclick = async () => {
    try { sync(); const b = body(); const r = await api(`/keyspaces/${ks}/tables`, { body: b });
      toast(`Table « ${b.name} » créée`, { cql: r.cql }); schemaChanged(); location.hash = `#/ks/${ks}/t/${b.name}/structure`; } catch (e) { fail(e); }
  };
  render();
}
