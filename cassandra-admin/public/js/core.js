// Utilitaires partagés : appels API, échappement, CQL coloré, toasts, modales
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const state = { keyspaces: [], cluster: null, showSystem: false };
export const globalCL = () => $('#global-cl').value;
export const schemaChanged = () => window.dispatchEvent(new CustomEvent('schema-changed'));
export function setCrumbs(parts) {
  $('#crumbs').innerHTML = `<a href="#/">${esc(state.cluster?.cluster_name || 'Cluster')}</a>` +
    parts.map((p, i) => `<span class="sep">/</span>${i === parts.length - 1 ? `<b>${esc(p.label)}</b>` : `<a href="${p.href}">${esc(p.label)}</a>`}`).join('');
}

export async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error?.message || res.statusText); e.info = data.error; e.cql = data.cql; throw e; }
  if (data.cql || data.entry) showCQL(data.entry?.cql || data.cql, data.entry);
  return data;
}

// ── Coloration syntaxique CQL ─────────────────────────────────────────────
const KW = new Set(('SELECT FROM WHERE AND OR INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE KEYSPACE WITH PRIMARY KEY CLUSTERING ORDER BY ASC DESC IF NOT EXISTS ' +
  'USING TTL TIMESTAMP ALLOW FILTERING LIMIT DROP ALTER ADD TRUNCATE INDEX ON IN CONTAINS AS STATIC DESCRIBE USE BEGIN BATCH APPLY GRANT ROLE MATERIALIZED VIEW IS NULL TYPE PER PARTITION DISTINCT JSON').split(' '));
const TY = new Set('text varchar ascii int bigint smallint tinyint varint float double decimal boolean uuid timeuuid timestamp date time inet blob counter duration list set map tuple frozen vector'.split(' '));
const FN = new Set('token writetime ttl now uuid count min max sum avg totimestamp todate dateof'.split(' '));
export function hl(cql) {
  if (!cql) return '';
  const re = /(--[^\n]*)|('(?:[^']|'')*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|("(?:[^"]|"")*")|([\s\S])/g;
  let out = '', m;
  while ((m = re.exec(cql))) {
    if (m[1]) out += `<span class="cm">${esc(m[1])}</span>`;
    else if (m[2]) out += `<span class="str">${esc(m[2])}</span>`;
    else if (m[3]) out += `<span class="num">${m[3]}</span>`;
    else if (m[4]) {
      const w = m[4], u = w.toUpperCase(), l = w.toLowerCase();
      if (KW.has(u)) out += `<span class="kw">${esc(w)}</span>`;
      else if (TY.has(l)) out += `<span class="ty">${esc(w)}</span>`;
      else if (FN.has(l) && cql[re.lastIndex] === '(') out += `<span class="fn">${esc(w)}</span>`;
      else out += esc(w);
    } else out += esc(m[5] || m[6]);
  }
  return out;
}
export const cqlBlock = (cql, copy = true) => `<div class="cql-box"><pre class="cql">${hl(cql)}</pre>${copy ? `<button class="btn sm ghost copy" data-copy="${esc(cql)}">Copier</button>` : ''}</div>`;
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-copy]'); if (!b) return;
  navigator.clipboard?.writeText(b.dataset.copy); b.textContent = 'Copié ✓'; setTimeout(() => (b.textContent = 'Copier'), 1200);
});

export function showCQL(cql, entry) {
  if (!cql) return;
  const strip = $('#cql-strip'); $('#cql-last').innerHTML = hl(cql.replace(/\s+/g, ' '));
  $('#cql-meta').textContent = entry ? `${entry.ms} ms · ${entry.consistency || ''}${entry.coordinator ? ' · coord. ' + entry.coordinator.split(':')[0] : ''}` : 'aperçu';
  strip.classList.remove('flash'); void strip.offsetWidth; strip.classList.add('flash');
  window.dispatchEvent(new CustomEvent('history-changed'));
}

// ── Toasts ────────────────────────────────────────────────────────────────
export function toast(msg, { cql, error, hint } = {}) {
  const t = document.createElement('div');
  t.className = 'toast' + (error ? ' err' : '');
  t.innerHTML = `<div>${error ? '✕ ' : '✓ '}${esc(msg)}</div>${hint ? `<div class="small muted" style="margin-top:4px">${esc(hint)}</div>` : ''}${cql ? `<code>${hl(cql)}</code>` : ''}`;
  $('#toasts').append(t);
  setTimeout(() => { t.style.transition = '.3s'; t.style.opacity = 0; t.style.transform = 'translateX(20px)'; setTimeout(() => t.remove(), 300); }, error ? 7000 : 4200);
}
export const fail = (e) => toast(e.message, { error: true, hint: e.info?.hint, cql: e.cql });

// ── Modales ───────────────────────────────────────────────────────────────
export function modal({ title, body, actions = [], wide }) {
  const root = $('#modal-root');
  const back = document.createElement('div'); back.className = 'modal-back';
  back.innerHTML = `<div class="modal" style="${wide ? 'width:min(1000px,100%)' : ''}"><header><h2>${title}</h2><button class="btn ghost icon" data-x>✕</button></header>
    <div class="body">${body}</div>${actions.length ? `<footer>${actions.map((a, i) => `<button class="btn ${a.cls || ''}" data-a="${i}">${a.label}</button>`).join('')}</footer>` : ''}</div>`;
  const close = () => back.remove();
  back.addEventListener('click', async (e) => {
    if (e.target === back || e.target.closest('[data-x]')) return close();
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = actions[+b.dataset.a];
    if (a.onClick) { b.disabled = true; try { const r = await a.onClick(back); if (r !== false) close(); } catch (err) { fail(err); } finally { b.disabled = false; } }
    else close();
  });
  document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', k); } });
  root.append(back);
  return back;
}
export function confirmDanger({ title, text, typed, cql, label = 'Supprimer', onConfirm }) {
  const m = modal({ title, body: `<p class="muted" style="margin-top:0">${text}</p>${cql ? cqlBlock(cql, false) : ''}
    ${typed ? `<label class="field" style="margin-top:14px">Tapez <code style="color:var(--red)">${esc(typed)}</code> pour confirmer<input id="typed" autocomplete="off"></label>` : ''}`,
    actions: [{ label: 'Annuler', cls: 'ghost' }, { label, cls: 'danger', onClick: async (el) => {
      if (typed && $('#typed', el).value !== typed) { toast('Le nom saisi ne correspond pas', { error: true }); return false; }
      await onConfirm();
    } }] });
  $('#typed', m)?.focus();
}

// ── Formatage ─────────────────────────────────────────────────────────────
export function fmtCell(v, type = '') {
  if (v === null || v === undefined) return { html: 'null', cls: 'null' };
  if (Array.isArray(v)) return { html: v.map((x) => `<span class="chip">${esc(typeof x === 'object' ? JSON.stringify(x) : x)}</span>`).join('') || '[]' };
  if (typeof v === 'object') return { html: Object.entries(v).map(([k, x]) => `<span class="chip">${esc(k)}: ${esc(x)}</span>`).join('') || '{}' };
  if (type === 'timestamp') return { html: esc(String(v).replace('T', ' ').replace(/\.\d+Z$/, 'Z')) };
  return { html: esc(v) };
}
export const fmtBytes = (s) => s;
export const ago = (iso) => { const s = (Date.now() - new Date(iso)) / 1000; if (s < 60) return `il y a ${Math.round(s)} s`; if (s < 3600) return `il y a ${Math.round(s / 60)} min`; return new Date(iso).toLocaleTimeString('fr-FR'); };
export const uptime = (s) => { if (!s) return '—'; const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h} h ${m} min` : `${m} min ${Math.floor(s % 60)} s`; };
export const strategyOf = (rep) => (rep?.class || '').split('.').pop();
export const rfOf = (rep) => { if (!rep) return '?'; if (rep.replication_factor) return +rep.replication_factor; const n = Object.entries(rep).filter(([k]) => k !== 'class').map(([, v]) => +v); return n.reduce((a, b) => a + b, 0) || '?'; };
export const NODE_COLORS = { rack1: 'var(--n1)', rack2: 'var(--n2)', rack3: 'var(--n3)' };
export const NODE_HEX = { rack1: '#b5532b', rack2: '#c3902f', rack3: '#2e5f66' };   // terre cuite · ocre · égée
export const nodeLabel = (rack) => ['Α', 'Β', 'Γ', 'Δ', 'Ε', 'Ζ'][(+String(rack || '').replace(/\D/g, '') || 1) - 1] || 'N' + String(rack || '').replace(/\D/g, '');
