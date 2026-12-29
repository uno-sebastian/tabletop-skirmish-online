import { expect, test } from 'vitest';
import { RULES } from '../../src/engine/rules';
import { BOOKS, BOOK } from '../helpers';

const sources = import.meta.glob('../**/*.test.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const tested = new Set(Object.values(sources).flatMap(t => [...t.matchAll(/\brule\(\s*'([^']+)'/g)].map(m => m[1])));

test('every rule we claim to support has a test', () => {
  const gaps = [...BOOK.values()].filter(r => r.status !== 'missing' && !tested.has(r.id)).map(r => r.id);
  expect(gaps).toEqual([]);
});

test('no test claims to cover a missing or unknown rule', () => {
  expect([...tested].filter(id => !BOOK.has(id) || BOOK.get(id)!.status === 'missing')).toEqual([]);
});

test('the engine and the rules file agree on which special rules exist', () => {
  const book = [...BOOKS.core, ...BOOKS.army].filter(r => /^(special|army)\./.test(r.id) && r.status !== 'missing').map(r => r.id.replace(/^\w+\./, ''));
  expect(Object.keys(RULES).sort()).toEqual(book.sort());
});

test('rule entries are well formed', () => {
  const all = Object.values(BOOKS).flat();
  expect(BOOK.size).toBe(all.length);
  for (const r of all) {
    expect(['implemented', 'simplified', 'missing'], r.id).toContain(r.status);
    expect(r.text.length, r.id).toBeGreaterThan(10);
    if (r.status !== 'implemented') expect(r.note ?? r.id, r.id).toBeTruthy();
    if (r.status === 'simplified') expect(r.note, `${r.id} needs a note saying how it differs`).toBeTruthy();
    for (const v of Object.values(r.values)) expect(typeof v, r.id).toBe('number');
  }
});
