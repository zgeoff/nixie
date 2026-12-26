import { expect, test } from 'bun:test';
import { parseOnceLine } from './parse-once-line.ts';

test('it parses a printed result and keeps its other fields', () => {
  const line = parseOnceLine(
    '{"kind":"result","result":{"kind":"done","actionID":"a1","value":null}}',
  );

  expect(line).toStrictEqual({
    kind: 'result',
    result: { kind: 'done', actionID: 'a1', value: null },
  });
});

test('it parses printed rows', () => {
  const line = parseOnceLine(
    JSON.stringify({
      kind: 'rows',
      rows: {
        actions: [
          {
            action_id: 'a1',
            operation: 'post.held',
            state: 'asked',
            once_key: 'thread-1/call-1',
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
          once_key: 'thread-1/call-1',
        },
      ],
      reads: [],
      sends: [],
      questions: [],
    },
  });
});

test('it refuses a line of an unknown kind', () => {
  expect(() => parseOnceLine('{"kind":"other"}')).toThrow();
});
