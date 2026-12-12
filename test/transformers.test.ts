import { describe, it, expect } from 'vitest';
import { transient, type El } from '../src/solver';
import { buildNetlist, type Part } from '../src/breadboard';
import { COMPONENTS, icElement, placeHoles } from '../src/components';

const rms = (xs: number[]) => Math.sqrt(xs.reduce((s, x) => s + x * x, 0) / xs.length);
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const mains = (a: number, b: number, rmsV: number, f = 50): El => ({ t: 'V', a, b, v: rmsV * Math.SQRT2, w: { kind: 'sine', freq: f } });
/** Place a transformer: pin names -> nodes (live = 1, neutral = 0); anything unnamed stays floating on a fresh node. */
const xf = (ref: string, map: Record<string, number>) => { const d = COMPONENTS[ref]; let nx = 8; return icElement({ ref, pins: d.pins.map((_, i) => `p${i + 1}`) }, h => map[d.pins[+h.slice(1) - 1].name] ?? nx++)!; };
const run = (els: El[], n: number, tStop = 0.12, steps = 2400) => { const tr = transient(els, n, tStop, steps), from = steps / 2; return { tr, last: tr.v.slice(from), lastI: tr.i.slice(from) }; };

const PLAIN: [string, number, number][] = [['TRF230-6', 230, 6], ['TRF230-9', 230, 9], ['TRF230-12', 230, 12], ['TRF230-15', 230, 15], ['TRF230-24', 230, 24], ['TRF120-12', 120, 12]];
const CT: [string, number][] = [['TRF230-6CT', 6], ['TRF230-9CT', 9], ['TRF230-12CT', 12]];

describe('transformers: single secondary', () => {
  for (const [ref, vin, vout] of PLAIN) it(`${ref}: ${vin} V : ${vout} V ratio, sags by its winding resistance under a 500 ohm load`, () => {
    const rs = COMPONENTS[ref].model.type === 'transformer' ? COMPONENTS[ref].model.rs_ohm! : 0, RL = 500;
    const els: El[] = [mains(1, 0, vin), xf(ref, { P1: 1, P2: 0, S1: 2, S2: 3 }), { t: 'R', a: 2, b: 3, v: RL }];
    const { last } = run(els, 8);
    expect(rms(last.map(v => v[2] - v[3]))).toBeCloseTo(vout * RL / (RL + rs), 1);
    const open = run([mains(1, 0, vin), xf(ref, { P1: 1, P2: 0, S1: 2, S2: 3 }), { t: 'R', a: 2, b: 3, v: 1e9 }], 8).last;
    expect(rms(open.map(v => v[2] - v[3]))).toBeCloseTo(vout, 1);                              // no load: exactly the nameplate voltage
  });
  it('energy balance: primary power = load power + winding loss; primary current = secondary current / n', () => {
    const rs = 15, n = 230 / 12, RL = 100;
    const els: El[] = [mains(1, 0, 230), xf('TRF230-12', { P1: 1, P2: 0, S1: 2, S2: 3 }), { t: 'R', a: 2, b: 3, v: RL }];
    const { last, lastI } = run(els, 8), is = 12 / (RL + rs);
    expect(rms(lastI.map(i => i[1]))).toBeCloseTo(is / n, 3);
    const pin = mean(last.map((v, k) => (v[1] - v[0]) * lastI[k][1])), pload = (is * RL) * is + is * is * rs;
    expect(pin).toBeCloseTo(pload, 2);
  });
  it('isolated: the secondary does not move with the primary ground, and shorting it draws only the limited current', () => {
    const a = run([mains(1, 0, 230), xf('TRF230-12', { P1: 1, P2: 0, S1: 2, S2: 3 }), { t: 'R', a: 2, b: 3, v: 1e3 }, { t: 'R', a: 3, b: 0, v: 1e6 }], 8).last;
    expect(rms(a.map(v => v[2] - v[3]))).toBeCloseTo(11.8, 1);                                  // referencing the secondary to the primary ground changes nothing
    const shorted = run([mains(1, 0, 230), xf('TRF230-12', { P1: 1, P2: 0, S1: 2, S2: 3 }), { t: 'R', a: 2, b: 3, v: 0.001 }], 8).lastI;
    expect(rms(shorted.map(i => i[1]))).toBeCloseTo(12 / 15 / (230 / 12), 3);                 // 12 V / 15 ohm = 0.8 A on the secondary side
  });
  it('works with rectifier circuits (a bridge, a 1000 uF filter and a 470 ohm load) that the old solver could not handle', () => {
    // bridge: S1 -> D1 -> + , S2 -> D2 -> + ; - -> D3 -> S1, - -> D4 -> S2 ; (nodes: 4 = +, 5 = -)
    const els: El[] = [mains(1, 0, 230), xf('TRF230-12', { P1: 1, P2: 0, S1: 2, S2: 3 }), { t: 'D', a: 2, b: 4 }, { t: 'D', a: 3, b: 4 }, { t: 'D', a: 5, b: 2 }, { t: 'D', a: 5, b: 3 },
      { t: 'C', a: 4, b: 5, v: 1000e-6 }, { t: 'R', a: 4, b: 5, v: 470 }, { t: 'R', a: 5, b: 0, v: 1e6 }];
    const { last } = run(els, 8, 0.12, 1200), dc = last.slice(last.length / 2).map(v => v[4] - v[5]);
    expect(mean(dc)).toBeGreaterThan(12.5); expect(mean(dc)).toBeLessThan(15.6);           // 12 x 1.414 = 17 less two diode drops and the winding drop in the charging pulses
    expect(Math.max(...dc) - Math.min(...dc)).toBeLessThan(2.5);                                // filtered
  });
});

describe('transformers: centre-tapped', () => {
  for (const [ref, vh] of CT) it(`${ref}: each half is ${vh} V, in antiphase about the tap, and S1 to S2 is twice that`, () => {
    expect(COMPONENTS[ref].pins.map(p => p.name)).toEqual(['P1', 'P2', 'S1', 'CT', 'S2']);
    const els: El[] = [mains(1, 0, 230), xf(ref, { P1: 1, P2: 0, S1: 2, CT: 3, S2: 4 }), { t: 'R', a: 2, b: 3, v: 1e9 }, { t: 'R', a: 3, b: 4, v: 1e9 }, { t: 'R', a: 3, b: 0, v: 1e6 }];
    const { last } = run(els, 8);
    expect(rms(last.map(v => v[2] - v[3]))).toBeCloseTo(vh, 1); expect(rms(last.map(v => v[4] - v[3]))).toBeCloseTo(vh, 1);
    expect(rms(last.map(v => v[2] - v[4]))).toBeCloseTo(2 * vh, 1);
    expect(Math.max(...last.map(v => Math.abs((v[2] - v[3]) + (v[4] - v[3]))))).toBeLessThan(0.02); // S1 and S2 swing in opposite directions about CT
  });
  it('two-diode full-wave rectifier from the centre tap, and a +/- split supply', () => {
    const els: El[] = [mains(1, 0, 230), xf('TRF230-12CT', { P1: 1, P2: 0, S1: 2, CT: 3, S2: 4 }), { t: 'D', a: 2, b: 5 }, { t: 'D', a: 4, b: 5 }, { t: 'C', a: 5, b: 3, v: 1000e-6 }, { t: 'R', a: 5, b: 3, v: 200 }, { t: 'R', a: 3, b: 0, v: 1 }];
    const dc = run(els, 8, 0.12, 1200).last.slice(-300).map(v => v[5] - v[3]);
    expect(mean(dc)).toBeGreaterThan(12.5); expect(mean(dc)).toBeLessThan(16.5);                // 12 x 1.414 = 17, less a diode drop and the winding drop
    // split supply: positive and negative rails about the tap (ground)
    const sp: El[] = [mains(1, 0, 230), xf('TRF230-12CT', { P1: 1, P2: 0, S1: 2, CT: 0, S2: 3 }), { t: 'D', a: 2, b: 4 }, { t: 'D', a: 5, b: 3 }, { t: 'C', a: 4, b: 0, v: 1000e-6 }, { t: 'C', a: 0, b: 5, v: 1000e-6 }, { t: 'R', a: 4, b: 0, v: 1e3 }, { t: 'R', a: 0, b: 5, v: 1e3 }];
    const end = run(sp, 8, 0.12, 1200).last.slice(-300);
    expect(mean(end.map(v => v[4]))).toBeGreaterThan(12.5); expect(mean(end.map(v => v[5]))).toBeLessThan(-12.5);
  });
});

describe('transformer parts in the database and on the breadboard', () => {
  it('eight new parts, correct pin counts, SIP rows place consecutively, power pins are terminals', () => {
    const ids = [...PLAIN.map(p => p[0]).filter(x => x !== 'TRF230-12'), ...CT.map(p => p[0])]; expect(ids.length).toBe(8);
    for (const id of ids) { const d = COMPONENTS[id]; expect(d, id).toBeTruthy(); expect(d.model.type).toBe('transformer'); expect(d.pins.length).toBe(id.endsWith('CT') ? 5 : 4); expect(placeHoles(id, 'm:3:6')!.length).toBe(d.pins.length); }
    expect(placeHoles('TRF230-9CT', 'm:3:6')).toEqual(['m:3:6', 'm:4:6', 'm:5:6', 'm:6:6', 'm:7:6']);
  });
  it('a centre-tapped transformer wired on the breadboard gives 2 x 9 V across S1-S2', () => {
    const parts: Part[] = [
      { kind: 'AC', pins: ['r:0:0', 'r:1:0'], value: 230 }, { kind: 'IC', ref: 'TRF230-9CT', pins: placeHoles('TRF230-9CT', 'm:2:6')!, value: 0 },
      { kind: 'WIRE', pins: ['m:2:7', 'r:0:1'], value: 0 }, { kind: 'WIRE', pins: ['m:3:7', 'r:1:1'], value: 0 },
      { kind: 'R', pins: ['m:4:7', 'm:6:7'], value: 1000 },
    ];
    const nl = buildNetlist(parts); expect(nl.warnings).toEqual([]);
    const tr = transient(nl.els, nl.nodes, 0.06, 1200), a = nl.nodeOf('m:4:7'), b = nl.nodeOf('m:6:7');
    expect(rms(tr.v.slice(400).map(v => v[a] - v[b]))).toBeCloseTo(18 * 1000 / (1000 + 2 * 15 * (9 / 12) ** 2 * 0.7), 0);
  });
});
