import { COLS, RAIL_HOLES, buildNetlist, type Part } from './breadboard';
import { solve, segCurrents } from './solver';
import { initGraph } from './graph';
import { COMPONENTS, placeHoles, isSimulable } from './components';
import { initICPicker } from './icpicker';
import { initWhatsNew } from './whatsnew';
import { bands } from './fx';
import { DEFS as BENCH_DEFS, viewBox, drawTable, drawBenchPart, postXY, isBenchHole, isBenchRef, benchSlot, benchPin, slotRect, SLOTS } from './bench';
import '@fontsource/barlow/latin-400.css'; import '@fontsource/barlow/latin-500.css'; import '@fontsource/barlow/latin-600.css'; // site fonts, bundled by Vite (no external requests)
import '@fontsource/chakra-petch/latin-600.css'; import '@fontsource/chakra-petch/latin-700.css';
const P = 22, X0 = 30, MY0 = 92, NS = 'http://www.w3.org/2000/svg';
const tools = ['R', 'L', 'LED', 'D', 'C', 'V', 'WIRE', 'SELECT', 'ERASE', 'IC', 'ZD', 'SD', 'SW', 'CLK'] as const;
type Tool = (typeof tools)[number];
const defaults: Record<Tool, number> = { R: 330, L: 0.01, LED: 0, D: 0, C: 1e-6, V: 5, WIRE: 0, SELECT: 0, ERASE: 0, IC: 0, ZD: 5.1, SD: 0, SW: 1, CLK: 1000 };
let tool: Tool = 'R', first: string | null = null;
// 3D look: shading, shadows, metal pins, resistor colour bands (fx) and an optional perspective tilt; both are remembered in this browser
let fx = true, tilt = false;
try { const v = JSON.parse(localStorage.getItem('vb.fx') ?? 'null'); if (v && typeof v === 'object') { fx = v.fx !== false; tilt = !!v.tilt && fx; } } catch { /* ignore */ }
let live = false; // once Run DC has been used, flipping a switch / moving a pot / moving a chip re-runs it so LEDs and displays follow
let sel: Part | null = null, selEnd: number | null = null; // Select tool: chosen part, and which end (0/1) is being moved
const parts: Part[] = [];
const svg = document.createElementNS(NS, 'svg');
const W = X0 * 2 + (COLS - 1) * P, H = 412, VB = viewBox(W, H); // board is W x H at the origin; the table around it and the bench below make the view VB
// Each rail is split in two halves (columns 1-15 | 16-30): one rail hole per column, lined up with the grid.
const railX = (i: number) => X0 + i * P;
const railY = (rail: number) => (rail < 2 ? 30 + rail * P : 360 + (rail - 2) * P);
// Zoom = screen px per board unit. Phones start larger so holes are finger-sized; the board scrolls inside #app.
const ZOOMS = [0.6, 0.75, 1, 1.3, 1.8, 2.4];
let zi = (() => {
  try { const v = localStorage.getItem('vb.zoom'); if (v !== null && Number.isInteger(+v) && +v >= 0 && +v < ZOOMS.length) return +v; } catch { /* ignore */ }
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 3 : 1;
})();
svg.style.cssText = `display:block;margin:0 auto;height:auto;touch-action:manipulation;user-select:none;-webkit-user-select:none;width:${Math.round(VB.w * ZOOMS[zi])}px`;
function applyZoom(i: number) { // zoom while keeping the same board point in the middle of the view
  const wrap = svg.parentElement!, old = svg.getBoundingClientRect().width || 1;
  const cx = (wrap.scrollLeft + wrap.clientWidth / 2) / old;
  zi = Math.max(0, Math.min(ZOOMS.length - 1, i));
  svg.style.width = `${Math.round(VB.w * ZOOMS[zi])}px`;
  wrap.scrollLeft = cx * VB.w * ZOOMS[zi] - wrap.clientWidth / 2;
  try { localStorage.setItem('vb.zoom', String(zi)); } catch { /* ignore */ }
}
svg.setAttribute('viewBox', `${VB.x} ${VB.y} ${VB.w} ${VB.h}`); // scales with the page; holes stay on the board, bench terminals on the table below it
document.getElementById('app')!.append(svg);
const pos = new Map<string, [number, number]>();
const add = (n: string, at: Record<string, string | number>, p: Element = svg) => { const e = document.createElementNS(NS, n); for (const k in at) e.setAttribute(k, String(at[k])); p.append(e); return e; };
svg.classList.toggle('fx3d', fx); svg.classList.toggle('tilt', tilt);
add('defs', {}).innerHTML = BENCH_DEFS + `<filter id="fx-sh" filterUnits="userSpaceOnUse" x="${VB.x}" y="${VB.y}" width="${VB.w}" height="${VB.h}"><feDropShadow dx="1.4" dy="3.2" stdDeviation="1.8" flood-color="#000" flood-opacity=".42"/></filter>`
  + `<linearGradient id="fx-ic" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5d5d64"/><stop offset=".16" stop-color="#37373d"/><stop offset=".6" stop-color="#222226"/><stop offset="1" stop-color="#121214"/></linearGradient>`
  + `<radialGradient id="fx-pin" cx=".36" cy=".32" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#c8c8c8"/><stop offset="1" stop-color="#6f6f6f"/></radialGradient>`
  + `<linearGradient id="fx-leg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7d7d7d"/><stop offset=".45" stop-color="#f2f2f2"/><stop offset="1" stop-color="#8a8a8a"/></linearGradient>`
  + `<radialGradient id="fx-hole" cx=".5" cy=".42" r=".55"><stop offset="0" stop-color="#000"/><stop offset=".7" stop-color="#1b1b1b"/><stop offset="1" stop-color="#555"/></radialGradient>`
  + `<linearGradient id="fx-board" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset=".1" stop-color="#fff" stop-opacity="0"/><stop offset=".86" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".14"/></linearGradient>`;
const slotHits = drawTable({ add, fx, W, H }, svg); // wooden table, rubber bench mat and the six bench slots (under the breadboard)
const benchSlotRects = Array.from({ length: SLOTS }, (_, i) => slotRect(W, H, i));
add('rect', { x: 4, y: 4, width: W - 8, height: H - 8, rx: 10, fill: '#f3efe2', stroke: '#b9b09a', 'stroke-width': 2 });
add('rect', { x: 5, y: 5, width: W - 10, height: H - 10, rx: 9, fill: 'url(#fx-board)', stroke: 'rgba(255,255,255,.75)', 'stroke-width': 1.5, class: 'fxonly', 'pointer-events': 'none' }); // bevelled plastic edge
add('rect', { x: X0 - 1, y: MY0 + 4 * P + 14, width: (COLS - 1) * P + 2, height: 2 * P - 20, fill: '#d8d2bf' }); // centre gap
for (const [y1, y2] of [[railY(0) - 12, railY(1) + 12], [railY(2) - 12, railY(3) + 12]]) add('line', { x1: W / 2, x2: W / 2, y1, y2, stroke: '#b9b09a', 'stroke-width': 2, 'stroke-dasharray': '3 3' }); // marks the split between rail halves
const layer = add('g', {}), benchLayer = add('g', {}); // layer: parts and wires on the board; benchLayer: parts on the table with their terminals
const hole = (id: string, x: number, y: number) => {
  pos.set(id, [x, y]);
  const go = () => click(id);
  add('circle', { cx: x, cy: y, r: 11, fill: 'transparent', style: 'cursor:pointer' }).addEventListener('click', go); // big invisible tap target (half the hole pitch) for fingers
  add('circle', { cx: x, cy: y, r: 5, fill: '#333', 'pointer-events': 'none' }).addEventListener('click', go);
  add('circle', { cx: x, cy: y + 0.9, r: 5.6, fill: 'none', stroke: '#fff', 'stroke-opacity': 0.85, 'stroke-width': 1, class: 'fxonly', 'pointer-events': 'none' }); // light catching the lower rim
  add('circle', { cx: x, cy: y, r: 5, fill: 'url(#fx-hole)', class: 'fxonly', 'pointer-events': 'none' }); // sunken, shaded hole
};
for (let c = 0; c < COLS; c++) for (let r = 0; r < 10; r++) hole(`m:${c}:${r}`, X0 + c * P, MY0 + r * P + (r > 4 ? 30 : 0));
for (let rail = 0; rail < 4; rail++) for (let i = 0; i < RAIL_HOLES; i++)
  hole(`r:${rail}:${i}`, railX(i), railY(rail));
const lab = (t: number, x: number, y: number) => { const e = add('text', { x, y, 'font-size': 9, fill: '#8a826c', 'text-anchor': 'middle', 'pointer-events': 'none', 'font-family': 'Arial' }); e.textContent = String(t); };
for (let c = 0; c < COLS; c++) { lab(c + 1, X0 + c * P, MY0 - 14); lab(c + 1, X0 + c * P, MY0 + 9 * P + 30 + 22); } // column numbers, top and bottom
for (let r = 0; r < 10; r++) { const y = MY0 + r * P + (r > 4 ? 30 : 0) + 3; lab(r + 1, 15, y); lab(r + 1, W - 15, y); } // row numbers, both sides
for (let rail = 0; rail < 4; rail++) for (const x of [12, W - 12]) { const t = add('text', { x, y: railY(rail) + 4, 'font-size': 12, 'font-weight': 'bold', 'text-anchor': 'middle', 'pointer-events': 'none', fill: rail % 2 ? '#1d4ed8' : '#c1121f' }); t.textContent = rail % 2 ? '−' : '+'; } // rail polarity signs (convention), both ends
svg.append(layer); // re-append so parts/wires draw above the holes (SVG z-order = DOM order)
layer.setAttribute('pointer-events', 'none');
if (fx) { layer.setAttribute('filter', 'url(#fx-sh)'); benchLayer.setAttribute('filter', 'url(#fx-sh)'); } // soft shadow under every part // clicks still reach the holes underneath
const bar = document.getElementById('bar')!, out = document.getElementById('out')!;
const btn = (label: string, fn: () => void) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; bar.append(b); return b; };
const hint: Record<string, string> = { R: 'Resistor: click two holes (either order).', L: 'Inductor (henries, e.g. 10m): acts like a wire in DC; matters in the time and frequency graphs.', C: 'Capacitor: click two holes (open circuit in DC).', V: 'Battery: FIRST click = + (positive), SECOND click = − (ground).', LED: 'LED: FIRST click = A (anode, +), SECOND click = K (cathode, −).', D: 'Diode: FIRST click = A (anode), SECOND click = K (cathode, the striped end).', WIRE: 'Wire: click two holes to join them.', SELECT: 'Select: click a part to edit its value or move an end. To remove a part, use Erase.', ERASE: 'Eraser: click, or drag across, a part to remove the whole part.', IC: 'Chip: pick a part in the gallery, then click a hole. DIP chips straddle the centre gap with pin 1 at the clicked column (bottom-left); transistors (TO-92) sit in 3 holes of the clicked row, left to right.' };
Object.assign(hint, {
  ZD: 'Zener diode: FIRST click = A (anode), SECOND = K (cathode). The value box is its breakdown voltage (e.g. 5.1). Reverse-biased past that voltage it clamps; use a series resistor.',
  SD: 'Schottky diode: FIRST click = A (anode), SECOND = K (cathode). Drops about 0.3 V instead of 0.7 V.',
  SW: 'Switch: click two holes. Click the switch to open or close it (when you have used Run DC, the result updates as you flip it).',
  CLK: 'Clock source (0 / 5 V square wave): FIRST click = output, SECOND = ground. The value box is its frequency in Hz. Use the time graph (Logic view) to watch counters and flip-flops.',
  V: 'Battery: FIRST click = + (positive), SECOND click = − (ground). For a ± supply add a second battery: its + goes to the first battery’s − (ground), its − gives the negative rail.',
});
const valIn = document.createElement('input'); // part value box (replaces prompt(), which browsers can block)
valIn.style.cssText = 'width:80px;padding:5px;border-radius:4px;border:0'; valIn.title = 'Value: 4700, 4.7k, 100n, 1e-6 ...';
const num = (t: string) => { const m = t.trim().match(/^([\d.]+(?:e[+-]?\d+)?)\s*([pnuµmkM]?)/i); if (!m) return NaN; return +m[1] * ({ p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, m: 1e-3, k: 1e3, M: 1e6 } as Record<string, number>)[m[2]] || +m[1]; };
tools.forEach(t => { const b = btn(t === 'SELECT' ? 'Select' : t === 'ERASE' ? 'Erase' : t === 'IC' ? 'Chip' : t === 'ZD' ? 'Zener' : t === 'SD' ? 'Schottky' : t === 'SW' ? 'Switch' : t === 'CLK' ? 'Clock' : t, () => { tool = t; first = null; sel = null; selEnd = null; redraw(); const ed = !!defaults[t] && t !== 'SW'; valIn.value = ed ? String(defaults[t]) : ''; valIn.disabled = !ed; showPot(null); out.textContent = hint[t]; bar.querySelectorAll('button').forEach(x => x.classList.remove('on')); b.classList.add('on'); }); });
bar.append(valIn); valIn.value = String(defaults.R);
const icSel = document.createElement('select'); // chips from components.json that have a simulation model
icSel.title = 'Part to place with the Chip tool'; icSel.style.cssText = 'padding:7px;border-radius:8px;border:1px solid var(--line);background:#10141a;color:inherit;font:inherit;max-width:190px';
const groups: Record<string, HTMLOptGroupElement> = {}; // one group per category (logic, transistor, analog)
Object.entries(COMPONENTS).filter(([id]) => isSimulable(id)).forEach(([id, d]) => {
  const grp = groups[d.category] ??= Object.assign(document.createElement('optgroup'), { label: d.category[0].toUpperCase() + d.category.slice(1) });
  grp.append(new Option(`${id} ${d.subtype}`, id));
});
Object.values(groups).forEach(grp => icSel.append(grp));
bar.append(icSel);
initICPicker({ bar, select: icSel, chipTool: bar.querySelectorAll('button')[tools.indexOf('IC')] as HTMLButtonElement, onPick: id => { // image gallery replaces the visible dropdown (icSel stays, hidden, as the value placeIC reads)
  if (COMPONENTS[id].bench) { placeBench(id); return; } // transformers and speakers go straight onto the bench
  const d = COMPONENTS[id]; out.textContent = `${d.name} selected. ` + (d.package.startsWith('DIP') ? 'Click a main-board hole: pin 1 goes there and the chip straddles the centre gap.' : 'Click a main-board hole: its pins go in the next holes to the right, in the same row.');
} });
{ const header = document.querySelector<HTMLElement>('header'); if (header) initWhatsNew(header); } // "What's new" pop-up + header button
const potIn = document.createElement('input'); // wiper slider, shown while a potentiometer is selected
potIn.type = 'range'; potIn.min = '0'; potIn.max = '100'; potIn.step = '1'; potIn.title = 'Potentiometer wiper position (% from end A)'; potIn.style.cssText = 'display:none;width:130px;padding:0;margin:0 8px';
bar.append(potIn);
const isPot = (p: Part | null): p is Extract<Part, { kind: 'IC' }> => p?.kind === 'IC' && COMPONENTS[p.ref].model.type === 'pot';
function showPot(p: Part | null) { potIn.style.display = isPot(p) ? '' : 'none'; if (isPot(p)) potIn.value = String(p.value); }
potIn.addEventListener('input', () => { const p = sel; if (!isPot(p)) return; p.value = +potIn.value; redraw(); out.textContent = `${p.ref}: wiper at ${p.value}% from end A.`; if (live) run(); });
const ioNote = (ref: string) => ({ gates: ' (supply)', opamp: ' (supply)', timer: ' (supply)', seq: ' (supply)', comparator: ' (supply)', regulator: ' (input)', pot: ' (A→wiper)', led7: ' (all segments)', bjt: ' (C→E)', mosfet: ' (D→S)', relay: ' (coil)', transformer: ' (primary)', speaker: ' (+→−)', planned: '' })[COMPONENTS[ref].model.type]; // what V and I mean for a chip row in Run DC
const label = (p: Part) => (p.kind === 'IC' ? p.ref + (isPot(p) ? ` ${p.value}%` : '') : p.kind === 'SW' ? (p.value ? 'SW closed' : 'SW open') : p.kind + (p.value ? ' ' + p.value : ''));
const eraserBtn = bar.querySelectorAll('button')[tools.indexOf('ERASE')];
eraserBtn.title = 'Eraser'; eraserBtn.setAttribute('aria-label', 'Eraser');
eraserBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:block"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></svg>';
btn('Undo', () => undo());
btn('Run DC', () => run()).classList.add('run');
btn('Clear', () => { parts.length = 0; redraw(); out.textContent = 'Cleared.'; });
btn('−', () => applyZoom(zi - 1)).title = 'Zoom out';
btn('+', () => applyZoom(zi + 1)).title = 'Zoom in';
const fxBtn = btn('3D', () => setLook(!fx, tilt)), tiltBtn = btn('Tilt', () => setLook(true, !tilt)); // 3D look and board tilt (Tilt switches the 3D look on too)
fxBtn.title = '3D look: shading, shadows, metal pins and resistor colour bands'; tiltBtn.title = 'Tilt the board back for a perspective view';
for (const b of [fxBtn, tiltBtn]) { b.classList.add('fx'); b.setAttribute('aria-pressed', 'false'); }
fxBtn.classList.toggle('on', fx); fxBtn.setAttribute('aria-pressed', String(fx)); tiltBtn.classList.toggle('on', tilt); tiltBtn.setAttribute('aria-pressed', String(tilt));
function erasePart(p: Part) { // the eraser removes the WHOLE part, like the eraser in Paint removes what it touches
  const i = parts.indexOf(p); if (i < 0) return;
  parts.splice(i, 1); if (p === sel) { sel = null; selEnd = null; }
  redraw(); out.textContent = `Erased the ${p.kind === 'IC' ? p.ref : p.kind}.`;
}
function select(p: Part) {
  sel = p; selEnd = null;
  const ed = p.kind !== 'WIRE' && p.kind !== 'IC' && p.kind !== 'SW' && p.value > 0;
  valIn.disabled = !ed; valIn.value = ed ? String(p.value) : ''; showPot(p); redraw();
  if (p.kind === 'IC') { out.textContent = `Selected ${p.ref}.` + (isPot(p) ? ' Use the slider to set the wiper,' : '') + ' click a hole to move it there (its pin 1 / left leg goes to that hole). To remove it, use Erase.'; return; }
  out.textContent = `Selected ${p.kind}.` + (ed ? ' Edit the value above (press Enter),' : '') + ' click an end ring then a new hole to move it. To remove a part, use Erase.';
}
valIn.addEventListener('change', () => { // edit the selected part's value
  if (tool !== 'SELECT' || !sel || sel.kind === 'WIRE' || sel.kind === 'IC' || sel.kind === 'SW' || !sel.value) return;
  const n = num(valIn.value);
  if (!(n > 0)) { out.textContent = '⚠ Enter a valid value (e.g. 330, 4.7k, 100n).'; valIn.value = String(sel.value); return; }
  (sel as { value: number }).value = n; redraw(); out.textContent = `Changed ${sel.kind} to ${n}.`; if (live) run();
});
svg.addEventListener('click', e => { // click empty board to deselect
  const t = (e.target as Element).tagName;
  if (tool === 'SELECT' && sel && (t === 'rect' || t === 'svg')) { sel = null; selEnd = null; valIn.value = ''; valIn.disabled = true; showPot(null); redraw(); }
});
function undo() { // Esc / Ctrl+Z: cancel a half-made placement first, otherwise remove the last part
  if (first) { first = null; redraw(); out.textContent = 'Cancelled the pending click.'; return; }
  const p = parts.pop(); if (p === sel) { sel = null; selEnd = null; } redraw(); out.textContent = p ? `Removed the last ${p.kind}.` : 'Nothing to undo.';
}
document.addEventListener('keydown', e => {
  if (e.target instanceof HTMLInputElement) return; // let the value box keep its own undo
  if (e.key === 'Escape' && sel) { sel = null; selEnd = null; redraw(); return; }
  if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z')) { e.preventDefault(); undo(); }
});
function describe(id: string) { // plain-language hole name, so you can confirm a tap landed where you meant
  const [k, a, b] = id.split(':');
  if (k === 'b') { const bp = parts.find(p => p.kind === 'IC' && p.pins.includes(id)); return `bench slot ${+a + 1}, ${bp && bp.kind === 'IC' ? COMPONENTS[bp.ref].pins[+b].name : 'terminal'}`; }
  return k === 'm' ? `column ${+a + 1}, row ${+b + 1}` : `${+a < 2 ? 'top' : 'bottom'} ${+a % 2 ? '−' : '+'} rail, column ${+b + 1}`;
}
function click(id: string) {
  if (tool === 'ERASE') return; // erasing is done by clicking / dragging over a part, not by its holes
  if (tool === 'SELECT') { // move the chosen end of the selected part (or the whole chip) to this hole
    if (sel?.kind === 'IC') { if (isBenchRef(sel.ref)) { out.textContent = 'Bench parts move by clicking an empty bench slot. Use Erase to remove one.'; return; } moveIC(id); return; }
    if (sel && selEnd !== null) {
      if (sel.pins[1 - selEnd] === id) { out.textContent = '⚠ Both ends cannot be in the same hole.'; return; }
      sel.pins[selEnd] = id; selEnd = null; redraw(); out.textContent = `Moved the ${sel.kind}.`;
    }
    return;
  }
  if (tool === 'IC') { if (isBenchRef(icSel.value)) { placeBench(icSel.value); return; } placeIC(id); return; }
  if (!first) { first = id; redraw(); out.textContent = `Start: ${describe(id)}. Now tap the second hole (Undo cancels).`; return; }
  if (first !== id) {
    let value = defaults[tool];
    if (tool === 'R' || tool === 'L' || tool === 'C' || tool === 'V' || tool === 'ZD' || tool === 'CLK') { const n = num(valIn.value); if (!(n > 0)) { out.textContent = '⚠ Enter a valid value (e.g. 330, 4.7k, 100n).'; first = null; redraw(); return; } value = n; }
    parts.push({ kind: tool, pins: [first, id], value } as Part);
    out.textContent = `Placed ${tool === 'WIRE' ? 'wire' : tool} from ${describe(first)} to ${describe(id)}.`;
  }
  first = null; redraw();
}
function moveIC(id: string) {
  const c = sel; if (c?.kind !== 'IC') return;
  const holes = placeHoles(c.ref, id);
  if (!holes || !holes.every(h => pos.has(h))) { out.textContent = '⚠ Not enough room for the whole part there.'; return; }
  if (parts.some(p => p !== c && p.kind === 'IC' && p.pins.some(h => holes.includes(h)))) { out.textContent = '⚠ That would overlap another part.'; return; }
  c.pins = holes; redraw(); out.textContent = `Moved ${c.ref}.`; if (live) run();
}
// ---- lab bench: bulky parts sit on the table in front of the breadboard and are wired to it from their terminals ----
const benchPins = (ref: string, slot: number) => COMPONENTS[ref].pins.map((_, i) => `b:${slot}:${i}`);
const slotUsed = (slot: number, except?: Part) => parts.some(p => p !== except && p.kind === 'IC' && isBenchHole(p.pins[0]) && benchSlot(p.pins[0]) === slot);
function placeBench(ref: string, slot = -1) {
  if (slot < 0) slot = [...Array(SLOTS).keys()].find(s => !slotUsed(s)) ?? -1;
  if (slot < 0) { out.textContent = '⚠ The bench is full (6 parts). Erase one first.'; return; }
  if (slotUsed(slot)) { out.textContent = '⚠ That bench slot is taken. Pick an empty one.'; return; }
  parts.push({ kind: 'IC', ref, pins: benchPins(ref, slot), value: 0 });
  redraw(); setTool('WIRE');
  out.textContent = `Placed ${ref} on the bench (slot ${slot + 1}). Now use WIRE: click one of its terminals, then a breadboard hole (or another terminal). Drag the part to move it to another slot.`;
}
function moveBench(p: Extract<Part, { kind: 'IC' }>, slot: number) {
  if (slotUsed(slot, p)) { out.textContent = '⚠ That bench slot is taken.'; return; }
  const map = new Map(p.pins.map((h, i) => [h, `b:${slot}:${i}`])); // wires keep following the terminals
  parts.forEach(q => { q.pins = q.pins.map(h => map.get(h) ?? h) as typeof q.pins; });
  redraw(); out.textContent = `Moved ${p.ref} to bench slot ${slot + 1}.`;
}
// drag a bench part (transformer, speaker) to another slot: grab its body, drop it on any slot (an occupied slot is refused)
function draggableBench(body: SVGElement, group: SVGElement, p: Extract<Part, { kind: 'IC' }>) {
  if (tool === 'ERASE') return;
  body.setAttribute('pointer-events', 'all'); body.style.cursor = 'grab'; body.style.touchAction = 'none';
  body.addEventListener('pointerdown', ev => {
    if (ev.button !== 0) return;
    const m = svg.getScreenCTM(); if (!m) return;
    const det = m.a * m.d - m.b * m.c;
    if (!Number.isFinite(det) || Math.abs(det) < Number.EPSILON) return;
    const sx = ev.clientX, sy = ev.clientY, from = benchSlot(p.pins[0]); let moved = false, target = from;
    const toSvg = (cx: number, cy: number) => {
      const x = cx - m.e, y = cy - m.f;
      return { x: (m.d * x - m.c * y) / det, y: (m.a * y - m.b * x) / det };
    };
    const a = toSvg(sx, sy);
    const slotAt = (x: number, y: number) => {
      for (let i = 0; i < benchSlotRects.length; i++) {
        const r = benchSlotRects[i];
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return i;
      }
      return -1;
    };
    let marked = -1;
    const mark = (s: number) => {
      const next = s !== from && s >= 0 ? s : -1;
      if (next === marked) return;
      if (marked >= 0) slotHits[marked].setAttribute('stroke', 'none');
      marked = next;
      if (marked >= 0) {
        slotHits[marked].setAttribute('stroke-width', '3');
        slotHits[marked].setAttribute('stroke', slotUsed(marked, p) ? 'rgba(255,107,107,.8)' : 'rgba(120,230,150,.9)');
      }
    };
    body.setPointerCapture(ev.pointerId);
    const mv = (e: PointerEvent) => {
      if (!moved && Math.hypot(e.clientX - sx, e.clientY - sy) < 6) return;
      moved = true; body.style.cursor = 'grabbing';
      const q = toSvg(e.clientX, e.clientY); group.setAttribute('transform', `translate(${q.x - a.x} ${q.y - a.y})`);
      target = slotAt(q.x, q.y); mark(target);
    };
    const finish = (e: PointerEvent, cancelled: boolean) => {
      body.removeEventListener('pointermove', mv); body.removeEventListener('pointerup', up); body.removeEventListener('pointercancel', cancel);
      body.releasePointerCapture?.(e.pointerId); mark(-1);
      body.style.cursor = 'grab';
      if (cancelled) { group.removeAttribute('transform'); return; }
      if (!moved) return;
      const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault(); }; body.addEventListener('click', swallow, { capture: true, once: true }); setTimeout(() => body.removeEventListener('click', swallow, true), 0);
      if (target >= 0 && target !== from && !slotUsed(target, p)) { moveBench(p, target); if (live) run(); }
      else { group.removeAttribute('transform'); if (target >= 0 && target !== from) out.textContent = '⚠ That bench slot is taken.'; }
    };
    const up = (e: PointerEvent) => finish(e, false);
    const cancel = (e: PointerEvent) => finish(e, true);
    body.addEventListener('pointermove', mv); body.addEventListener('pointerup', up); body.addEventListener('pointercancel', cancel);
  });
}
slotHits.forEach(el => el.addEventListener('click', () => {
  const s = +el.getAttribute('data-slot')!;
  if (tool === 'SELECT' && sel?.kind === 'IC' && isBenchRef(sel.ref)) moveBench(sel, s);
  else if (tool === 'IC' && isBenchRef(icSel.value)) placeBench(icSel.value, s);
}));
function setTool(t: Tool) { (bar.querySelectorAll('button')[tools.indexOf(t)] as HTMLButtonElement).click(); }
function placeIC(id: string) { // click = anchor hole; placeHoles decides which holes the part occupies
  const ref = icSel.value, holes = placeHoles(ref, id), d = COMPONENTS[ref];
  if (d.bench) { placeBench(ref); return; }
  if (!holes || !holes.every(h => pos.has(h))) { out.textContent = '⚠ Click a main-board hole with room for the whole part to its right.'; return; }
  if (parts.some(p => p.kind === 'IC' && p.pins.some(h => holes.includes(h)))) { out.textContent = '⚠ That would overlap another part.'; return; }
  parts.push({ kind: 'IC', ref, pins: holes, value: d.model.type === 'pot' ? 50 : 0 }); // a pot starts with the wiper in the middle
  const [, c, r] = id.split(':');
  redraw(); out.textContent = d.package.startsWith('DIP') ? `Placed ${ref}: pin 1 at column ${+c + 1}, row 6. Wire VCC and GND to the rails, then Run DC.` : `Placed ${ref} in row ${+r + 1}, columns ${+c + 1}–${+c + d.pins.length}: ${d.pins.map(q => q.name).join(' ')} left to right.`;
}
const eraseable = (el: SVGElement, p: Part) => { if (tool !== 'ERASE') return; el.setAttribute('pointer-events', 'all'); el.style.cursor = 'pointer'; el.addEventListener('pointerdown', ev => { ev.preventDefault(); erasePart(p); }); el.addEventListener('click', () => erasePart(p)); };
const selectable = (el: SVGElement, p: Part) => { if (tool !== 'SELECT') return; el.setAttribute('pointer-events', 'all'); el.style.cursor = 'pointer'; el.addEventListener('click', ev => { ev.stopPropagation(); select(p); }); };
function drawDigit(cx: number, cy: number, lit: number[] = []) { // 7-segment glyph, segments a-g then dp; lit values 0..1 from the segment currents
  const w = 7, h = 12, S: [number, number, number, number][] = [[-w, -h, w, -h], [w + 2, -h + 2, w + 2, -1], [w + 2, 1, w + 2, h - 2], [-w, h, w, h], [-w - 2, 1, -w - 2, h - 2], [-w - 2, -h + 2, -w - 2, -1], [-w, 0, w, 0]];
  S.forEach(([a, b, c, d], i) => { const on = lit[i] ?? 0; add('line', { x1: cx + a, y1: cy + b, x2: cx + c, y2: cy + d, stroke: on > 0.03 ? '#ff4d4d' : '#3a1b1b', 'stroke-width': 4, 'stroke-linecap': 'round', opacity: on > 0.03 ? 0.45 + 0.55 * on : 1, 'pointer-events': 'none' }, layer); });
  add('circle', { cx: cx + w + 8, cy: cy + h, r: 2.2, fill: (lit[7] ?? 0) > 0.03 ? '#ff4d4d' : '#3a1b1b', 'pointer-events': 'none' }, layer);
}
function drawTO92(p: Extract<Part, { kind: 'IC' }>) { // flat face over the three holes, pin names on the holes
  const xy = p.pins.map(h => pos.get(h)!), x0 = xy[0][0] - 10, x1 = xy[xy.length - 1][0] + 10, y = xy[0][1];
  const body = add('rect', { x: x0, y: y - 11, width: x1 - x0, height: 22, rx: 9, fill: fx ? 'url(#fx-ic)' : '#1b1b1b', stroke: p === sel ? '#2f81f7' : '#000', 'stroke-width': 2, 'pointer-events': 'none' }, layer);
  eraseable(body, p); selectable(body, p);
  if (fx) add('path', { d: `M${x0 + 8} ${y - 8.5} H${x1 - 8}`, stroke: '#fff', 'stroke-opacity': 0.28, 'stroke-width': 2, 'stroke-linecap': 'round', 'pointer-events': 'none' }, layer);
  xy.forEach(([x], i) => { add('text', { x, y: y + 4, 'font-size': 11, 'text-anchor': 'middle', fill: '#eee', 'font-family': 'Arial', 'pointer-events': 'none' }, layer).textContent = COMPONENTS[p.ref].pins[i].name; });
  add('text', { x: (x0 + x1) / 2, y: y - 14, 'font-size': 8, 'text-anchor': 'middle', fill: '#aaa', 'pointer-events': 'none' }, layer).textContent = p.ref + (isPot(p) ? ` ${p.value}%` : '');
}
function drawIC(p: Extract<Part, { kind: 'IC' }>, segs?: number[]) {
  if (!COMPONENTS[p.ref].package.startsWith('DIP')) return drawTO92(p);
  const xy = p.pins.map(h => pos.get(h)!), n = xy.length, xs = xy.map(q => q[0]), x0 = Math.min(...xs) - 9, x1 = Math.max(...xs) + 9;
  const yTop = xy[n - 1][1] + 9, yBot = xy[0][1] - 9; // between row 5 (pins n/2+1..n) and row 6 (pins 1..n/2)
  if (fx) xy.forEach(([x, y]) => { const up = y < (yTop + yBot) / 2; add('rect', { x: x - 2.4, y: up ? y : yBot - 1, width: 4.8, height: up ? yTop + 1 - y : y - yBot + 1, rx: 1, fill: 'url(#fx-leg)', stroke: '#6a6a6a', 'stroke-width': 0.5, 'pointer-events': 'none' }, layer); }); // metal legs run from the body to the holes
  const body = add('rect', { x: x0, y: yTop, width: x1 - x0, height: yBot - yTop, rx: 3, fill: fx ? 'url(#fx-ic)' : '#222', stroke: p === sel ? '#2f81f7' : '#000', 'stroke-width': 2, 'pointer-events': 'none' }, layer);
  eraseable(body, p); selectable(body, p);
  add('path', { d: `M${x0} ${(yTop + yBot) / 2 - 6} a6 6 0 0 1 0 12`, fill: '#555' }, layer); // notch marks the pin-1 end
  if (fx) add('path', { d: `M${x0 + 4} ${yTop + 1.6} H${x1 - 4}`, stroke: '#fff', 'stroke-opacity': 0.3, 'stroke-width': 1.6, 'stroke-linecap': 'round', 'pointer-events': 'none' }, layer);
  xy.forEach(([x, y]) => add('circle', { cx: x, cy: y, r: 4, fill: fx ? 'url(#fx-pin)' : '#b8b8b8', stroke: fx ? '#555' : 'none', 'stroke-width': 0.6 }, layer));
  if (COMPONENTS[p.ref].model.type === 'led7') { drawDigit((x0 + x1) / 2, (yTop + yBot) / 2, segs); add('text', { x: x0 + 14, y: yTop + 9, 'font-size': 7, fill: '#aaa', 'pointer-events': 'none' }, layer).textContent = p.ref; }
  else add('text', { x: (x0 + x1) / 2, y: (yTop + yBot) / 2 + 4, 'font-size': 12, 'text-anchor': 'middle', fill: '#eee', 'font-family': 'Arial', 'pointer-events': 'none' }, layer).textContent = p.ref;
  add('text', { x: xy[0][0], y: yBot - 3, 'font-size': 8, 'text-anchor': 'middle', fill: '#aaa' }, layer).textContent = '1';
}
const colors: Record<string, string> = { R: '#c9a227', L: '#9b5de5', LED: '#e5383b', D: '#555', C: '#2f81f7', V: '#2a9d4b', WIRE: '#111', ZD: '#d97706', SD: '#64748b', SW: '#0d9488', CLK: '#db2777' };
function drawSwitch(p: Part, x1: number, y1: number, x2: number, y2: number): SVGElement { // lever flat when closed, lifted when open; the fat invisible line is the click target
  const open = !p.value, dx = x2 - x1, dy = y2 - y1, th = open ? -0.5 : 0, cs = Math.cos(th), sn = Math.sin(th);
  add('circle', { cx: x1, cy: y1, r: 4, fill: colors.SW, 'pointer-events': 'none' }, layer); add('circle', { cx: x2, cy: y2, r: 4, fill: colors.SW, 'pointer-events': 'none' }, layer);
  add('line', { x1, y1, x2: open ? x1 + (dx * cs - dy * sn) * 0.92 : x2, y2: open ? y1 + (dx * sn + dy * cs) * 0.92 : y2, stroke: colors.SW, 'stroke-width': 6, 'stroke-linecap': 'round', 'pointer-events': 'none' }, layer);
  const hit = add('line', { x1, y1, x2, y2, stroke: 'transparent', 'stroke-width': 18, 'stroke-linecap': 'round', 'pointer-events': tool === 'ERASE' ? 'none' : 'stroke', style: tool === 'ERASE' ? '' : 'cursor:pointer' }, layer);
  hit.addEventListener('click', () => { if (tool === 'ERASE') return; (p as { value: number }).value = open ? 1 : 0; redraw(); out.textContent = `Switch ${open ? 'closed' : 'open'}.`; if (live) run(); });
  return hit;
}
function shine(p: Extract<Part, { pins: string[] }>, x1: number, y1: number, x2: number, y2: number) { // makes a flat line look like a round body: colour bands, highlight, shade, metal ends
  const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, w = p.kind === 'WIRE' ? 3 : 8;
  let nx = uy, ny = -ux; if (ny > 0 || (ny === 0 && nx > 0)) { nx = -nx; ny = -ny; } // normal pointing "up" the screen: light comes from the top
  const seg = (o: number, a: number, b: number, at: Record<string, string | number>) => add('line', { x1: x1 + ux * a + nx * o, y1: y1 + uy * a + ny * o, x2: x1 + ux * b + nx * o, y2: y1 + uy * b + ny * o, 'pointer-events': 'none', ...at }, layer);
  const cb = p.kind === 'R' ? bands(p.value) : null;
  if (cb && L > 18) cb.forEach((c, i) => { const t = L * (0.3 + 0.12 * i + (i === 3 ? 0.08 : 0)); seg(0, t, t, { stroke: c, 'stroke-width': 2, 'stroke-linecap': 'butt' }); add('line', { x1: x1 + ux * t - nx * 4, y1: y1 + uy * t - ny * 4, x2: x1 + ux * t + nx * 4, y2: y1 + uy * t + ny * 4, stroke: c, 'stroke-width': 2.2, 'pointer-events': 'none' }, layer); });
  const inset = w / 2 + 1;
  seg(w * 0.22, inset, L - inset, { stroke: '#fff', 'stroke-opacity': 0.5, 'stroke-width': w * 0.26, 'stroke-linecap': 'round' });
  seg(-w * 0.3, inset, L - inset, { stroke: '#000', 'stroke-opacity': 0.24, 'stroke-width': w * 0.34, 'stroke-linecap': 'round' });
  if (p.kind !== 'WIRE') [[x1, y1], [x2, y2]].forEach(([x, y]) => add('circle', { cx: x, cy: y, r: 3, fill: 'url(#fx-pin)', stroke: '#555', 'stroke-width': 0.5, 'pointer-events': 'none' }, layer));
}
function setLook(f: boolean, t: boolean) { // 3D look on/off and board tilt; keeps LEDs and displays lit if a run was active
  fx = f; tilt = t && f; svg.classList.toggle('fx3d', fx); svg.classList.toggle('tilt', tilt);
  for (const l of [layer, benchLayer]) { if (fx) l.setAttribute('filter', 'url(#fx-sh)'); else l.removeAttribute('filter'); }
  fxBtn.classList.toggle('on', fx); fxBtn.setAttribute('aria-pressed', String(fx)); tiltBtn.classList.toggle('on', tilt); tiltBtn.setAttribute('aria-pressed', String(tilt));
  try { localStorage.setItem('vb.fx', JSON.stringify({ fx, tilt })); } catch { /* ignore */ }
  if (live) run(); else redraw();
}
function redraw(glow = new Map<Part, number>(), segs = new Map<Part, number[]>()) {
  for (const k of [...pos.keys()]) if (k.startsWith('b:')) pos.delete(k); // bench terminals exist only while their part is on the bench
  parts.forEach(p => { if (p.kind === 'IC' && isBenchHole(p.pins[0])) p.pins.forEach(h => pos.set(h, postXY(p.ref, benchSlot(h), benchPin(h), W, H))); });
  for (let i = parts.length - 1; i >= 0; i--) if (!parts[i].pins.every(h => pos.has(h))) { if (parts[i] === sel) { sel = null; selEnd = null; } parts.splice(i, 1); } // wires left on an erased bench part go with it
  if (first && !pos.has(first)) first = null;
  save();
  layer.replaceChildren(); benchLayer.replaceChildren();
  parts.forEach(p => {
    if (p.kind === 'IC' && isBenchHole(p.pins[0])) { // a part on the table
      const b = drawBenchPart({ add, fx, W, H }, benchLayer, p.ref, p.pins, glow.get(p) ?? 0, p === sel);
      eraseable(b.body, p); selectable(b.body, p); draggableBench(b.body, b.group, p);
      b.hits.forEach(h => h.el.addEventListener('click', ev => { ev.stopPropagation(); click(h.id); }));
      return;
    }
    if (p.kind === 'IC') { drawIC(p, segs.get(p)); return; }
    const [x1, y1] = pos.get(p.pins[0])!, [x2, y2] = pos.get(p.pins[1])!;
    if (tool === 'ERASE') { // fat invisible hit area so thin wires are easy to catch; click or drag over a part erases it
      const hit = add('line', { x1, y1, x2, y2, stroke: 'transparent', 'stroke-width': 16, 'stroke-linecap': 'round', 'pointer-events': 'stroke', style: 'cursor:pointer' }, layer);
      hit.addEventListener('pointerdown', ev => { ev.preventDefault(); erasePart(p); });
      hit.addEventListener('click', () => erasePart(p));
      hit.addEventListener('pointerenter', ev => { if (ev.buttons & 1) erasePart(p); else hit.setAttribute('stroke', 'rgba(255,107,107,.45)'); }); // drag-erase / hover preview
      hit.addEventListener('pointerleave', () => hit.setAttribute('stroke', 'transparent'));
    }
    const pick = tool === 'SELECT' && selEnd === null;
    if (p === sel) add('line', { x1, y1, x2, y2, stroke: '#2f81f7', 'stroke-width': 16, 'stroke-linecap': 'round', opacity: 0.35 }, layer);
    const ln = p.kind === 'SW' ? drawSwitch(p, x1, y1, x2, y2) : add('line', { x1, y1, x2, y2, stroke: colors[p.kind], 'stroke-width': p.kind === 'WIRE' ? 3 : 8, 'stroke-linecap': 'round', opacity: p.kind === 'LED' ? 0.35 + (glow.get(p) ?? 0) * 0.65 : 1, 'pointer-events': pick ? 'stroke' : 'none', style: pick ? 'cursor:pointer' : '' }, layer);
    if (fx) shine(p, x1, y1, x2, y2);
    if (pick) ln.addEventListener('click', ev => { ev.stopPropagation(); select(p); });
    const pol = p.kind === 'V' ? ['+', '−'] : p.kind === 'LED' || p.kind === 'D' || p.kind === 'ZD' || p.kind === 'SD' ? ['A', 'K'] : p.kind === 'CLK' ? ['OUT', 'GND'] : null; // A = anode, K = cathode
    pol?.forEach((t, i) => add('text', { x: i ? x2 : x1, y: (i ? y2 : y1) - 11, 'font-size': 11, 'font-weight': 'bold', 'text-anchor': 'middle', fill: t === '+' ? '#c1121f' : t === '−' ? '#1d4ed8' : '#222', stroke: '#f3efe2', 'stroke-width': 3, 'paint-order': 'stroke' }, layer).textContent = t);
    if (p.kind !== 'WIRE') { const tx = (x1 + x2) / 2 + 6, late = tx > W - 90; add('text', { x: late ? tx - 12 : tx, y: (y1 + y2) / 2, 'font-size': 11, fill: '#000', 'text-anchor': late ? 'end' : 'start' }, layer).textContent = label(p); } // labels near the right edge are right-aligned so they stay on the board
  });
  if (first) { const [x, y] = pos.get(first)!; add('circle', { cx: x, cy: y, r: 9, fill: 'none', stroke: '#2f81f7', 'stroke-width': 3 }, layer); } // ring on the pending first click
  if (sel && sel.kind !== 'IC' && tool === 'SELECT') sel.pins.forEach((h, i) => { // end handles: click one, then click the new hole
    const [x, y] = pos.get(h)!;
    const c = add('circle', { cx: x, cy: y, r: 9, fill: 'rgba(47,129,247,.25)', stroke: '#2f81f7', 'stroke-width': selEnd === i ? 4 : 2, 'pointer-events': 'all', style: 'cursor:pointer' }, layer);
    c.addEventListener('click', ev => { ev.stopPropagation(); selEnd = i; redraw(); out.textContent = 'Now click the new hole for this end (Esc to cancel).'; });
  });
}
function run() {
  const nl = buildNetlist(parts), r = solve(nl.els, nl.nodes);
  live = true;
  const glow = new Map<Part, number>(), segs = new Map<Part, number[]>(), over: string[] = [];
  nl.parts.forEach((p, k) => {
    if (p.kind === 'LED') glow.set(p, Math.min(1, Math.max(0, r.i[k] / 0.02)));
    const sm = p.kind === 'IC' ? COMPONENTS[p.ref].model : null;
    if (sm?.type === 'speaker') { const w = r.i[k] * r.i[k] * sm.ohm; glow.set(p, Math.min(1, Math.sqrt(w / sm.watts))); if (w > sm.watts * 1.01) over.push(`${(p as { ref: string }).ref} is overloaded: ${w.toFixed(2)} W on a ${sm.watts} W speaker.`); }
    const el = nl.els[k]; if (p.kind === 'IC' && el.t === 'DA') segs.set(p, segCurrents(el, r.v).map(i => Math.min(1, Math.max(0, i / 0.01)))); // 10 mA = fully lit
  });
  redraw(glow, segs);
  const eng = (x: number) => (Math.abs(x) >= 1 ? x.toFixed(3) + ' ' : (x * 1e3).toFixed(3) + ' m');
  out.textContent = [...nl.warnings.map(w => '⚠ ' + w), ...over.map(w => '⚠ ' + w), r.ok || !nl.els.length ? '' : '⚠ Did not converge / singular circuit.',
    ...nl.parts.map((p, k) => `${label(p)}${p.kind === 'IC' ? ioNote(p.ref) : ''}: ${eng(r.i[k] ?? 0)}A, ${eng(r.v[nl.els[k].a] - r.v[nl.els[k].b])}V`)].filter(Boolean).join('\n');
}

// Persistence: the circuit is kept in this browser (localStorage) so code updates / page reloads don't wipe it.
const KEY = 'vb.circuit.v1';
function save() { try { localStorage.setItem(KEY, JSON.stringify(parts)); } catch { /* storage unavailable: ignore */ } }
function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(raw)) return;
    const okBench = (p: { kind?: string; ref?: unknown; pins?: unknown }) => {
      if (p?.kind !== 'IC' || typeof p.ref !== 'string' || !isSimulable(p.ref) || !isBenchRef(p.ref) || !Array.isArray(p.pins) || p.pins.length !== COMPONENTS[p.ref].pins.length) return false;
      const pins = p.pins as unknown[]; return pins.every((h, i) => typeof h === 'string' && /^b:[0-5]:\d+$/.test(h) && benchPin(h) === i && benchSlot(h) === benchSlot(pins[0] as string));
    };
    raw.forEach((p: { kind?: string; ref: string; pins: string[] }) => { if (okBench(p)) p.pins.forEach((h, i) => pos.set(h, postXY(p.ref, benchSlot(h), i, W, H))); }); // bench terminals must exist before the wires that use them are checked
    raw.forEach(p => { // keep only parts whose holes still exist on the current board layout
      if (p && p.kind === 'IC') { // chips: known model + one hole per datasheet pin
        if (typeof p.ref === 'string' && isSimulable(p.ref) && Array.isArray(p.pins) && p.pins.length === COMPONENTS[p.ref].pins.length && p.pins.every((h: unknown) => typeof h === 'string' && pos.has(h))) parts.push({ kind: 'IC', ref: p.ref, pins: [...p.pins], value: typeof p.value === 'number' ? p.value : 0 });
        return;
      }
      const ok = p && Array.isArray(p.pins) && p.pins.length === 2 && p.pins.every((h: unknown) => typeof h === 'string' && pos.has(h)) && p.pins[0] !== p.pins[1]
        && ['R', 'L', 'LED', 'D', 'C', 'V', 'WIRE', 'ZD', 'SD', 'SW', 'CLK'].includes(p.kind) && typeof p.value === 'number';
      if (ok) parts.push({ kind: p.kind, pins: [p.pins[0], p.pins[1]], value: p.value } as Part);
    });
  } catch { /* corrupt data: start empty */ }
}
const short = (id: string) => { const [k, a, b] = id.split(':'); if (k === 'b') return `bench${+a + 1}.${+b + 1}`; return k === 'm' ? `c${+a + 1}r${+b + 1}` : `${+a < 2 ? 'top' : 'bot'}${+a % 2 ? '−' : '+'}${+b + 1}`; };
const gRoot = document.getElementById('graph');
if (gRoot) initGraph(gRoot, { parts: () => parts, label: p => `${label(p)} (${short(p.pins[0])} → ${short(p.pins[p.pins.length - 1])})` });
load(); redraw();