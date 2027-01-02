import type { ScriptedProvider } from '@heynixie/agent/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { openTestThread } from './open-test-thread.ts';
import { readTestMessages } from './read-test-messages.ts';
import type { TestClient } from './types.ts';

// Opens a thread, waits for its answer, and then forgets the request it made of the model, so a test
// counts only the requests that come after. Call it while the script holds no reply.
export async function openAnsweredThread(client: TestClient, scripted: ScriptedProvider) {
  scripted.push({ text: 'Morning.' });

  const thread = await openTestThread(client);

  await waitFor(async () => {
    const read = await readTestMessages(client);

    invariant(read.value.length === 2, 'the thread is answered');
  });

  scripted.requests.splice(0);

  return thread;
}
