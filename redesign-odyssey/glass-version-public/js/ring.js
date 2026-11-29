// Anneau de tokens Murmur3 (−2^63 … 2^63−1) : chaque arc = plage de tokens possédée par un nœud (vnode)
import { NODE_HEX, nodeLabel, esc } from './core.js';

const TWO63 = 2n ** 63n, TWO64 = 2n ** 64n;
export const angleOf = (tok) => Number(((BigInt(tok) + TWO63) * 1000000n) / TWO64) / 1000000 * 360;

function pt(cx, cy, r, deg) { const a = (deg - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; }
function arc(cx, cy, r1, r2, a0, a1) {
  if (a1 < a0) a1 += 360; const large = a1 - a0 > 180 ? 1 : 0;
  const [x0, y0] = pt(cx, cy, r2, a0), [x1, y1] = pt(cx, cy, r2, a1), [x2, y2] = pt(cx, cy, r1, a1), [x3, y3] = pt(cx, cy, r1, a0);
  return `M${x0} ${y0} A${r2} ${r2} 0 ${large} 1 ${x1} ${y1} L${x2} ${y2} A${r1} ${r1} 0 ${large} 0 ${x3} ${y3}Z`;
}

/** hosts: [{rack, up, tokens[]}], options: {token, replicas[racks], partitions:[{token, label}]} */
export function ringSVG(hosts, { token, replicas = [], partitions = [], size = 440 } = {}) {
  const cx = size / 2, cy = size / 2, R = size * 0.42, W = size * 0.075;
  const all = [];
  for (const h of hosts) for (const t of h.tokens || []) all.push({ t, a: angleOf(t), h });
  all.sort((x, y) => x.a - y.a);
  let s = `<svg viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Anneau de tokens">
    <defs><filter id="glow"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <radialGradient id="ringcore" cx="50%" cy="35%" r="70%"><stop offset="0" stop-color="#fff" stop-opacity=".09"/><stop offset="1" stop-color="#fff" stop-opacity=".02"/></radialGradient>
    <linearGradient id="ringrim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".12"/></linearGradient>
    <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#2a1620"/><line x1="0" y1="0" x2="0" y2="6" stroke="#ff5d73" stroke-width="2" opacity=".6"/></pattern></defs>
    <circle cx="${cx}" cy="${cy}" r="${R + W / 2 + 14}" fill="none" stroke="rgba(255,255,255,.16)" stroke-dasharray="2 6"/>
    <circle cx="${cx}" cy="${cy}" r="${R - W / 2 - 12}" fill="url(#ringcore)" stroke="rgba(255,255,255,.14)"/>
    <circle cx="${cx}" cy="${cy}" r="${R - W / 2 - 12}" fill="none" stroke="url(#ringrim)" stroke-width="1.5"/>`;
  all.forEach((x, i) => {
    const prev = all[(i - 1 + all.length) % all.length];
    const col = x.h.up ? NODE_HEX[x.h.rack] || '#888' : 'url(#hatch)';
    const isRep = replicas.length && replicas.includes(x.h.rack);
    const op = replicas.length ? (isRep ? 1 : 0.25) : 0.92;
    // écart angulaire réel (sens horaire) ; la marge visuelle ne doit jamais dépasser l'arc lui-même,
    // sinon deux tokens très proches (< 0,7°) produisaient un arc de ~360° qui recouvrait tout l'anneau
    const span = all.length === 1 ? 360 : (x.a - prev.a + 360) % 360; if (span <= 0) return;
    const pad = Math.min(0.35, span / 4);
    s += `<path class="ring-arc" d="${arc(cx, cy, R - W / 2, R + W / 2, prev.a + pad, prev.a + span - pad)}" fill="${col}" opacity="${op}"><title>${esc(nodeLabel(x.h.rack))} · plage (${esc(prev.t)}, ${esc(x.t)}]</title></path>`;
  });
  // tick marks for token boundaries
  for (const x of all) { const [a1, b1] = pt(cx, cy, R + W / 2 + 2, x.a), [a2, b2] = pt(cx, cy, R + W / 2 + 8, x.a); s += `<line x1="${a1}" y1="${b1}" x2="${a2}" y2="${b2}" stroke="rgba(255,255,255,.22)" stroke-width="1"/>`; }
  // partitions
  for (const p of partitions) {
    const a = angleOf(p.token); const owner = all.find((x) => x.a >= a) || all[0];
    const [px, py] = pt(cx, cy, R - W / 2 - 22 - (p.jitter || 0), a);
    s += `<circle cx="${px}" cy="${py}" r="3.6" fill="${NODE_HEX[owner?.h.rack] || '#fff'}" opacity=".95"><title>${esc(p.label)} → token ${esc(p.token)}</title></circle>`;
  }
  // highlighted token
  if (token !== undefined && token !== null) {
    const a = angleOf(token); const [x1, y1] = pt(cx, cy, R - W / 2 - 18, a), [x2, y2] = pt(cx, cy, R + W / 2 + 22, a);
    const [lx, ly] = pt(cx, cy, R + W / 2 + 36, a);
    s += `<line x1="${cx}" y1="${cy}" x2="${x2}" y2="${y2}" stroke="#fff" stroke-width="2" stroke-dasharray="4 4" opacity=".8"/>
      <circle cx="${x2}" cy="${y2}" r="7" fill="#fff" filter="url(#glow)"/><circle cx="${x1}" cy="${y1}" r="4" fill="#fff"/>
      <text x="${lx}" y="${ly}" fill="#fff" font-size="12" font-family="JetBrains Mono" text-anchor="middle" dominant-baseline="middle">⬤ partition</text>`;
  }
  // centre
  const up = hosts.filter((h) => h.up).length;
  s += `<text x="${cx}" y="${cy - 14}" text-anchor="middle" fill="#f1f4ff" font-size="${size * 0.075}" font-weight="800" font-family="Plus Jakarta Sans, Inter">${up}/${hosts.length}</text>
    <text x="${cx}" y="${cy + 12}" text-anchor="middle" fill="#a3aed6" font-size="${size * 0.03}" font-family="Inter">nœuds actifs</text>
    <text x="${cx}" y="${cy + 30}" text-anchor="middle" fill="#5d6a97" font-size="${size * 0.026}" font-family="JetBrains Mono">${all.length} vnodes · Murmur3</text>`;
  // labels: 0 and ±2^63
  const [tx, ty] = pt(cx, cy, R + W / 2 + 26, 0);
  s += `<text x="${tx}" y="${ty}" text-anchor="middle" fill="#5d6a97" font-size="10.5" font-family="JetBrains Mono">−2⁶³ | 2⁶³−1</text>`;
  const [bx, by] = pt(cx, cy, R + W / 2 + 26, 180);
  s += `<text x="${bx}" y="${by}" text-anchor="middle" fill="#5d6a97" font-size="10.5" font-family="JetBrains Mono">0</text>`;
  return s + '</svg>';
}
