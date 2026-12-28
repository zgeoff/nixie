import type { JsonValue } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { StoryNixie, StoryPart } from './types.ts';

// The assistant starts a check that asks the conversation a question, one that reports to the user
// alone and a blind one that names its model and ends silently. The user starts one of their own,
// writes on after it ended, forgets a message there and stops another.
export const CONVERSATION_THREADS_STORY: StoryPart = {
  feature: 'conversation',
  name: 'conversation-threads',
  write: async (nixie) => {
    await writeAskingCheck(nixie);
    await writeReport(nixie);
    await writeBlindCheck(nixie);
    await writeOwnThread(nixie);
    await writeStoppedCheck(nixie);
  },
  reads: [
    { operation: 'conversation.find', input: {} },
    { operation: 'conversation.find', input: { originThreadID: 'conversation' } },
    { operation: 'conversation.history', input: { threadID: 'conversation' } },
    { operation: 'conversation.read', input: {} },
  ],
};

const CONVERSATION = 'threads.conversation-1';

// The check waits until the conversation, which asks the user first, has answered it. Then it finishes
// and wakes the conversation.
async function writeAskingCheck(nixie: StoryNixie): Promise<void> {
  await nixie.act('conversation.post', { text: 'Plan the digging.' });

  nixie.queueAnswers(
    buildToolUse('threads_create', { message: 'Plan the digging of one bed.' }),
    { text: 'I am planning it.' },
    buildToolUse('threads_send', {
      threadID: 'conversation',
      message: 'Which bed is it?',
      wait: true,
    }),
    { text: 'I asked which bed it is.' },
    { text: 'Which bed do you mean?' },
  );

  await nixie.runWorker(CONVERSATION);

  const threadID = await readNewestThreadID(nixie);

  await nixie.act('conversation.post', { text: 'The north bed.' });

  nixie.queueAnswers(
    buildToolUse('threads_send', { threadID, message: 'It is the north bed.' }),
    { text: 'I told it.' },
    { text: 'Dig the north bed on Sunday.' },
    { text: 'The north bed is for Sunday.' },
  );

  await nixie.runWorker(CONVERSATION);
}

function buildToolUse(name: string, input: Readonly<Record<string, JsonValue>>) {
  return { toolUses: [{ name, input }] };
}

const listedThread = z.object({ threadID: z.string() });
const threadList = z.object({ items: z.array(listedThread) });

async function readNewestThreadID(nixie: StoryNixie): Promise<string> {
  const found = await nixie.act('conversation.find', {});

  const [newest] = threadList.parse(found).items;

  invariant(newest !== undefined, 'the assistant started a thread');

  nixie.addRead({ operation: 'conversation.history', input: { threadID: newest.threadID } });

  return newest.threadID;
}

async function writeReport(nixie: StoryNixie): Promise<void> {
  await nixie.act('conversation.post', { text: 'Tell me alone how the hedge does.' });

  nixie.queueAnswers(
    buildToolUse('threads_create', {
      message: 'Look at the hedge.',
      tools: ['notebook_read'],
      report: { threadID: 'conversation' },
    }),
    { text: 'You will hear.' },
    { text: 'The hedge is thin at the gate.' },
  );

  await nixie.runWorker(CONVERSATION);
}

async function writeBlindCheck(nixie: StoryNixie): Promise<void> {
  await nixie.act('conversation.post', { text: 'Have the seed count checked.' });

  nixie.queueAnswers(
    buildToolUse('threads_create', {
      message: 'Is 3 rows of 12 seeds 36 seeds?',
      blind: true,
      model: { provider: 'home', model: 'orchard-large' },
      returnOn: 'next-turn',
    }),
    { text: 'It is being checked.' },
    buildToolUse('turn_end_silently', {}),
  );

  await nixie.runWorker(CONVERSATION);
}

const sentMessage = z.object({ messageID: z.string() });

async function writeOwnThread(nixie: StoryNixie): Promise<void> {
  const threadID = await writeThread(nixie, 'Count the pears.');

  nixie.queueAnswers({ text: 'There are 12 pears.' });

  await nixie.runWorker(CONVERSATION);

  const sent = await nixie.act('conversation.send', {
    threadID,
    message: 'Count the bruised too.',
  });

  nixie.queueAnswers({ text: 'Two of them are bruised.' });

  await nixie.runWorker(CONVERSATION);
  await nixie.act('conversation.forget', { messageID: sentMessage.parse(sent).messageID });
}

const createdThread = z.object({ threadID: z.string(), startMessageID: z.string() });

// Starts a thread as the user, adds a read of it, and returns its ID.
async function writeThread(nixie: StoryNixie, message: string): Promise<string> {
  const created = await nixie.act('conversation.create', { message });

  const threadID = createdThread.parse(created).threadID;

  nixie.addRead({ operation: 'conversation.history', input: { threadID } });

  return threadID;
}

async function writeStoppedCheck(nixie: StoryNixie): Promise<void> {
  const created = await nixie.act('conversation.create', { message: 'Count the leaves.' });

  const thread = createdThread.parse(created);

  nixie.addRead({ operation: 'conversation.history', input: { threadID: thread.threadID } });

  await nixie.act('conversation.stop-check', {
    threadID: thread.threadID,
    messageID: thread.startMessageID,
  });
}
