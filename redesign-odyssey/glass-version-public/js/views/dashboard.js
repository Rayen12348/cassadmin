import { $, esc, api, state, setCrumbs, hl, rfOf, strategyOf, NODE_COLORS, nodeLabel, uptime, ago } from '../core.js';
import { ringSVG } from '../ring.js';

export async function dashboard(el) {
  setCrumbs([{ label: 'Tableau de bord' }]);
  const c = state.cluster || await api('/cluster');
  el.innerHTML = `<div class="fade-in">
    <div class="page-head">
      <div><div class="eyebrow">Cluster ${esc(c.cluster_name)}</div><h1>Tableau de bord</h1>
      <p>Vue d'ensemble du cluster Apache Cassandra : nœuds, anneau de tokens, keyspaces et activité. Chaque action de l'interface génère pour vous la requête CQL correspondante.</p></div>
      <div class="actions"><a class="btn" href="#/lab">⚡ Simuler une panne</a><a class="btn primary" href="#/new-keyspace">＋ Nouveau keyspace</a></div>
    </div>
    <div class="grid g4" id="stats"></div>
    <div class="split" style="margin-top:16px">
      <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:6px"><h2 style="margin:0">Anneau de tokens</h2><span class="badge cy">${esc((c.partitioner || '').split('.').pop())}</span></div>
        <p class="small muted" style="margin:0 0 8px">Chaque nœud possède 16 <b>vnodes</b> (plages de tokens). La clé de partition est hachée (Murmur3) en un token qui désigne le nœud responsable ; les répliques suivantes sont prises dans le sens horaire, sur des racks différents.</p>
        <div class="ring-wrap" id="ring"></div></div>
      <div class="card"><h2>Nœuds du cluster</h2><div class="ring-legend" id="nodes"></div>
        <div class="small faint" style="margin-top:12px" id="nodetool-src"></div></div>
    </div>
    <div class="split" style="margin-top:16px">
      <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">Keyspaces</h2><a class="btn sm" href="#/new-keyspace">＋ Créer</a></div><div id="kslist"></div></div>
      <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">Activité récente</h2><a class="btn sm ghost" href="#/history">Tout voir →</a></div><div id="activity"></div></div>
    </div>
  </div>`;

  let nodeInfo = null;
  const draw = (c) => {
    const up = c.hosts.filter((h) => h.up).length;
    const ks = state.keyspaces.filter((k) => !k.system);
    $('#stats', el).innerHTML = [
      [`${up}<small>/${c.hosts.length}</small>`, 'Nœuds opérationnels', up === c.hosts.length ? 'rgba(61,220,151,.22)' : 'rgba(255,93,115,.25)'],
      [ks.length, 'Keyspaces utilisateur', 'rgba(76,201,240,.2)'],
      [ks.reduce((s, k) => s + k.tables.length, 0), 'Tables', 'rgba(157,123,255,.22)'],
      [`${esc(c.release_version)}`, `Cassandra · CQL ${esc(c.cql_version)} · protocole v${esc(c.native_protocol_version)}`, 'rgba(255,181,71,.2)'],
    ].map(([v, l, g]) => `<div class="card stat" style="--glow:${g}"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('');
    $('#ring', el).innerHTML = ringSVG(c.hosts, { size: 440 });
    $('#nodes', el).innerHTML = c.hosts.map((h) => {
      const st = nodeInfo?.status.find((s) => s.rack === h.rack);
      const info = nodeInfo?.info?.[h.container];
      return `<div class="node-card ${h.up ? '' : 'down'}" style="--c:${NODE_COLORS[h.rack]}">
        <div class="ico">${nodeLabel(h.rack)}</div>
        <div><div class="nm">${esc(h.container || h.address)} <span class="badge ${h.up ? 'ok' : 'err'}">${h.up ? 'UP' : 'DOWN'}</span></div>
          <div class="meta">${esc(h.address)} · ${esc(h.datacenter)}/${esc(h.rack)} · ${h.tokens.length} tokens</div>
          <div class="kpis"><span>Charge <b>${esc(st?.load || info?.load || '—')}</b></span><span>Possède <b>${esc(st?.owns || '—')}</b></span><span>Heap <b>${esc(info?.heap?.split('/')[0]?.trim() || '—')}</b> Mo</span><span>Uptime <b>${uptime(info?.uptime)}</b></span></div></div>
        <span class="dot ${h.up ? 'up' : 'down'}"></span></div>`;
    }).join('');
    $('#kslist', el).innerHTML = ks.length ? `<div class="table-wrap"><table class="data"><tr><th>Keyspace</th><th>Stratégie</th><th>RF</th><th>Tables</th></tr>
      ${ks.map((k) => `<tr><td><a href="#/ks/${esc(k.name)}"><b>${esc(k.name)}</b></a></td><td>${esc(strategyOf(k.replication))}</td>
      <td><span class="rf-dots">${'<i></i>'.repeat(Math.min(+rfOf(k.replication) || 0, 6))}</span> ${rfOf(k.replication)}</td><td>${k.tables.length}</td></tr>`).join('')}</table></div>`
      : '<div class="empty">Aucun keyspace utilisateur</div>';
  };
  draw(c);
  const refreshNodes = async () => { try { nodeInfo = await api('/nodes'); $('#nodetool-src', el).textContent = nodeInfo.statusFrom ? `Métriques : nodetool status / info (via ${nodeInfo.statusFrom})` : ''; draw(state.cluster || c); } catch {} };
  const refreshActivity = async () => {
    const h = await api('/history');
    $('#activity', el).innerHTML = h.length ? `<div class="hist">${h.slice(0, 6).map((e) => `<div class="hist-item" style="grid-template-columns:18px 1fr auto;padding:10px 12px">
      <span class="dot ${e.ok ? 'up' : 'down'}" style="margin-top:6px;animation:none"></span><pre class="cql" style="padding:6px 9px;max-height:64px;overflow:hidden">${hl(e.cql.replace(/\s+/g, ' '))}</pre>
      <div class="hm">${e.ms} ms<br>${ago(e.at)}</div></div>`).join('')}</div>`
      : '<div class="empty"><big>⌁</big>Aucune requête pour le moment.<br><span class="small">Parcourez une table ou créez un keyspace.</span></div>';
  };
  refreshNodes(); refreshActivity();
  const onC = (e) => draw(e.detail);
  window.addEventListener('cluster', onC);
  const t = setInterval(refreshNodes, 6000);
  return () => { window.removeEventListener('cluster', onC); clearInterval(t); };
}
