import { expect, test } from 'bun:test';
import { isConversationAction } from './is-conversation-action.ts';

test.each([
  ['the conversation asked for', [['threads.thread', 'conversation']], true],
  ['another agent of the conversation asked for', [['threads.thread', 'second-inbox']], true],
  [
    'a script of the conversation asked for',
    [
      ['threads.thread', 'script-1'],
      ['threads.thread', 'conversation'],
    ],
    true,
  ],
  [
    'a thread that the conversation started asked for',
    [
      ['threads.thread', 'conversation'],
      ['threads.thread', 'thread-1'],
    ],
    false,
  ],
  ['no thread asked for', [['kernel.action', 'conversation']], false],
] as const)('it tells an action that %s', (_case, cause, expected) => {
  const isAsked = isConversationAction({ cause: cause.map(([type, id]) => ({ type, id })) }, [
    'conversation',
    'second-inbox',
  ]);

  expect(isAsked).toBe(expected);
});
