import { z } from 'zod';
import type { StoryNixie, StoryPart } from './types.ts';

// The assistant carries a loaded tool into its next transcript, and writes a separate transcript in
// another thread.
export const AGENT_CARRY_OVER_STORY: StoryPart = {
  feature: 'agent',
  name: 'agent-carry-over',
  write: async (nixie) => {
    await writeLoaded(nixie);
    await writeOtherThread(nixie);
  },
  reads: [{ operation: 'agent.transcript', input: { threadID: 'conversation' } }],
};

const CONVERSATION = 'threads.conversation-1';
const USAGE = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 100, outputTokens: 20 };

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
