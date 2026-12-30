import { z } from 'zod';
import { readStoryQuestion } from './read-story-question.ts';
import type { StoryPart } from './types.ts';
import { writeStoryAnswer } from './write-story-answer.ts';

const openedThread = z.object({ threadID: z.string(), messageID: z.string() });
const createdAgent = z.object({ agentID: z.string() });
const joinedAgent = z.object({ membershipID: z.string() });
const CONVERSATION = 'threads.conversation-1';

export const THREAD_APPROVALS_STORY: StoryPart = {
  feature: 'conversation',
  name: 'thread-approvals',
  write: async (nixie) => {
    await nixie.act('rules.change', {
      kind: 'write',
      body: { name: 'ask before writing notes', ruling: 'ask', effects: ['notebook.write'] },
    });

    const agent = await nixie.act('agents.create', {
      name: 'Clover',
      tools: ['notebook_write'],
    });

    const opened = await nixie.act('conversation.create-thread', {
      message: 'Bulb inventory\nWrite down how many bulbs are left.',
      agentID: createdAgent.parse(agent).agentID,
    });

    const opening = openedThread.parse(opened);
    const threadID = opening.threadID;

    nixie.queueAnswers(
      {
        toolUses: [
          { name: 'notebook_write', input: { title: 'Bulb count', body: 'Six bulbs remain.' } },
        ],
      },
      { text: 'I asked before saving the count.' },
    );

    await nixie.runWorker(CONVERSATION);

    const card = await readStoryQuestion(nixie, 'Bulb count');

    await nixie.act('conversation.send', {
      threadID,
      membershipVersion: 1,
      message: 'Which shelf are they on?',
    });

    nixie.queueAnswers({ text: 'The bulbs are on the top shelf.' });

    await nixie.runWorker(CONVERSATION);

    await writeStoryAnswer(nixie, card, { choice: 'approve' });

    nixie.queueAnswers({ text: 'I saved the count.' });

    await nixie.runWorker('kernel.due');
    await nixie.runWorker(CONVERSATION);

    const guest = await nixie.act('agents.create', { name: 'Willow', tools: ['notebook_write'] });

    const joined = await nixie.act('conversation.add-agent', {
      threadID,
      agentID: createdAgent.parse(guest).agentID,
      share: [opening.messageID],
    });

    await nixie.act('conversation.remove-agent', {
      threadID,
      membershipID: joinedAgent.parse(joined).membershipID,
    });

    nixie.addRead({ operation: 'conversation.read-thread', input: { threadID } });
    nixie.addRead({ operation: 'kernel.result', input: { actionID: card.actionID } });
  },
  reads: [{ operation: 'conversation.list', input: {} }],
};
