import { expect, test } from 'vitest';
import { metric } from '../../src/ui/measures';

test.each([
  ['Rush 8.6" into the building', 'Rush 21.5 cm into the building'],
  ['24"', '60 cm'], ['6"/12"', '15 cm/30 cm'], ['3/6"', '7.5/15 cm'],
  ['within 1 inch of it', 'within 2.5 cm of it'], ['12 inches', '30 cm'], ['a 3-inch base', 'a 7.5 cm base'],
  ['Battlefield, 48 by 48 inches', 'Battlefield, 120 by 120 cm'], ['Round 2 of 4, 3+', 'Round 2 of 4, 3+'],
])('%s is %s', (a, b) => expect(metric(a)).toBe(b));
