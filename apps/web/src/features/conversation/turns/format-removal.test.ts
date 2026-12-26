import { expect, test } from 'bun:test';
import { buildMockMessage } from '../test-utils/build-mock-message.ts';
import { formatRemoval } from './format-removal.ts';

test.each([
  [{ messageID: 'msg-1' }, 'Removed a message of yours at nixie’s request.'],
  [{ messageID: 'msg-2' }, 'Removed a message at nixie’s request.'],
  [{ messageID: 'msg-0' }, 'Removed a message at nixie’s request.'],
  [{ actionID: 'action-1' }, 'Removed a tool call at nixie’s request.'],
  [undefined, 'Removed something at nixie’s request.'],
])('it words the forget of %o', (input, expected) => {
  const messages = [
    buildMockMessage({ messageID: 'msg-1' }),
    buildMockMessage({
      messageID: 'msg-2',
      author: { kind: 'actor', actorID: 'actor-assistant' },
    }),
  ];

  expect(formatRemoval(input, messages, 'actor-owner')).toBe(expected);
});
