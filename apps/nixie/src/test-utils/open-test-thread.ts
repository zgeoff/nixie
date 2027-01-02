import invariant from 'tiny-invariant';
import { readTestThread } from './read-test-thread.ts';
import type { TestThread } from './read-test-thread.ts';
import type { TestClient } from './types.ts';

// Opens a thread with the message, as the user's page does, which wakes the default agent there for
// a turn.
export async function openTestThread(
  client: TestClient,
  message = 'Good morning.',
): Promise<TestThread> {
  const opened =
    'find' in client
      ? await client.act('conversation.create-thread', { message })
      : await client.act('conversation.create-thread', { message });

  invariant(opened.kind === 'done', () => `the thread open answered ${JSON.stringify(opened)}`);

  const thread = await readTestThread(client, opened.value.threadID);

  invariant(thread !== null, 'the thread list holds the opened thread');

  return thread;
}
