import { readTestThread } from './read-test-thread.ts';
import type { TestClient } from './types.ts';

// The transcript of the first agent in the thread that last had a message, and none while there is no
// thread. Answers as a done read does, so a test can wait for what it holds.
export async function readTestTranscript(client: TestClient) {
  const thread = await readTestThread(client);

  if (thread === null) {
    return { kind: 'done' as const, value: [] };
  }

  const input = { threadID: thread.inboxID };

  return 'find' in client
    ? client.act('agent.transcript', input)
    : client.act('agent.transcript', input);
}
