import { expect, test } from 'bun:test';
import { parseJournalLine } from './parse-journal-line.ts';

test('it parses a printed result and keeps its other fields', () => {
  const line = parseJournalLine(
    '{"kind":"result","result":{"kind":"done","actionID":"a1","value":null}}',
  );

  expect(line).toStrictEqual({
    kind: 'result',
    result: { kind: 'done', actionID: 'a1', value: null },
  });
});

test('it parses printed rows', () => {
  const line = parseJournalLine(
    JSON.stringify({
      kind: 'rows',
      rows: {
        actions: [
          {
            action_id: 'a1',
            operation: 'post.held',
            state: 'asked',
            tool_use_id: 'use-1',
            journal_count: 0,
          },
        ],
        reads: [],
        sends: [],
        questions: [],
      },
    }),
  );

  expect(line).toStrictEqual({
    kind: 'rows',
    rows: {
      actions: [
        {
          action_id: 'a1',
          operation: 'post.held',
          state: 'asked',
          tool_use_id: 'use-1',
          journal_count: 0,
        },
      ],
      reads: [],
      sends: [],
      questions: [],
    },
  });
});

test('it refuses a line of an unknown kind', () => {
  expect(() => parseJournalLine('{"kind":"other"}')).toThrow();
});
