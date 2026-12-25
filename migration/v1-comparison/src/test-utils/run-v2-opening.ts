import invariant from 'tiny-invariant';
import { startScriptHost } from './start-script-host.ts';
import type { PausedConversation } from './start-script-host.ts';

// Runs steps 1 to 4 of the comparison's scripted conversation through v2's standard distribution,
// outside any test, and stops the host there.
export async function runV2Opening(): Promise<PausedConversation> {
  const cleanups: (() => void | Promise<void>)[] = [];

  const [run] = await Promise.allSettled([
    runSteps((cleanup) => {
      cleanups.push(cleanup);
    }),
  ]);

  const failures: unknown[] = run.status === 'rejected' ? [run.reason] : [];

  // Each cleanup runs even when one before it throws, so no folder stays behind.
  for (const cleanup of cleanups) {
    try {
      await cleanup();
    } catch (error) {
      failures.push(error);
    }
  }

  if (run.status === 'rejected' || failures.length > 0) {
    throw new AggregateError(failures, 'the opening of the conversation failed');
  }

  return run.value;
}

// v1 marks the pasted part of the message. In v2 a client can't say yet which part was pasted.
const FIRST_MESSAGE =
  'Here is the packet, and the shelf and the tray. Broad beans: sow 5 cm deep, 15 cm apart.';

// The two pictures of one pixel each that v1's recorder sends, in the same order.
const PICTURES = [
  {
    name: 'shelf.png',
    data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  },
  {
    name: 'tray.png',
    data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  },
] as const;

async function runSteps(
  addCleanup: (cleanup: () => void | Promise<void>) => void,
): Promise<PausedConversation> {
  const script = await startScriptHost({ kind: 'fresh', addCleanup });

  const wrote = await script.you.act('rules.change', {
    kind: 'write',
    body: { name: 'ask-memory-writes', ruling: 'ask', effects: ['memory.remember'] },
  });

  invariant(wrote.kind === 'done', `the rule write ended ${wrote.kind}`);

  script.startStep('a pasted text and pictures, and a memory write that asks');

  const citeFirstMessage = script.addCitingRemember(
    {
      gist: 'Broad beans go 5 cm deep',
      topic: 'garden',
      text: 'Broad beans are sown 5 cm deep and 15 cm apart.',
      subject: 'owner',
    },
    FIRST_MESSAGE,
  );

  script.addConversationReplies({ text: 'I asked you before I keep the depth.' });

  const files = [await script.upload(PICTURES[0]), await script.upload(PICTURES[1])];

  const firstMessageID = await script.post(FIRST_MESSAGE, files);

  await citeFirstMessage();

  await script.waitForReply('I asked you before I keep the depth.');

  script.startStep('a late answer');
  script.addConversationReplies({ text: 'The depth is kept.' });

  await script.approveQuestion('Broad beans');
  await script.waitForReply('The depth is kept.');

  script.startStep('a reminder');

  script.addConversationReplies(
    {
      toolUses: [
        {
          name: 'reminders_set',
          input: {
            name: 'Broad beans',
            note: 'Water the broad beans.',
            when: { at: '2027-05-08T08:00:00Z' },
          },
        },
      ],
    },
    { text: 'I will remind you at six.' },
  );

  await script.post('Remind me to water the beans at six.');
  await script.waitForReply('I will remind you at six.');

  script.startStep('a search');

  script.addConversationReplies(
    { toolUses: [{ name: 'memory_recall', input: { query: 'broad beans' } }] },
    { text: 'Five centimetres.' },
  );

  await script.post('How deep do the beans go?');
  await script.waitForReply('Five centimetres.');

  return script.pause(firstMessageID);
}
