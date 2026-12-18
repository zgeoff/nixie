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
