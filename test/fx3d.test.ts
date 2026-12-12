 // @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { bands, BAND_COLORS as C } from '../src/fx';

describe('resistor colour code', () => {
  const [bk, br, rd, or, ye, gn, bl, vi, gy, wh] = C;
  it('matches the standard code for common values', () => {
    expect(bands(330)).toEqual([or, or, br, '#d4af37']);
    expect(bands(4700)).toEqual([ye, vi, rd, '#d4af37']);
    expect(bands(10)).toEqual([br, bk, bk, '#d4af37']);
    expect(bands(100000)).toEqual([br, bk, ye, '#d4af37']);
    expect(bands(1e6)).toEqual([br, bk, gn, '#d4af37']);
    expect(bands(2.2e6)).toEqual([rd, rd, gn, '#d4af37']);
    expect(bands(68)).toEqual([bl, gy, bk, '#d4af37']);
    expect(bands(820)).toEqual([gy, rd, br, '#d4af37']);
    expect(bands(99999)).toEqual([br, bk, ye, '#d4af37']);   // rounds up to 100k
    expect(bands(9.1e9)).toEqual([wh, br, gy, '#d4af37']);
  });
  it('returns null when the value cannot be shown', () => { expect(bands(0)).toBeNull(); expect(bands(5)).toBeNull(); expect(bands(NaN)).toBeNull(); expect(bands(1e12)).toBeNull(); });
});

describe('3D look toggle', () => {
  it('draws shaded parts, toggles with the 3D and Tilt buttons, and remembers the choice', async () => {
    localStorage.clear();
    document.body.innerHTML = '<div id="app"></div><div id="bar"></div><pre id="out"></pre>';
    await import('../src/main');
    const svg = document.querySelector('#app svg')!, btn = (t: string) => [...document.querySelectorAll('#bar button')].find(b => b.textContent === t) as HTMLButtonElement;
    expect(svg.classList.contains('fx3d')).toBe(true); expect(btn('3D').getAttribute('aria-pressed')).toBe('true');
    expect(svg.querySelector('#fx-sh')).toBeTruthy(); expect(svg.querySelectorAll('.fxonly').length).toBeGreaterThan(100); // board bevel + a shaded rim and hole for every hole
    const holes = () => [...document.querySelectorAll('svg circle')].filter(c => c.getAttribute('fill') === 'transparent');
    btn('R').click(); holes()[0].dispatchEvent(new MouseEvent('click', { bubbles: true })); holes()[3].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const gold = (n: string) => [...svg.querySelectorAll(`line[stroke="${n}"]`)].length;
    expect(gold('#d4af37')).toBeGreaterThan(0);                                            // tolerance band of the 330 ohm resistor
    expect(svg.querySelectorAll('circle[fill="url(#fx-pin)"]').length).toBeGreaterThanOrEqual(2); // metal lead ends
    btn('3D').click();
    expect(svg.classList.contains('fx3d')).toBe(false); expect(svg.querySelectorAll('circle[fill="url(#fx-pin)"]').length).toBe(0); expect(gold('#d4af37')).toBe(0);
    expect(document.querySelector('#app svg g[filter]')).toBeNull();
    btn('Tilt').click();                                                                    // Tilt switches the 3D look back on
    expect(svg.classList.contains('tilt')).toBe(true); expect(svg.classList.contains('fx3d')).toBe(true);
    expect(JSON.parse(localStorage.getItem('vb.fx')!)).toEqual({ fx: true, tilt: true });
    btn('3D').click(); expect(svg.classList.contains('tilt')).toBe(false);                  // turning 3D off also levels the board
    expect(JSON.parse(localStorage.getItem('vb.fx')!)).toEqual({ fx: false, tilt: false });
  });
});
