// The lab bench: a wooden table around the breadboard with six slots in front of it for bulky parts (transformers, speakers).
// Bench parts are ordinary chips whose pins are terminals on the table: hole id "b:<slot>:<pin index>".
import { COMPONENTS } from './components';

export const TM = 70, TT = 40;            // table showing left/right of the board, and above it
export const GAP = 36, SLOT_COLS = 3, SLOT_ROWS = 2, SLOT_H = 138, BOTTOM = 26;
export const SLOTS = SLOT_COLS * SLOT_ROWS;
export const viewBox = (W: number, H: number) => ({ x: -TM, y: -TT, w: W + 2 * TM, h: TT + H + GAP + SLOT_ROWS * SLOT_H + BOTTOM });

/** Rectangle of bench slot s (0-5), left to right then front row. */
export function slotRect(W: number, H: number, s: number) {
  const sw = W / SLOT_COLS;
  return { x: (s % SLOT_COLS) * sw + 6, y: H + GAP + Math.floor(s / SLOT_COLS) * SLOT_H, w: sw - 12, h: SLOT_H - 10 };
}
export const isBenchHole = (h: string) => h.startsWith('b:');
export const isBenchRef = (ref: string) => !!COMPONENTS[ref]?.bench;
export const benchSlot = (id: string) => +id.split(':')[1];
export const benchPin = (id: string) => +id.split(':')[2];

/** Where terminal i of a part sits in its slot: transformers have the primary on the left and the secondary on the right; a speaker has its two posts at the bottom. */
export function postXY(ref: string, slot: number, i: number, W: number, H: number): [number, number] {
  const r = slotRect(W, H, slot), t = COMPONENTS[ref].model.type;
  if (t === 'transformer') {
    const n = COMPONENTS[ref].pins.length, sec = n - 2; // pins: P1 P2 then the secondary pins
    if (i < 2) return [r.x + 20, r.y + r.h * (i ? 0.72 : 0.3)];
    const j = i - 2, ys = sec === 3 ? [0.2, 0.5, 0.8] : [0.3, 0.72];
    return [r.x + r.w - 20, r.y + r.h * ys[j]];
  }
  return [r.x + r.w / 2 + (i ? 26 : -26), r.y + r.h - 16];
}

export interface Ctx { add: (n: string, at: Record<string, string | number>, p?: Element) => Element; fx: boolean; W: number; H: number }

export const DEFS = `<pattern id="bn-lam" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#9aa0a8"/><rect width="1.3" height="4" fill="#6b7179"/></pattern>`
  + `<pattern id="bn-wind" width="3.2" height="3.2" patternUnits="userSpaceOnUse"><rect width="3.2" height="3.2" fill="#c8793a"/><rect width="3.2" height="1.1" fill="#8d4a1c"/></pattern>`
  + `<linearGradient id="bn-steel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d5d9de"/><stop offset=".5" stop-color="#8f959d"/><stop offset="1" stop-color="#5d636b"/></linearGradient>`
  + `<radialGradient id="bn-cone" cx=".42" cy=".38" r=".7"><stop offset="0" stop-color="#6a6e75"/><stop offset=".6" stop-color="#2b2e33"/><stop offset="1" stop-color="#111316"/></radialGradient>`
  + `<radialGradient id="bn-vig" cx=".5" cy=".45" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".38"/></radialGradient>`
  + `<linearGradient id="bn-edge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9a86e"/><stop offset="1" stop-color="#6e4723"/></linearGradient>`
  + `<filter id="bn-wood" filterUnits="userSpaceOnUse" x="-200" y="-200" width="1400" height="1200"><feTurbulence type="fractalNoise" baseFrequency="0.006 0.22" numOctaves="3" seed="7" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 .32  0 0 0 0 .19  0 0 0 0 .08  1.5 0 0 0 -.5"/></filter>`
  + `<filter id="bn-board-sh" filterUnits="userSpaceOnUse" x="-120" y="-100" width="1000" height="700"><feDropShadow dx="0" dy="10" stdDeviation="9" flood-color="#2a1608" flood-opacity=".55"/></filter>`;

/** The table, the rubber mat the bench slots sit on, and the slot outlines. Drawn once, under everything else. Returns the slot hit areas. */
export function drawTable(c: Ctx, parent: Element): SVGElement[] {
  const { add, W, H } = c, v = viewBox(W, H);
  add('rect', { x: v.x, y: v.y, width: v.w, height: v.h, fill: '#b58552' }, parent);
  for (let y = v.y + 62; y < v.y + v.h; y += 62) add('line', { x1: v.x, x2: v.x + v.w, y1: y, y2: y, stroke: '#6e4723', 'stroke-opacity': 0.45, 'stroke-width': 1.4 }, parent); // plank seams
  add('rect', { x: v.x, y: v.y, width: v.w, height: v.h, filter: 'url(#bn-wood)', class: 'fxonly', 'pointer-events': 'none' }, parent);
  add('rect', { x: v.x, y: v.y, width: v.w, height: v.h, fill: 'url(#bn-vig)', class: 'fxonly', 'pointer-events': 'none' }, parent);
  add('rect', { x: v.x, y: v.y + v.h - 10, width: v.w, height: 10, fill: 'url(#bn-edge)', class: 'fxonly', 'pointer-events': 'none' }, parent); // front edge of the table
  // the breadboard's shadow on the table (the board itself is drawn by main.ts)
  add('rect', { x: 4, y: 4, width: W - 8, height: H - 8, rx: 10, fill: '#000', class: 'bn-boardsh', 'pointer-events': 'none' }, parent);
  // rubber bench mat
  const top = H + GAP - 10, mh = SLOT_ROWS * SLOT_H + 8;
  add('rect', { x: -10, y: top, width: W + 20, height: mh, rx: 12, fill: '#243238', stroke: '#162125', 'stroke-width': 2, 'pointer-events': 'none' }, parent);
  for (let x = 0; x <= W; x += 22) add('line', { x1: x, x2: x, y1: top + 6, y2: top + mh - 6, stroke: '#fff', 'stroke-opacity': 0.045, 'pointer-events': 'none' }, parent);
  for (let y = top + 10; y < top + mh - 6; y += 22) add('line', { x1: -4, x2: W + 4, y1: y, y2: y, stroke: '#fff', 'stroke-opacity': 0.045, 'pointer-events': 'none' }, parent);
  const t = add('text', { x: W / 2, y: top + mh + 15, 'text-anchor': 'middle', 'font-size': 10, fill: '#f4e4c8', 'fill-opacity': 0.85, 'letter-spacing': 3, 'font-family': 'Arial', 'pointer-events': 'none' }, parent); t.textContent = 'LAB BENCH';
  const hits: SVGElement[] = [];
  for (let s = 0; s < SLOTS; s++) {
    const r = slotRect(W, H, s);
    add('rect', { x: r.x, y: r.y, width: r.w, height: r.h, rx: 8, fill: 'none', stroke: '#9fb4bd', 'stroke-opacity': 0.4, 'stroke-width': 1.3, 'stroke-dasharray': '5 5', 'pointer-events': 'none' }, parent);
    const n = add('text', { x: r.x + 8, y: r.y + 14, 'font-size': 9, fill: '#9fb4bd', 'fill-opacity': 0.7, 'font-family': 'Arial', 'pointer-events': 'none' }, parent); n.textContent = `Slot ${s + 1}`;
    hits.push(add('rect', { x: r.x, y: r.y, width: r.w, height: r.h, rx: 8, fill: 'transparent', class: 'bn-slot', 'data-slot': s }, parent) as SVGElement);
  }
  return hits;
}

const POST: Record<string, string> = { P1: '#8b5a2b', P2: '#2a64c5', S1: '#d62828', S2: '#1c1c1c', CT: '#e8e0d0', 'SP+': '#d62828', 'SP−': '#1c1c1c' };

/** One bench part. `level` (0-1) is how hard a speaker is being driven; returns the body (for select / erase) and the terminal hit circles. */
export function drawBenchPart(c: Ctx, parent: Element, ref: string, pins: string[], level: number, selected: boolean) {
  const { add, fx, W, H } = c, d = COMPONENTS[ref], slot = benchSlot(pins[0]), r = slotRect(W, H, slot), cx = r.x + r.w / 2, t = d.model.type;
  const g = add('g', {}, parent);
  const body = add('rect', { x: r.x + 2, y: r.y + 2, width: r.w - 4, height: r.h - 4, rx: 9, fill: selected ? 'rgba(47,129,247,.16)' : 'rgba(255,255,255,.03)', stroke: selected ? '#2f81f7' : 'none', 'stroke-width': 2.5 }, g) as SVGElement;
  const posts = pins.map((id, i) => ({ id, name: d.pins[i].name, xy: postXY(ref, slot, i, W, H) }));
  if (t === 'transformer') {
    const cw = r.w * 0.5, ch = r.h * 0.66, cy = r.y + r.h * 0.2;
    // leads from the coils to the posts, then the iron core and the two copper coils on top
    posts.forEach(p => { const left = p.xy[0] < cx; add('line', { x1: p.xy[0], y1: p.xy[1], x2: left ? cx - cw / 2 + 12 : cx + cw / 2 - 12, y2: cy + ch / 2 + (p.xy[1] - (r.y + r.h / 2)) * 0.25, stroke: POST[p.name] === '#1c1c1c' ? '#444' : POST[p.name] ?? '#d62828', 'stroke-width': 3, 'stroke-linecap': 'round', 'pointer-events': 'none' }, g); });
    add('rect', { x: cx - cw / 2, y: cy, width: cw, height: ch, rx: 3, fill: fx ? 'url(#bn-lam)' : '#8a9099', stroke: '#444a52', 'stroke-width': 1.5, 'pointer-events': 'none' }, g);
    add('rect', { x: cx - cw / 2 + 8, y: cy + 8, width: cw / 2 - 16, height: ch - 16, rx: 4, fill: 'url(#bn-wind)', stroke: '#5b2e10', 'stroke-width': 1.5, 'pointer-events': 'none' }, g);
    add('rect', { x: cx + 8, y: cy + 8, width: cw / 2 - 16, height: ch - 16, rx: 4, fill: 'url(#bn-wind)', stroke: '#5b2e10', 'stroke-width': 1.5, 'pointer-events': 'none' }, g);
    if (fx) { add('rect', { x: cx - cw / 2, y: cy, width: cw, height: ch * 0.22, rx: 3, fill: '#fff', 'fill-opacity': 0.18, 'pointer-events': 'none' }, g); }
    const m = d.model as { turns: number }, vout = Math.round(+ref.replace(/^TRF\d+-(\d+).*/, '$1')) || 0, vin = Math.round(vout * m.turns);
    add('rect', { x: cx - 42, y: r.y + r.h - 26, width: 84, height: 18, rx: 3, fill: '#f0e9d6', stroke: '#8b8168', 'pointer-events': 'none' }, g);
    add('text', { x: cx, y: r.y + r.h - 18, 'text-anchor': 'middle', 'font-size': 8, 'font-weight': 'bold', fill: '#222', 'font-family': 'Arial', 'pointer-events': 'none' }, g).textContent = ref;
    add('text', { x: cx, y: r.y + r.h - 11, 'text-anchor': 'middle', 'font-size': 7, fill: '#333', 'font-family': 'Arial', 'pointer-events': 'none' }, g).textContent = `${vin} V AC → ${ref.includes('CT') ? `${vout}-0-${vout}` : vout} V AC`;
  } else { // speaker
    const cy = r.y + r.h * 0.43, R = Math.min(r.w, r.h) * 0.3;
    add('rect', { x: cx - R - 10, y: cy - R - 10, width: 2 * R + 20, height: 2 * R + 20, rx: 10, fill: '#33373d', stroke: '#15171a', 'stroke-width': 2, 'pointer-events': 'none' }, g);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sy]) => add('circle', { cx: cx + sx * (R + 3), cy: cy + sy * (R + 3), r: 2.4, fill: fx ? 'url(#fx-pin)' : '#bbb', 'pointer-events': 'none' }, g));
    add('circle', { cx, cy, r: R, fill: '#0e0f11', 'pointer-events': 'none' }, g);
    const cone = add('g', { class: level > 0.02 ? 'bn-vib' : '' }, g);
    add('circle', { cx, cy, r: R - 6, fill: fx ? 'url(#bn-cone)' : '#2b2e33', 'pointer-events': 'none' }, cone);
    for (const f of [0.78, 0.55]) add('circle', { cx, cy, r: (R - 6) * f, fill: 'none', stroke: '#fff', 'stroke-opacity': 0.12, 'stroke-width': 1.2, 'pointer-events': 'none' }, cone);
    add('circle', { cx, cy, r: R * 0.28, fill: '#17181b', stroke: '#444', 'pointer-events': 'none' }, cone);
    if (fx) add('ellipse', { cx: cx - R * 0.28, cy: cy - R * 0.36, rx: R * 0.3, ry: R * 0.14, fill: '#fff', 'fill-opacity': 0.14, 'pointer-events': 'none' }, cone);
    for (let k = 1; k <= 3; k++) if (level * 3 > k - 0.8) add('path', { d: `M${cx + R + 12 + k * 8} ${cy - 6 - k * 5} q${6 + k * 2} ${6 + k * 5} 0 ${12 + k * 10}`, fill: 'none', stroke: '#f4e4c8', 'stroke-width': 2.2, 'stroke-linecap': 'round', opacity: Math.min(1, level * 1.4) * (1 - (k - 1) * 0.22), 'pointer-events': 'none' }, g);
    add('text', { x: r.x + r.w - 8, y: r.y + 14, 'text-anchor': 'end', 'font-size': 8, fill: '#c8d4da', 'fill-opacity': 0.8, 'font-family': 'Arial', 'pointer-events': 'none' }, g).textContent = d.subtype;
  }
  const hits = posts.map(p => {
    const [x, y] = p.xy;
    add('circle', { cx: x, cy: y, r: 8.6, fill: fx ? 'url(#fx-pin)' : '#bbb', stroke: '#555', 'stroke-width': 1, 'pointer-events': 'none' }, g);
    add('circle', { cx: x, cy: y, r: 5.4, fill: POST[p.name] ?? '#d62828', stroke: 'rgba(0,0,0,.45)', 'pointer-events': 'none' }, g);
    add('line', { x1: x - 3.2, y1: y, x2: x + 3.2, y2: y, stroke: 'rgba(255,255,255,.55)', 'stroke-width': 1, 'pointer-events': 'none' }, g);
    add('text', { x, y: y + (t === 'transformer' ? -12 : 17), 'text-anchor': 'middle', 'font-size': 8.5, 'font-weight': 'bold', fill: '#f4e4c8', stroke: 'rgba(0,0,0,.55)', 'stroke-width': 2.4, 'paint-order': 'stroke', 'font-family': 'Arial', 'pointer-events': 'none' }, g).textContent = p.name;
    return { id: p.id, el: add('circle', { cx: x, cy: y, r: 13, fill: 'transparent', style: 'cursor:pointer', 'pointer-events': 'all' }, g) as SVGElement };
  });
  return { body, hits, group: g as SVGElement };
}
