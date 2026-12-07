import { describe, it, expect } from 'vitest';
import { solve, transient, type El, type Wave } from '../src/solver';
import { buildNetlist, type Part } from '../src/breadboard';
import { COMPONENTS, icElement, placeHoles } from '../src/components';

// CD4047B: the timing is made by REAL parts, so these tests wire up a resistor and a capacitor the way the datasheet does and measure the waveforms
// against the datasheet formulas: astable Q period 4.40 RC, oscillator pin 2.20 RC (twice the frequency), one-shot pulse 2.48 RC.
const pinNo = (name: string) => { const i = COMPONENTS.CD4047.pins.findIndex(p => p.name === name); if (i < 0) throw new Error(`CD4047 has no pin ${name}`); return i + 1; };
const P = { C: pinNo('C'), R: pinNo('R'), RC: pinNo('RC'), NAST: pinNo('~ASTABLE'), AST: pinNo('ASTABLE'), NTRIG: pinNo('-TRIG'), PTRIG: pinNo('+TRIG'), RESET: pinNo('RESET'), RETRIG: pinNo('RETRIG'), Q: pinNo('Q'), NQ: pinNo('~Q'), OSC: pinNo('OSC') };
const R = 10e3, C = 10e-9, RC = R * C; // RC = 100 us
type Pin = 'H' | 'L' | Wave | { inv: Wave }; // tie to VDD, tie to VSS, drive 0 / 5 V from a source, or drive the inverse of a source (5 V first, then 0 V)
const near = (x: number, want: number, tol: number) => Math.abs(x / want - 1) <= tol;
/** 0 V until `t`, then 5 V until `2 t`, and so on: rising edges at t, 3t, 5t... and falling edges at 2t, 4t... (the solver's clock source rises at half its period) */
const risesAt = (t: number): Wave => ({ kind: 'clock', freq: 1 / (2 * t) });

/** Chip powered at 5 V with C from pin 1 to pin 3 and R from pin 2 to pin 3; `pins` says what each other pin is tied to or driven by. */
function rig(pins: Partial<Record<keyof typeof P, Pin>>, tStop: number, opt: { r?: number; c?: number; stepsPerRC?: number } = {}) {
  const r = opt.r ?? R, c = opt.c ?? C, rc = r * c;
  let next = 16;
  const nodeOf = new Map<number, number>(), extra: El[] = [];
  for (let p = 1; p <= 14; p++) nodeOf.set(p, p === 7 ? 0 : p === 14 ? 1 : p + 1);
  for (const [name, how] of Object.entries(pins) as [keyof typeof P, Pin][]) {
    const p = P[name];
    if (how === 'H') nodeOf.set(p, 1);
    else if (how === 'L') nodeOf.set(p, 0);
    else if ('inv' in how) { const hi = next++, n = next++; nodeOf.set(p, n); extra.push({ t: 'V', a: hi, b: 0, v: 5 }, { t: 'V', a: n, b: hi, v: -5, w: how.inv }); }
    else { const n = next++; nodeOf.set(p, n); extra.push({ t: 'V', a: n, b: 0, v: 5, w: how }); }
  }
  const els: El[] = [{ t: 'V', a: 1, b: 0, v: 5 }, { t: 'R', a: nodeOf.get(P.R)!, b: nodeOf.get(P.RC)!, v: r }, { t: 'C', a: nodeOf.get(P.C)!, b: nodeOf.get(P.RC)!, v: c }, ...extra,
    icElement({ ref: 'CD4047', pins: Array.from({ length: 14 }, (_, i) => `p${i + 1}`) }, h => nodeOf.get(+h.slice(1))!)!];
  const steps = Math.round(tStop / (rc / (opt.stepsPerRC ?? 500))), tr = transient(els, next, tStop, steps);
  const trace = (p: number) => tr.v.map(v => v[nodeOf.get(p)!]);
  const edges = (y: number[], rising: boolean) => { const out: number[] = []; for (let k = 1; k < y.length; k++) if (rising ? y[k - 1] < 2.5 && y[k] >= 2.5 : y[k - 1] >= 2.5 && y[k] < 2.5) out.push(tr.t[k - 1] + ((2.5 - y[k - 1]) / (y[k] - y[k - 1])) * (tr.t[k] - tr.t[k - 1])); return out; };
  return { tr, rc, q: trace(P.Q), nq: trace(P.NQ), osc: trace(P.OSC), rcNode: trace(P.RC), edges };
}
const periods = (e: number[]) => e.slice(1).map((x, i) => x - e[i]);
const pulses = (s: ReturnType<typeof rig>) => s.edges(s.q, true).map((u, i) => ({ start: u, end: s.edges(s.q, false)[i] }));

describe('CD4047B database entry', () => {
  it('uses the datasheet pinout (TI CD4047B): C R RC ~ASTABLE ASTABLE -TRIG VSS +TRIG RESET Q ~Q RETRIG OSC VDD', () => {
    expect(COMPONENTS.CD4047.pins.map(p => p.name)).toEqual(['C', 'R', 'RC', '~ASTABLE', 'ASTABLE', '-TRIG', 'VSS', '+TRIG', 'RESET', 'Q', '~Q', 'RETRIG', 'OSC', 'VDD']);
    expect(COMPONENTS.CD4047.package).toBe('DIP-14');
  });
});

describe('CD4047B astable (free-running: pins 4, 5, 6 to VDD, pins 8, 9, 12 to VSS)', () => {
  const free = { NAST: 'H', AST: 'H', NTRIG: 'H', PTRIG: 'L', RESET: 'L', RETRIG: 'L' } as const;
  it('Q period is 4.40 RC and the oscillator pin runs at twice that frequency (2.20 RC)', () => {
    const s = rig(free, 40 * RC), q = periods(s.edges(s.q, true)).slice(1), o = periods(s.edges(s.osc, true)).slice(1); // skip the shorter start-up cycle
    expect(q.length).toBeGreaterThanOrEqual(6); expect(o.length).toBeGreaterThanOrEqual(14);
    q.forEach(p => expect(near(p, 4.4 * RC, 0.02), `Q period ${(p / RC).toFixed(3)} RC`).toBe(true));
    o.forEach(p => expect(near(p, 2.2 * RC, 0.02), `OSC period ${(p / RC).toFixed(3)} RC`).toBe(true));
  });
  it('Q has a 50 % duty cycle and ~Q is always its complement', () => {
    const s = rig(free, 30 * RC), up = s.edges(s.q, true), down = s.edges(s.q, false), hi = down[3] - up[3], lo = up[4] - down[3];
    expect(near(hi, lo, 0.02), `high ${(hi / RC).toFixed(3)} RC, low ${(lo / RC).toFixed(3)} RC`).toBe(true);
    expect(s.q.findIndex((v, k) => (v > 2.5) === (s.nq[k] > 2.5)), 'first step where Q and ~Q agree (-1 = never)').toBe(-1);
  });
  it('the period follows R and C: it stays 4.4 RC when either one changes', () => {
    const ratio = (r: number, c: number) => { const s = rig(free, 40 * r * c, { r, c }), p = periods(s.edges(s.q, true)); return p[p.length - 1] / (r * c); };
    const base = ratio(R, C);
    expect(near(base, 4.4, 0.02)).toBe(true);
    expect(near(ratio(2 * R, C), base, 0.01)).toBe(true);
    expect(near(ratio(R, 2.2 * C), base, 0.01)).toBe(true);
    expect(near(ratio(47e3, 4.7e-9), base, 0.01)).toBe(true);
  });
  it('the RC node swings between about -VDD/2 and 1.5 VDD, like the classic two-inverter CMOS oscillator', () => {
    const s = rig(free, 30 * RC), tail = s.rcNode.slice(Math.floor(s.rcNode.length / 3));   // after the start-up cycle
    expect(Math.min(...tail)).toBeGreaterThan(-2.7); expect(Math.min(...tail)).toBeLessThan(-2.3);
    expect(Math.max(...tail)).toBeGreaterThan(7.3); expect(Math.max(...tail)).toBeLessThan(7.7);
  });
  it('gating: it runs when ASTABLE (pin 5) is high or ~ASTABLE (pin 4) is low, and stops (one-shot idle) with pin 5 low and pin 4 high', () => {
    const osc = (o: Parameters<typeof rig>[0]) => { const s = rig(o, 20 * RC); return s.edges(s.osc, true).length; };
    expect(osc({ ...free, NAST: 'H', AST: 'H' })).toBeGreaterThan(5);   // true gating, enabled
    expect(osc({ ...free, NAST: 'H', AST: 'L' })).toBe(0);              // true gating, disabled
    expect(osc({ ...free, NAST: 'L', AST: 'L' })).toBeGreaterThan(5);   // complement gating, enabled
    expect(osc({ ...free, NAST: 'H', AST: 'L' })).toBe(0);              // complement gating, disabled
  });
  it('RESET high stops the oscillator with Q low and ~Q high', () => {
    const s = rig({ ...free, RESET: 'H' }, 10 * RC);
    expect(Math.max(...s.q)).toBeLessThan(0.5); expect(Math.min(...s.nq)).toBeGreaterThan(4.5); expect(s.edges(s.osc, true).length).toBe(0);
  });
  it('an unpowered chip (VDD below 2 V) drives nothing', () => {
    const els: El[] = [{ t: 'V', a: 1, b: 0, v: 1 }, { t: 'R', a: 11, b: 0, v: 1000 }, icElement({ ref: 'CD4047', pins: Array.from({ length: 14 }, (_, i) => `p${i + 1}`) }, h => { const p = +h.slice(1); return p === 7 ? 0 : p === 14 ? 1 : [4, 5, 6].includes(p) ? 1 : [8, 9, 12].includes(p) ? 0 : p + 1; })!];
    const r = solve(els, 16); expect(r.ok).toBe(true); expect(Math.abs(r.v[11])).toBeLessThan(1e-3); // node 11 = pin 10 (Q)
  });
});

describe('CD4047B monostable (one-shot)', () => {
  // positive-edge trigger (datasheet): pin 4 to VDD; pins 5, 6, 9, 12 to VSS; trigger into pin 8
  const pos = (trig: Wave, extra: Parameters<typeof rig>[0] = {}): Parameters<typeof rig>[0] => ({ NAST: 'H', AST: 'L', NTRIG: 'L', RESET: 'L', RETRIG: 'L', PTRIG: trig, ...extra });
  it('idle until triggered: Q low, ~Q high', () => {
    const s = rig(pos(risesAt(50 * RC)), 5 * RC);   // trigger edge far in the future
    expect(Math.max(...s.q)).toBeLessThan(0.5); expect(Math.min(...s.nq)).toBeGreaterThan(4.5);
  });
  it('a rising edge on +TRIG gives one pulse of 2.48 RC at Q, and the inverse at ~Q', () => {
    const s = rig(pos(risesAt(10 * RC)), 14 * RC), p = pulses(s);
    expect(p.length).toBe(1);
    expect(p[0].start - 10 * RC, 'Q goes high within one time step of the trigger').toBeLessThan(0.02 * RC);
    expect(near(p[0].end - p[0].start, 2.48 * RC, 0.02), `pulse ${((p[0].end - p[0].start) / RC).toFixed(3)} RC`).toBe(true);
    expect(s.edges(s.nq, false)[0]).toBeCloseTo(p[0].start, 9);
    expect(s.nq[s.nq.length - 1]).toBeGreaterThan(4.5);
  });
  it('the pulse width does not depend on how long the trigger stays high', () => {
    const width = (rise: number, tStop: number) => { const p = pulses(rig(pos(risesAt(rise)), tStop))[0]; return p.end - p.start; };
    const brief = width(1 * RC, 8 * RC), held = width(10 * RC, 14 * RC); // trigger high for 1 RC (it falls in mid-pulse) vs 10 RC (still high long after the pulse)
    expect(near(brief, held, 0.01), `${(brief / RC).toFixed(3)} RC vs ${(held / RC).toFixed(3)} RC`).toBe(true);
    expect(near(brief, 2.48 * RC, 0.02)).toBe(true);
  });
  it('the pulse width scales with R and C (2.48 RC for any pair)', () => {
    const w = (r: number, c: number) => { const rc = r * c, p = pulses(rig(pos(risesAt(10 * rc)), 14 * rc, { r, c }))[0]; return (p.end - p.start) / rc; };
    expect(near(w(47e3, 4.7e-9), 2.48, 0.025)).toBe(true); expect(near(w(10e3, 100e-9), 2.48, 0.025)).toBe(true); expect(near(w(22e3, 1e-9), 2.48, 0.03)).toBe(true);
  });
  it('a trigger that is still high when the pulse ends does not start another (edge triggered)', () => {
    const p = pulses(rig(pos(risesAt(20 * RC)), 30 * RC)); // rising edge at 20 RC; stays high until 40 RC, long after the 2.48 RC pulse is over
    expect(p.length).toBe(1); expect(near(p[0].start, 20 * RC, 0.01)).toBe(true);
  });
  it('not retriggerable (pin 12 low): further trigger edges during the pulse are ignored', () => {
    const s = rig(pos(risesAt(0.4 * RC)), 3.2 * RC, { stepsPerRC: 1000 }), p = pulses(s);   // rising edges every 0.8 RC: 0.4, 1.2, 2.0, 2.8
    expect(p.length).toBe(1);
    expect(near(p[0].end - p[0].start, 2.48 * RC, 0.03), `pulse ${((p[0].end - p[0].start) / RC).toFixed(3)} RC`).toBe(true);
  });
  it('negative-edge trigger: a falling edge on -TRIG with +TRIG high gives the same pulse (pins 4, 8 to VDD; 5, 9, 12 to VSS)', () => {
    const s = rig({ NAST: 'H', AST: 'L', PTRIG: 'H', RESET: 'L', RETRIG: 'L', NTRIG: { inv: risesAt(10 * RC) } }, 14 * RC), p = pulses(s);
    expect(p.length).toBe(1); expect(near(p[0].start, 10 * RC, 0.01)).toBe(true);
    expect(near(p[0].end - p[0].start, 2.48 * RC, 0.02)).toBe(true);
  });
  it('RESET high ends a running pulse at once and holds Q low', () => {
    const s = rig(pos(risesAt(10 * RC), { RESET: risesAt(11 * RC) }), 14 * RC), p = pulses(s);   // trigger at 10 RC (would last to 12.48 RC), reset rises at 11 RC
    expect(p.length).toBe(1); expect(near(p[0].end, 11 * RC, 0.01), `ends at ${(p[0].end / RC).toFixed(3)} RC`).toBe(true);
    expect(s.q[s.q.length - 1]).toBeLessThan(0.5); expect(s.nq[s.nq.length - 1]).toBeGreaterThan(4.5);
  });
  it('RETRIGGER: a trigger edge with RETRIG high during the second part of the pulse restarts it', () => {
    // trigger at 1 RC; the first swing ends at 1 + ln 4 = 2.386 RC; +TRIG rises with RETRIG high at 3 RC (inside the second swing, pulse would end at 3.485 RC).
    // Restart forces the node up by VDD from its value then, which is 5 - 7.5 exp(-(3 - 2.386)) volts; it then falls to VDD/2 and recharges (RC ln 3).
    const tr = 1 + Math.log(4), a3 = 5 - 7.5 * Math.exp(-(3 - tr)), want = 3 + Math.log((a3 + 5) / 2.5) + Math.log(3);
    const base = pulses(rig(pos(risesAt(1 * RC)), 10 * RC, { stepsPerRC: 1000 }))[0];                         // +TRIG edges at 1, 3, 5, ... RC; pin 12 low: the one at 3 RC is ignored
    const re = pulses(rig(pos(risesAt(1 * RC), { RETRIG: 'H' }), 10 * RC, { stepsPerRC: 1000 }))[0];
    expect(near(base.end, 3.485 * RC, 0.02), `without retrigger the pulse ends at ${(base.end / RC).toFixed(3)} RC`).toBe(true);
    expect(near(re.end, want * RC, 0.03), `with retrigger it ends at ${(re.end / RC).toFixed(3)} RC, expected ${want.toFixed(3)} RC`).toBe(true);
    expect(re.end).toBeGreaterThan(base.end + 1 * RC);
  });
  it('RETRIGGER during the first part of the pulse has no effect (documented limitation)', () => {
    // +TRIG edges at 0.65, 1.95 and 3.25 RC with RETRIG high. The first starts the pulse (first swing until 0.65 + ln 4 = 2.036 RC), the second lands inside
    // that first swing and is ignored, so the pulse still ends at 0.65 + 2.485 = 3.135 RC; the third comes after the pulse is over.
    const p = pulses(rig(pos(risesAt(0.65 * RC), { RETRIG: 'H' }), 3.2 * RC, { stepsPerRC: 1000 }))[0];
    expect(near(p.end, 3.135 * RC, 0.02), `ends at ${(p.end / RC).toFixed(3)} RC`).toBe(true);
  });
});

describe('CD4047B on the breadboard and driving other chips', () => {
  const wire = (a: string, b: string): Part => ({ kind: 'WIRE', pins: [a, b], value: 0 });
  it('free-running oscillator wired like the datasheet: R and C on the board, no warnings, Q at 4.4 RC', () => {
    const holes = placeHoles('CD4047', 'm:0:5')!;   // pin 1 at m:0:5 ... pin 7 at m:6:5, pin 8 at m:6:4 ... pin 14 at m:0:4
    expect(holes[0]).toBe('m:0:5'); expect(holes[6]).toBe('m:6:5'); expect(holes[7]).toBe('m:6:4'); expect(holes[13]).toBe('m:0:4');
    const parts: Part[] = [
      { kind: 'V', pins: ['r:0:0', 'r:1:0'], value: 5 }, { kind: 'IC', ref: 'CD4047', pins: holes, value: 0 },
      wire('m:0:3', 'r:0:1'),                                                       // pin 14 VDD
      wire('m:6:8', 'r:1:1'),                                                       // pin 7 VSS
      wire('m:3:7', 'r:0:2'), wire('m:4:7', 'r:0:3'), wire('m:5:7', 'r:0:4'),       // pins 4, 5, 6 to VDD
      wire('m:6:3', 'r:1:2'), wire('m:5:3', 'r:1:3'), wire('m:2:3', 'r:1:4'),       // pins 8, 9, 12 to VSS
      { kind: 'R', pins: ['m:1:7', 'm:2:7'], value: R },                            // R: pin 2 to pin 3
      { kind: 'C', pins: ['m:0:7', 'm:2:8'], value: C },                            // C: pin 1 to pin 3
    ];
    const nl = buildNetlist(parts);
    expect(nl.warnings).toEqual([]); expect(nl.els.some(e => e.t === 'F')).toBe(true);
    expect(solve(nl.els, nl.nodes).ok).toBe(true);
    const tr = transient(nl.els, nl.nodes, 30 * RC, 30 * 400), q = tr.v.map(v => v[nl.nodeOf('m:4:4')]); // pin 10 = Q
    const up: number[] = []; for (let k = 1; k < q.length; k++) if (q[k - 1] < 2.5 && q[k] >= 2.5) up.push(tr.t[k]);
    const per = periods(up).slice(1); expect(per.length).toBeGreaterThanOrEqual(4);
    per.forEach(p => expect(near(p, 4.4 * RC, 0.03), `Q period ${(p / RC).toFixed(3)} RC`).toBe(true));
  });
  it('the OSC pin clocks a 74HC4017: the lit output advances one step per oscillator cycle', () => {
    const q4 = (n: string) => COMPONENTS['74HC4017'].pins.findIndex(p => p.name === n) + 1;
    const outs = Array.from({ length: 10 }, (_, i) => q4(`Q${i}`)), node47 = (p: number) => (p === 7 ? 0 : p === 14 ? 1 : [4, 5, 6].includes(p) ? 1 : [8, 9, 12].includes(p) ? 0 : p + 1);
    const node17 = (p: number) => p === q4('GND') ? 0 : p === q4('VCC') ? 1 : p === q4('CP') ? node47(P.OSC) : p === q4('~CE') || p === q4('MR') ? 0 : 20 + p;
    const els: El[] = [{ t: 'V', a: 1, b: 0, v: 5 }, { t: 'R', a: node47(P.R), b: node47(P.RC), v: R }, { t: 'C', a: node47(P.C), b: node47(P.RC), v: C },
      icElement({ ref: 'CD4047', pins: Array.from({ length: 14 }, (_, i) => `p${i + 1}`) }, h => node47(+h.slice(1)))!,
      icElement({ ref: '74HC4017', pins: Array.from({ length: 16 }, (_, i) => `p${i + 1}`) }, h => node17(+h.slice(1)))!];
    const tr = transient(els, 40, 30 * RC, 30 * 500), osc = tr.v.map(v => v[node47(P.OSC)]), up: number[] = [];
    for (let k = 1; k < osc.length; k++) if (osc[k - 1] < 2.5 && osc[k] >= 2.5) up.push(k);
    expect(up.length).toBeGreaterThanOrEqual(10);
    up.forEach((k, i) => { const k2 = k + 100; outs.forEach((p, o) => expect(tr.v[k2][node17(p)] > 2.5 ? 1 : 0, `OSC cycle ${i + 1}, Q${o}`).toBe(o === (i + 1) % 10 ? 1 : 0)); });
  });
});
