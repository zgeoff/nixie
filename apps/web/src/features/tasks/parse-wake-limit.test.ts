import { expect, test } from 'bun:test';
import { parseWakeLimit } from './parse-wake-limit.ts';

test.each([
  { text: '1', times: 1 },
  { text: ' 20 ', times: 20 },
  { text: '1000', times: 1000 },
  { text: '0', times: null },
  { text: '1001', times: null },
  { text: '-3', times: null },
  { text: '1.5', times: null },
  { text: '1e2', times: null },
  { text: 'many', times: null },
  { text: '', times: null },
])('it reads "$text" as $times', (row) => {
  expect(parseWakeLimit(row.text)).toBe(row.times);
});
