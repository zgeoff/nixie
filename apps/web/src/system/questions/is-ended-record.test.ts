import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../test-utils/build-mock-action-record.ts';
import { isEndedRecord } from './is-ended-record.ts';

test.each([
  { name: 'no record', record: undefined, expected: false },
  {
    name: 'an action that waits',
    record: buildMockActionRecord({ result: 'asked' }),
    expected: false,
  },
  {
    name: 'an action that prepares after your approval',
    record: buildMockActionRecord({ result: 'preparing' }),
    expected: false,
  },
  {
    name: 'an action that ran at once',
    record: buildMockActionRecord({ result: 'done' }),
    expected: true,
  },
  {
    name: 'a send under way',
    record: buildMockActionRecord({
      result: 'sending',
      sends: [{ sendID: 'send-1', outcome: 'pending', sources: [] }],
    }),
    expected: false,
  },
  {
    name: 'a send with an unknown end',
    record: buildMockActionRecord({
      result: 'sent',
      sends: [{ sendID: 'send-1', outcome: 'unknown', sources: [] }],
    }),
    expected: false,
  },
  {
    name: 'a send that failed',
    record: buildMockActionRecord({
      result: 'sent',
      sends: [{ sendID: 'send-1', outcome: 'failed', sources: [] }],
    }),
    expected: true,
  },
])('it answers $expected for $name', (row) => {
  expect(isEndedRecord(row.record)).toBe(row.expected);
});
