import { describe, it, expect } from 'vitest';
import { transient, solve, type El } from '../src/solver';
import { COMPONENTS, icElement } from '../src/components';

const pinNo = (ref: string, name: string) => { const i = COMPONENTS[ref].pins.findIndex(p => p.name === name); if (i < 0) throw new Error(`${ref} has no pin ${name}`); return i + 1; };
type Drive = 0 | 1 | { f: number };
/** Power a gates/seq chip at 5 V, drive named pins, run a transient, read pins as logic levels at given times. */
function sim(ref: string, drive: Record<string, Drive>, tStop = 3e-3, steps = 300) {
  const d = COMPONENTS[ref], m = d.model; if (m.type !== 'seq' && m.type !== 'gates') throw new Error('unsupported');
  const node = (p: number) => (p === m.gnd ? 0 : p === m.vcc ? 1 : p + 1);
  let next = d.pins.length + 2;
  const els: El[] = [{ t: 'V', a: 1, b: 0, v: 5 }, icElement({ ref, pins: d.pins.map((_, i) => `p${i + 1}`) }, h => node(+h.slice(1)))!];
  for (const [name, val] of Object.entries(drive)) {
    const n = node(pinNo(ref, name));
    if (typeof val === 'number') els.push({ t: 'V', a: n, b: 0, v: val ? 5 : 0 });
    else { const off = next++; els.push({ t: 'V', a: off, b: 0, v: 2.5 }, { t: 'V', a: n, b: off, v: 2.5, w: { kind: 'square', freq: val.f } }); }
  }
  const tr = transient(els, next, tStop, steps), dt = tStop / steps;
  return (name: string, time = tStop - dt) => (tr.v[Math.round(time / dt)][node(pinNo(ref, name))] > 2.5 ? 1 : 0);
}
const bits = (n: number, k: number) => Array.from({ length: k }, (_, i) => (n >> i) & 1);
const word = (at: (n: string, t?: number) => number, names: string[], t?: number) => names.reduce((s, nm, i) => s + (at(nm, t) << i), 0);
const T = 1e-3, F = 1000, after = (n: number) => n * T + 0.25 * T;

describe('new CMOS gates: truth tables', () => {
  const quads: [string, (a: number, b: number) => number][] = [
    ['CD4001', (a, b) => +!(a | b)], ['CD4011', (a, b) => +!(a & b)], ['CD4071', (a, b) => a | b], ['CD4081', (a, b) => a & b], ['CD4070', (a, b) => a ^ b]];
  for (const [ref, f] of quads) {
    it(`${ref}: all four gates, all input combinations`, () => {
      expect(COMPONENTS[ref].pins.map(p => p.name)).toEqual(['1A', '1B', '1Y', '2Y', '2A', '2B', 'VSS', '3A', '3B', '3Y', '4Y', '4A', '4B', 'VDD']);
      for (let g = 1; g <= 4; g++) for (let v = 0; v < 4; v++) {
        const [a, b] = bits(v, 2) as [number, number];
        const at = sim(ref, { [`${g}A`]: a as 0 | 1, [`${g}B`]: b as 0 | 1 });
        expect(at(`${g}Y`), `${ref} gate ${g} A=${a} B=${b}`).toBe(f(a, b));
      }
    });
  }
  it('CD4069: six inverters', () => {
    for (let g = 1; g <= 6; g++) for (const a of [0, 1] as const) expect(sim('CD4069', { [`${g}A`]: a })(`${g}Y`), `inverter ${g}`).toBe(1 - a);
  });
  it('CD4002: dual 4-input NOR (NC pins stay unused)', () => {
    for (const g of [1, 2]) for (let v = 0; v < 16; v++) {
      const b = bits(v, 4), drive: Record<string, 0 | 1> = {}; 'ABCD'.split('').forEach((c, i) => (drive[`${g}${c}`] = b[i] as 0 | 1));
      expect(sim('CD4002', drive)(`${g}Y`), `gate ${g} inputs ${v}`).toBe(v === 0 ? 1 : 0);
    }
    expect(COMPONENTS.CD4002.pins.filter(p => p.role === 'nc').length).toBe(2);
  });
  it('CD4069 / CD4002 pinouts', () => {
    expect(COMPONENTS.CD4069.pins.map(p => p.name)).toEqual(['1A', '1Y', '2A', '2Y', '3A', '3Y', 'VSS', '4Y', '4A', '5Y', '5A', '6Y', '6A', 'VDD']);
    expect(COMPONENTS.CD4002.pins.map(p => p.name)).toEqual(['1Y', '1A', '1B', '1C', '1D', 'NC', 'VSS', 'NC', '2A', '2B', '2C', '2D', '2Y', 'VDD']);
  });
});

describe('74HC139 dual decoder and 74HC153 dual multiplexer', () => {
  it('74HC139: exactly one active-low output per address, both halves, enable high turns all off', () => {
    for (const h of [1, 2]) {
      for (let v = 0; v < 4; v++) {
        const at = sim('74HC139', { [`~${h}G`]: 0, [`${h}A`]: (v & 1) as 0 | 1, [`${h}B`]: (v >> 1) as 0 | 1 });
        for (let y = 0; y < 4; y++) expect(at(`~${h}Y${y}`), `half ${h} addr ${v} Y${y}`).toBe(y === v ? 0 : 1);
      }
      const off = sim('74HC139', { [`~${h}G`]: 1, [`${h}A`]: 1, [`${h}B`]: 1 });
      for (let y = 0; y < 4; y++) expect(off(`~${h}Y${y}`)).toBe(1);
    }
  });
  it('74HC153: A is the select LSB, the output follows the chosen input, ~G high forces 0, halves share the selects', () => {
    for (let sel = 0; sel < 4; sel++) for (let data = 0; data < 16; data++) {
      const d = bits(data, 4), drive: Record<string, 0 | 1> = { A: (sel & 1) as 0 | 1, B: (sel >> 1) as 0 | 1, '~1G': 0, '~2G': 0 };
      d.forEach((x, i) => { drive[`1C${i}`] = x as 0 | 1; drive[`2C${i}`] = (1 - x) as 0 | 1; });
      const at = sim('74HC153', drive);
      expect(at('1Y'), `sel ${sel} data ${data}`).toBe(d[sel]); expect(at('2Y')).toBe(1 - d[sel]);
    }
    const g = sim('74HC153', { A: 0, B: 0, '~1G': 1, '1C0': 1, '~2G': 0, '2C0': 1 });
    expect(g('1Y')).toBe(0); expect(g('2Y')).toBe(1);
  });
});

describe('new flip-flops and counter', () => {
  it('CD4013: D is clocked in; SET and RESET are active HIGH', () => {
    const hold = (set: 0 | 1, reset: 0 | 1, d: 0 | 1) => { const at = sim('CD4013', { '1SET': set, '1RESET': reset, '1D': d, '1CLK': { f: F } }, 3.5e-3, 350); return [at('1Q', 3.4e-3), at('~1Q', 3.4e-3)]; };
    expect(hold(0, 0, 1)).toEqual([1, 0]);
    expect(hold(0, 0, 0)).toEqual([0, 1]);
    expect(hold(1, 0, 0)).toEqual([1, 0]);   // SET high wins over D = 0
    expect(hold(0, 1, 1)).toEqual([0, 1]);   // RESET high wins over D = 1
    expect(hold(1, 1, 0)).toEqual([1, 1]);   // both: Q and ~Q high, as on the datasheet
  });
  it('CD4013: second flip-flop is independent and clocks on the rising edge', () => {
    const at = sim('CD4013', { '1SET': 0, '1RESET': 0, '1D': 1, '1CLK': { f: F }, '2SET': 0, '2RESET': 0, '2D': 0, '2CLK': { f: F } }, 2e-3, 200);
    expect(at('1Q', 0.9 * T)).toBe(0); expect(at('1Q', after(1))).toBe(1); expect(at('2Q', after(1))).toBe(0); expect(at('~2Q', after(1))).toBe(1);
  });
  it('74HC175: four bits captured on the same edge; ~CLR clears all', () => {
    for (let v = 0; v < 16; v++) {
      const b = bits(v, 4), drive: Record<string, 0 | 1 | { f: number }> = { '~CLR': 1, CLK: { f: F } }; b.forEach((x, i) => (drive[`${i + 1}D`] = x as 0 | 1));
      const at = sim('74HC175', drive, 2e-3, 200);
      b.forEach((x, i) => { expect(at(`${i + 1}Q`, after(1)), `value ${v} bit ${i}`).toBe(x); expect(at(`~${i + 1}Q`, after(1))).toBe(1 - x); expect(at(`${i + 1}Q`, 0.9 * T)).toBe(0); });
    }
    const clr = sim('74HC175', { '~CLR': 0, CLK: { f: F }, '1D': 1, '2D': 1, '3D': 1, '4D': 1 }, 2e-3, 200);
    for (let i = 1; i <= 4; i++) { expect(clr(`${i}Q`, after(1))).toBe(0); expect(clr(`~${i}Q`, after(1))).toBe(1); }
  });
  it('74HC273: 8 bits captured on the rising edge, ~MR clears, no ~Q pins', () => {
    expect(COMPONENTS['74HC273'].pins.length).toBe(20);
    const q = [1, 2, 3, 4, 5, 6, 7, 8].map(i => `${i}Q`);
    for (const v of [0x00, 0xff, 0xa5, 0x5a, 0x81]) {
      const drive: Record<string, 0 | 1 | { f: number }> = { '~MR': 1, CLK: { f: F } }; bits(v, 8).forEach((x, i) => (drive[`${i + 1}D`] = x as 0 | 1));
      const at = sim('74HC273', drive, 2e-3, 200);
      expect(word(at, q, 0.9 * T)).toBe(0); expect(word(at, q, after(1))).toBe(v);
    }
    const drive: Record<string, 0 | 1 | { f: number }> = { '~MR': 0, CLK: { f: F } }; for (let i = 1; i <= 8; i++) drive[`${i}D`] = 1;
    expect(word(sim('74HC273', drive, 2e-3, 200), q, after(1))).toBe(0);
  });
  it('CD4040: counts falling edges, Q1 is the LSB, RESET high clears; pinout of all 12 outputs', () => {
    const names = Array.from({ length: 12 }, (_, i) => `Q${i + 1}`);
    expect(COMPONENTS.CD4040.pins.map(p => p.name)).toEqual(['Q12', 'Q6', 'Q5', 'Q7', 'Q4', 'Q3', 'Q2', 'VSS', 'Q1', 'CLK', 'RESET', 'Q9', 'Q8', 'Q10', 'Q11', 'VDD']);
    const at = sim('CD4040', { RESET: 0, CLK: { f: F } }, 40e-3, 4000);
    for (const n of [1, 2, 3, 5, 9, 16, 33, 37]) expect(word(at, names, (n + 0.25) * T - 0.5 * T), `after ${n} falling edges`).toBe(n); // clock starts high, n-th falling edge at (n - 0.5) ms
    const held = sim('CD4040', { RESET: 1, CLK: { f: F } }, 5e-3, 500);
    expect(word(held, names, 4.7e-3)).toBe(0);
  });
});

describe('LM339, TL072, regulators (DC)', () => {
  function dc(ref: string, wire: (n: (name: string) => number) => El[], vcc: number, vccPin: string, gndPin: string) {
    const d = COMPONENTS[ref]; const node = (name: string) => (name === gndPin ? 0 : name === vccPin ? 1 : pinNo(ref, name) + 1);
    const els: El[] = [{ t: 'V', a: 1, b: 0, v: vcc }, icElement({ ref, pins: d.pins.map((_, i) => `p${i + 1}`) }, h => node(d.pins[+h.slice(1) - 1].name))!, ...wire(node)];
    return { v: solve(els, 50).v, node };
  }
  it('LM339: each of four comparators pulls low while IN+ < IN-, high with the pull-up otherwise', () => {
    for (const k of [1, 2, 3, 4]) for (const plus of [3, 1]) {
      const { v, node } = dc('LM339', n => [{ t: 'V', a: 40, b: 0, v: 5 }, { t: 'R', a: 40, b: n(`OUT${k}`), v: 10000 }, { t: 'V', a: n(`IN${k}+`), b: 0, v: plus }, { t: 'V', a: n(`IN${k}-`), b: 0, v: 2 }], 5, 'VCC', 'GND');
      if (plus > 2) expect(v[node(`OUT${k}`)], `comparator ${k} high`).toBeGreaterThan(4.9); else expect(v[node(`OUT${k}`)], `comparator ${k} low`).toBeLessThan(0.1);
    }
    expect(COMPONENTS.LM339.pins.map(p => p.name)).toEqual(['OUT2', 'OUT1', 'VCC', 'IN1-', 'IN1+', 'IN2-', 'IN2+', 'IN3-', 'IN3+', 'IN4-', 'IN4+', 'GND', 'OUT4', 'OUT3']);
  });
  it('TL072: non-inverting amplifier with gain 3 on both amps (12 V supply)', () => {
    for (const k of [1, 2]) {
      const { v, node } = dc('TL072', n => [{ t: 'V', a: n(`IN${k}+`), b: 0, v: 1 }, { t: 'R', a: n(`OUT${k}`), b: n(`IN${k}-`), v: 20000 }, { t: 'R', a: n(`IN${k}-`), b: 0, v: 10000 }], 12, 'VCC', 'VEE');
      expect(v[node(`OUT${k}`)], `amp ${k}`).toBeCloseTo(3, 1);
    }
  });
  it('AMS1117-3.3 and LM78L05: regulate from a 9 V input, pinouts as on the datasheets', () => {
    expect(COMPONENTS['AMS1117-3.3'].pins.map(p => p.name)).toEqual(['GND', 'OUT', 'IN']);
    expect(COMPONENTS.LM78L05.pins.map(p => p.name)).toEqual(['OUT', 'GND', 'IN']);
    for (const [ref, vout] of [['AMS1117-3.3', 3.3], ['LM78L05', 5]] as const) {
      const d = COMPONENTS[ref]; const node = (name: string) => (name === 'GND' ? 0 : pinNo(ref, name));
      const els: El[] = [{ t: 'V', a: node('IN'), b: 0, v: 9 }, icElement({ ref, pins: d.pins.map((_, i) => `p${i + 1}`) }, h => node(d.pins[+h.slice(1) - 1].name))!, { t: 'R', a: node('OUT'), b: 0, v: 1000 }];
      expect(solve(els, 8).v[node('OUT')], ref).toBeCloseTo(vout, 1);
    }
  });
});

describe('database consistency for the added parts', () => {
  const added = ['CD4047', 'CD4001', 'CD4011', 'CD4071', 'CD4081', 'CD4070', 'CD4069', 'CD4002', '74HC139', '74HC153', 'CD4013', '74HC175', '74HC273', 'CD4040', 'LM339', 'TL072', 'AMS1117-3.3', 'LM78L05'];
  it('at least 15 new parts; the power pins of every logic chip have power roles', () => {
    expect(added.length).toBeGreaterThanOrEqual(15);
    for (const ref of added) {
      const d = COMPONENTS[ref]; expect(d, ref).toBeTruthy();
      if (d.model.type === 'seq' || d.model.type === 'gates') { expect(d.pins[d.model.vcc - 1].role, ref).toBe('vcc'); expect(d.pins[d.model.gnd - 1].role, ref).toBe('gnd'); }
    }
  });
});
