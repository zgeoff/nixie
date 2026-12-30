import { z } from 'zod';
import { HOUR_MS, IDLE_WAKE_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// The assistant wakes on its own, sums up its transcript and starts fresh. It writes a separate
// transcript in another thread.
export const AGENT_TRANSCRIPT_STORY: StoryPart = {
  feature: 'agent',
  name: 'agent-transcript',
  write: async (nixie) => {
    await writeIdle(nixie);
    await writeLong(nixie);
    await writeFresh(nixie);
    await writeLoaded(nixie);
    await writeOtherThread(nixie);
  },
  reads: [{ operation: 'agent.transcript', input: { threadID: 'conversation' } }],
};

const CONVERSATION = 'threads.conversation-1';

// Nobody writes for days, so nixie wakes the assistant, which has nothing to say. It reads what it
// remembers as its transcript opens.
async function writeIdle(nixie: StoryNixie): Promise<void> {
  await nixie.act('memory.remember', {
    text: 'The beans like the south bed.',
    subject: 'shared',
    gist: 'where the beans go',
    topic: 'Garden/Beans',
    sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
    isPinned: true,
  });

  await nixie.act('conversation.post', { text: 'The seeds are in.' });

  nixie.queueAnswers({ text: 'Good.' });

  await nixie.runWorker(CONVERSATION);

  nixie.advance(IDLE_WAKE_MS + HOUR_MS);
  nixie.queueAnswers({ toolUses: [{ name: 'turn_end_silently', input: {} }] });

  await nixie.runWorker(CONVERSATION);
}

const USAGE = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 100, outputTokens: 20 };

// The transcript nears the end of the model's window, so the assistant is warned, then sums it up.
async function writeLong(nixie: StoryNixie): Promise<void> {
  await nixie.act('conversation.post', { text: 'List every bean.' });

  nixie.queueAnswers({ text: 'Broad, runner.', usage: { ...USAGE, inputTokens: 145_000 } });

  await nixie.runWorker(CONVERSATION);
  await nixie.act('conversation.post', { text: 'And every pea.' });

  nixie.queueAnswers({ text: 'Sugar snap.', usage: { ...USAGE, inputTokens: 170_000 } });

  await nixie.runWorker(CONVERSATION);
  await nixie.act('conversation.post', { text: 'And every leek.' });

  nixie.queueAnswers(
    { text: 'The user grows beans and peas.', usage: USAGE },
    { text: 'Musselburgh.', usage: USAGE },
  );

  await nixie.runWorker(CONVERSATION);
}

async function writeFresh(nixie: StoryNixie): Promise<void> {
  await nixie.act('conversation.start-fresh', {});
  await nixie.act('conversation.post', { text: 'Good morning.' });

  nixie.queueAnswers({ text: 'Good morning.' });

  await nixie.runWorker(CONVERSATION);
}

// A search loads a tool, which the next transcript carries on.
async function writeLoaded(nixie: StoryNixie): Promise<void> {
  await nixie.act('models.choose', {
    conversation: { provider: 'shed', model: 'orchard-small' },
  });

  await nixie.act('conversation.post', { text: 'Can you save it all somewhere safe?' });

  nixie.queueAnswers(
    { toolUses: [{ name: 'tool_search', input: { query: 'take a backup' } }] },
    { text: 'Yes, I can take a backup.', usage: { ...USAGE, inputTokens: 95_000 } },
  );

  await nixie.runWorker(CONVERSATION);
  await nixie.act('conversation.post', { text: 'Good to know.' });

  nixie.queueAnswers({ text: 'The user asked about backups.', usage: USAGE }, { text: 'Yes.' });

  await nixie.runWorker(CONVERSATION);

  await nixie.act('models.choose', {
    conversation: { provider: 'home', model: 'orchard-large' },
  });
}

const opening = z.object({ threadID: z.string() });
const inbox = z.object({ inboxID: z.string() });
const participation = z.object({ participants: z.tuple([inbox]) });
const listed = z.object({ thread: participation });

async function writeOtherThread(nixie: StoryNixie): Promise<void> {
  const opened = await nixie.act('conversation.create-thread', { message: 'Count the slugs.' });

  const threadID = opening.parse(opened).threadID;

  const history = await nixie.act('conversation.read-thread', { threadID });

  const [participant] = listed.parse(history).thread.participants;

  nixie.queueAnswers(
    { toolUses: [{ name: 'time_now', input: {} }] },
    { text: 'There are nine slugs.' },
  );

  await nixie.runWorker(CONVERSATION);

  nixie.addRead({ operation: 'agent.transcript', input: { threadID: participant.inboxID } });
}
