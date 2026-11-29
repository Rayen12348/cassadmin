// Champs de formulaire typés : chaque type CQL a son widget (aucune saisie de CQL)
import { $, $$, esc } from './core.js';

export const PRIMS = ['text', 'int', 'bigint', 'smallint', 'tinyint', 'varint', 'float', 'double', 'decimal', 'boolean', 'uuid', 'timeuuid', 'timestamp', 'date', 'time', 'duration', 'inet', 'blob', 'ascii', 'counter'];

// ── Sélecteur de type (primitif ou collection) ───────────────────────────
export function typePicker(value = 'text') {
  const m = value.match(/^(frozen<)?(list|set|map)<(.+?)(?:,\s*(.+))?>>?$/);
  const cont = m ? (m[1] ? 'frozen ' : '') + m[2] : '', a = m ? m[3] : value, b = m?.[4] || 'text';
  const opts = (sel, excl = []) => PRIMS.filter((p) => !excl.includes(p)).map((p) => `<option ${p === sel ? 'selected' : ''}>${p}</option>`).join('');
  return `<span class="typepick inwrap" style="gap:4px">
    <select class="tp-c" style="flex:0 0 92px">${['', 'list', 'set', 'map', 'frozen list', 'frozen set'].map((c) => `<option value="${c}" ${c === cont ? 'selected' : ''}>${c || 'simple'}</option>`).join('')}</select>
    <select class="tp-a">${opts(a)}</select>
    <select class="tp-b" ${cont === 'map' ? '' : 'hidden'}>${opts(b, ['counter'])}</select></span>`;
}
export function readType(el) {
  const c = $('.tp-c', el).value, a = $('.tp-a', el).value, b = $('.tp-b', el).value;
  if (!c) return a;
  if (c === 'map') return `map<${a}, ${b}>`;
  if (c.startsWith('frozen')) return `frozen<${c.split(' ')[1]}<${a}>>`;
  return `${c}<${a}>`;
}
document.addEventListener('change', (e) => {
  if (!e.target.matches('.tp-c')) return;
  const tp = e.target.closest('.typepick'); $('.tp-b', tp).hidden = e.target.value !== 'map';
});

// ── Champ de saisie par type de colonne ─────────────────────────────────
const toLocalDT = (iso) => { if (!iso) return ''; const d = new Date(iso); if (isNaN(d)) return ''; const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
export function base(type) { return type.replace(/^frozen<(.*)>$/, '$1'); }
export function fieldFor(col, value, { locked } = {}) {
  const t = base(col.type); const dis = locked ? 'disabled' : '';
  const v = value === null || value === undefined ? '' : value;
  let inner;
  const cm = t.match(/^(list|set)<(.+)>$/), mm = t.match(/^map<(.+)>$/);
  if (cm) {
    const items = Array.isArray(v) ? v : [];
    inner = `<div class="chips" data-w="chips">${items.map((x) => `<span>${esc(x)}<button type="button">✕</button></span>`).join('')}<input placeholder="Ajouter une valeur (${esc(cm[2])}) puis Entrée" ${dis}></div>`;
  } else if (mm) {
    const entries = v && typeof v === 'object' ? Object.entries(v) : [];
    inner = `<div data-w="map"><div class="kvs">${entries.map(([k, x]) => kvRow(k, x)).join('')}</div><button type="button" class="btn sm ghost" data-addkv>＋ clé / valeur</button></div>`;
  } else switch (t) {
    case 'boolean': inner = `<select data-w="plain" ${dis}><option value="">— null —</option><option ${v === true ? 'selected' : ''}>true</option><option ${v === false ? 'selected' : ''}>false</option></select>`; break;
    case 'int': case 'smallint': case 'tinyint': case 'float': case 'double': case 'decimal': case 'counter':
      inner = `<input data-w="plain" type="number" step="any" value="${esc(v)}" ${dis} placeholder="${t === 'counter' ? 'incrément (ex : 1)' : t}">`; break;
    case 'timestamp': inner = `<div class="inwrap"><input data-w="dt" type="datetime-local" step="1" value="${esc(toLocalDT(v))}" ${dis}><button type="button" class="btn sm" data-now ${dis}>Maintenant</button></div>`; break;
    case 'date': inner = `<input data-w="plain" type="date" value="${esc(v)}" ${dis}>`; break;
    case 'time': inner = `<input data-w="plain" type="time" step="1" value="${esc(String(v).slice(0, 8))}" ${dis}>`; break;
    case 'uuid': inner = `<div class="inwrap"><input data-w="plain" value="${esc(v)}" placeholder="xxxxxxxx-xxxx-4xxx-…" ${dis} class="mono"><button type="button" class="btn sm" data-uuid ${dis}>Générer</button></div>`; break;
    case 'timeuuid': inner = `<div class="inwrap"><input data-w="plain" value="${esc(v)}" placeholder="now()" ${dis} class="mono"><button type="button" class="btn sm" data-tuuid ${dis}>now()</button></div>`; break;
    case 'blob': inner = `<input data-w="plain" value="${esc(v)}" placeholder="0xCAFEBABE" class="mono" ${dis}>`; break;
    case 'text': case 'varchar': case 'ascii': inner = `<input data-w="plain" value="${esc(v)}" ${dis}>`; break;
    default: inner = `<input data-w="plain" value="${esc(typeof v === 'object' ? JSON.stringify(v) : v)}" class="mono" placeholder="${esc(t)}" ${dis}>`;
  }
  const badge = col.kind === 'partition_key' ? '<span class="badge pk">clé de partition</span>' : col.kind === 'clustering' ? '<span class="badge ck">clustering</span>' : col.kind === 'static' ? '<span class="badge st">static</span>' : '';
  return `<div class="colfield" data-col="${esc(col.name)}" data-type="${esc(col.type)}"><div class="lbl">${esc(col.name)}<span class="ty">${esc(col.type)}</span>${badge}</div><div>${inner}</div></div>`;
}
const kvRow = (k = '', v = '') => `<div class="kv"><input class="k" placeholder="clé" value="${esc(k)}"><input class="v" placeholder="valeur" value="${esc(v)}"><button type="button" class="btn sm ghost" data-delkv>✕</button></div>`;

export function wireFields(root) {
  root.addEventListener('click', (e) => {
    const t = e.target;
    if (t.matches('[data-now]')) { t.previousElementSibling.value = toLocalDT(new Date().toISOString()); fire(t); }
    if (t.matches('[data-uuid]')) { t.previousElementSibling.value = crypto.randomUUID(); fire(t); }
    if (t.matches('[data-tuuid]')) { t.previousElementSibling.value = 'now()'; fire(t); }
    if (t.matches('[data-addkv]')) { t.previousElementSibling.insertAdjacentHTML('beforeend', kvRow()); }
    if (t.matches('[data-delkv]')) { t.parentElement.remove(); fire(root); }
    if (t.matches('.chips span button')) { t.parentElement.remove(); fire(root); }
    if (t.matches('.chips')) $('input', t)?.focus();
  });
  root.addEventListener('keydown', (e) => {
    if (e.target.matches('.chips input') && (e.key === 'Enter' || e.key === ',') && e.target.value.trim()) {
      e.preventDefault(); e.target.insertAdjacentHTML('beforebegin', `<span>${esc(e.target.value.trim())}<button type="button">✕</button></span>`); e.target.value = ''; fire(e.target);
    }
  });
}
const fire = (el) => el.dispatchEvent(new Event('input', { bubbles: true }));

/** Lit le formulaire → { colonne: valeur } ; les champs vides sont omis */
export function readFields(root, { includeEmpty = false } = {}) {
  const out = {};
  for (const f of $$('[data-col]', root)) {
    const name = f.dataset.col; const w = $('[data-w]', f);
    if (!w || $('input:disabled, select:disabled', f)) continue;
    let v;
    if (w.dataset.w === 'chips') {
      const items = $$('span', w).map((s) => s.firstChild.textContent);
      const pending = $('input', w).value.trim(); if (pending) items.push(pending);
      v = items.length ? items : undefined;
    } else if (w.dataset.w === 'map') {
      const o = {}; $$('.kv', w).forEach((r) => { const k = $('.k', r).value.trim(); if (k) o[k] = $('.v', r).value; });
      v = Object.keys(o).length ? o : undefined;
    } else if (w.dataset.w === 'dt') v = w.value ? new Date(w.value).toISOString() : undefined;
    else v = w.value === '' ? undefined : w.value;
    if (v === undefined && includeEmpty) v = null;
    if (v !== undefined) out[name] = v;
  }
  return out;
}

// ── Aperçu CQL côté client ──────────────────────────────────────────────
export function cqlLit(type, v) {
  if (v === null || v === undefined) return 'null';
  const t = base(type);
  if (/^list</.test(t)) return `[${v.map((x) => cqlLit(t.slice(5, -1), x)).join(', ')}]`;
  if (/^set</.test(t)) return `{${v.map((x) => cqlLit(t.slice(4, -1), x)).join(', ')}}`;
  if (/^map</.test(t)) { const [kt, vt] = t.slice(4, -1).split(/,\s*/); return `{${Object.entries(v).map(([k, x]) => `${cqlLit(kt, k)}: ${cqlLit(vt, x)}`).join(', ')}}`; }
  if (['int', 'bigint', 'smallint', 'tinyint', 'varint', 'float', 'double', 'decimal', 'counter', 'boolean', 'uuid'].includes(t)) return String(v);
  if (t === 'timeuuid') return v === 'now()' ? 'now()' : String(v);
  if (t === 'blob') return String(v);
  return `'${String(v).replace(/'/g, "''")}'`;
}

// ── CSV ─────────────────────────────────────────────────────────────────
export function parseCSV(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const [head, ...rest] = rows.filter((r) => r.some((x) => x !== ''));
  return rest.map((r) => Object.fromEntries(head.map((h, i) => {
    let v = r[i] ?? ''; if (/^[\[{]/.test(v)) { try { v = JSON.parse(v); } catch {} } return [h.trim(), v];
  })));
}
