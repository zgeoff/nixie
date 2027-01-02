import type { OutputOf } from '@heynixie/contract';
import invariant from 'tiny-invariant';
import { readTestThread } from './read-test-thread.ts';
import type { TestThread } from './read-test-thread.ts';
import type { TestClient } from './types.ts';

// Every message of the thread that last had one, oldest first, and none while there is no thread.
// Answers as a done read does, so a test can wait for what it holds.
export async function readTestMessages(client: TestClient) {
  const thread = await readTestThread(client);

  const value = thread === null ? [] : await readPage(client, thread.threadID);

  return { kind: 'done' as const, value };
}

type Messages = OutputOf<'conversation.read-thread'>['messages'];

async function readPage(
  client: TestClient,
  threadID: TestThread['threadID'],
  beforeMessageID?: string,
): Promise<Messages> {
  const input = { threadID, ...(beforeMessageID === undefined ? {} : { beforeMessageID }) };

  const read =
    'find' in client
      ? await client.act('conversation.read-thread', input)
      : await client.act('conversation.read-thread', input);

  invariant(read.kind === 'done', () => `the thread read answered ${JSON.stringify(read)}`);

  const messages = read.value.messages;
  const next = read.value.next;

  if (next === null) {
    return messages;
  }

  const earlier = await readPage(client, threadID, next);

  return [...earlier, ...messages];
}
