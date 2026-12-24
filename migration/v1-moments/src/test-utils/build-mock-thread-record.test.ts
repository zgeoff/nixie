import { expect, test } from 'bun:test';
import { buildMockThreadRecord } from './build-mock-thread-record.ts';

test('it builds a record on the conversation thread, with the fields it is given', () => {
  expect(buildMockThreadRecord({ sequence: 3, kind: 'tool_called', messageSeq: 40 })).toStrictEqual(
    {
      sequence: 3,
      atMs: 3000,
      kind: 'tool_called',
      thread: 'conversation',
      payload: {},
      content: { kind: 'open', fields: {} },
      messageSeq: 40,
      parent: null,
      callSequence: null,
    },
  );
});
