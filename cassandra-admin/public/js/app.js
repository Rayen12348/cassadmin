import { $, $$, esc, api, state, rfOf, strategyOf } from './core.js';
import { dashboard } from './views/dashboard.js';
import { keyspaceView, createKeyspace } from './views/keyspace.js';
import { tableView } from './views/table.js';
import { createTable } from './views/create-table.js';
import { consoleView } from './views/console.js';
import { labView } from './views/lab.js';
import { historyView } from './views/history.js';

const routes = [
  [/^\/?$/, dashboard, 'dashboard'],
  [/^\/new-keyspace$/, createKeyspace, 'new-keyspace'],
  [/^\/ks\/([^/]+)$/, keyspaceView],
  [/^\/ks\/([^/]+)\/new-table$/, createTable],
  [/^\/ks\/([^/]+)\/t\/([^/]+)(?:\/([a-z]+))?$/, tableView],
  [/^\/console$/, consoleView, 'console'],
  [/^\/lab$/, labView, 'lab'],
  [/^\/history$/, historyView, 'history'],
];

let cleanup = null;
export async function navigate() {
  const hash = decodeURIComponent(location.hash.replace(/^#/, '')) || '/';
  const path = hash.split('?')[0];
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  // conteneur neuf à chaque navigation : les écouteurs de la vue précédente disparaissent avec lui
  const old = $('#view'); const view = old.cloneNode(false); old.replaceWith(view);
  for (const [re, fn, nav] of routes) {
    const m = path.match(re);
    if (!m) continue;
    $$('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.nav === nav));
    highlightTree(m[1], m[2]);
    view.innerHTML = '<div class="skeleton"></div>';
    view.scrollTop = 0; $('.main').scrollTop = 0; window.scrollTo(0, 0); // .main est le conteneur défilant (design « glass »)
    try { cleanup = (await fn(view, ...m.slice(1))) || null; }
    catch (e) { view.innerHTML = `<div class="callout err"><b>Erreur</b> — ${esc(e.message)}${e.info?.hint ? `<br><span class="small">${esc(e.info.hint)}</span>` : ''}</div>`; }
    return;
  }
  view.innerHTML = '<div class="empty"><big>∅</big>Page introuvable</div>';
}

async function loadKeyspaces() {
  state.keyspaces = await api('/keyspaces');
  renderTree();
  return state.keyspaces;
}

function renderTree() {
  const f = $('#tree-filter').value.trim().toLowerCase();
  const open = new Set($$('.tree-ks[open]').map((d) => d.dataset.ks));
  const firstLoad = !$('#tree').children.length;
  $('#tree').innerHTML = state.keyspaces.filter((k) => state.showSystem || !k.system).map((k) => {
    const tables = k.tables.filter((t) => !f || t.name.includes(f) || k.name.includes(f));
    if (f && !tables.length && !k.name.includes(f)) return '';
    const isOpen = f || open.has(k.name) || (firstLoad && !k.system);
    return `<details class="tree-ks ${k.system ? 'system' : ''}" data-ks="${esc(k.name)}" ${isOpen ? 'open' : ''}>
      <summary><a href="#/ks/${esc(k.name)}">${esc(k.name)}</a><span class="count" title="RF ${rfOf(k.replication)} · ${strategyOf(k.replication)}">RF${rfOf(k.replication)} · ${k.tables.length}</span></summary>
      ${tables.map((t) => `<a class="tree-tbl" data-t="${esc(k.name)}.${esc(t.name)}" href="#/ks/${esc(k.name)}/t/${esc(t.name)}">${esc(t.name)}</a>`).join('')}
      ${k.system ? '' : `<a class="tree-new" href="#/ks/${esc(k.name)}/new-table">＋ nouvelle table</a>`}
    </details>`;
  }).join('');
  highlightTree(...(location.hash.match(/#\/ks\/([^/]+)(?:\/t\/([^/]+))?/) || []).slice(1));
}
function highlightTree(ks, t) {
  $$('.tree-ks').forEach((d) => d.classList.toggle('active', d.dataset.ks === ks && !t));
  $$('.tree-tbl').forEach((a) => a.classList.toggle('active', a.dataset.t === `${ks}.${t}`));
  if (ks) { const d = $(`.tree-ks[data-ks="${CSS.escape(ks)}"]`); if (d) d.open = true; }
}

async function pollCluster() {
  try {
    const c = await api('/cluster');
    state.cluster = c;
    const up = c.hosts.filter((h) => h.up).length, n = c.hosts.length;
    $('#cluster-pill').innerHTML = `<span class="dot ${up === n ? 'up' : up ? 'warn' : 'down'}"></span><span>${esc(c.cluster_name)}</span><b>${up}/${n} UP</b>`;
    window.dispatchEvent(new CustomEvent('cluster', { detail: c }));
  } catch {
    $('#cluster-pill').innerHTML = '<span class="dot down"></span><span>Cluster injoignable</span>';
  }
}
async function updateHistCount() {
  try { const h = await (await fetch('/api/history')).json(); $('#hist-count').textContent = h.length || ''; } catch {}
}

// ── Prologue (carton-titre) : une fois par session, clic pour passer ──────
(function prologue() {
  const p = $('#prologue'); if (!p) return;
  const gone = () => p.classList.add('gone');
  let seen = false; try { seen = sessionStorage.getItem('prologue') === '1'; sessionStorage.setItem('prologue', '1'); } catch {}
  if (seen || matchMedia('(prefers-reduced-motion: reduce)').matches) return gone();
  const lift = () => { if (p.classList.contains('lift')) return; p.classList.add('lift'); setTimeout(gone, 1300); };
  p.addEventListener('click', lift); setTimeout(lift, 3400);
})();

// ── Épithètes mythiques (sous-titres) : activables, mémorisées ─────────────
(function mythToggle() {
  const t = $('#myth-toggle'); if (!t) return;
  let on = true; try { on = localStorage.getItem('myth') !== 'off'; } catch {}
  t.checked = on; document.body.classList.toggle('no-myth', !on);
  t.addEventListener('change', () => { document.body.classList.toggle('no-myth', !t.checked); try { localStorage.setItem('myth', t.checked ? 'on' : 'off'); } catch {} });
})();

$('#tree-filter').addEventListener('input', renderTree);
$('#show-system').addEventListener('change', (e) => { state.showSystem = e.target.checked; renderTree(); });
$('#refresh-btn').addEventListener('click', async () => { await loadKeyspaces(); navigate(); });
window.addEventListener('hashchange', navigate);
window.addEventListener('history-changed', updateHistCount);
window.addEventListener('schema-changed', loadKeyspaces);

await pollCluster();
await loadKeyspaces();
navigate();
updateHistCount();
setInterval(pollCluster, 3000);
