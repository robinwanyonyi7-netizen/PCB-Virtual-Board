// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { initICPicker } from '../src/icpicker';
import { initWhatsNew, CURRENT, RELEASES } from '../src/whatsnew';
import { COMPONENTS, isSimulable } from '../src/components';

function setup() {
  document.body.innerHTML = '<header></header><div id="bar"><select><option value="7400">7400</option></select><button id="chip">Chip</button></div>';
  const picked: string[] = [];
  initICPicker({ bar: document.getElementById('bar')!, select: document.querySelector('select')!, chipTool: document.getElementById('chip') as HTMLButtonElement, onPick: id => picked.push(id) });
  const panel = document.getElementById('icpicker')!, search = panel.querySelector<HTMLInputElement>('.icp-search')!;
  const shown = () => [...panel.querySelectorAll<HTMLElement>('.icp-tile')].filter(t => !t.hidden).map(t => t.dataset.id!);
  const type = (v: string) => { search.value = v; search.dispatchEvent(new Event('input')); };
  return { panel, search, shown, type, picked };
}

describe('chip gallery search', () => {
  beforeEach(() => document.body.replaceChildren());
  it('has a search box and starts with every simulable chip visible', () => {
    const { search, shown } = setup();
    expect(search).toBeTruthy(); expect(shown().length).toBe(Object.keys(COMPONENTS).filter(isSimulable).length);
  });
  it('filters by name, function and pin name; all words must match; case-insensitive', () => {
    const { shown, type } = setup();
    type('cd4047'); expect(shown()).toEqual(['CD4047']);
    type('NOR'); expect(shown()).toEqual(expect.arrayContaining(['7402', 'CD4001', 'CD4002'])); expect(shown()).not.toContain('7400');
    type('quad comparator'); expect(shown()).toEqual(expect.arrayContaining(['LM339'])); expect(shown()).not.toContain('LM358');
    type('retrig'); expect(shown()).toEqual(['CD4047']);          // matches a pin name
    type('multiplexer'); expect(shown()).toEqual(expect.arrayContaining(['74HC153', '74HC151']));
  });
  it('hides empty categories, updates counts, shows a message when nothing matches, and restores on clear', () => {
    const { panel, type, shown } = setup(), total = shown().length;
    type('lm7805'); const groups = [...panel.querySelectorAll<HTMLElement>('details')];
    expect(groups.filter(g => !g.hidden).length).toBe(1); expect(groups.find(g => !g.hidden)!.querySelector('small')!.textContent).toBe('1');
    type('zzzzqq'); expect(shown()).toEqual([]); expect(panel.querySelector<HTMLElement>('.icp-none')!.hidden).toBe(false);
    type(''); expect(shown().length).toBe(total); expect(groups.every(g => !g.hidden)).toBe(true); expect(panel.querySelector<HTMLElement>('.icp-none')!.hidden).toBe(true);
  });
  it('Enter picks the first match; first Escape clears the text', () => {
    const { search, type, picked, panel } = setup(); document.getElementById('chip')!.click(); expect(panel.hidden).toBe(false);
    type('cd4040'); search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(picked).toEqual(['CD4040']); expect(panel.hidden).toBe(true);
    document.getElementById('chip')!.click(); type('xor');
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); expect(search.value).toBe('');
  });
  it('marks the new chips with a New badge', () => {
    const { panel } = setup();
    expect(panel.querySelector('.icp-tile[data-id="CD4047"] .icp-new')).toBeTruthy(); expect(panel.querySelector('.icp-tile[data-id="7400"] .icp-new')).toBeNull();
  });
});

describe("what's new pop-up", () => {
  beforeEach(() => { document.body.innerHTML = '<header></header>'; localStorage.clear(); });
  const host = () => document.querySelector('header') as HTMLElement;
  it('opens by itself the first time, lists the changes, and Got it closes and remembers', () => {
    initWhatsNew(host()); const ov = document.getElementById('whatsnew')!;
    expect(ov).toBeTruthy(); expect(ov.querySelector('[role=dialog]')!.getAttribute('aria-modal')).toBe('true');
    expect(ov.textContent).toContain('CD4047'); expect(ov.textContent).toContain('search');
    (ov.querySelector('.wn-ok') as HTMLButtonElement).click();
    expect(document.getElementById('whatsnew')).toBeNull(); expect(localStorage.getItem('vb-whatsnew-seen')).toBe(CURRENT);
  });
  it('stays closed on later visits but the header button reopens it; Escape and backdrop close it', () => {
    localStorage.setItem('vb-whatsnew-seen', CURRENT); initWhatsNew(host());
    expect(document.getElementById('whatsnew')).toBeNull();
    (document.getElementById('whatsnew-btn') as HTMLButtonElement).click(); expect(document.getElementById('whatsnew')).toBeTruthy();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); expect(document.getElementById('whatsnew')).toBeNull();
    (document.getElementById('whatsnew-btn') as HTMLButtonElement).click();
    document.getElementById('whatsnew')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); expect(document.getElementById('whatsnew')).toBeNull();
  });
  it('shows again when the version changes, and every announced new part exists', () => {
    localStorage.setItem('vb-whatsnew-seen', '0.0.1'); initWhatsNew(host()); expect(document.getElementById('whatsnew')).toBeTruthy();
    for (const id of RELEASES[0].newParts ?? []) expect(COMPONENTS[id], id).toBeTruthy();
  });
});
