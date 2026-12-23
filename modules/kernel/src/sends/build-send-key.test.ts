import { expect, test } from 'bun:test';
import { buildSendKey } from './build-send-key.ts';

test.each([
  {
    name: 'the action and the place before any attempt',
    row: { action_id: 'act-1', refused_keys: 0, send_key: null },
    key: 'act-1.0',
  },
  {
    name: 'the count of plain refusals too after one',
    row: { action_id: 'act-1', refused_keys: 2, send_key: null },
    key: 'act-1.0.2',
  },
  {
    name: 'the key of the latest attempt while that one holds',
    row: { action_id: 'act-1', refused_keys: 2, send_key: 'act-1.0' },
    key: 'act-1.0',
  },
])('it gives $name', (row) => {
  expect(buildSendKey(row.row)).toBe(row.key);
});
