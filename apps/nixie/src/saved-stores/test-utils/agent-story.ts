import { z } from 'zod';
import { STORY_MARK } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// The assistant answers with tools and with memory, continues after a message is forgotten, fails and tries again, and
// is cut by a restart.
export const AGENT_STORY: StoryPart = {
  feature: 'agent',
  write: async (nixie) => {
    await writeToolUses(nixie);
    await writeForgotten(nixie);
    await writeRetried(nixie);
    await writeCut(nixie);
  },
  reads: [{ operation: 'agent.transcript', input: { threadID: 'conversation' } }],
  dataKeys: [
    // What a tool takes, and what the model gave it, are the tool's own.
    'payload.tools.inputSchema.**',
    'payload.loads.inputSchema.**',
    'payload.message.content.input.**',
    'payload.input.**',
  ],
};

const CONVERSATION = 'threads.conversation-1';
const USAGE = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 100, outputTokens: 20 };

// A turn that reads the memory, uses tools that keep words, ask and fail, and thinks as it goes.
async function writeToolUses(nixie: StoryNixie): Promise<void> {
  const beans = await nixie.actAs('assistant', 'memory.remember', {
    text: 'The beans like the south bed.',
    subject: 'shared',
    gist: 'where the beans go',
    topic: 'Garden/Beans',
    sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
  });

  await nixie.act('skills.write', {
    name: 'pruning',
    files: [
      {
        path: 'SKILL.md',
        text: `---\nname: pruning\ndescription: Prunes the pear tree ${STORY_MARK}.\n---\n${STORY_MARK} Cut above a bud. ${STORY_MARK}\n`,
      },
    ],
  });

  await nixie.act('conversation.post', { text: 'Is it time to water the beans?' });

  nixie.queueAnswers(
    {
      reasoning: [
        { type: 'reasoning', text: 'The time first.', signature: 'signed-1' },
        { type: 'reasoning', text: '', signature: 'signed-2', isRedacted: true },
      ],
      text: 'I will look.',
      toolUses: [
        { name: 'time_now', input: {} },
        { name: 'memory_recall', input: { query: 'beans' } },
        { name: 'skills_read', input: { name: 'pruning' } },
        { name: 'memory_retire', input: { itemID: 'mem_zzzz', version: 1 } },
        {
          name: 'rules_propose_mandate',
          input: {
            title: 'The south bed today',
            rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
            until: '2026-03-02T20:00:00Z',
          },
        },
        {
          name: 'notebook_write',
          input: { title: 'Surprise', body: 'A trowel.', isPrivate: true },
        },
      ],
      usage: USAGE,
    },
    { text: 'Yes, water them now.', usage: USAGE },
  );

  await nixie.runWorker(CONVERSATION);

  // your correction reaches the assistant as news, so a later turn has been given the memory
  await nixie.act('memory.edit', {
    itemID: z.object({ itemID: z.string() }).parse(beans).itemID,
    version: 1,
    text: 'The beans like the east bed.',
  });
}

const postedMessage = z.object({ messageID: z.string() });

// The conversation loses the message. The model continues with the same transcript.
async function writeForgotten(nixie: StoryNixie): Promise<void> {
  const posted = await nixie.act('conversation.post', { text: 'The trowel is a surprise.' });

  nixie.queueAnswers({ text: 'I will keep it quiet.' });

  await nixie.runWorker(CONVERSATION);
  await nixie.act('conversation.forget', { messageID: postedMessage.parse(posted).messageID });
  await nixie.act('conversation.post', { text: 'What is left to do?' });

  nixie.queueAnswers({ text: 'The beans.' });

  await nixie.runWorker(CONVERSATION);
}

// A message that comes while the turn waits to try again cuts the wait short.
async function writeRetried(nixie: StoryNixie): Promise<void> {
  await nixie.act('conversation.post', { text: 'And the peppers?' });

  nixie.queueAnswers({
    fail: {
      error: 'overloaded',
      detail: 'the shed is full',
    },
    usage: USAGE,
  });

  await nixie.runWorker(CONVERSATION);
  await nixie.act('conversation.post', { text: 'The red ones, I mean.' });

  nixie.queueAnswers({ text: 'Sow the red ones in March.' });

  await nixie.runWorker(CONVERSATION);
  await nixie.act('conversation.post', { text: 'And the yellow ones?' });

  nixie.queueAnswers({ fail: { error: 'invalid_request', detail: 'the request was refused' } });

  await nixie.runWorker(CONVERSATION);
}

// A restart cuts the request after a tool use, so the model reads where its own actions stand.
async function writeCut(nixie: StoryNixie): Promise<void> {
  const asked = Promise.withResolvers<void>();

  await nixie.act('conversation.post', { text: 'Write down the seeds.' });

  nixie.queueAnswers(
    { toolUses: [{ name: 'notebook_write', input: { title: 'Seeds', body: 'Kale and leek.' } }] },
    {
      text: 'I wrote them down.',
      gate: Promise.withResolvers<void>().promise,
      when: () => {
        asked.resolve();

        return true;
      },
    },
  );

  const turn = nixie.runWorker(CONVERSATION);

  await asked.promise;

  await nixie.restart();

  await turn;

  nixie.queueAnswers({ text: 'The seeds are written down.' });

  await nixie.runWorker(CONVERSATION);
}
