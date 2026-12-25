import { expect, test } from 'bun:test';
import { parseMeterText } from './parse-meter-text.ts';

test.each([
  { meter: 'turns', text: ' ', value: null },
  { meter: 'turns', text: ' 40 ', value: 40 },
  { meter: 'turns', text: '4.5', value: 'wrong' },
  { meter: 'turns', text: '0', value: 'wrong' },
  { meter: 'turns', text: '1e3', value: 'wrong' },
  { meter: 'dollars', text: '4.5', value: 4.5 },
  { meter: 'dollars', text: '0.0', value: 'wrong' },
  { meter: 'dollars', text: '-2', value: 'wrong' },
  { meter: 'dollars', text: '$2', value: 'wrong' },
] as const)('it reads "$text" as $value $meter', (row) => {
  expect(parseMeterText(row.meter, row.text)).toBe(row.value);
});
