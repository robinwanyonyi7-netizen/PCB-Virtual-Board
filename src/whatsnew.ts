// "What's new" pop-up: shown once after an update (remembered in localStorage), and reopened any time from the header button.
export interface Release { version: string; date: string; title: string; items: { head: string; text: string }[]; newParts?: string[] }

// Newest first. To announce an update: add an entry at the top (a new version string makes the pop-up appear again for everyone).
export const RELEASES: Release[] = [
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
export const NEW_IDS = new Set(RELEASES[0].newParts ?? []); // these get a "New" badge in the chip gallery

const KEY = 'vb-whatsnew-seen';
const store = {
  get: () => { try { return localStorage.getItem(KEY); } catch { return null; } },
  set: (v: string) => { try { localStorage.setItem(KEY, v); } catch { /* private mode: the pop-up just shows again next visit */ } },
};
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[c]);

export function initWhatsNew(host: HTMLElement) {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.id = 'whatsnew-btn'; btn.className = 'wn-btn'; btn.title = "See what's new";
  btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = `What's new <i>${esc(CURRENT)}</i>`;
  host.append(btn);

  let overlay: HTMLElement | null = null, opener: Element | null = null;
  const close = () => {
    if (!overlay) return;
    overlay.remove(); overlay = null; store.set(CURRENT); document.body.classList.remove('wn-open');
    btn.classList.remove('wn-fresh'); btn.setAttribute('aria-expanded', 'false');
    (opener as HTMLElement | null)?.focus?.();
  };
  const open = () => {
    if (overlay) return;
    opener = document.activeElement;
    btn.setAttribute('aria-expanded', 'true'); document.body.classList.add('wn-open');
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
