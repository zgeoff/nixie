import invariant from 'tiny-invariant';
import { z } from 'zod';
import { HOUR_MS, IDLE_WAKE_MS, STORY_MARK } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// The assistant answers with tools and with memory, loses words to a forget, fills its transcript,
// fails and tries again, is cut by a restart, wakes on its own, starts fresh and reaches a limit.
export const AGENT_STORY: StoryPart = {
  feature: 'agent',
  write: async (nixie) => {
    await writeToolUses(nixie);
    await writeForgotten(nixie);
    await writeRetried(nixie);
    await writeCut(nixie);
    await writeIdle(nixie);
    await writeLong(nixie);
    await writeFresh(nixie);
    await writeLimited(nixie);
  },
  reads: [{ operation: 'agent.transcript', input: { threadID: 'conversation' } }],
  dataKeys: [
    // What a tool takes, and what the model gave it, are the tool's own.
    'payload.tools.inputSchema.**',
    'payload.message.content.input.**',
    'payload.input.**',
  ],
};

const CONVERSATION = 'threads.conversation-1';
const USAGE = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 100, outputTokens: 20 };

// A turn that reads the memory, uses tools that keep words, ask and fail, and thinks as it goes.
async function writeToolUses(nixie: StoryNixie): Promise<void> {
  await nixie.act('memory.remember', {
    text: 'The beans like the south bed.',
    subject: 'shared',
    isPinned: true,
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
        { name: 'memory_pin', input: { item: 'mem_zzzz', version: 1, isPinned: true } },
        {
          name: 'rule_propose_mandate',
          input: {
            title: 'The south bed today',
            rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
            expires: '2026-03-02T20:00:00Z',
          },
        },

        // What follows a private call in its turn is private too, so it comes last.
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
}

const postedMessage = z.object({ messageID: z.string() });

// The transcript that copied the message is built again without it, and tells the model that it went.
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
      source: { provider: 'scripted', api: 'scripted', model: 'scripted' },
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

// Nobody writes for days, so nixie wakes the assistant, which has nothing to say.
async function writeIdle(nixie: StoryNixie): Promise<void> {
  nixie.advance(IDLE_WAKE_MS + HOUR_MS);
  nixie.queueAnswers({ toolUses: [{ name: 'turn_end_silently', input: {} }] });

  await nixie.runWorker(CONVERSATION);
}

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

const createdTask = z.object({ taskID: z.string() });
const TASKS = 'threads.tasks-1';

// One request is all that the task may send, so its tool use never runs.
async function writeLimited(nixie: StoryNixie): Promise<void> {
  const created = await nixie.act('tasks.create', {
    name: 'Count the slugs',
    brief: 'Count them all.',
    limits: { turns: 1 },
  });

  invariant(createdTask.safeParse(created).success, 'the task was created');

  nixie.queueAnswers({ toolUses: [{ name: 'time_now', input: {} }] });

  await nixie.runWorker(TASKS);
}
