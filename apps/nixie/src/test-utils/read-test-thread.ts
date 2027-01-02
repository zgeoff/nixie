import { field } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { TestClient } from './types.ts';

const threadIDField = field.id('conversation.thread');

export interface TestThread {
  readonly threadID: ReturnType<typeof threadIDField.parse>;

  // The inbox of the first agent in it.
  readonly inboxID: string;
  readonly membershipVersion: number;
}

// The thread that last had a message, or null while there is none. Read from nixie each time, so a
// second client or a restarted host finds the same thread.
export async function readTestThread(client: TestClient): Promise<TestThread | null> {
  const listed =
    'find' in client
      ? await client.act('conversation.list', {})
      : await client.act('conversation.list', {});

  invariant(listed.kind === 'done', () => `the thread list answered ${JSON.stringify(listed)}`);

  const [thread] = listed.value.items;

  if (thread === undefined) {
    return null;
  }

  const [participant] = thread.participants;

  invariant(participant !== undefined, 'the thread has an agent');

  return {
    threadID: threadIDField.parse(thread.threadID),
    inboxID: participant.inboxID,
    membershipVersion: thread.membershipVersion,
  };
}
