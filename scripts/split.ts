/** How long each test takes on average, in seconds. Each run gives the times in milliseconds of the tests that passed in it. */
export function average(runs: [string, number][][]): Record<string, number> {
  const all = new Map<string, number[]>();
  for (const [t, ms] of runs.flat()) all.set(t, [...(all.get(t) ?? []), ms]);
  return Object.fromEntries([...all].sort(([a], [b]) => (a < b ? -1 : 1)).map(([t, l]) => [t, +(l.reduce((a, b) => a + b, 0) / l.length / 1000).toFixed(1)]));
}

export interface Part { tests: string[]; time: number }

/**
 * Deals tests into parts that take about equally long: the longest first, each to the part with the least to do. Every test is
 * in exactly one part, and every machine that asks gets the same answer. One without a known time counts as an average one.
 */
export function split(tests: string[], times: Record<string, number>, parts: number): Part[] {
  const known = tests.flatMap(t => times[t] ?? []), usual = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
  const out: Part[] = Array.from({ length: parts }, () => ({ tests: [], time: 0 }));
  const all = tests.map(t => ({ t, s: times[t] ?? usual })).sort((a, b) => b.s - a.s || (a.t < b.t ? -1 : 1));
  for (const { t, s } of all) {
    const p = out.reduce((a, b) => (b.time < a.time ? b : a));
    p.tests.push(t);
    p.time += s;
  }
  return out;
}
