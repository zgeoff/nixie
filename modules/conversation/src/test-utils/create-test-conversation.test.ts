import { expect, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { schemas } from '../ordinary/schemas.ts';
import { createTestConversation } from './create-test-conversation.ts';
import { pickDoneValue } from './pick-done-value.ts';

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
    services: built.services,
    actors: [ownerActor, assistantActor],
    workers: 'running',
  });

  const owner = testHost.capability();

  const opened = await owner.act('conversation.create-thread', {
    message: 'When do I water the beans?',
  });

  await waitForQuiet();

  const read = await owner.act('conversation.read-thread', {
    threadID: schemas.threadIDInput.parse(pickDoneValue(opened).threadID),
  });

  expect({
    requests: built.requests.length,
    texts: pickDoneValue(read).messages.map((message) => message.text),
  }).toStrictEqual({ requests: 1, texts: ['When do I water the beans?', 'Tonight.'] });
});
