import { expect, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import invariant from 'tiny-invariant';
import { createTestConversation } from './create-test-conversation.ts';

test('it answers a message with the next reply of the script, on its own services', async () => {
  const kernelPorts = createKernelPorts();
  const ownerActor = { id: 'owner', label: 'Owner' };
  const assistantActor = { id: 'assistant', label: 'Assistant' };

  const built = createTestConversation({
    capability: kernelPorts.capability,
    ownerID: ownerActor.id,
    assistantID: assistantActor.id,
    replies: [{ text: 'Tonight.' }],
  });

  const testHost = await startTestHost({
    ports: kernelPorts,
    features: built.features,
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
    ],
    actors: [ownerActor, assistantActor],
    workers: 'running',
  });

  const owner = testHost.host.capability(ownerActor, ['conversation.post', 'conversation.read']);

  await owner.act('conversation.post', { text: 'When do I water the beans?' });

  await waitForQuiet();

  const read = await owner.act('conversation.read', {});

  invariant(read.kind === 'done', 'the owner reads the conversation');

  expect({ requests: built.requests.length, read: read.value }).toStrictEqual({
    requests: 1,
    read: [
      expect.objectContaining({ text: 'When do I water the beans?' }),
      expect.objectContaining({ text: 'Tonight.' }),
    ],
  });
});
