import { expect, test } from 'bun:test';
import { parseSendUses } from './parse-send-uses.ts';

test.each([
  { name: 'no uses', uses: null, expected: [] },
  {
    name: 'one use',
    uses: '[{"type":"pump.engine","id":"engine-1"}]',
    expected: [{ type: 'pump.engine', id: 'engine-1' }],
  },
])('it reads a send with $name', (row) => {
  expect(parseSendUses({ uses: row.uses })).toStrictEqual(row.expected);
});
