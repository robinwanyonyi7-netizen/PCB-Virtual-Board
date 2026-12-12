// "What's new" pop-up: shown once after an update (remembered in localStorage), and reopened any time from the header button.
export interface Release { version: string; date: string; title: string; items: { head: string; text: string }[]; newParts?: string[] }

// Newest first. To announce an update: add an entry at the top (a new version string makes the pop-up appear again for everyone).
export const RELEASES: Release[] = [
  {
    version: '0.5.0', date: '12 Dec 2026', title: 'The lab bench',
    items: [
      { head: 'A table under the board', text: 'The breadboard now sits on a wooden lab table, with a rubber bench mat and six slots in front of it.' },
      { head: 'Transformers and speakers on the bench', text: 'Pick a transformer or the new SPK8 / SPK4 speaker in the chip gallery and it lands on the next free slot, with big terminal posts. Use WIRE to connect a post to a breadboard hole.' },
      { head: 'Move, erase, listen', text: 'Drag a bench part to any empty slot to move it (wires follow; the slot lights green when it is free). Erase removes it with its wires. A speaker shakes and shows sound waves after Run DC, and warns if you overload it.' },
    ],
    newParts: ['SPK8', 'SPK4'],
  },
  {
    version: '0.4.0', date: '11 Dec 2026', title: 'More transformers',
    items: [
      { head: '8 new transformers', text: '230 V to 6, 9, 15 and 24 V; a 120 V to 12 V; and centre-tapped 6-0-6, 9-0-9 and 12-0-12 V types with pins P1, P2, S1, CT, S2.' },
      { head: 'Transformers now work in any circuit', text: 'The secondary can feed rectifiers, capacitors and regulators, and the voltage sags under load. Before, it only worked with a resistor load.' },
    ],
    newParts: ['TRF230-6', 'TRF230-9', 'TRF230-15', 'TRF230-24', 'TRF120-12', 'TRF230-6CT', 'TRF230-9CT', 'TRF230-12CT'],
  },
  {
    version: '0.3.0', date: '8 Dec 2026', title: 'A 3D look for the board',
    items: [
      { head: '3D look', text: 'Parts now have shading, soft shadows, metal pins and legs, and the holes look sunken. Use the 3D button under the zoom buttons to switch it on or off.' },
      { head: 'Resistor colour bands', text: 'Each resistor shows its colour code (for example orange-orange-brown for 330 ohm), so you can read the value off the board.' },
      { head: 'Tilt view', text: 'The Tilt button leans the board back in perspective. You can still place and wire parts while it is tilted.' },
    ],
  },
  {
    version: '0.2.0', date: '7 Dec 2026', title: '18 new chips and a search bar',
    items: [
      { head: 'Search the chip gallery', text: 'Type in the new search box to filter by chip name, what it does or a pin name (try "NOR", "counter", "5 V", "clock"). Press Enter to pick the first match.' },
      { head: 'CD4047 multivibrator', text: 'An RC oscillator and one-shot. Build its timing network from a real resistor and capacitor on the board; astable Q period is 4.4 RC.' },
      { head: 'More CMOS 4000 logic', text: 'CD4001, CD4002, CD4011, CD4069, CD4070, CD4071 and CD4081 gates, plus the CD4013 flip-flop and CD4040 12-stage counter.' },
      { head: 'More 74HC logic', text: '74HC139 decoder, 74HC153 multiplexer, 74HC175 quad flip-flop and 74HC273 octal register.' },
      { head: 'Analog and power', text: 'LM339 quad comparator, TL072 op-amp, and AMS1117-3.3 and LM78L05 regulators.' },
    ],
    newParts: ['CD4047', 'CD4001', 'CD4011', 'CD4071', 'CD4081', 'CD4070', 'CD4069', 'CD4002', '74HC139', '74HC153', 'CD4013', '74HC175', '74HC273', 'CD4040', 'LM339', 'TL072', 'AMS1117-3.3', 'LM78L05'],
  },
];
export const CURRENT = RELEASES[0].version;
export const NEW_IDS = new Set(RELEASES.flatMap(r => r.newParts ?? [])); // these get a "New" badge in the chip gallery (delete a release's newParts when its chips stop being new)

const KEY = 'vb-whatsnew-seen';
const store = {
  get: () => { try { return localStorage.getItem(KEY); } catch { return null; } },
  set: (v: string) => { try { localStorage.setItem(KEY, v); } catch { /* private mode: the pop-up just shows again next visit */ } },
};
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[c]);

export function initWhatsNew(host: HTMLElement) {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.id = 'whatsnew-btn'; btn.className = 'wn-btn'; btn.title = "See what's new";
  btn.innerHTML = `What's new <i>${esc(CURRENT)}</i>`;
  host.append(btn);

  let overlay: HTMLElement | null = null, opener: Element | null = null;
  const close = () => {
    if (!overlay) return;
    overlay.remove(); overlay = null; store.set(CURRENT);
    btn.classList.remove('wn-fresh'); (opener as HTMLElement | null)?.focus?.();
  };
  const open = () => {
    if (overlay) return;
    opener = document.activeElement;
    overlay = document.createElement('div');
    overlay.id = 'whatsnew'; overlay.className = 'wn-overlay';
    const rel = (r: Release, i: number) => `<section class="${i ? 'wn-old' : ''}"><h3>${esc(r.title)} <small>v${esc(r.version)} · ${esc(r.date)}</small></h3><ul>${r.items.map(it => `<li><b>${esc(it.head)}</b><span>${esc(it.text)}</span></li>`).join('')}</ul></section>`;
    overlay.innerHTML = `<div class="wn-card" role="dialog" aria-modal="true" aria-labelledby="wn-title"><div class="wn-top"><div><span class="wn-tag">Updated</span><h2 id="wn-title">What's new</h2></div><button type="button" class="wn-x" aria-label="Close" title="Close">✕</button></div><div class="wn-scroll">${RELEASES.map(rel).join('')}</div><div class="wn-foot"><button type="button" class="wn-ok">Got it</button></div></div>`;
    document.body.append(overlay);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.querySelector('.wn-x')!.addEventListener('click', close);
    const ok = overlay.querySelector<HTMLButtonElement>('.wn-ok')!; ok.addEventListener('click', close); ok.focus();
    overlay.addEventListener('keydown', e => { // keep Tab inside the pop-up
      if (e.key !== 'Tab') return;
      const f = [...overlay!.querySelectorAll<HTMLElement>('button')]; const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && overlay) { close(); e.preventDefault(); e.stopImmediatePropagation(); } }, true); // before the board's Esc = undo
  btn.addEventListener('click', open);
  if (store.get() !== CURRENT) { btn.classList.add('wn-fresh'); open(); }
  return { open, close };
}