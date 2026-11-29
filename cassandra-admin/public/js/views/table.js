import { $, $$, esc, api, state, setCrumbs, cqlBlock, hl, toast, fail, modal, confirmDanger, fmtCell, globalCL, schemaChanged, NODE_COLORS, NODE_HEX, nodeLabel } from '../core.js';
import { fieldFor, wireFields, readFields, cqlLit, typePicker, readType, parseCSV, base } from '../widgets.js';
import { ringSVG, angleOf } from '../ring.js';

const TABS = [['browse', '▦', 'Parcourir'], ['structure', '⌗', 'Structure'], ['insert', '＋', 'Insérer'], ['update', '✎', 'Modifier'], ['delete', '✕', 'Supprimer'], ['distribution', '◎', 'Distribution'], ['operations', '⚙︎', 'Opérations']];
const keyCols = (s) => [...s.partitionKey, ...s.clustering.map((c) => c.name)];
const colOf = (s, n) => s.columns.find((c) => c.name === n);

export async function tableView(el, ks, t, tab = 'browse') {
  setCrumbs([{ label: ks, href: `#/ks/${ks}` }, { label: t }]);
  const schema = await api(`/keyspaces/${ks}/tables/${t}`);
  el.innerHTML = `<div class="fade-in">
    <div class="page-head"><div><div class="eyebrow">Table · ${esc(ks)}</div><h1>${esc(t)}</h1><p>${esc(schema.options.comment || '')}</p></div>
      <div class="kstat"><div><b>${schema.columns.length}</b><span>colonnes</span></div><div><b>${schema.partitionKey.length}</b><span>clé(s) de partition</span></div><div><b>${schema.clustering.length}</b><span>clustering</span></div><div><b id="hdr-count">…</b><span>lignes</span></div></div></div>
    <nav class="tabs">${TABS.map(([id, i, l]) => `<a href="#/ks/${esc(ks)}/t/${esc(t)}/${id}" class="${id === tab ? 'active' : ''}"><i>${i}</i>${l}</a>`).join('')}</nav>
    <div id="tab"></div></div>`;
  api(`/keyspaces/${ks}/tables/${t}/count`).then((r) => { const c = $('#hdr-count', el); if (c) c.textContent = r.count.toLocaleString('fr-FR'); }).catch(() => {});
  const fn = { browse, structure, insert, update, delete: remove, distribution, operations }[tab] || browse;
  return fn($('#tab', el), ks, t, schema);
}

// ═════════════════════════════ PARCOURIR ═════════════════════════════════
async function browse(el, ks, t, schema) {
  const st = { filters: [], pages: [null], page: 0, pageSize: 25, allowFiltering: false, trace: false, withToken: false, withWritetime: false };
  const keys = keyCols(schema);
  el.innerHTML = `
    <div class="card tight" style="margin-bottom:14px">
      <div class="toolbar"><b style="font-size:13px">Filtres</b><button class="btn sm" id="addf">＋ Condition</button>
        <span class="spacer"></span>
        <label class="check" title="Autorise un filtre hors clé (parcours de toutes les partitions — coûteux)"><input type="checkbox" id="af"> ALLOW FILTERING</label>
        <label class="check" title="Affiche le token Murmur3 de la clé de partition"><input type="checkbox" id="tk"> token()</label>
        <label class="check" title="Horodatage d'écriture de chaque cellule (résolution des conflits : last-write-wins)"><input type="checkbox" id="wt"> writetime()</label>
        <label class="check" title="Trace la requête sur le cluster : coordinateur, répliques contactées, durées"><input type="checkbox" id="tr"> Tracer</label>
        <select id="ps" style="padding:5px 8px">${[10, 25, 50, 100, 250].map((n) => `<option ${n === 25 ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <button class="btn primary sm" id="run">▶ Exécuter</button>
      </div>
      <div id="filters"></div>
      <div class="small faint">Astuce : filtrez sur <span style="color:var(--amber)">${schema.partitionKey.map(esc).join(', ')}</span> (clé de partition) pour une lecture ciblée sur un seul jeu de répliques. Double-cliquez une cellule pour la modifier.</div>
    </div>
    <div id="result"></div>`;
  const filtersEl = $('#filters', el);
  const opsFor = (c) => { const ty = base(c.type); if (/^(list|set)</.test(ty)) return ['CONTAINS']; if (/^map</.test(ty)) return ['CONTAINS', 'CONTAINS KEY']; return ['=', '<', '<=', '>', '>=', 'IN']; };
  const renderFilters = () => {
    filtersEl.innerHTML = st.filters.map((f, i) => { const c = colOf(schema, f.column);
      return `<div class="filter-row" data-i="${i}"><select class="fc">${schema.columns.map((x) => `<option value="${esc(x.name)}" ${x.name === f.column ? 'selected' : ''}>${esc(x.name)}${x.kind === 'partition_key' ? ' ◆' : x.kind === 'clustering' ? ' ↕' : ''}</option>`).join('')}</select>
        <select class="fo">${opsFor(c).map((o) => `<option ${o === f.op ? 'selected' : ''}>${o}</option>`).join('')}</select>
        <input class="fv mono" value="${esc(f.value)}" placeholder="${esc(c.type)}${f.op === 'IN' ? ' (séparés par des virgules)' : ''}" style="min-width:260px">
        <button class="rowbtn del" data-rm="${i}">✕</button></div>`; }).join('');
  };
  filtersEl.addEventListener('input', (e) => { const r = e.target.closest('.filter-row'); if (!r) return; const f = st.filters[+r.dataset.i];
    if (e.target.matches('.fc')) { f.column = e.target.value; f.op = opsFor(colOf(schema, f.column))[0]; renderFilters(); }
    if (e.target.matches('.fo')) f.op = e.target.value; if (e.target.matches('.fv')) f.value = e.target.value; });
  filtersEl.addEventListener('click', (e) => { if (e.target.dataset.rm !== undefined) { st.filters.splice(+e.target.dataset.rm, 1); renderFilters(); } });
  filtersEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { st.pages = [null]; st.page = 0; load(); } });
  $('#addf', el).onclick = () => { st.filters.push({ column: schema.partitionKey[0], op: '=', value: '' }); renderFilters(); $$('.fv', filtersEl).at(-1)?.focus(); };
  $('#run', el).onclick = () => { st.pages = [null]; st.page = 0; load(); };
  ['af', 'tk', 'wt', 'tr'].forEach((id) => $('#' + id, el).onchange = (e) => { st[{ af: 'allowFiltering', tk: 'withToken', wt: 'withWritetime', tr: 'trace' }[id]] = e.target.checked; st.pages = [null]; st.page = 0; load(); });
  $('#ps', el).onchange = (e) => { st.pageSize = +e.target.value; st.pages = [null]; st.page = 0; load(); };

  async function load() {
    const res = $('#result', el);
    res.style.opacity = .5;
    try {
      const r = await api(`/keyspaces/${ks}/tables/${t}/query`, { body: { filters: st.filters.filter((f) => f.value !== ''), pageSize: st.pageSize, pageState: st.pages[st.page],
        allowFiltering: st.allowFiltering, trace: st.trace, withToken: st.withToken, withWritetime: st.withWritetime, consistency: globalCL() } });
      st.pages[st.page + 1] = r.pageState; st.rows = r.rows;
      renderResult(r);
    } catch (e) {
      res.innerHTML = `<div class="callout err"><b>${esc(e.info?.name || 'Erreur')}</b> — ${esc(e.message)}${e.info?.hint ? `<br><br>☞ ${esc(e.info.hint)}` : ''}</div>${e.cql ? `<div style="margin-top:10px">${cqlBlock(e.cql)}</div>` : ''}
        ${/ALLOW FILTERING/i.test(e.message) ? '<button class="btn sm" id="enable-af" style="margin-top:10px">Activer ALLOW FILTERING et relancer</button>' : ''}`;
      $('#enable-af', res)?.addEventListener('click', () => { $('#af', el).checked = true; st.allowFiltering = true; load(); });
    } finally { res.style.opacity = 1; }
  }

  function renderResult(r) {
    const cols = schema.columns;
    let partIdx = -1, lastPart = null;
    const rowsHtml = r.rows.map((row, i) => {
      const pk = JSON.stringify(schema.partitionKey.map((k) => row[k]));
      const start = pk !== lastPart; if (start) { partIdx++; lastPart = pk; }
      return `<tr data-i="${i}" class="${partIdx % 2 ? 'part-b' : 'part-a'} ${start && i ? 'part-start' : ''}">
        <td class="act"><button class="rowbtn" data-edit title="Modifier">✎</button><button class="rowbtn" data-loc title="Localiser les répliques">◎</button><button class="rowbtn del" data-del title="Supprimer">✕</button></td>
        ${st.withToken ? `<td class="tok">${esc(row.__token)}</td>` : ''}
        ${cols.map((c) => { const f = fmtCell(row[c.name], c.type); const wt = row['__wt_' + c.name];
          return `<td class="${f.cls || ''} ${keys.includes(c.name) ? '' : 'editable'}" data-c="${esc(c.name)}" title="${wt ? 'writetime ' + esc(wt) + ' µs — ' + new Date(Number(String(wt).slice(0, -3))).toLocaleString('fr-FR') : ''}">${f.html}${wt && st.withWritetime ? `<div class="faint" style="font-size:10px">◷ ${esc(String(wt).slice(-9))}</div>` : ''}</td>`; }).join('')}</tr>`;
    }).join('');
    $('#result', el).innerHTML = `
      ${cqlBlock(r.cql)}
      <div class="querymeta"><span>Lignes <b>${r.rows.length}</b></span><span>Partitions <b>${partIdx + 1}</b></span><span>Durée <b>${r.ms} ms</b></span><span>Cohérence <b>${esc(r.consistency)}</b></span><span>Coordinateur <b>${esc((r.coordinator || '').split(':')[0])}</b></span>
        <span class="spacer"></span><span class="small faint">Pagination par <i>paging state</i> (pas d'OFFSET en Cassandra)</span>
        <button class="btn sm" id="prev" ${st.page === 0 ? 'disabled' : ''}>← Préc.</button><span>Page <b>${st.page + 1}</b></span><button class="btn sm" id="next" ${r.pageState ? '' : 'disabled'}>Suiv. →</button></div>
      ${r.rows.length ? `<div class="table-wrap" style="max-height:62vh"><table class="data"><thead><tr><th></th>${st.withToken ? '<th style="color:var(--cyan)">token()<span class="ty">bigint</span></th>' : ''}
        ${cols.map((c) => `<th class="${c.kind === 'partition_key' ? 'pk' : c.kind === 'clustering' ? 'ck' : ''}">${c.kind === 'partition_key' ? '◆ ' : c.kind === 'clustering' ? (c.order === 'desc' ? '↓ ' : '↑ ') : ''}${esc(c.name)}<span class="ty">${esc(c.type)}</span></th>`).join('')}</tr></thead><tbody>${rowsHtml}</tbody></table></div>`
        : '<div class="card empty"><big>∅</big>Aucune ligne ne correspond.</div>'}
      ${r.trace ? traceHtml(r.trace) : ''}`;
    $('#prev', el).onclick = () => { st.page--; load(); };
    $('#next', el).onclick = () => { st.page++; load(); };
  }

  $('#result', el).addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-i]'); if (!tr) return; const row = st.rows[+tr.dataset.i];
    if (e.target.matches('[data-edit]')) editRow(ks, t, schema, row, load);
    if (e.target.matches('[data-del]')) deleteRow(ks, t, schema, row, load);
    if (e.target.matches('[data-loc]')) locate(ks, t, schema, row);
  });
  $('#result', el).addEventListener('dblclick', (e) => {
    const td = e.target.closest('td.editable'); if (!td || td.classList.contains('editing')) return;
    const row = st.rows[+td.parentElement.dataset.i]; const c = colOf(schema, td.dataset.c); const v = row[c.name];
    const isColl = /^(list|set|map)</.test(base(c.type));
    td.classList.add('editing');
    td.innerHTML = `<input value="${esc(v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : v)}" placeholder="${esc(c.type)}">`;
    const inp = $('input', td); inp.focus(); inp.select();
    const finish = async (save) => {
      if (!td.classList.contains('editing')) return; td.classList.remove('editing');
      if (!save) return renderCell();
      let val = inp.value; if (isColl && val) { try { val = JSON.parse(val); } catch { toast('JSON invalide pour une collection', { error: true }); return renderCell(); } }
      try { await api(`/keyspaces/${ks}/tables/${t}/rows`, { method: 'PUT', body: { key: Object.fromEntries(keys.map((k) => [k, row[k]])), values: { [c.name]: val === '' ? null : val }, consistency: globalCL() } });
        toast(`Cellule « ${c.name} » mise à jour`); row[c.name] = val === '' ? null : (c.type === 'timestamp' ? new Date(val).toISOString() : val); renderCell(); }
      catch (err) { fail(err); renderCell(); }
    };
    const renderCell = () => { const f = fmtCell(row[c.name], c.type); td.className = `${f.cls || ''} editable`; td.innerHTML = f.html; };
    inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') finish(true); if (ev.key === 'Escape') finish(false); });
    inp.addEventListener('blur', () => finish(false));
  });
  load();
}

function traceHtml(tr) {
  if (tr.error) return `<div class="callout warn" style="margin-top:14px">Trace indisponible : ${esc(tr.error)}</div>`;
  const byIp = Object.fromEntries((state.cluster?.hosts || []).map((h) => [h.address, h]));
  const sources = [...new Set(tr.events.map((e) => String(e.source)))];
  return `<div class="card" style="margin-top:16px"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Trace d'exécution distribuée</h2>
    <div class="row small muted"><span>Coordinateur <b class="mono" style="color:var(--text)">${esc(tr.coordinator)}</b></span><span>Durée totale <b class="mono" style="color:var(--text)">${esc(tr.duration)} µs</b></span><span>Nœuds impliqués <b class="mono" style="color:var(--text)">${sources.length}</b></span></div></div>
    <p class="small muted">Chaque étape est exécutée par un nœud (couleur). Le coordinateur reçoit la requête, contacte les répliques nécessaires au niveau de cohérence, puis fusionne les réponses (last-write-wins).</p>
    <div class="trace">${tr.events.map((e) => { const h = byIp[String(e.source)]; return `<div class="ev" style="--c:${h ? NODE_COLORS[h.rack] : 'var(--faint)'}"><span class="el">${esc(e.elapsed)} µs</span><span class="src">${h ? nodeLabel(h.rack) + ' · ' : ''}${esc(e.source)}</span><span>${esc(e.activity)}</span></div>`; }).join('')}</div></div>`;
}

function editRow(ks, t, schema, row, reload) {
  const keys = keyCols(schema);
  const m = modal({ title: `Modifier la ligne`, wide: true, body: `<div class="callout small" style="margin-bottom:10px">Les colonnes de clé primaire ne sont pas modifiables (elles déterminent l'emplacement de la donnée). Cassandra effectue un <b>UPDATE</b> = upsert horodaté.</div>
    <div id="ff">${schema.columns.map((c) => fieldFor(c, row[c.name], { locked: keys.includes(c.name) })).join('')}</div><div id="pv" style="margin-top:14px"></div>`,
    actions: [{ label: 'Annuler', cls: 'ghost' }, { label: 'Enregistrer (UPDATE)', cls: 'primary', onClick: async (m) => {
      const values = readFields($('#ff', m), { includeEmpty: true });
      const r = await api(`/keyspaces/${ks}/tables/${t}/rows`, { method: 'PUT', body: { key: Object.fromEntries(keys.map((k) => [k, row[k]])), values, consistency: globalCL() } });
      toast('Ligne mise à jour', { cql: r.cql }); reload();
    } }] });
  wireFields(m);
  const pv = () => { const v = readFields($('#ff', m), { includeEmpty: true });
    $('#pv', m).innerHTML = cqlBlock(`UPDATE ${ks}.${t}\nSET ${Object.entries(v).map(([k, x]) => `${k} = ${cqlLit(colOf(schema, k).type, x)}`).join(',\n    ')}\nWHERE ${keys.map((k) => `${k} = ${cqlLit(colOf(schema, k).type, row[k])}`).join(' AND ')};`, false); };
  m.addEventListener('input', pv); pv();
}

function deleteRow(ks, t, schema, row, reload) {
  const keys = keyCols(schema); const hasCk = schema.clustering.length > 0;
  const where = (ks2) => ks2.map((k) => `${k} = ${cqlLit(colOf(schema, k).type, row[k])}`).join(' AND ');
  const m = modal({ title: 'Supprimer', body: `<p class="muted" style="margin-top:0">Cassandra n'efface pas immédiatement : elle écrit un <b>tombstone</b> (marqueur de suppression) répliqué, purgé après <code>gc_grace_seconds</code> lors d'une compaction.</p>
    ${hasCk ? `<div class="seg" style="margin-bottom:12px"><button class="on" data-m="row">Cette ligne</button><button data-m="part">Toute la partition</button></div>` : ''}<div id="dq"></div>`,
    actions: [{ label: 'Annuler', cls: 'ghost' }, { label: 'Supprimer', cls: 'danger', onClick: async (m) => {
      const part = $('.seg .on', m)?.dataset.m === 'part';
      const r = await api(`/keyspaces/${ks}/tables/${t}/rows`, { method: 'DELETE', body: { key: Object.fromEntries(keys.map((k) => [k, row[k]])), partitionOnly: part, consistency: globalCL() } });
      toast(part ? 'Partition supprimée' : 'Ligne supprimée', { cql: r.cql }); reload();
    } }] });
  const upd = () => { const part = $('.seg .on', m)?.dataset.m === 'part'; $('#dq', m).innerHTML = cqlBlock(`DELETE FROM ${ks}.${t}\nWHERE ${where(part ? schema.partitionKey : keys)};`, false); };
  m.addEventListener('click', (e) => { const b = e.target.closest('.seg button'); if (b) { $$('.seg button', m).forEach((x) => x.classList.toggle('on', x === b)); upd(); } });
  upd();
}

async function locate(ks, t, schema, row) {
  try {
    const r = await api(`/keyspaces/${ks}/tables/${t}/replicas`, { body: { key: Object.fromEntries(schema.partitionKey.map((k) => [k, row[k]])) } });
    const hosts = state.cluster.hosts; const racks = r.replicas.map((x) => x.rack);
    modal({ title: 'Où vit cette partition ?', wide: true, body: `<div class="split" style="align-items:center"><div class="ring-wrap">${ringSVG(hosts, { token: r.token, replicas: racks, size: 420 })}</div>
      <div><h3>Clé de partition</h3><div class="mono" style="font-size:13px;margin-bottom:12px">${schema.partitionKey.map((k) => `<span style="color:var(--amber)">${esc(k)}</span> = ${esc(row[k])}`).join('<br>')}</div>
      <h3>Token Murmur3</h3><div class="formula" style="margin-bottom:14px">${esc(r.token)}</div>
      <h3>Répliques (RF = ${r.replicas.length})</h3><div class="ring-legend">${r.replicas.map((x, i) => `<div class="node-card replica ${x.up ? '' : 'down'}" style="--c:${NODE_COLORS[x.rack]}"><div class="ico">${nodeLabel(x.rack)}</div>
        <div><div class="nm">${esc(x.container)} ${i === 0 ? '<span class="badge cy">propriétaire du token</span>' : '<span class="badge">réplique</span>'}</div><div class="meta">${esc(x.address)} · ${esc(x.rack)}</div></div><span class="dot ${x.up ? 'up' : 'down'}"></span></div>`).join('')}</div>
      <p class="small muted">Le premier nœud dont la plage contient le token reçoit la donnée ; les copies suivantes sont placées en avançant sur l'anneau, en choisissant des racks distincts (NetworkTopologyStrategy).</p></div></div>
      ${cqlBlock(r.cql, false)}` });
  } catch (e) { fail(e); }
}

// ═════════════════════════════ STRUCTURE ═════════════════════════════════
async function structure(el, ks, t, schema) {
  const pk = schema.partitionKey, ck = schema.clustering;
  const idxOf = (c) => schema.indexes.find((i) => (i.target || '').replace(/^\w+\(|\)$/g, '') === c);
  const ddl = `CREATE TABLE ${ks}.${t} (\n${schema.columns.map((c) => `  ${c.name} ${c.type}${c.kind === 'static' ? ' STATIC' : ''},`).join('\n')}\n  PRIMARY KEY (${pk.length > 1 ? `(${pk.join(', ')})` : pk[0]}${ck.length ? ', ' + ck.map((c) => c.name).join(', ') : ''})\n)${ck.length ? ` WITH CLUSTERING ORDER BY (${ck.map((c) => `${c.name} ${c.order.toUpperCase()}`).join(', ')})` : ''};`;
  el.innerHTML = `
    <div class="card" style="margin-bottom:16px"><h3>Clé primaire</h3>
      <div class="keyviz">PRIMARY KEY ( <span class="grp pk"><span class="lbl">partition</span>${pk.map(esc).join(', ')}</span>${ck.length ? `, <span class="grp ck"><span class="lbl">clustering</span>${ck.map((c) => `${esc(c.name)} ${c.order === 'desc' ? '↓' : '↑'}`).join(', ')}</span>` : ''} )</div>
      <p class="small muted" style="margin-bottom:0"><b style="color:var(--amber)">Clé de partition</b> : hachée en token → détermine le nœud qui stocke la donnée. ${ck.length ? `<b style="color:var(--violet)">Colonnes de clustering</b> : ordonnent les lignes <i>à l'intérieur</i> de la partition (stockées triées sur disque).` : 'Pas de clustering : une ligne par partition.'}</p></div>
    <div class="split"><div class="card"><div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">Colonnes</h2></div>
      <div class="table-wrap"><table class="data"><thead><tr><th>#</th><th>Nom</th><th>Type</th><th>Rôle</th><th>Index</th><th></th></tr></thead><tbody>
      ${schema.columns.map((c, i) => { const ix = idxOf(c.name); return `<tr><td class="faint">${i + 1}</td><td><b>${esc(c.name)}</b></td><td style="color:var(--violet)">${esc(c.type)}</td>
        <td>${c.kind === 'partition_key' ? '<span class="badge pk">◆ partition</span>' : c.kind === 'clustering' ? `<span class="badge ck">clustering ${c.order.toUpperCase()}</span>` : c.kind === 'static' ? '<span class="badge st">static</span>' : '<span class="badge">normale</span>'}</td>
        <td>${ix ? `<span class="badge ok">${esc(ix.name)}</span>` : ''}</td>
        <td class="act">${!ix && c.kind !== 'partition_key' && c.type !== 'counter' ? `<button class="btn sm ghost" data-idx="${esc(c.name)}" title="Créer un index secondaire SAI">ϟ Index</button>` : ''}
          ${ix ? `<button class="btn sm ghost" data-dropidx="${esc(ix.name)}">Retirer l'index</button>` : ''}
          ${c.kind === 'regular' || c.kind === 'static' ? `<button class="rowbtn del" data-dropcol="${esc(c.name)}" title="Supprimer la colonne">✕</button>` : ''}</td></tr>`; }).join('')}
      </tbody></table></div>
      <hr class="sep"><h3>Ajouter une colonne</h3>
      <div class="row" id="addcol"><input id="ncn" placeholder="nom_colonne" style="width:180px">${typePicker('text')}<button class="btn primary" id="addc">ALTER TABLE … ADD</button></div>
      <p class="small faint">Schéma flexible : ajouter une colonne est instantané, les lignes existantes n'ont simplement pas de valeur (aucun espace occupé).</p></div>
    <div><div class="card" style="margin-bottom:16px"><h2>Options de la table</h2>
      <div class="form-grid"><label class="field full">Commentaire<input id="o-com" value="${esc(schema.options.comment || '')}"></label>
        <label class="field">TTL par défaut (s)<input id="o-ttl" type="number" value="${esc(schema.options.default_time_to_live)}"><small>0 = aucune expiration</small></label>
        <label class="field">gc_grace_seconds<input id="o-gc" type="number" value="${esc(schema.options.gc_grace_seconds)}"><small>Délai avant purge des tombstones</small></label></div>
      <div class="kstat" style="margin:14px 0"><div><b style="font-size:13px">${esc((schema.options.compaction?.class || '').split('.').pop())}</b><span>Compaction</span></div><div><b style="font-size:13px">${esc((schema.options.compression?.class || '').split('.').pop())}</b><span>Compression</span></div><div><b style="font-size:13px">${esc(schema.options.bloom_filter_fp_chance)}</b><span>Bloom filter FP</span></div></div>
      <div class="row end"><button class="btn" id="saveopt">Enregistrer les options</button></div></div>
      <div class="card"><h3>DDL de la table</h3>${cqlBlock(ddl)}</div></div></div>`;
  const reload = () => tableView(el.closest('.view'), ks, t, 'structure');
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    try {
      if (b.dataset.idx) { const r = await api(`/keyspaces/${ks}/tables/${t}/indexes`, { body: { column: b.dataset.idx } }); toast('Index SAI créé', { cql: r.cql }); reload(); }
      if (b.dataset.dropidx) { const r = await api(`/keyspaces/${ks}/indexes/${b.dataset.dropidx}`, { method: 'DELETE' }); toast('Index supprimé', { cql: r.cql }); reload(); }
      if (b.dataset.dropcol) confirmDanger({ title: `Supprimer la colonne ${b.dataset.dropcol} ?`, text: 'Les valeurs de cette colonne seront perdues pour toutes les lignes.', cql: `ALTER TABLE ${ks}.${t} DROP ${b.dataset.dropcol};`,
        onConfirm: async () => { const r = await api(`/keyspaces/${ks}/tables/${t}/columns/${b.dataset.dropcol}`, { method: 'DELETE' }); toast('Colonne supprimée', { cql: r.cql }); reload(); } });
      if (b.id === 'addc') { const r = await api(`/keyspaces/${ks}/tables/${t}/columns`, { body: { name: $('#ncn', el).value.trim(), type: readType($('#addcol', el)) } }); toast('Colonne ajoutée', { cql: r.cql }); reload(); }
      if (b.id === 'saveopt') { const r = await api(`/keyspaces/${ks}/tables/${t}/options`, { method: 'PATCH', body: { comment: $('#o-com', el).value, ttl: $('#o-ttl', el).value, gcGrace: $('#o-gc', el).value } }); toast('Options enregistrées', { cql: r.cql }); schemaChanged(); }
    } catch (err) { fail(err); }
  });
}

// ═════════════════════════════ INSÉRER ═══════════════════════════════════
async function insert(el, ks, t, schema) {
  const isCounter = schema.columns.some((c) => c.type === 'counter');
  el.innerHTML = `<div class="split"><div class="card"><h2>Nouvelle ligne</h2>
      ${isCounter ? '<div class="callout warn small" style="margin-bottom:10px">Table de <b>compteurs</b> : pas d\'INSERT, l\'interface génère <code>UPDATE … SET c = c + n</code>.</div>' : ''}
      <div id="ff">${schema.columns.map((c) => fieldFor(c)).join('')}</div>
      <hr class="sep"><div class="row">
        ${isCounter ? '' : `<label class="field" style="width:150px">TTL (secondes)<input id="ttl" type="number" min="0" placeholder="aucun"></label>
        <label class="check" style="margin-top:18px"><span class="switch"><input type="checkbox" id="ine"><span></span></span> IF NOT EXISTS <span class="faint small">(transaction légère Paxos)</span></label>`}
        <span class="spacer"></span><button class="btn ghost" id="again" style="margin-top:18px">Vider</button><button class="btn primary" id="go" style="margin-top:18px">Insérer la ligne</button></div></div>
    <div><div class="card" style="position:sticky;top:0"><h3>CQL généré en direct</h3><div id="pv"></div>
      <div class="callout small" style="margin-top:14px">Une écriture Cassandra est un <b>upsert</b> : si une ligne avec la même clé primaire existe, ses colonnes sont écrasées (last-write-wins). Chemin d'écriture : <b>commit log</b> → <b>memtable</b> → flush en <b>SSTable</b> immuable.</div>
      <div id="ires" style="margin-top:14px"></div></div></div></div>`;
  wireFields(el);
  const keys = keyCols(schema);
  const pv = () => { const v = readFields($('#ff', el)); const cols = Object.keys(v); const ttl = $('#ttl', el)?.value; const ine = $('#ine', el)?.checked;
    $('#pv', el).innerHTML = cqlBlock(isCounter
      ? `UPDATE ${ks}.${t}\nSET ${schema.columns.filter((c) => c.type === 'counter' && v[c.name]).map((c) => `${c.name} = ${c.name} + ${v[c.name]}`).join(', ') || '…'}\nWHERE ${keys.map((k) => `${k} = ${v[k] ? cqlLit(colOf(schema, k).type, v[k]) : '?'}`).join(' AND ')};`
      : `INSERT INTO ${ks}.${t} (${cols.join(', ') || '…'})\nVALUES (${cols.map((c) => cqlLit(colOf(schema, c).type, v[c])).join(', ')})${ine ? '\nIF NOT EXISTS' : ''}${ttl ? `\nUSING TTL ${ttl}` : ''};`); };
  el.addEventListener('input', pv); el.addEventListener('change', pv); pv();
  $('#again', el).onclick = () => insert(el, ks, t, schema);
  $('#go', el).onclick = async () => {
    try {
      const r = await api(`/keyspaces/${ks}/tables/${t}/rows`, { body: { values: readFields($('#ff', el)), ttl: $('#ttl', el)?.value || undefined, ifNotExists: $('#ine', el)?.checked, consistency: globalCL() } });
      if (r.applied === false) { toast('Non appliqué : une ligne avec cette clé existe déjà (IF NOT EXISTS)', { error: true, cql: r.cql }); return; }
      toast('Ligne insérée', { cql: r.cql });
      $('#ires', el).innerHTML = `<div class="callout"><b>✓ Écrit en ${r.entry.ms} ms</b> · cohérence ${esc(r.entry.consistency)} · coordinateur ${esc((r.entry.coordinator || '').split(':')[0])}<br><a href="#/ks/${esc(ks)}/t/${esc(t)}/browse">Voir dans « Parcourir » →</a></div>`;
    } catch (e) { fail(e); }
  };
}

// Valeurs de clé saisies → { clé: valeur } ; renvoie aussi les clés manquantes
function readKey(root, names) {
  const v = readFields(root); const missing = names.filter((k) => v[k] === undefined || v[k] === '');
  return { key: Object.fromEntries(names.map((k) => [k, v[k]])), missing };
}
const whereCql = (schema, names, key) => names.map((k) => `${k} = ${key[k] === undefined ? '?' : cqlLit(colOf(schema, k).type, key[k])}`).join(' AND ');
const smallRows = (schema, rows, cols) => `<div class="table-wrap" style="max-height:260px"><table class="data"><thead><tr>${cols.map((c) => `<th class="${colOf(schema, c)?.kind === 'partition_key' ? 'pk' : colOf(schema, c)?.kind === 'clustering' ? 'ck' : ''}">${esc(c)}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((r) => `<tr>${cols.map((c) => { const f = fmtCell(r[c], colOf(schema, c)?.type); return `<td class="${f.cls || ''}">${f.html}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;

// ═════════════════════════════ MODIFIER (UPDATE) ═════════════════════════
async function update(el, ks, t, schema) {
  const keys = keyCols(schema);
  const keyColumns = schema.columns.filter((c) => keys.includes(c.name));
  const valCols = schema.columns.filter((c) => !keys.includes(c.name));
  const isCounter = schema.columns.some((c) => c.type === 'counter');
  const dirty = new Set();
  el.innerHTML = `<div class="split"><div>
    <div class="card"><h2>1 · Identifier la ligne</h2>
      <p class="small muted" style="margin-top:-6px">La <b>clé primaire complète</b> (partition${schema.clustering.length ? ' + clustering' : ''}) désigne une ligne unique. Elle ne peut pas être modifiée : elle détermine l'emplacement de la donnée sur l'anneau.</p>
      <div id="kf">${keyColumns.map((c) => fieldFor(c)).join('')}</div>
      <div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn" id="load">◎ Charger la ligne actuelle</button></div>
      <div id="lstate" style="margin-top:12px"></div></div>
    <div class="card" style="margin-top:18px"><h2>2 · Nouvelles valeurs</h2>
      <p class="small muted" style="margin-top:-6px">Seules les colonnes que vous <b>modifiez</b> sont envoyées dans le <code>SET</code>. Videz un champ pour le mettre à <code>null</code>.${isCounter ? ' Pour un <b>compteur</b>, la valeur saisie est un incrément.' : ''}</p>
      <div id="vf">${valCols.length ? valCols.map((c) => fieldFor(c)).join('') : '<div class="callout warn small">Cette table ne contient que des colonnes de clé : il n\'y a rien à modifier (utilisez Insérer / Supprimer).</div>'}</div>
      <hr class="sep"><div class="row">
        ${isCounter ? '' : `<label class="field" style="width:150px">TTL (secondes)<input id="ttl" type="number" min="0" placeholder="aucun"></label>
        <label class="check" style="margin-top:18px" title="Transaction légère (Paxos) : l'UPDATE n'est appliqué que si la ligne existe déjà"><span class="switch"><input type="checkbox" id="ife" checked><span></span></span> IF EXISTS <span class="faint small">(ne crée pas de ligne)</span></label>`}
        <span class="spacer"></span><button class="btn ghost" id="reset" style="margin-top:18px">Vider</button><button class="btn primary" id="go" style="margin-top:18px">✎ Modifier la ligne</button></div></div></div>
    <div><div class="card" style="position:sticky;top:96px"><h3>CQL généré en direct</h3><div id="pv"></div>
      <div class="callout small" style="margin-top:14px">En Cassandra, <b>UPDATE est un upsert</b> : sans <code>IF EXISTS</code>, modifier une ligne inexistante la crée. Chaque cellule écrite reçoit un horodatage ; en cas de conflit entre répliques, la plus récente l'emporte (<i>last-write-wins</i>).</div>
      <div id="ures" style="margin-top:14px"></div></div></div></div>`;
  wireFields(el);
  const vf = $('#vf', el);
  const mark = (e) => { const f = e.target.closest('[data-col]'); if (f && vf.contains(f)) { dirty.add(f.dataset.col); f.classList.add('dirty'); } };
  ['input', 'change', 'keydown'].forEach((ev) => vf.addEventListener(ev, mark));
  vf.addEventListener('click', (e) => { if (e.target.matches('.chips span button, [data-delkv], [data-addkv], [data-now], [data-uuid], [data-tuuid]')) mark(e); });
  const values = () => Object.fromEntries(Object.entries(readFields(vf, { includeEmpty: true })).filter(([k]) => dirty.has(k)));
  const pv = () => { const { key } = readKey($('#kf', el), keys); const v = values(); const ttl = $('#ttl', el)?.value; const ife = $('#ife', el)?.checked;
    const sets = Object.entries(v).map(([k, x]) => colOf(schema, k).type === 'counter' ? `${k} = ${k} + ${x ?? 0}` : `${k} = ${cqlLit(colOf(schema, k).type, x)}`);
    $('#pv', el).innerHTML = cqlBlock(`UPDATE ${ks}.${t}${ttl ? ` USING TTL ${ttl}` : ''}\nSET ${sets.join(',\n    ') || '…'}\nWHERE ${whereCql(schema, keys, key)}${ife ? '\nIF EXISTS' : ''};`); };
  el.addEventListener('input', pv); el.addEventListener('change', pv); pv();
  $('#reset', el).onclick = () => update(el, ks, t, schema);
  $('#load', el).onclick = async () => {
    const { key, missing } = readKey($('#kf', el), keys);
    if (missing.length) return toast(`Renseignez la clé : ${missing.join(', ')}`, { error: true });
    try {
      const r = await api(`/keyspaces/${ks}/tables/${t}/query`, { body: { filters: keys.map((k) => ({ column: k, op: '=', value: key[k] })), pageSize: 1, limit: 1, consistency: globalCL() } });
      const row = r.rows[0];
      if (!row) { $('#lstate', el).innerHTML = `<div class="callout warn small"><b>Aucune ligne avec cette clé.</b> Avec <code>IF EXISTS</code>, l'UPDATE ne fera rien ; sans, il <b>créera</b> la ligne (upsert).</div>`; return; }
      vf.innerHTML = valCols.map((c) => fieldFor(c, row[c.name])).join(''); dirty.clear(); pv();
      $('#lstate', el).innerHTML = `<div class="callout small"><b>✓ Ligne trouvée</b> — valeurs actuelles chargées ci-dessous (lues en ${r.ms} ms, cohérence ${esc(r.consistency)}). Modifiez ce que vous voulez.</div>`;
    } catch (e) { fail(e); }
  };
  $('#go', el).onclick = async () => {
    const { key, missing } = readKey($('#kf', el), keys); const v = values();
    if (missing.length) return toast(`Renseignez la clé : ${missing.join(', ')}`, { error: true });
    if (!Object.keys(v).length) return toast('Rien à modifier : changez au moins une valeur', { error: true });
    try {
      const r = await api(`/keyspaces/${ks}/tables/${t}/rows`, { method: 'PUT', body: { key, values: v, ttl: $('#ttl', el)?.value || undefined, ifExists: $('#ife', el)?.checked, consistency: globalCL() } });
      if (r.applied === false) { toast('Non appliqué : aucune ligne avec cette clé (IF EXISTS)', { error: true, cql: r.cql }); return; }
      toast(`Ligne modifiée (${Object.keys(v).length} colonne${Object.keys(v).length > 1 ? 's' : ''})`, { cql: r.cql });
      dirty.clear(); $$('.dirty', vf).forEach((f) => f.classList.remove('dirty')); pv();
      $('#ures', el).innerHTML = `<div class="callout"><b>✓ Modifié${r.entry ? ` en ${r.entry.ms} ms</b> · cohérence ${esc(r.entry.consistency)} · coordinateur ${esc((r.entry.coordinator || '').split(':')[0])}` : '</b>'}<br><a href="#/ks/${esc(ks)}/t/${esc(t)}/browse">Voir dans « Parcourir » →</a></div>`;
    } catch (e) { fail(e); }
  };
}

// ═════════════════════════════ SUPPRIMER (DELETE) ════════════════════════
async function remove(el, ks, t, schema) {
  const keys = keyCols(schema); const hasCk = schema.clustering.length > 0;
  const valCols = schema.columns.filter((c) => !keys.includes(c.name));
  const MODES = {
    row: ['Une ligne', 'Supprime <b>une seule ligne</b>, désignée par sa clé primaire complète.'],
    part: ['Toute la partition', `Supprime <b>toutes les lignes</b> qui partagent la même clé de partition (<code>${schema.partitionKey.map(esc).join(', ')}</code>) — un seul tombstone de partition, très efficace.`],
    cols: ['Certaines colonnes', 'Efface seulement les colonnes cochées (elles deviennent <code>null</code>) ; la ligne et sa clé restent.'],
  };
  let mode = 'row';
  el.innerHTML = `<div class="split"><div><div class="card"><h2>Que voulez-vous supprimer ?</h2>
      <div class="seg" id="mode" style="margin-bottom:12px">${Object.entries(MODES).filter(([m]) => m !== 'part' || hasCk).filter(([m]) => m !== 'cols' || valCols.length).map(([m, [l]]) => `<button data-m="${m}" class="${m === mode ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="small muted" id="mdesc" style="margin-top:0"></p>
      <div id="kf">${schema.columns.filter((c) => keys.includes(c.name)).map((c) => fieldFor(c)).join('')}</div>
      <div id="cpick" hidden><h3 style="margin-top:16px">Colonnes à effacer</h3><div class="row">${valCols.map((c) => `<label class="check"><input type="checkbox" value="${esc(c.name)}"> <span class="mono">${esc(c.name)}</span></label>`).join('')}</div></div>
      <hr class="sep"><div class="row"><button class="btn" id="check">◎ Vérifier ce qui sera supprimé</button><span class="spacer"></span><button class="btn danger" id="go">✕ Supprimer</button></div>
      <div id="found" style="margin-top:14px"></div></div></div>
    <div><div class="card" style="position:sticky;top:96px"><h3>CQL généré en direct</h3><div id="pv"></div>
      <div class="callout warn small" style="margin-top:14px">Cassandra n'efface pas immédiatement : elle écrit un <b>tombstone</b> (marqueur de suppression) répliqué sur les nœuds, purgé après <code>gc_grace_seconds</code> lors d'une compaction. Préférez supprimer par <b>partition</b> plutôt que ligne par ligne.</div>
      <div id="dres" style="margin-top:14px"></div></div></div></div>`;
  wireFields(el);
  const used = () => (mode === 'part' ? schema.partitionKey : keys);
  const cols = () => (mode === 'cols' ? $$('#cpick input:checked', el).map((i) => i.value) : []);
  const pv = () => { const { key } = readKey($('#kf', el), used()); const c = cols();
    $('#pv', el).innerHTML = cqlBlock(`DELETE ${c.length ? c.join(', ') + ' ' : mode === 'cols' ? '… ' : ''}FROM ${ks}.${t}\nWHERE ${whereCql(schema, used(), key)};`); };
  const setMode = (m) => { mode = m; $$('#mode button', el).forEach((b) => b.classList.toggle('on', b.dataset.m === m)); $('#mdesc', el).innerHTML = MODES[m][1];
    schema.clustering.forEach((c) => { const f = $(`#kf [data-col="${CSS.escape(c.name)}"]`, el); if (f) f.hidden = m === 'part'; });
    $('#cpick', el).hidden = m !== 'cols'; $('#found', el).innerHTML = ''; pv(); };
  $('#mode', el).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setMode(b.dataset.m); });
  el.addEventListener('input', pv); el.addEventListener('change', pv); setMode('row');

  const validate = () => { const { key, missing } = readKey($('#kf', el), used());
    if (missing.length) { toast(`Renseignez la clé : ${missing.join(', ')}`, { error: true }); return null; }
    if (mode === 'cols' && !cols().length) { toast('Cochez au moins une colonne à effacer', { error: true }); return null; }
    return key; };
  const preview = async (key) => {
    const r = await api(`/keyspaces/${ks}/tables/${t}/query`, { body: { filters: used().map((k) => ({ column: k, op: '=', value: key[k] })), pageSize: 50, consistency: globalCL() } });
    const show = [...keys, ...(mode === 'cols' ? cols() : valCols.slice(0, 3).map((c) => c.name))];
    $('#found', el).innerHTML = r.rows.length
      ? `<div class="callout warn small" style="margin-bottom:10px"><b>${r.rows.length}${r.pageState ? '+' : ''} ligne${r.rows.length > 1 ? 's' : ''}</b> ${mode === 'cols' ? `verront ${cols().join(', ')} effacé(s)` : `seront supprimée${r.rows.length > 1 ? 's' : ''}`} :</div>${smallRows(schema, r.rows.slice(0, 10), show)}${r.rows.length > 10 ? `<div class="small faint" style="margin-top:6px">… et ${r.rows.length - 10} autre(s).</div>` : ''}`
      : '<div class="callout small"><b>Aucune ligne</b> ne correspond à cette clé — rien à supprimer (un DELETE écrirait quand même un tombstone).</div>';
    return r.rows.length;
  };
  $('#check', el).onclick = async () => { const key = validate(); if (key) try { await preview(key); } catch (e) { fail(e); } };
  $('#go', el).onclick = async () => {
    const key = validate(); if (!key) return;
    let n; try { n = await preview(key); } catch (e) { return fail(e); }
    if (!n) return;
    const c = cols(); const part = mode === 'part';
    const cql = `DELETE ${c.length ? c.join(', ') + ' ' : ''}FROM ${ks}.${t}\nWHERE ${whereCql(schema, used(), key)};`;
    confirmDanger({
      title: part ? 'Supprimer toute la partition ?' : mode === 'cols' ? 'Effacer ces colonnes ?' : 'Supprimer cette ligne ?',
      text: part ? `Les <b>${n}${n >= 50 ? '+' : ''} lignes</b> de cette partition seront supprimées sur toutes les répliques.` : mode === 'cols' ? `Les colonnes <b>${c.map(esc).join(', ')}</b> seront mises à <code>null</code>.` : 'Cette ligne sera supprimée sur toutes les répliques.',
      typed: part ? String(key[schema.partitionKey[0]]) : undefined, cql,
      label: 'Supprimer',
      onConfirm: async () => {
        const r = await api(`/keyspaces/${ks}/tables/${t}/rows`, { method: 'DELETE', body: { key, partitionOnly: part, columns: c, consistency: globalCL() } });
        toast(part ? 'Partition supprimée' : mode === 'cols' ? 'Colonnes effacées' : 'Ligne supprimée', { cql: r.cql });
        $('#found', el).innerHTML = '';
        $('#dres', el).innerHTML = `<div class="callout"><b>✓ Supprimé${r.entry ? ` en ${r.entry.ms} ms</b> · cohérence ${esc(r.entry.consistency)}` : '</b>'}<br><a href="#/ks/${esc(ks)}/t/${esc(t)}/browse">Vérifier dans « Parcourir » →</a></div>`;
      },
    });
  };
}

// ═════════════════════════════ DISTRIBUTION ══════════════════════════════
async function distribution(el, ks, t, schema) {
  el.innerHTML = '<div class="skeleton"></div>';
  const r = await api(`/keyspaces/${ks}/tables/${t}/query`, { body: { pageSize: 5000, withToken: true, consistency: 'ONE' } });
  const hosts = state.cluster.hosts;
  const all = []; hosts.forEach((h) => h.tokens.forEach((tk) => all.push({ a: angleOf(tk), h }))); all.sort((x, y) => x.a - y.a);
  const parts = new Map();
  r.rows.forEach((row) => { const key = schema.partitionKey.map((k) => row[k]).join(' · '); if (!parts.has(key)) parts.set(key, { token: row.__token, label: key, row }); });
  const list = [...parts.values()].map((p, i) => ({ ...p, jitter: (i % 4) * 7, owner: (all.find((x) => x.a >= angleOf(p.token)) || all[0]).h }));
  const per = hosts.map((h) => ({ h, n: list.filter((p) => p.owner.rack === h.rack).length }));
  const max = Math.max(1, ...per.map((x) => x.n));
  el.innerHTML = `<div class="split"><div class="card"><h2>Carte des partitions sur l'anneau</h2>
      <p class="small muted">${list.length} partition(s) échantillonnée(s) (${r.rows.length} lignes). Chaque point est une partition placée selon son token, coloré par le nœud propriétaire primaire.</p>
      <div class="ring-wrap" id="dring">${ringSVG(hosts, { partitions: list, size: 460 })}</div></div>
    <div><div class="card" style="margin-bottom:16px"><h2>Répartition (propriétaire primaire)</h2>
      ${per.map(({ h, n }) => `<div style="margin-bottom:12px"><div class="row small" style="justify-content:space-between"><span><b style="color:${NODE_COLORS[h.rack]}">${nodeLabel(h.rack)}</b> ${esc(h.container)} <span class="faint">${esc(h.address)}</span></span><b class="mono">${n} (${list.length ? Math.round(n / list.length * 100) : 0} %)</b></div>
        <div style="height:10px;border-radius:6px;background:var(--bg2);overflow:hidden;margin-top:5px"><div style="height:100%;width:${n / max * 100}%;background:${NODE_HEX[h.rack]};border-radius:6px"></div></div></div>`).join('')}
      <p class="small muted" style="margin-bottom:0">Le hachage Murmur3 répartit uniformément les partitions : aucun nœud « maître », pas de point chaud. Avec RF = 3 sur 3 nœuds, chaque nœud détient en plus une copie de toutes les autres partitions.</p></div>
      <div class="card"><h2>Localiser une partition</h2><div id="lk">${schema.partitionKey.map((k) => fieldFor(colOf(schema, k))).join('')}</div>
        <div class="row end" style="margin-top:10px"><button class="btn primary" id="loc">◎ Localiser</button></div>
        <h3 style="margin-top:16px">Ou choisir dans l'échantillon</h3>
        <div class="table-wrap" style="max-height:240px"><table class="data"><thead><tr><th>Partition</th><th>Token</th><th>Nœud</th></tr></thead><tbody>
        ${list.slice(0, 120).map((p, i) => `<tr data-p="${i}" style="cursor:pointer"><td>${esc(p.label)}</td><td class="tok">${esc(p.token)}</td><td><b style="color:${NODE_COLORS[p.owner.rack]}">${nodeLabel(p.owner.rack)}</b></td></tr>`).join('')}</tbody></table></div></div></div></div>`;
  wireFields(el);
  el.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-p]'); if (tr) locate(ks, t, schema, list[+tr.dataset.p].row);
    if (e.target.id === 'loc') locate(ks, t, schema, readFields($('#lk', el)));
  });
}

// ═════════════════════════════ OPÉRATIONS ════════════════════════════════
async function operations(el, ks, t, schema) {
  el.innerHTML = `<div class="grid g2">
    <div class="card"><h2>Exporter</h2><p class="small muted">Télécharge toutes les lignes (pagination automatique côté serveur, jusqu'à 50 000 lignes).</p>
      <div class="row"><a class="btn" href="/api/keyspaces/${esc(ks)}/tables/${esc(t)}/export?format=json">⇩ JSON</a><a class="btn" href="/api/keyspaces/${esc(ks)}/tables/${esc(t)}/export?format=csv">⇩ CSV</a></div>
      <hr class="sep"><h2>Importer</h2><p class="small muted">Fichier JSON (tableau d'objets) ou CSV avec en-tête = noms de colonnes. Insertion par requêtes préparées, 64 en parallèle.</p>
      <label class="dropzone" id="dz"><input type="file" accept=".json,.csv" hidden id="file"><b>Déposez un fichier ici</b><br><span class="small">ou cliquez pour parcourir</span></label>
      <div id="imp" style="margin-top:12px"></div></div>
    <div class="card"><h2 style="color:var(--red)">Zone dangereuse</h2>
      <div class="row" style="justify-content:space-between;padding:12px 0;border-bottom:1px solid var(--border)"><div><b>Vider la table</b><div class="small muted">TRUNCATE supprime toutes les données sur tous les nœuds (nécessite que tous soient UP).</div></div><button class="btn danger" id="trunc">TRUNCATE</button></div>
      <div class="row" style="justify-content:space-between;padding:12px 0"><div><b>Supprimer la table</b><div class="small muted">DROP TABLE supprime le schéma et les données (snapshot conservé).</div></div><button class="btn danger" id="drop">DROP TABLE</button></div></div></div>`;
  const dz = $('#dz', el); const file = $('#file', el);
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('over'));
  dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('over'); handle(e.dataTransfer.files[0]); });
  file.addEventListener('change', () => handle(file.files[0]));
  async function handle(f) {
    if (!f) return; const text = await f.text();
    let rows; try { rows = f.name.endsWith('.csv') ? parseCSV(text) : JSON.parse(text); } catch (e) { return toast('Fichier illisible : ' + e.message, { error: true }); }
    if (!Array.isArray(rows)) return toast('Le JSON doit être un tableau d\'objets', { error: true });
    const cols = Object.keys(rows[0] || {});
    $('#imp', el).innerHTML = `<div class="small muted" style="margin-bottom:8px"><b>${rows.length}</b> lignes · colonnes : ${cols.map((c) => `<code style="color:${colOf(schema, c) ? 'var(--green)' : 'var(--red)'}">${esc(c)}</code>`).join(' ')}</div>
      <div class="table-wrap" style="max-height:200px"><table class="data"><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>${rows.slice(0, 5).map((r) => `<tr>${cols.map((c) => `<td>${fmtCell(r[c]).html}</td>`).join('')}</tr>`).join('')}</table></div>
      <div class="row end" style="margin-top:10px"><button class="btn primary" id="doimp">Importer ${rows.length} lignes</button></div>`;
    $('#doimp', el).onclick = async (e) => { e.target.disabled = true; e.target.innerHTML = '<span class="loader"></span> Import…';
      try { const r = await api(`/keyspaces/${ks}/tables/${t}/rows/import`, { body: { rows } });
        $('#imp', el).innerHTML = `<div class="callout ${r.errors.length ? 'warn' : ''}"><b>${r.ok}/${r.total}</b> lignes importées en ${r.ms} ms${r.errors.length ? `<br>${r.errors.map((x) => `ligne ${x.line} : ${esc(x.message)}`).join('<br>')}` : ''}</div>`; }
      catch (err) { fail(err); } };
  }
  $('#trunc', el).onclick = () => confirmDanger({ title: `Vider ${t} ?`, typed: t, label: 'TRUNCATE', cql: `TRUNCATE ${ks}.${t};`, text: 'Toutes les lignes seront supprimées sur l\'ensemble du cluster.',
    onConfirm: async () => { const r = await api(`/keyspaces/${ks}/tables/${t}/truncate`, { body: {} }); toast('Table vidée', { cql: r.cql }); } });
  $('#drop', el).onclick = () => confirmDanger({ title: `Supprimer ${t} ?`, typed: t, cql: `DROP TABLE ${ks}.${t};`, text: 'Le schéma et toutes les données de la table seront supprimés.',
    onConfirm: async () => { const r = await api(`/keyspaces/${ks}/tables/${t}`, { method: 'DELETE' }); toast('Table supprimée', { cql: r.cql }); schemaChanged(); location.hash = `#/ks/${ks}`; } });
}
