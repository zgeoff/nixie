import { createKernelPorts, defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import { threads } from '@heynixie/threads';
import type { FileRefusal, GivenFiles } from '@heynixie/threads';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { createTestConversation } from './create-test-conversation.ts';

// The conversation on a host with no worker, so no turn runs, beside a feature that sends to it. The
// user is the actor owner, and helper is another actor who may post.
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

    return {
      built,
      kit,
      garden: kit.feature({ operations: {} }),
      services: [
        ...built.services,
        search.create({
          openKeywordIndex: buildFakeKeywordIndex,
          encoder: {
            id: 'test',
            open: () => Promise.resolve(buildFakeEncoderSession({ meanings: {} })),
          },
          report: () => {},
        }),
      ] as const,
    };
  };

  const first = createParts();

  const testHost = await startTestHost({
    ports: kernelPorts,
    features: [...first.built.features, first.garden],
    services: first.services,
    actors: [{ id: 'owner', label: 'Owner' }, { id: 'assistant', label: 'Assistant' }, helper],
    startMs: 1_800_000_000_000,
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.operation === asking.operation && input.check.kind === 'new' ? 'ask' : 'allow',
        reason: { text: 'the test policy', credits: [] },
      }),
  });

  const [chat] = first.built.features;

  await testHost.write(chat, (tx) => first.built.open(tx.wired));

  return {
    store: testHost.store,
    chat,
    gives,
    giving,
    asking,
    owner: testHost.capability(),
    helper: testHost.host.capability(helper, ['conversation.post']),
    read: testHost.read,
    readKindPayloads: testHost.readKindPayloads,

    // Sends the text of a garden note, which the message copies.
    sendReading: (noteID: string, text: string) =>
      testHost.write(first.garden, (tx) =>
        first.kit.uses.messages.deliver(tx.wired, CONVERSATION_THREAD_ID, 'reading', {
          key: noteID,
          value: { text },

          wake: false,
        }),
      ),
    restart: async () => {
      const next = createParts();

      const restarted = await testHost.restart(
        [...next.built.features, next.garden],
        next.services,
      );

      return restarted.capability();
    },
  };
}
