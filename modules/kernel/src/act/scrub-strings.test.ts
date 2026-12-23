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
