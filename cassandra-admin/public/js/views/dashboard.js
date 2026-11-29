import { $, esc, api, state, setCrumbs, hl, rfOf, strategyOf, NODE_COLORS, nodeLabel, uptime, ago } from '../core.js';
import { ringSVG } from '../ring.js';

// Image du tondo : déposez une céramique à figures rouges dans public/img/ sous l'un de ces noms
const VASE = ['/img/cassandre.jpg', '/img/cassandre.png', '/img/cassandre.webp', '/img/cassandra.jpg', '/img/cassandra.png'];
const NEED = { ONE: 1, TWO: 2, THREE: 3, QUORUM: 2, LOCAL_QUORUM: 2, ALL: 3 };
const RF = 3;

const AMPHORA = `<svg viewBox="0 0 100 100" aria-hidden="true"><g fill="#1c1511">
  <path d="M40 12H60V16H57V27Q73 33 74 50Q75 68 60 80L58 86H63V90H37V86H42L40 80Q25 68 26 50Q27 33 43 27V16H40Z"/>
  <path d="M43 20Q29 20 30 36" fill="none" stroke="#1c1511" stroke-width="3"/><path d="M57 20Q71 20 70 36" fill="none" stroke="#1c1511" stroke-width="3"/></g>
  <path d="M28 44H72M27.5 57H72.5" stroke="#b5532b" stroke-width="1.2"/>
  <path d="M30 50.5H70" stroke="#b5532b" stroke-width="2.4" stroke-dasharray="3 2"/></svg>`;

// Le tondo : double filet + couronne de languettes, comme le médaillon d'une coupe (kylix)
const FRAME = `<svg class="tondo-frame" viewBox="0 0 250 250" aria-hidden="true">
  <circle cx="125" cy="125" r="123" fill="none" stroke="#c8743f" stroke-width="1.5"/>
  <circle cx="125" cy="125" r="114" fill="none" stroke="#c8743f" stroke-width="12" stroke-dasharray="4.2 3.2"/>
  <circle cx="125" cy="125" r="106" fill="none" stroke="#c8743f" stroke-width="1.5"/></svg>`;

/** La voix de Cassandre : ce que deviendront les requêtes au niveau `cl` avec `up` nœuds debout */
export function prophecy(cl, up, total = 3) {
  const need = NEED[cl] ?? 2, dead = total - up, pass = up >= need;
  const g = (n) => `${n} gardien${n > 1 ? 's' : ''}`;
  let text;
  if (up === 0) text = `Ilion n'est plus que cendres. Aucun gardien ne veille : ni ${cl}, ni aucun autre niveau ne sera entendu.`;
  else if (pass && dead === 0) text = `Je vois ${g(up)} debout sur les remparts. ${cl} n'en réclame que ${need} : tes requêtes passeront${need === total ? '… tant qu\'aucun ne tombe' : ''}.`;
  else if (pass) text = `${g(dead)} ${dead > 1 ? 'gisent' : 'gît'} déjà au pied des murs. Mais ${cl} se contente de ${need} : tes requêtes passeront encore.`;
  else text = `Je l'ai vu : ${up === 1 ? 'un seul gardien veille' : `${g(up)} seulement veillent`}, et ${cl} en exige ${need}. Tes requêtes tomberont comme Troie est tombée — et tu ne me croiras pas.`;
  return { need, pass, text };
}

export async function dashboard(el) {
  setCrumbs([{ label: 'Tableau de bord' }]);
  const c = state.cluster || await api('/cluster');
  el.innerHTML = `<div class="fade-in">
    <section class="hero">
      <div>
        <div class="eyebrow">Cluster ${esc(c.cluster_name)} <span class="myth">· Chant premier</span></div>
        <h1>Tableau de bord</h1>
        <p>Cassandre, fille de Priam, voyait l'avenir — et <em>personne ne la croyait</em>. Sa lointaine homonyme, Apache Cassandra, ne compte pas sur la foi :
          elle <b>réplique chaque donnée trois fois</b>, sur trois nœuds, pour que rien ne se perde quand l'un d'eux tombe. Chaque action ici génère la requête CQL correspondante.</p>
        <div class="actions"><a class="btn" href="#/lab">ϟ Simuler une panne</a><a class="btn primary" href="#/new-keyspace">＋ Nouveau keyspace</a></div>
      </div>
      <figure class="tondo">${FRAME}<div class="tondo-img"><img id="vase" alt="Cassandre — céramique à figures rouges" hidden>
        <div class="tondo-ph" id="vase-ph">${AMPHORA}Déposez ici votre vase à figures rouges<code>public/img/cassandre.jpg</code></div></div>
        <figcaption class="myth">Cassandre, figures rouges</figcaption></figure>
    </section>
    <div class="grid g4" id="stats"></div>
    <div class="split" style="margin-top:18px">
      <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:6px"><h2 style="margin:0">Anneau de tokens <span class="myth faint" style="font-style:italic;font-weight:400;font-size:17px">— les murs d'Ilion</span></h2><span class="badge cy">${esc((c.partitioner || '').split('.').pop())}</span></div>
        <p class="small muted" style="margin:0 0 8px">Chaque nœud possède 16 <b>vnodes</b> (plages de tokens). La clé de partition est hachée (Murmur3) en un token qui désigne le nœud responsable ; les répliques suivantes sont prises dans le sens horaire, sur des racks différents.</p>
        <div class="ring-wrap" id="ring"></div></div>
      <div class="stack">
        <div class="card"><h2>Nœuds du cluster <span class="myth faint" style="font-style:italic;font-weight:400;font-size:17px">— les gardiens</span></h2><div class="ring-legend" id="nodes"></div>
          <div class="small faint" style="margin-top:12px" id="nodetool-src"></div></div>
        <div class="card oracle" id="oracle"></div>
      </div>
    </div>
    <div class="split" style="margin-top:18px">
      <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">Keyspaces <span class="myth faint" style="font-style:italic;font-weight:400;font-size:17px">— les cités</span></h2><a class="btn sm" href="#/new-keyspace">＋ Créer</a></div><div id="kslist"></div></div>
      <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">Activité récente</h2><a class="btn sm ghost" href="#/history">Tout voir →</a></div><div id="activity"></div></div>
    </div>
  </div>`;

  // image du tondo : premier fichier trouvé, sinon l'amphore de remplacement reste affichée
  const img = $('#vase', el);
  (function tryNext(i) {
    if (i >= VASE.length) return;
    img.onload = () => { img.hidden = false; $('#vase-ph', el)?.remove(); };
    img.onerror = () => tryNext(i + 1);
    img.src = VASE[i];
  })(0);

  const drawOracle = (cl) => {
    const hosts = cl.hosts; const up = hosts.filter((h) => h.up).length;
    const level = $('#global-cl').value; const p = prophecy(level, up, hosts.length || RF);
    $('#oracle', el).innerHTML = `
      <div class="head"><h2>L'Oracle</h2><span class="myth">ΜΑΝΤΕΙΟΝ</span></div>
      <div class="guards">${hosts.map((h) => `<span class="guard ${h.up ? '' : 'fallen'}" style="--c:${NODE_COLORS[h.rack]}" title="${esc(h.container || h.address)} — ${h.up ? 'debout' : 'tombé'}">${nodeLabel(h.rack)}</span>`).join('')}
        <span class="req">${esc(level)} exige<b>${p.need} / ${RF}</b></span></div>
      <blockquote class="prophecy">${esc(p.text)}<cite>Cassandre, au niveau ${esc(level)} · ${up}/${hosts.length} nœuds debout</cite></blockquote>
      <div class="verdict ${p.pass ? 'pass' : 'fail'}">${p.pass ? 'Elles passeront' : 'Elles tomberont'}</div>
      <div class="oracle-grid">${['ONE', 'QUORUM', 'LOCAL_QUORUM', 'ALL'].map((l) => { const ok = up >= NEED[l];
        return `<div class="${ok ? 'y' : 'n'} ${l === level ? 'cur' : ''}"><span>${ok ? '✓' : '✕'}</span>${l === 'LOCAL_QUORUM' ? 'LOCAL_Q.' : l}</div>`; }).join('')}</div>
      <div class="small faint" style="margin-top:10px">Prophétie pour un keyspace RF ${RF} (ex. <code>labo_pannes</code>) — changez la cohérence en haut à droite.</div>`;
  };

  let nodeInfo = null;
  const draw = (c) => {
    const up = c.hosts.filter((h) => h.up).length;
    const ks = state.keyspaces.filter((k) => !k.system);
    $('#stats', el).innerHTML = [
      [`${up}<small>/${c.hosts.length}</small>`, 'Nœuds opérationnels', 'ΦΥΛΑΚΕΣ · les gardiens'],
      [ks.length, 'Keyspaces utilisateur', 'ΠΟΛΕΙΣ · les cités'],
      [ks.reduce((s, k) => s + k.tables.length, 0), 'Tables', 'ΠΙΝΑΚΕΣ · les tablettes'],
      [`${esc(c.release_version)}`, `Cassandra · CQL ${esc(c.cql_version)} · protocole v${esc(c.native_protocol_version)}`, 'ΕΚΔΟΣΙΣ · l\'édition'],
    ].map(([v, l, gk]) => `<div class="card stat"><div class="v">${v}</div><div class="l">${l}</div><span class="gk myth">${gk}</span></div>`).join('');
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
    drawOracle(c);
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
  const onCL = () => drawOracle(state.cluster || c);
  window.addEventListener('cluster', onC);
  $('#global-cl').addEventListener('change', onCL);
  const t = setInterval(refreshNodes, 6000);
  return () => { window.removeEventListener('cluster', onC); $('#global-cl').removeEventListener('change', onCL); clearInterval(t); };
}
