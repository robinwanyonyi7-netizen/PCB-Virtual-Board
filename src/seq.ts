// Clocked (sequential) logic: flip-flops and counters.
// A chip is a list of units. Each unit keeps a small state vector [value, clkPrev, ...inputs sampled one step earlier].
// Outputs are combinational functions of that state (plus a few live inputs), so the solver can treat them like gate outputs.
// The state advances once per time step: a clock edge seen between two steps clocks the unit using the inputs sampled
// BEFORE the edge (so data that changes together with the clock is not captured early). Outputs therefore change one
// time step after the edge, which stands in for propagation delay.

export interface DFF { kind: 'dff'; clk: number; d: number; q: number; qn?: number; clr?: number; pre?: number; act_hi?: boolean }  // rising edge; clr, pre async and active low (active high when act_hi, as on the CD4013); qn, clr and pre are absent on chips that lack them (74HC273 has no ~Q and no preset)
export interface JKFF { kind: 'jkff'; clk: number; j: number; k: number; q: number; qn: number; clr: number; pre: number }       // falling edge; clr, pre active low, async
export interface Counter { kind: 'counter'; clk: number; clr: number; sync_clr?: boolean; load: number; data: number[]; cep: number; cet: number; q: number[]; tc: number } // 74HC161/163: rising edge; clr, load active low
export interface Ripple { kind: 'ripple'; clk: number; clr: number; q: number[] }                                                  // 74HC393: falling edge; clr active high, async
export interface Decade { kind: 'decade'; clk: number; ce: number; clr: number; q: number[]; co: number }                          // 74HC4017: rising edge while ce is low; clr active high, async; q = 10 one-hot outputs
export interface Shift595 { kind: 'shift595'; clk: number; ds: number; stcp: number; mr: number; oe: number; q: number[]; q7s: number } // clk = SHCP (rising), stcp = storage clock (rising), mr and oe active low; value = shift register | storage << 8; q outputs float while oe is high
export interface Latch373 { kind: 'latch373'; clk: number; oe: number; d: number[]; q: number[] }                                   // clk = LE: transparent while high, holds the last value when it falls; oe active low (outputs float)
/** CD4047 monostable / astable multivibrator. The timing network is REAL parts on the board: C between pins c and rc, R between pins r and rc.
 *  The chip drives c to the oscillator phase s and r to its complement (like the classic two-inverter CMOS RC oscillator) and watches rc against Vcc/2,
 *  which gives an oscillator period of RC ln 9 = 2.20 RC (Q = half of that frequency, so 4.40 RC) and a one-shot of RC ln 12 = 2.48 RC, as in the datasheet.
 *  clk = rc (sensed, never driven); astn is active low and ast active high (astable runs while ast is high OR astn is low); a rising edge on trp (with trm low)
 *  or a falling edge on trm (with trp high) starts the pulse; rtg = retrigger mode (a trigger edge while it is high restarts a running pulse); rst high clears (Q low, ~Q high). */
export interface MultiVib { kind: 'multivib'; clk: number; r: number; c: number; astn: number; ast: number; trm: number; trp: number; rst: number; rtg: number; q: number; qn: number; osc: number }
export type SeqUnit = DFF | JKFF | Counter | Ripple | Decade | Shift595 | Latch373 | MultiVib;
type Lv = (node: number) => boolean; // logic level of a node

/** Input nodes sampled each step, in a fixed order per kind (their previous values are what a clock edge acts on). */
export function inNodes(u: SeqUnit): number[] {
  switch (u.kind) {
    case 'dff': return [u.d];
    case 'jkff': return [u.j, u.k];
    case 'counter': return [u.clr, u.load, ...u.data, u.cep, u.cet];
    case 'ripple': return [];
    case 'decade': return [u.ce];
    case 'shift595': return [u.ds, u.stcp, u.mr];
    case 'latch373': return [];
    case 'multivib': return [u.astn, u.ast, u.trm, u.trp, u.rtg];
  }
}
export const unitLen = (u: SeqUnit) => 2 + inNodes(u).length;
/** Output nodes, in the same order as outputs(). */
export function outNodes(u: SeqUnit): number[] {
  switch (u.kind) {
    case 'dff': case 'jkff': return u.qn === undefined ? [u.q] : [u.q, u.qn];
    case 'multivib': return [u.c, u.r, u.q, u.qn, u.osc];
    case 'counter': return [...u.q, u.tc];
    case 'ripple': return u.q;
    case 'decade': return [...u.q, u.co];
    case 'shift595': return [...u.q, u.q7s];
    case 'latch373': return u.q;
  }
}
export const outCount = (units: SeqUnit[]) => units.reduce((s, u) => s + outNodes(u).length, 0);

/** Level-sensitive (asynchronous) override of the stored value, if any control is active. */
const asserted = (u: DFF | JKFF, node: number | undefined, lv: Lv) => node !== undefined && (('act_hi' in u && u.act_hi) ? lv(node) : !lv(node)); // is this async control active? (a chip without the pin never is)
/** Is the CD4047 in astable mode right now? ASTABLE (active high) or ~ASTABLE (active low) enables it; with neither the chip is a one-shot. */
const astableOn = (u: MultiVib, lv: Lv) => lv(u.ast) || !lv(u.astn);
function asyncValue(u: SeqUnit, v: number, lv: Lv): { v: number; active: boolean } {
  if (u.kind === 'dff' || u.kind === 'jkff') {
    const clr = asserted(u, u.clr, lv), pre = asserted(u, u.pre, lv);
    if (clr && pre) return { v: 1, active: true }; // both asserted: both outputs high (see outputs()), undefined afterwards; choose 1
    if (clr) return { v: 0, active: true };
    if (pre) return { v: 1, active: true };
  } else if (u.kind === 'counter') { if (!u.sync_clr && !lv(u.clr)) return { v: 0, active: true }; }
  else if (u.kind === 'shift595') { if (!lv(u.mr)) return { v: v & 0xff00, active: true }; } // master reset clears the shift register only
  else if (u.kind === 'latch373') return { v, active: false };
  else if (u.kind === 'multivib') { if (lv(u.rst)) return { v: 0, active: true }; } // external reset: everything idle, Q low, ~Q high
  else if (lv(u.clr)) return { v: 0, active: true };
  return { v, active: false };
}
export const effective = (u: SeqUnit, v: number, lv: Lv) => asyncValue(u, v, lv).v;

/** Output levels (node, high?, floating?) for a stored value v. Order matches outNodes(). */
export type Out = [number, boolean, boolean?];
export function outputs(u: SeqUnit, v: number, lv: Lv): Out[] {
  const w = effective(u, v, lv);
  switch (u.kind) {
    case 'dff': case 'jkff': { const both = asserted(u, u.clr, lv) && asserted(u, u.pre, lv); return u.qn === undefined ? [[u.q, both || w === 1]] : [[u.q, both || w === 1], [u.qn, both || w === 0]]; }
    case 'multivib': { // state bits: 1 = phase s (c pin high, r pin low), 2 = one-shot running, 4 = astable divide-by-two flip-flop
      const s = (w & 1) === 1, q = astableOn(u, lv) ? (w & 4) === 4 : (w & 2) === 2;
      return [[u.c, s], [u.r, !s], [u.q, q], [u.qn, !q], [u.osc, s]];
    }
    case 'counter': return [...u.q.map((n, i): Out => [n, ((w >> i) & 1) === 1]), [u.tc, lv(u.cet) && w === (1 << u.q.length) - 1]];
    case 'ripple': return u.q.map((n, i): Out => [n, ((w >> i) & 1) === 1]);
    case 'decade': return [...u.q.map((n, i): Out => [n, w === i]), [u.co, w < 5]];
    case 'shift595': { const hz = lv(u.oe); return [...u.q.map((n, i): Out => [n, ((w >> (8 + i)) & 1) === 1, hz]), [u.q7s, ((w >> 7) & 1) === 1]]; }
    case 'latch373': { const hz = lv(u.oe), open = lv(u.clk); return u.q.map((n, i): Out => [n, open ? lv(u.d[i]) : ((w >> i) & 1) === 1, hz]); }
  }
}

/** CD4047 state after one step. v = state bits (1 = phase s, 2 = one-shot running, 4 = astable divide-by-two), a = RC node above Vcc/2 now,
 *  prev / now = control levels [~ast, ast, -trig, +trig, retrig] one step ago / now.
 *  The RC node is real analog: while s = 1 the chip pushes the capacitor's far end high and the resistor's end low, so the node jumps up by Vcc and
 *  then decays toward ground; when it falls through Vcc/2 s flips and everything mirrors. That free-runs (astable). As a one-shot the chip rests with
 *  s = 0 (node charged to Vcc, nothing happens); a trigger forces s = 1 (node jumps to about 2 Vcc, falls through Vcc/2 after RC ln 4), then s = 0
 *  (node swings to -Vcc/2 and charges back up through Vcc/2 after RC ln 3), which ends the pulse: RC (ln 4 + ln 3) = 2.48 RC. */
function stepMultiVib(v: number, a: boolean, prev: number[], now: number[]): number {
  let s = v & 1, run = (v >> 1) & 1, qa = (v >> 2) & 1;
  if (now[1] === 1 || now[0] === 0) { // astable: the RC node decides the phase; Q toggles on every rising phase, so it runs at half the oscillator frequency
    const s2 = a ? 1 : 0;
    if (s2 && !s) qa ^= 1;
    s = s2; run = 0;
  } else { // monostable
    const x = (p: number[]) => p[3] === 1 && p[2] === 0, trig = x(now) && !x(prev), retrig = now[4] === 1; // trigger input = +TRIG and not -TRIG, rising edge; retrigger mode = RETRIG high (tie pins 8 and 12 together)
    if (!run) { s = 0; if (trig) { run = 1; s = 1; } }
    else if (trig && retrig) s = 1;     // trigger edge while RETRIG is high: restart (only has an effect in the second swing; in the first s is already 1, see the note in components.json)
    else if (s) s = a ? 1 : 0;          // first swing: ends when the node falls through Vcc/2
    else if (a) { run = 0; s = 0; }     // second swing: ends when the node rises back through Vcc/2, pulse over
  }
  return s | (run << 1) | (qa << 2);
}

/** Advance one unit by one time step. prev = its state vector from the previous step (undefined at the first solve: no edge is possible yet). */
function stepUnit(u: SeqUnit, prev: number[] | undefined, lv: Lv, on: boolean): number[] {
  const ins = inNodes(u).map(n => (lv(n) ? 1 : 0)), clk = lv(u.clk);
  if (!on) return [0, clk ? 1 : 0, ...ins.map(() => 0)]; // an unpowered chip forgets its state
  let v = prev ? prev[0] : 0;
  const clkPrev = prev ? prev[1] === 1 : clk, pin = prev ? prev.slice(2) : ins, a = asyncValue(u, v, lv);
  if (a.active) v = a.v;
  else if (prev) {
    const rising = !clkPrev && clk, falling = clkPrev && !clk;
    if (u.kind === 'dff' && rising) v = pin[0];
    else if (u.kind === 'jkff' && falling) v = pin[0] && pin[1] ? 1 - v : pin[0] ? 1 : pin[1] ? 0 : v;
    else if (u.kind === 'counter' && rising) {
      const w = u.data.length, [clr, load] = pin, cep = pin[2 + w], cet = pin[3 + w];
      if (u.sync_clr && !clr) v = 0;
      else if (!load) v = pin.slice(2, 2 + w).reduce((s, b, i) => s + (b ? 2 ** i : 0), 0);
      else if (cep && cet) v = (v + 1) % 2 ** w;
    }
    else if (u.kind === 'multivib') v = stepMultiVib(v, clk, pin, ins);
    else if (u.kind === 'ripple' && falling) v = (v + 1) % 2 ** u.q.length;
    else if (u.kind === 'decade' && rising && !pin[0]) v = (v + 1) % 10;
    else if (u.kind === 'shift595') { // inputs sampled one step earlier: [ds, stcp, mr]
      let sh = v & 0xff, st = (v >> 8) & 0xff;
      if (!pin[1] && lv(u.stcp)) st = sh;                        // storage takes the shift register as it was BEFORE this step's shift
      if (rising) sh = ((sh << 1) | (pin[0] ? 1 : 0)) & 0xff;
      v = sh | (st << 8);
    }
  }
  if (u.kind === 'latch373' && clk) v = u.d.reduce((s, n, i) => s + (lv(n) ? 2 ** i : 0), 0); // transparent while LE is high
  return [v, clk ? 1 : 0, ...ins];
}
/** State vector of a whole chip after this step (flat: units concatenated). */
export function stepUnits(units: SeqUnit[], prev: number[] | undefined, lv: Lv, on: boolean): number[] {
  const ok = prev && prev.length === units.reduce((s, u) => s + unitLen(u), 0);
  let off = 0;
  return units.flatMap(u => { const len = unitLen(u), p = ok ? prev!.slice(off, off + len) : undefined; off += len; return stepUnit(u, p, lv, on); });
}
/** Stored value of each unit (for outputs()), from a flat state vector. */
export function unitValues(units: SeqUnit[], st: number[] | undefined): number[] {
  const ok = st && st.length === units.reduce((s, u) => s + unitLen(u), 0);
  let off = 0;
  return units.map(u => { const v = ok ? st![off] : 0; off += unitLen(u); return v; });
}