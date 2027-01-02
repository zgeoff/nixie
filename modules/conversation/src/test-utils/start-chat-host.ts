import { createKernelPorts, defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import type { FileRefusal, GivenFiles } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { schemas } from '../ordinary/schemas.ts';
import { createTestConversation } from './create-test-conversation.ts';
import { pickDoneValue } from './pick-done-value.ts';

// The conversation on a host with no worker, so no turn runs, beside a feature that sends to it. The
// user is the actor owner, and helper is another actor who may send.
export async function startChatHost() {
  const kernelPorts = createKernelPorts();
  const helper = { id: 'helper', label: 'Helper' };
  const gives: GivenFiles[] = [];
  const giving: { refusal: FileRefusal | null } = { refusal: null };

  // The operation that the rules ask about, or null for none.
  const asking: { operation: string | null } = { operation: null };

  const createParts = () => {
    const built = createTestConversation({
      capability: kernelPorts.capability,
      ownerID: 'owner',
      assistantID: 'assistant',
      giveFiles: (_wired, request) => {
        gives.push(request);

        return Promise.resolve(giving.refusal);
      },
    });

    const reading = threads.messages.type({
      hasWords: true,
      value: z.object({ text: z.string() }),
    });

    const kit = defineFeature<object>()({
      name: 'garden',
      subjects: { note: { shortIDPrefix: 'nte', forget: 'plain' } },
      migrations: [],
      uses: {
        messages: threads.messages.use({
          reading,
        }),
      },
    });

    return { built, kit, garden: kit.feature({ operations: {} }) };
  };

  const first = createParts();

  const testHost = await startTestHost({
    ports: kernelPorts,
    features: [...first.built.features, first.garden],
    services: first.built.services,
    actors: [{ id: 'owner', label: 'Owner' }, { id: 'assistant', label: 'Assistant' }, helper],
    startMs: 1_800_000_000_000,
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.operation === asking.operation && input.check.kind === 'new' ? 'ask' : 'allow',
        reason: { text: 'the test policy', credits: [] },
      }),
  });

  const [chat] = first.built.features;
  const owner = testHost.capability();

  return {
    store: testHost.store,
    chat,
    gives,
    giving,
    asking,
    owner,
    helper: testHost.host.capability(helper, ['conversation.send']),
    read: testHost.read,
    readKindPayloads: testHost.readKindPayloads,

    // Opens a thread with the message, and gives the inbox of its one agent too.
    openThread: async (message: string) => {
      const opened = await owner.act('conversation.create-thread', { message });

      const receipt = pickDoneValue(opened);
      const threadID = schemas.threadIDInput.parse(receipt.threadID);

      const read = await owner.act('conversation.read-thread', { threadID });

      const [participant] = pickDoneValue(read).thread.participants;

      invariant(participant !== undefined, 'the thread has its agent');

      return { threadID, messageID: receipt.messageID, inboxID: participant.inboxID };
    },

    // Sends the text of a garden note to an agent's inbox, which the message copies.
    sendReading: (inboxID: string, noteID: string, text: string) =>
      testHost.write(first.garden, (tx) =>
        first.kit.uses.messages.deliver(tx.wired, inboxID, 'reading', {
          key: noteID,
          value: { text },

          wake: false,
        }),
      ),
    restart: async () => {
      const next = createParts();

      const restarted = await testHost.restart(
        [...next.built.features, next.garden],
        next.built.services,
      );

      return restarted.capability();
    },
  };
}
