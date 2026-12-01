import { expect, test } from 'bun:test';
import { pickLiveOpensRefusal } from './pick-live-opens-refusal';

test.each([
  { opened: 2, expected: {} },
  { opened: 2, expected: { opened: 2 } },
  { opened: 2, expected: { minOpened: 2 } },
  { opened: 3, expected: { minOpened: 2 } },
])('#pickLiveOpensRefusal accepts $opened opens when $expected is expected', (row) => {
  expect(pickLiveOpensRefusal(row.opened, row.expected)).toBeNull();
});

test('#pickLiveOpensRefusal refuses a count of opens that moved', () => {
  expect(pickLiveOpensRefusal(3, { opened: 2 })).toBe(
    'the browser opened its live stream 3 times, not 2',
  );
});

test('#pickLiveOpensRefusal refuses a count of opens below --min-opened', () => {
  expect(pickLiveOpensRefusal(0, { minOpened: 1 })).toBe(
    'the browser opened its live stream 0 times, not at least 1',
  );
});
