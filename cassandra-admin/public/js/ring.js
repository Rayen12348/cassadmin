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
    <radialGradient id="ringcore" cx="50%" cy="40%" r="65%"><stop offset="0" stop-color="#f9f1de"/><stop offset="1" stop-color="#e6d4b0"/></radialGradient>
    <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#e9d6bd"/><line x1="0" y1="0" x2="0" y2="6" stroke="#a3261c" stroke-width="2" opacity=".7"/></pattern></defs>
    <circle cx="${cx}" cy="${cy}" r="${R + W / 2 + 14}" fill="none" stroke="#2a1f17" stroke-opacity=".55" stroke-width="5" stroke-dasharray="7 5"/>
    <circle cx="${cx}" cy="${cy}" r="${R + W / 2 + 10}" fill="none" stroke="#2a1f17" stroke-opacity=".55" stroke-width="1"/>
    <circle cx="${cx}" cy="${cy}" r="${R - W / 2 - 12}" fill="url(#ringcore)" stroke="#2a1f17" stroke-opacity=".45"/>
    <circle cx="${cx}" cy="${cy}" r="${R - W / 2 - 12}" fill="none" stroke="#2a1f17" stroke-opacity=".2" stroke-width="1" transform="scale(.94)" transform-origin="${cx} ${cy}"/>`;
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
  for (const x of all) { const [a1, b1] = pt(cx, cy, R + W / 2 + 2, x.a), [a2, b2] = pt(cx, cy, R + W / 2 + 8, x.a); s += `<line x1="${a1}" y1="${b1}" x2="${a2}" y2="${b2}" stroke="#2a1f17" stroke-opacity=".35" stroke-width="1"/>`; }
  // partitions
  for (const p of partitions) {
    const a = angleOf(p.token); const owner = all.find((x) => x.a >= a) || all[0];
    const [px, py] = pt(cx, cy, R - W / 2 - 22 - (p.jitter || 0), a);
    s += `<circle cx="${px}" cy="${py}" r="3.8" fill="${NODE_HEX[owner?.h.rack] || '#1c1511'}" stroke="#f9f1de" stroke-width="1.2"><title>${esc(p.label)} → token ${esc(p.token)}</title></circle>`;
  }
  // highlighted token
  if (token !== undefined && token !== null) {
    const a = angleOf(token); const [x1, y1] = pt(cx, cy, R - W / 2 - 18, a), [x2, y2] = pt(cx, cy, R + W / 2 + 22, a);
    const [lx, ly] = pt(cx, cy, R + W / 2 + 36, a);
    s += `<line x1="${cx}" y1="${cy}" x2="${x2}" y2="${y2}" stroke="#1c1511" stroke-width="2" stroke-dasharray="4 4" opacity=".85"/>
      <circle cx="${x2}" cy="${y2}" r="7" fill="#1c1511" stroke="#f9f1de" stroke-width="2"/><circle cx="${x1}" cy="${y1}" r="4" fill="#1c1511"/>
      <text x="${lx}" y="${ly}" fill="#1c1511" font-size="14" font-style="italic" font-family="EB Garamond, Georgia, serif" text-anchor="middle" dominant-baseline="middle">partition</text>`;
  }
  // centre : ΙΛΙΟΝ (Troie) — la cité que gardent les nœuds
  const up = hosts.filter((h) => h.up).length;
  s += `<text x="${cx}" y="${cy - size * 0.085}" text-anchor="middle" fill="#8a3a1a" font-size="${size * 0.036}" letter-spacing="${size * 0.012}" font-family="EB Garamond, Georgia, serif">ΙΛΙΟΝ</text>
    <line x1="${cx - size * 0.06}" x2="${cx + size * 0.06}" y1="${cy - size * 0.062}" y2="${cy - size * 0.062}" stroke="#8a3a1a" stroke-opacity=".5"/>
    <text x="${cx}" y="${cy + size * 0.035}" text-anchor="middle" fill="#241a13" font-size="${size * 0.105}" font-weight="500" font-family="EB Garamond, Georgia, serif">${up}/${hosts.length}</text>
    <text x="${cx}" y="${cy + size * 0.085}" text-anchor="middle" fill="#4b3a2b" font-size="${size * 0.034}" font-style="italic" font-family="EB Garamond, Georgia, serif">nœuds debout</text>
    <text x="${cx}" y="${cy + size * 0.125}" text-anchor="middle" fill="#85725a" font-size="${size * 0.024}" font-family="JetBrains Mono">${all.length} vnodes · Murmur3</text>`;
  // labels: 0 and ±2^63
  const [tx, ty] = pt(cx, cy, R + W / 2 + 26, 0);
  s += `<text x="${tx}" y="${ty}" text-anchor="middle" fill="#85725a" font-size="10.5" font-family="JetBrains Mono">−2⁶³ | 2⁶³−1</text>`;
  const [bx, by] = pt(cx, cy, R + W / 2 + 26, 180);
  s += `<text x="${bx}" y="${by}" text-anchor="middle" fill="#85725a" font-size="10.5" font-family="JetBrains Mono">0</text>`;
  return s + '</svg>';
}
