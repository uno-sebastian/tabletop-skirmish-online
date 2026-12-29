import { describe, expect, test } from 'vitest';
import data from '../../src/data/glossary.json';
import { ENTRIES, MOST, explain, findTerms } from '../../src/ui/glossary';
import { ALIASES, RULES, ruleText } from '../../src/engine/rules';
import { TERRAIN_INFO } from '../../src/engine/terrain';

const terms = (t: string) => findTerms(t).map(f => f.term);

describe('glossary', () => {
  test('every entry explains itself, and no spelling belongs to two of them', () => {
    const seen = new Map<string, string>();
    for (const e of ENTRIES.values()) {
      expect(e.text.length, e.term).toBeGreaterThan(5);
      for (const w of [e.term, ...e.also]) {
        const k = e.exact ? w : w.toLowerCase();
        expect(seen.get(k) ?? e.term, w).toBe(e.term);
        seen.set(k, e.term);
      }
    }
    expect(data.entries.length).toBeGreaterThan(50);
  });
  test('every special rule, its other names and every kind of terrain have a box', () => {
    for (const n of [...Object.keys(RULES), ...Object.keys(ALIASES)]) expect(terms(`Has ${ruleText({ n, v: 2 })}, and more`)[0], n).toBe(n);
    for (const t of Object.values(TERRAIN_INFO)) expect(terms(t.name), t.name).toEqual([t.name]);
  });
  test('words are found once, whole, and with their number', () => {
    expect(findTerms('Rolls to hit, 2 hits. AP(+2)')).toEqual([{ at: 6, text: 'to hit', term: 'Hit' }, { at: 22, text: 'AP(+2)', term: 'AP' }]);
    // Rule names are ordinary words too, so those need their capital.
    expect(terms('a fast way to whole shields')).toEqual([]);
    expect(terms('Fast')).toEqual(['Fast']);
    expect(findTerms('Shaken', new Set(['Shaken']))).toEqual([]);
    expect(explain('AP', 'AP(2)')).toEqual({ title: 'AP(2)', text: 'Target has -2 to its defense rolls.' });
    expect(explain('AP')!.title).toBe('AP(X)');
    expect(explain('constructor')).toBeNull();
  });
  test('boxes lead on to others', () => {
    let at = 'AP';
    const open = new Set([at]);
    while (open.size < MOST) { at = findTerms(explain(at)!.text, open)[0].term; open.add(at); }
    expect(open.size).toBe(MOST);
  });
});
