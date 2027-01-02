import { expect, test } from 'bun:test';
import { convertInboxCause } from './convert-inbox-cause.ts';

test.each([
  ['conversation', [], [{ type: 'conversation.thread', id: 'conversation' }]],
  [
    'conversation',
    [{ type: 'conversation.thread', id: 'orchard' }],
    [{ type: 'conversation.thread', id: 'orchard' }],
  ],
  ['calls', [], []],
] as const)(
  'it names the thread only for an inbox of %s with the cause %j',
  (feature, cause, expected) => {
    expect(convertInboxCause(feature, cause)).toStrictEqual(expected);
  },
);
