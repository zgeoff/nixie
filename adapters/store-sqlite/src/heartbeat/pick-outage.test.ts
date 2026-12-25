import { expect, test } from 'bun:test';
import { pickOutage } from './pick-outage.ts';

test('it gives the time from when nixie was last alive until now', () => {
  expect(pickOutage('1000', 1000 + 11 * 60_000, 10 * 60_000)).toStrictEqual({
    fromMs: 1000,
    toMs: 1000 + 11 * 60_000,
  });
});

test.each([
  { title: 'nixie never ran', text: undefined },
  { title: 'the file holds no time', text: '10x' },
  { title: 'nixie was off for no longer than the notice time', text: '60000' },
  { title: 'the clock moved back', text: '9000000' },
])('it gives no outage when $title', (row) => {
  expect(pickOutage(row.text, 60_000 + 3 * 60_000, 3 * 60_000)).toBeNull();
});
