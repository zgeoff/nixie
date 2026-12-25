import { expect, test } from 'bun:test';
import { hasSend } from './has-send.ts';

test.each([
  { result: null, expected: false },
  { result: { kind: 'done', actionID: 'action-1', value: null }, expected: false },
  { result: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' }, expected: true },
  {
    result: { kind: 'sent', actionID: 'action-1', outcome: { kind: 'unknown', attempts: 1 } },
    expected: true,
  },
] as const)('it answers $expected for $result.kind', (row) => {
  expect(hasSend(row.result)).toBe(row.expected);
});
