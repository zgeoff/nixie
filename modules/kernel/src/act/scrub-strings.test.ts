import { expect, test } from 'bun:test';
import { scrubStrings } from './scrub-strings.ts';

test('it cuts a value out of every string, however deep, and leaves everything else', () => {
  const scrubbed = scrubStrings(
    { note: 'key turnip-7', rows: [{ text: 'turnip-7' }, 4, null, true], count: 2 },
    (text) => text.replaceAll('turnip-7', '[cut]'),
  );

  expect(scrubbed).toStrictEqual({
    note: 'key [cut]',
    rows: [{ text: '[cut]' }, 4, null, true],
    count: 2,
  });
});

test('it cuts a value out of the keys too, and keeps what each one names', () => {
  const scrubbed = scrubStrings(
    { 'turnip-7': 'north', 'key TURNIP-7': 'south', beds: { 'turnip-7': 1 } },
    (text) => text.replaceAll(/(?:key )?turnip-7/giu, '[cut]'),
  );

  expect(scrubbed).toStrictEqual({ '[cut]': 'north', '[cut] 2': 'south', beds: { '[cut]': 1 } });
});

test('it passes an object that is not plain data through as it is', () => {
  const sownAt = new Date(0);

  const scrubbed = scrubStrings({ sownAt }, (text) => text.replaceAll('turnip-7', '[cut]'));

  expect(scrubbed).toStrictEqual({ sownAt });
});

test.each([
  { name: 'cuts a long number that is a secret', value: 44_715_512, scrubbed: '[cut]' },
  {
    name: 'keeps a long number that holds none',
    value: 1_767_225_600_000,
    scrubbed: 1_767_225_600_000,
  },
  { name: 'cuts a negative number that is one', value: -44_715_512, scrubbed: '-[cut]' },
  { name: 'keeps a count that reads like a short code', value: 123, scrubbed: 123 },
  { name: 'keeps a fraction that ends in one', value: 44_715.123, scrubbed: 44_715.123 },
])('it $name', (row) => {
  const scrubbed = scrubStrings({ total: row.value }, (text) =>
    text.replaceAll(/44715512|\b123\b/gu, '[cut]'),
  );

  expect(scrubbed).toStrictEqual({ total: row.scrubbed });
});
