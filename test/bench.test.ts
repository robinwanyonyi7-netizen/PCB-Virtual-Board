// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { transient } from '../src/solver';
import { buildNetlist, strip, type Part } from '../src/breadboard';
import { COMPONENTS, isSimulable } from '../src/components';
import { slotRect, postXY, viewBox, SLOTS, isBenchRef } from '../src/bench';

const W = 698, H = 412;
describe('lab bench geometry and data', () => {
  it('six slots sit below the board, inside the table view, without overlapping', () => {
    const v = viewBox(W, H), rs = [...Array(SLOTS).keys()].map(s => slotRect(W, H, s));
    expect(rs.length).toBe(6);
    for (const r of rs) { expect(r.y).toBeGreaterThan(H); expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x + r.w).toBeLessThanOrEqual(W); expect(r.y + r.h).toBeLessThanOrEqual(v.y + v.h); }
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) { const a = rs[i], b = rs[j]; expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${i} vs ${j}`).toBe(true); }
  });
  it('every bench part has all its terminals inside its own slot, one distinct spot each', () => {
    const refs = Object.keys(COMPONENTS).filter(id => isSimulable(id) && isBenchRef(id)); expect(refs.length).toBe(11); // 9 transformers + 2 speakers
    for (const ref of refs) for (let s = 0; s < 6; s++) {
      const r = slotRect(W, H, s), pts = COMPONENTS[ref].pins.map((_, i) => postXY(ref, s, i, W, H));
      for (const [x, y] of pts) { expect(x).toBeGreaterThan(r.x); expect(x).toBeLessThan(r.x + r.w); expect(y).toBeGreaterThan(r.y); expect(y).toBeLessThan(r.y + r.h); }
      expect(new Set(pts.map(p => p.join())).size, `${ref} terminals overlap`).toBe(pts.length);
    }
  });
  it('speakers are bench parts with the right impedance, bench terminals are their own nets', () => {
    expect(COMPONENTS.SPK8.model).toMatchObject({ type: 'speaker', ohm: 8, watts: 0.5 }); expect(COMPONENTS.SPK4.model).toMatchObject({ type: 'speaker', ohm: 4, watts: 3 });
    expect(strip('b:0:0')).not.toBe(strip('b:0:1')); expect(strip('b:0:0')).not.toBe(strip('m:0:0')); expect(strip('b:1:0')).not.toBe(strip('b:0:0'));
  });
  it('a bench transformer wired to the board drives a bench speaker: 230 V mains, 12 V secondary, 8 ohm speaker', () => {
    const parts: Part[] = [
      { kind: 'AC', pins: ['r:0:0', 'r:1:0'], value: 230 },
      { kind: 'IC', ref: 'TRF230-12', pins: ['b:0:0', 'b:0:1', 'b:0:2', 'b:0:3'], value: 0 },
      { kind: 'WIRE', pins: ['b:0:0', 'r:0:1'], value: 0 }, { kind: 'WIRE', pins: ['b:0:1', 'r:1:1'], value: 0 },
      { kind: 'IC', ref: 'SPK8', pins: ['b:1:0', 'b:1:1'], value: 0 },
      { kind: 'WIRE', pins: ['b:0:2', 'b:1:0'], value: 0 }, { kind: 'WIRE', pins: ['b:0:3', 'b:1:1'], value: 0 },
    ];
    const nl = buildNetlist(parts); expect(nl.warnings).toEqual([]);
    const tr = transient(nl.els, nl.nodes, 0.06, 1200), k = nl.parts.findIndex(p => p.kind === 'IC' && p.ref === 'SPK8');
    const irms = Math.sqrt(tr.i.slice(600).reduce((s, x) => s + x[k] * x[k], 0) / 600);
    expect(irms).toBeCloseTo(12 / (8 + 15), 2);                                              // 12 V behind the 15 ohm winding resistance into 8 ohm
  });
});

describe('lab bench in the app', () => {
  beforeEach(() => { vi.resetModules(); localStorage.clear(); localStorage.setItem('vb-whatsnew-seen', '9.9.9'); document.body.innerHTML = '<header></header><div id="app"></div><div id="bar"></div><pre id="out"></pre>'; });
  const boot = async () => { await import('../src/main'); const svg = document.querySelector('#app svg')!; const q = (t: string) => [...document.querySelectorAll('#bar button')].find(b => b.textContent === t) as HTMLButtonElement;
    const pick = (id: string) => { q('Chip').click(); (document.querySelector(`.icp-tile[data-id="${id}"]`) as HTMLButtonElement).click(); };
    const posts = () => [...svg.querySelectorAll('circle[r="13"]')] as SVGElement[], holes = () => [...svg.querySelectorAll('circle[fill="transparent"][r="11"]')] as SVGElement[];
    const click = (e: Element) => e.dispatchEvent(new MouseEvent('click', { bubbles: true })); const saved = () => JSON.parse(localStorage.getItem('vb.circuit.v1') ?? '[]') as { kind: string; ref?: string; pins: string[] }[];
    return { svg, q, pick, posts, holes, click, saved, out: () => document.getElementById('out')!.textContent! }; };

  it('the table, mat and six slots are drawn under the breadboard', async () => {
    const { svg } = await boot();
    expect(svg.getAttribute('viewBox')).toBe(`${viewBox(W, H).x} ${viewBox(W, H).y} ${viewBox(W, H).w} ${viewBox(W, H).h}`); expect(svg.querySelectorAll('.bn-slot').length).toBe(6);
    expect(svg.textContent).toContain('LAB BENCH');
  });
  it('picking a transformer or speaker puts it on the next free slot, with terminals, and switches to the wire tool', async () => {
    const { pick, posts, saved, out } = await boot();
    pick('TRF230-12CT'); pick('SPK8');
    expect(saved().map(p => [p.ref, p.pins[0]])).toEqual([['TRF230-12CT', 'b:0:0'], ['SPK8', 'b:1:0']]);
    expect(posts().length).toBe(5 + 2); expect(out()).toContain('Placed SPK8 on the bench (slot 2)');
  });
  it('drags bench parts through the SVG transform and cancels interrupted drags', async () => {
    const { svg, pick, saved } = await boot();
    pick('SPK8');
    const matrix = { a: 1.7, b: 0.2, c: 0.3, d: 1.4, e: 100, f: 80 };
    Object.defineProperty(svg, 'getScreenCTM', { value: () => matrix });
    const drag = (from: number, to: number, end = 'pointerup') => {
      const body = svg.querySelector('circle[r="13"]')!.closest('g')!.firstElementChild as SVGElement;
      Object.defineProperty(body, 'setPointerCapture', { value: vi.fn() });
      Object.defineProperty(body, 'releasePointerCapture', { value: vi.fn() });
      const center = (slot: number) => {
        const r = slotRect(W, H, slot), x = r.x + r.w / 2, y = r.y + r.h / 2;
        return { x: matrix.a * x + matrix.c * y + matrix.e, y: matrix.b * x + matrix.d * y + matrix.f };
      };
      const dispatch = (type: string, x: number, y: number) => {
        const event = new Event(type, { bubbles: true });
        Object.defineProperties(event, { button: { value: 0 }, clientX: { value: x }, clientY: { value: y }, pointerId: { value: 1 } });
        body.dispatchEvent(event);
      };
      const start = center(from), finish = center(to);
      dispatch('pointerdown', start.x, start.y);
      dispatch('pointermove', finish.x, finish.y);
      dispatch(end, finish.x, finish.y);
    };

    drag(0, 2);
    expect(saved()[0].pins[0]).toBe('b:2:0');
    drag(2, 4, 'pointercancel');
    expect(saved()[0].pins[0]).toBe('b:2:0');
  });
  it('wires a bench terminal to a breadboard hole, and erasing the bench part takes its wires with it', async () => {
    const { svg, q, pick, posts, holes, click, saved } = await boot();
    pick('SPK8'); q('WIRE').click();
    click(posts()[0]); click(holes()[5]);
    const w = saved().filter(p => p.kind === 'WIRE'); expect(w.length).toBe(1); expect(w[0].pins[0]).toBe('b:0:0');
    (document.querySelectorAll('#bar button')[8] as HTMLButtonElement).click(); const body = posts()[0].closest('svg > g')!.querySelector('rect,path,ellipse,circle:not([r="13"])') as Element; click(body); expect(saved().length).toBe(0);
  });
  it('bench parts survive a reload, and a corrupt bench entry is dropped without breaking the board', async () => {
    localStorage.setItem('vb.circuit.v1', JSON.stringify([
      { kind: 'IC', ref: 'SPK8', pins: ['b:2:0', 'b:2:1'], value: 0 }, { kind: 'WIRE', pins: ['b:2:0', 'r:0:3'], value: 0 },
      { kind: 'IC', ref: 'SPK8', pins: ['b:9:0', 'b:9:1'], value: 0 }, { kind: 'IC', ref: 'SPK8', pins: ['b:3:1', 'b:3:0'], value: 0 }, { kind: 'WIRE', pins: ['b:5:0', 'r:0:4'], value: 0 }]));
    const { saved, posts } = await boot();
    expect(saved().map(p => p.kind + ':' + p.pins.join('>'))).toEqual(['IC:b:2:0>b:2:1', 'WIRE:b:2:0>r:0:3']); expect(posts().length).toBe(2);
  });
});
