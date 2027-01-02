import { field } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { TestClient } from './types.ts';

const threadIDField = field.id('conversation.thread');

export interface TestThread {
  readonly threadID: ReturnType<typeof threadIDField.parse>;

  // The inbox of the first agent in it.
  readonly inboxID: string;
  readonly membershipVersion: number;

  // The cause of an action that the thread's agent takes in it: the thread and the agent's inbox.
  readonly cause: readonly SubjectRef[];
}

// The thread of the given ID, or the one that last had a message, or null when there is none. Read
// from nixie each time, so a second client or a restarted host finds the same thread.
export async function readTestThread(
  client: TestClient,
  threadID?: string,
): Promise<TestThread | null> {
  const listed =
    'find' in client
      ? await client.act('conversation.list', {})
      : await client.act('conversation.list', {});

  invariant(listed.kind === 'done', () => `the thread list answered ${JSON.stringify(listed)}`);

  const thread = listed.value.items.find(
    (item) => threadID === undefined || item.threadID === threadID,
  );

  if (thread === undefined) {
    return null;
  }

  const [participant] = thread.participants;

  invariant(participant !== undefined, 'the thread has an agent');

  return {
    threadID: threadIDField.parse(thread.threadID),
    inboxID: participant.inboxID,
    membershipVersion: thread.membershipVersion,
    cause: [
      { type: 'conversation.thread', id: thread.threadID },
      { type: 'threads.thread', id: participant.inboxID },
    ],
  };
}
