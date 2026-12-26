import { expect, test } from 'bun:test';
import { readMessagesSince } from './read-messages-since.ts';
import { buildMockMessage } from './test-utils/build-mock-message.ts';

test('it reads the newest page in an empty conversation, so the first message shows', async () => {
  const inputs: unknown[] = [];
  const first = buildMockMessage({ messageID: 'msg-1', text: 'When do the ferns need water?' });

  const read = await readMessagesSince(
    null,
    100,
    (input) => {
      inputs.push(input);

      return Promise.resolve([first]);
    },
    () => true,
  );

  expect({ read, inputs }).toStrictEqual({
    read: [first],
    inputs: [{ newest: true, limit: 100 }],
  });
});

test('it reads every page after the newest message shown', async () => {
  const inputs: unknown[] = [];
  const second = buildMockMessage({ messageID: 'msg-2' });
  const third = buildMockMessage({ messageID: 'msg-3' });
  const fourth = buildMockMessage({ messageID: 'msg-4' });
  const pages = [[second, third], [fourth]];

  const read = await readMessagesSince(
    'msg-1',
    2,
    (input) => {
      inputs.push(input);

      return Promise.resolve(pages[inputs.length - 1] ?? []);
    },
    () => true,
  );

  expect({ read, inputs }).toStrictEqual({
    read: [second, third, fourth],
    inputs: [
      { afterMessageID: 'msg-1', limit: 2 },
      { afterMessageID: 'msg-3', limit: 2 },
    ],
  });
});
