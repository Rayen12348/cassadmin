import { $, $$, esc, api, state, setCrumbs, cqlBlock, toast, fail, modal, confirmDanger, rfOf, strategyOf, schemaChanged } from '../core.js';

export async function keyspaceView(el, ks) {
  setCrumbs([{ label: ks }]);
  const all = await api('/keyspaces');
  const k = all.find((x) => x.name === ks);
  if (!k) { el.innerHTML = '<div class="empty"><big>∅</big>Keyspace introuvable</div>'; return; }
  const rf = rfOf(k.replication), strat = strategyOf(k.replication);
  const repl = Object.entries(k.replication).filter(([x]) => x !== 'class').map(([a, b]) => `'${a}': ${b}`).join(', ');
  el.innerHTML = `<div class="fade-in">
    <div class="page-head">
      <div><div class="eyebrow">Keyspace ${k.system ? '· système' : ''}</div><h1>${esc(ks)}</h1>
        <p>Un <b>keyspace</b> est l'équivalent d'une base de données : il regroupe des tables et définit la <b>stratégie de réplication</b> appliquée à toutes leurs données.</p></div>
      ${k.system ? '' : `<div class="actions"><button class="btn" id="alter">⚙︎ Réplication</button><button class="btn danger" id="drop">✕ Supprimer</button><a class="btn primary" href="#/ks/${esc(ks)}/new-table">＋ Nouvelle table</a></div>`}
    </div>
    <div class="card tight" style="margin-bottom:16px"><div class="kstat">
      <div><b>${esc(strat)}</b><span>Stratégie de réplication</span></div>
      <div><b><span class="rf-dots">${'<i></i>'.repeat(Math.min(+rf || 0, 6))}</span> ${rf}</b><span>Copies de chaque donnée</span></div>
      <div><b>${k.tables.length}</b><span>Tables</span></div>
      <div><b>${k.durableWrites ? 'oui' : 'non'}</b><span>Commit log (durable_writes)</span></div>
      <div style="flex:1;min-width:280px"><code class="small muted">replication = {${esc(repl)}}</code></div></div></div>
    ${k.tables.length ? `<div class="grid g3">${k.tables.map((t) => `<div class="card tbl-card">
        <div class="row"><span class="nm">${esc(t.name)}</span><span class="spacer"></span><span class="badge" data-count="${esc(t.name)}"><span class="loader" style="width:10px;height:10px"></span></span></div>
        <div class="small muted" style="min-height:36px">${esc(t.comment || 'Sans description')}</div>
        <div class="row"><a class="btn sm" href="#/ks/${esc(ks)}/t/${esc(t.name)}/browse">▦ Parcourir</a><a class="btn sm ghost" href="#/ks/${esc(ks)}/t/${esc(t.name)}/structure">Structure</a><a class="btn sm ghost" href="#/ks/${esc(ks)}/t/${esc(t.name)}/insert">＋ Insérer</a></div>
      </div>`).join('')}</div>`
      : `<div class="card empty"><big>▦</big>Ce keyspace ne contient aucune table.<br><br>${k.system ? '' : `<a class="btn primary" href="#/ks/${esc(ks)}/new-table">Créer la première table</a>`}</div>`}
  </div>`;
  // comptage des lignes (COUNT(*) — démonstration ; coûteux sur de gros volumes)
  for (const t of k.tables.slice(0, 24)) api(`/keyspaces/${ks}/tables/${t.name}/count`).then((r) => { const b = $(`[data-count="${CSS.escape(t.name)}"]`, el); if (b) b.textContent = `${r.count.toLocaleString('fr-FR')} lignes`; }).catch(() => { const b = $(`[data-count="${CSS.escape(t.name)}"]`, el); if (b) b.textContent = '—'; });

  $('#drop', el)?.addEventListener('click', () => confirmDanger({
    title: `Supprimer le keyspace ${ks} ?`, typed: ks, cql: `DROP KEYSPACE ${ks};`,
    text: `Toutes les tables (${k.tables.length}) et leurs données seront supprimées sur <b>tous les nœuds</b>. Un snapshot automatique est conservé sur disque (auto_snapshot).`,
    onConfirm: async () => { const r = await api(`/keyspaces/${ks}`, { method: 'DELETE' }); toast('Keyspace supprimé', { cql: r.cql }); schemaChanged(); location.hash = '#/'; },
  }));
  $('#alter', el)?.addEventListener('click', () => {
    const m = modal({ title: `Réplication de ${esc(ks)}`, body: replicationForm({ strategy: strat, rf: +rf || 1 }) + '<div id="prev" style="margin-top:14px"></div>' +
      '<div class="callout warn small" style="margin-top:12px">Après une augmentation du RF, lancez <code>nodetool repair</code> pour copier les données existantes sur les nouvelles répliques.</div>',
      actions: [{ label: 'Annuler', cls: 'ghost' }, { label: 'Appliquer ALTER KEYSPACE', cls: 'primary', onClick: async (m) => {
        const r = await api(`/keyspaces/${ks}`, { method: 'PATCH', body: readReplication(m) }); toast('Réplication modifiée', { cql: r.cql }); schemaChanged(); keyspaceView(el, ks);
      } }] });
    wireReplication(m, async () => { const r = await fetch(`/api/keyspaces/${ks}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...readReplication(m), preview: true }) }).then((r) => r.json()); $('#prev', m).innerHTML = cqlBlock(r.cql || ''); });
  });
}

function replicationForm({ strategy = 'NetworkTopologyStrategy', rf = 3 } = {}) {
  const nodes = state.cluster?.hosts.length || 3;
  return `<div class="choice">
      <label class="${strategy === 'SimpleStrategy' ? 'on' : ''}"><input type="radio" name="strat" value="SimpleStrategy" ${strategy === 'SimpleStrategy' ? 'checked' : ''}><b>SimpleStrategy</b><span>Un seul datacenter, répliques placées dans le sens horaire sur l'anneau. Idéal pour le développement.</span></label>
      <label class="${strategy !== 'SimpleStrategy' ? 'on' : ''}"><input type="radio" name="strat" value="NetworkTopologyStrategy" ${strategy !== 'SimpleStrategy' ? 'checked' : ''}><b>NetworkTopologyStrategy</b><span>RF par datacenter, répliques réparties sur des racks différents. Recommandé en production.</span></label>
    </div>
    <div style="margin-top:18px"><div class="row" style="justify-content:space-between"><b>Facteur de réplication (RF)</b><span class="badge cy" id="rfv">${rf}</span></div>
      <input type="range" min="1" max="5" value="${rf}" id="rf" style="width:100%;margin-top:10px">
      <div id="rfviz" class="row" style="margin-top:10px;gap:10px"></div>
      <div id="rfnote" class="small muted" style="margin-top:8px"></div></div>
    <label class="check" style="margin-top:14px"><span class="switch"><input type="checkbox" id="dw" checked><span></span></span> durable_writes (écrire dans le commit log)</label>
    <input type="hidden" id="nodes" value="${nodes}">`;
}
function readReplication(m) {
  return { strategy: $('[name=strat]:checked', m).value, rf: +$('#rf', m).value, dcs: { dc1: +$('#rf', m).value }, durableWrites: $('#dw', m).checked };
}
function wireReplication(m, onChange) {
  const nodes = +$('#nodes', m).value;
  const upd = () => {
    $$('.choice label', m).forEach((l) => l.classList.toggle('on', $('input', l).checked));
    const rf = +$('#rf', m).value; $('#rfv', m).textContent = rf;
    $('#rfviz', m).innerHTML = Array.from({ length: Math.max(nodes, rf) }, (_, i) => `<div style="width:54px;height:54px;border-radius:14px;display:grid;place-items:center;font:700 13px var(--mono);
      border:2px solid ${i < nodes ? (i < rf ? 'var(--cyan)' : 'var(--border2)') : 'var(--red)'};background:${i < rf && i < nodes ? 'rgba(76,201,240,.12)' : 'transparent'};color:${i < nodes ? 'var(--text)' : 'var(--red)'}">${i < nodes ? 'N' + (i + 1) : '✕'}${i < rf ? '<br>▤' : ''}</div>`).join('');
    const quorum = Math.floor(rf / 2) + 1;
    $('#rfnote', m).innerHTML = rf > nodes ? `<span style="color:var(--red)">⚠︎ RF ${rf} &gt; ${nodes} nœuds : les écritures en QUORUM/ALL échoueront.</span>`
      : `Chaque ligne existe en <b>${rf}</b> exemplaire(s). QUORUM = ⌊${rf}/2⌋+1 = <b>${quorum}</b> → le cluster tolère <b>${rf - quorum}</b> nœud(s) en panne en lecture/écriture QUORUM.`;
    onChange?.();
  };
  m.addEventListener('input', upd); m.addEventListener('change', upd); upd();
}

export async function createKeyspace(el) {
  setCrumbs([{ label: 'Nouveau keyspace' }]);
  el.innerHTML = `<div class="fade-in"><div class="page-head"><div><div class="eyebrow">Assistant</div><h1>Créer un keyspace</h1>
    <p>Choisissez un nom, une stratégie et un facteur de réplication : CassAdmin génère et exécute <code>CREATE KEYSPACE</code>.</p></div></div>
    <div class="split"><div class="card">
      <label class="field">Nom du keyspace<input id="name" placeholder="ex : reseau_social" autocomplete="off"><small>Lettres, chiffres et _ — commence par une lettre (48 car. max).</small></label>
      <hr class="sep">${replicationForm()}
      <hr class="sep"><div class="row end"><a class="btn ghost" href="#/">Annuler</a><button class="btn primary" id="go">Créer le keyspace</button></div>
    </div>
    <div><div class="card"><h3>CQL généré en direct</h3><div id="prev"></div>
      <div class="callout small" style="margin-top:14px"><b>À savoir —</b> le RF ne peut pas dépasser le nombre de nœuds du datacenter. Avec RF = 3 et QUORUM, une donnée reste lisible et modifiable même si un nœud tombe.</div></div></div></div></div>`;
  const preview = async () => {
    const body = { ...readReplication(el), name: $('#name', el).value || 'mon_keyspace', preview: true };
    const r = await fetch('/api/keyspaces', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
    $('#prev', el).innerHTML = r.cql ? cqlBlock(r.cql) : `<div class="callout err small">${esc(r.error?.message)}</div>`;
  };
  wireReplication(el, preview);
  $('#go', el).addEventListener('click', async () => {
    try { const name = $('#name', el).value.trim(); const r = await api('/keyspaces', { body: { ...readReplication(el), name } });
      toast(`Keyspace « ${name} » créé`, { cql: r.cql }); schemaChanged(); location.hash = `#/ks/${name}`; } catch (e) { fail(e); }
  });
}
