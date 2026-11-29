import { $, esc, api, setCrumbs, hl } from '../core.js';

export async function historyView(el) {
  setCrumbs([{ label: 'Journal CQL' }]);
  let filter = 'all';
  const draw = async () => {
    const h = await api('/history');
    const list = h.filter((e) => filter === 'all' || e.source === filter || (filter === 'err' && !e.ok));
    const avg = h.length ? (h.reduce((s, e) => s + e.ms, 0) / h.length).toFixed(1) : 0;
    el.innerHTML = `<div class="fade-in"><div class="page-head"><div><div class="eyebrow">Traçabilité</div><h1>Journal CQL</h1>
      <p>Toutes les requêtes générées par l'interface et exécutées sur le cluster, avec durée, niveau de cohérence et nœud coordinateur.</p></div>
      <div class="actions"><div class="seg">${[['all', 'Tout'], ['ui', 'Interface'], ['console', 'Console'], ['labo', 'Labo'], ['import', 'Import'], ['err', 'Erreurs']].map(([k, l]) => `<button data-f="${k}" class="${k === filter ? 'on' : ''}">${l}</button>`).join('')}</div>
      <button class="btn danger" id="clr">Vider</button></div></div>
      <div class="grid g4" style="margin-bottom:16px">${[[h.length, 'Requêtes'], [h.filter((e) => e.ok).length, 'Succès'], [h.filter((e) => !e.ok).length, 'Erreurs'], [avg + ' ms', 'Latence moyenne']].map(([v, l]) => `<div class="card stat tight"><div class="v" style="font-size:26px">${v}</div><div class="l">${l}</div></div>`).join('')}</div>
      <div class="hist">${list.map((e) => `<div class="hist-item"><span class="dot ${e.ok ? 'up' : 'down'}" style="margin-top:8px;animation:none"></span>
        <div><pre class="cql">${hl(e.cql)}</pre>${e.error ? `<div class="small" style="color:var(--red);margin-top:6px">${esc(e.error.name)} — ${esc(e.error.message)}</div>` : ''}</div>
        <div class="hm">${new Date(e.at).toLocaleTimeString('fr-FR')}<br><b style="color:var(--text)">${e.ms} ms</b><br>${esc(e.consistency || '')}<br>${esc((e.coordinator || '').split(':')[0])}<br><span class="badge">${esc(e.source)}</span></div></div>`).join('') || '<div class="card empty"><big>☰</big>Journal vide</div>'}</div></div>`;
    el.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { filter = b.dataset.f; draw(); }));
    $('#clr', el).onclick = async () => { await fetch('/api/history', { method: 'DELETE' }); draw(); };
  };
  await draw();
}
