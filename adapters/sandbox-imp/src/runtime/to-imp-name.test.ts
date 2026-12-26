import { expect, test } from 'bun:test';
import { toImpName } from './to-imp-name.ts';

test.each([
  { id: '0b6f1f43-0c1e-4d43-9b3e-6f7f2e4c9d10' },
  { id: '00000000-0000-4000-8000-000000000001' },
  { id: 'Garden Shed/1' },
])('it names the imp of $id in 31 characters that impd takes', (row) => {
  const name = toImpName(row.id);

  expect(name).toMatch(/^nixie-sbx-[\da-f]{21}$/u);
});

test('it gives the same ID the same name every time', () => {
  const first = toImpName('greenhouse');
  const second = toImpName('greenhouse');

  expect(second).toBe(first);
});

test('it gives two IDs two names', () => {
  const names = new Set([toImpName('greenhouse'), toImpName('potting-shed')]);

  expect(names.size).toBe(2);
});
