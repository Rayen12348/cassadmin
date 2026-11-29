import { $, $$, esc, api, state, setCrumbs, toast, fail, NODE_COLORS, nodeLabel } from '../core.js';
import { ringSVG } from '../ring.js';

const CLS = ['ONE', 'QUORUM', 'ALL'];
const NEED = { ONE: 1, QUORUM: 2, ALL: 3 };

export async function labView(el) {
  setCrumbs([{ label: 'Laboratoire de pannes' }]);
  el.innerHTML = `<div class="fade-in">
    <div class="page-head"><div><div class="eyebrow">Tolérance aux pannes · démonstration en direct</div><h1>Laboratoire de pannes</h1>
      <p>Arrêtez de vrais nœuds du cluster (conteneurs Docker) et observez comment Cassandra continue de servir lectures et écritures selon le <b>niveau de cohérence</b>. Keyspace de test <code>labo_pannes</code> : RF = 3.</p></div>
      <div class="actions"><label class="check"><span class="switch"><input type="checkbox" id="auto"><span></span></span> Test continu (2 s)</label><button class="btn primary" id="runall">▶ Tester les 6 scénarios</button></div></div>
    <div class="lab-nodes" id="nodes"></div>
    <div class="split" style="margin-top:16px">
      <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">Matrice de disponibilité</h2><span class="small muted" id="alive"></span></div>
        <div class="matrix" id="matrix"></div>
        <div class="callout small" id="explain" style="margin-top:14px"></div></div>
      <div class="card"><h2>Pourquoi ?</h2>
        <div class="formula">QUORUM = ⌊RF / 2⌋ + 1 = ⌊3 / 2⌋ + 1 = 2</div>
        <table class="data" style="margin-top:12px;border:1px solid var(--border);border-radius:10px;overflow:hidden"><tr><th>Niveau</th><th>Répliques à attendre</th><th>Pannes tolérées (RF 3)</th></tr>
          <tr><td>ONE</td><td>1</td><td>2 nœuds</td></tr><tr><td>QUORUM</td><td>2</td><td>1 nœud</td></tr><tr><td>ALL</td><td>3</td><td>aucune</td></tr></table>
        <p class="small muted" style="margin-bottom:6px">Cohérence forte garantie si <b>R + W &gt; RF</b> (ex. QUORUM + QUORUM : 2 + 2 &gt; 3).</p>
        <p class="small muted" style="margin:0">Lorsqu'une réplique est absente, le coordinateur conserve un <b>hint</b> (hinted handoff) et le rejoue à son retour ; les lectures déclenchent un <b>read repair</b> et <code>nodetool repair</code> resynchronise les données (arbres de Merkle).</p></div>
    </div>
    <div class="split" style="margin-top:16px"><div class="card"><h2>Journal du laboratoire</h2><div class="timeline" id="log"><div class="t">En attente d'un test…</div></div></div>
      <div class="card"><h2>Anneau en direct</h2><div class="ring-wrap" id="ring"></div></div></div></div>`;

  const results = {}; let busy = false;
  const log = (cls, msg) => { const l = $('#log', el); if (l.firstChild?.classList?.contains('t') && l.children.length === 1) l.innerHTML = '';
    l.insertAdjacentHTML('afterbegin', `<div><span class="t">${new Date().toLocaleTimeString('fr-FR')}</span><span class="${cls}">${msg}</span></div>`); };

  const drawNodes = (c) => {
    const hosts = c.hosts;
    $('#nodes', el).innerHTML = hosts.map((h) => {
      const dk = h.docker?.status; const booting = dk === 'running' && !h.up; const action = busyNode === h.container;
      return `<div class="lab-node ${h.up ? '' : 'down'} ${booting || action ? 'busy' : ''}" style="--c:${NODE_COLORS[h.rack]}">
        <div class="srv">${nodeLabel(h.rack)}</div><h2>${esc(h.container)}</h2>
        <div class="small muted mono">${esc(h.address)} · ${esc(h.rack)}</div>
        <div style="margin:12px 0"><span class="badge ${h.up ? 'ok' : booting ? '' : 'err'}">${h.up ? '● EN LIGNE' : booting ? '◌ DÉMARRAGE…' : '✕ HORS LIGNE'}</span></div>
        ${h.up || booting ? `<button class="btn danger" data-stop="${esc(h.container)}" ${action || booting ? 'disabled' : ''}>⏻ Arrêter le nœud</button>`
          : `<button class="btn success" data-start="${esc(h.container)}" ${action ? 'disabled' : ''}>▶ Redémarrer</button>`}</div>`;
    }).join('');
    $('#ring', el).innerHTML = ringSVG(hosts, { size: 360 });
    const up = hosts.filter((h) => h.up).length;
    $('#alive', el).innerHTML = `Répliques vivantes : <b style="color:var(--text)">${up}/3</b>`;
    $('#explain', el).innerHTML = up === 3 ? '<b>Cluster sain.</b> Tous les niveaux de cohérence sont satisfaits. Arrêtez un nœud pour commencer l\'expérience.'
      : up === 2 ? '<b>1 nœud en panne.</b> QUORUM (2) et ONE (1) fonctionnent toujours : l\'application ne voit <i>aucune interruption</i>. Seul ALL (3) échoue. Les écritures manquées sont stockées en <i>hints</i>.'
      : up === 1 ? '<b>2 nœuds en panne.</b> Seul ONE fonctionne encore (disponibilité maximale, cohérence éventuelle). QUORUM et ALL renvoient <code>UnavailableException</code>.'
      : '<b>Cluster entièrement arrêté.</b> Aucune requête possible.';
  };
  const drawMatrix = () => {
    $('#matrix', el).innerHTML = '<div class="hd"></div><div class="hd">Écriture (INSERT)</div><div class="hd">Lecture (SELECT)</div>' +
      CLS.map((cl) => `<div class="cl">${cl}<small>${NEED[cl]} réplique(s) requise(s)</small></div>` + ['write', 'read'].map((op) => { const r = results[cl + op];
        return `<div class="light ${r ? (r.ok ? 'ok' : 'ko') : ''}"><span class="bulb"></span><span class="txt">${r ? (r.ok ? `<b>Succès</b>${r.entry?.ms} ms · coord. ${esc((r.entry?.coordinator || '').split(':')[0])}` : `<b>Échec</b>${esc(r.error?.name || '')}${/requises/.test(r.error?.message || '') ? ' · ' + esc(r.error.message.match(/requises : \d+, vivantes : \d+/)?.[0] || '') : ''}`) : '<b>—</b>non testé'}</span></div>`; }).join('')).join('');
  };
  async function runAll() {
    if (busy) return; busy = true; $('#runall', el).disabled = true;
    for (const cl of CLS) for (const op of ['write', 'read']) {
      try { const r = await api('/lab/test', { body: { op, consistency: cl } }); results[cl + op] = r; drawMatrix();
        log(r.ok ? 'ok' : 'ko', `${op === 'write' ? 'ÉCRITURE' : 'LECTURE '} ${cl.padEnd(6)} ${r.ok ? `✓ ${r.entry.ms} ms — ${esc(r.detail || '')}` : `✕ ${esc(r.error?.message || '').slice(0, 110)}`}`);
      } catch (e) { results[cl + op] = { ok: false, error: { name: e.message } }; drawMatrix(); }
    }
    busy = false; $('#runall', el).disabled = false;
  }
  let busyNode = null;
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const name = b.dataset.stop || b.dataset.start; if (!name) return;
    const action = b.dataset.stop ? 'stop' : 'start';
    busyNode = name; drawNodes(state.cluster);
    log('info', `${action === 'stop' ? '⏻ Arrêt' : '▶ Démarrage'} de ${name} (docker ${action})…`);
    try { await api(`/nodes/${name}/${action}`, { body: {} }); log('info', `${name} : ${action === 'stop' ? 'arrêté — le failure detector (gossip) le marque DOWN' : 'conteneur démarré — le nœud rejoint l\'anneau (~30-60 s), puis les hints lui sont rejoués'}`); toast(`${name} ${action === 'stop' ? 'arrêté' : 'démarré'}`); }
    catch (err) { fail(err); }
    busyNode = null; drawNodes(state.cluster);
  });
  $('#runall', el).onclick = runAll;
  let timer = null;
  $('#auto', el).onchange = (e) => { clearInterval(timer); if (e.target.checked) { runAll(); timer = setInterval(runAll, 2000); } };

  drawNodes(state.cluster); drawMatrix();
  let lastUp = state.cluster.hosts.filter((h) => h.up).length;
  const onC = (e) => { const up = e.detail.hosts.filter((h) => h.up).length; if (up !== lastUp) { log('info', `État du cluster : ${up}/3 nœuds UP`); lastUp = up; } drawNodes(e.detail); };
  window.addEventListener('cluster', onC);
  return () => { window.removeEventListener('cluster', onC); clearInterval(timer); };
}
