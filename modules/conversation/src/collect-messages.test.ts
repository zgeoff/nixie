import { expect, test } from 'bun:test';
import { collectMessages } from './collect-messages.ts';

test('it returns a row whose text opened as a present message from its author', () => {
  expect(
    collectMessages([
      {
        row: {
          message_id: 'm-1',
          event_id: 'e-1',
          seq: 1,
          at_ms: 5,
          author_kind: 'actor',
          author: 'a-1',
          forgotten: false,
          context_id: null,
        },
        opened: { kind: 'present', text: 'Morning' },
      },
    ]),
  ).toStrictEqual([
    {
      messageID: 'm-1',
      atMs: 5,
      author: { kind: 'actor', actorID: 'a-1' },
      state: 'present',
      text: 'Morning',
    },
  ]);
});

test.each([
  { opened: null, why: 'marked forgotten' },
  { opened: { kind: 'erased' } as const, why: 'erased' },
])('it returns a forgotten message that keeps its sender when the row is $why', (testCase) => {
  expect(
    collectMessages([
      {
        row: {
          message_id: 'm-2',
          event_id: 'e-2',
          seq: 2,
          at_ms: 6,
          author_kind: 'sender',
          author: 'garden-bot',
          forgotten: testCase.opened === null,
          context_id: null,
        },
        opened: testCase.opened,
      },
    ]),
  ).toStrictEqual([
    {
      messageID: 'm-2',
      atMs: 6,
      author: { kind: 'sender', sender: 'garden-bot' },
      state: 'forgotten',
    },
  ]);
});

test('it reports a message whose text would not open as damaged, with the detail', () => {
  expect(
    collectMessages([
      {
        row: {
          message_id: 'm-3',
          event_id: 'e-3',
          seq: 3,
          at_ms: 7,
          author_kind: 'actor',
          author: 'a-1',
          forgotten: false,
          context_id: null,
        },
        opened: { kind: 'damaged', detail: 'payload could not be opened for event e-3' },
      },
    ]),
  ).toStrictEqual([
    {
      messageID: 'm-3',
      atMs: 7,
      author: { kind: 'actor', actorID: 'a-1' },
      state: 'damaged',
      detail: 'payload could not be opened for event e-3',
    },
  ]);
});
