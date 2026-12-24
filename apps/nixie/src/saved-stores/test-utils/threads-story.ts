import type { JsonValue } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// The conversation asks for three things, is interrupted, tries again and starts a task that waits.
// Other tasks wait for a time that comes again and again, and one of them and a message are forgotten.
export const THREADS_STORY: StoryPart = {
  feature: 'threads',
  write: async (nixie) => {
    await writeAsked(nixie);
    await writeInterrupted(nixie);
    await writeRetried(nixie);
    await writeOneTime(nixie);
    await writeRepeats(nixie);
    await writeForgotten(nixie);
  },
  reads: [
    { operation: 'threads.read', input: { thread: 'conversation', order: 'oldest' } },
    { operation: 'threads.read', input: { thread: 'conversation', query: 'peppers' } },

    // What a wait asks for shows only here.
    { operation: 'tasks.list', input: {} },
  ],
};

const CONVERSATION = 'threads.conversation-1';
const NOTICES = 'kernel.due';

const openQuestion = z.object({
  id: z.string(),
  description: z.object({ version: z.string() }),
});

const openQuestions = z.array(openQuestion);

// The model asks for three mandates at once. The user rejects one, approves one and puts one off.
// The approval is told second, so its input holds what the approval changed and no gaps before the turn.
async function writeAsked(nixie: StoryNixie): Promise<void> {
  await nixie.act('conversation.post', {
    text: 'Look after the three beds today.',
    zone: 'Europe/London',
    writtenAtMs: STORY_START_MS,
  });

  nixie.queueAnswers(
    {
      toolUses: ['north', 'middle', 'south'].map((bed) => ({
        name: 'rule_propose_mandate',
        input: {
          title: `The ${bed} bed today`,
          rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
          expires: '2026-03-02T20:00:00Z',
        },
      })),
    },
    { text: 'I asked you about each bed.' },
  );

  await nixie.runWorker(CONVERSATION);

  const listed = await nixie.act('kernel.questions', { state: 'open' });

  const [first, second, third] = openQuestions.parse(listed);

  invariant(first && second && third, 'the model asked for three mandates');

  await writeAnswer(nixie, first, { choice: 'reject' });
  await writeAnswer(nixie, second, { choice: 'approve' });

  await writeAnswer(nixie, third, {
    choice: 'later',
    laterUntilMs: STORY_START_MS + 4 * HOUR_MS,
  });

  nixie.queueAnswers({ text: 'I heard your answers.' });

  await nixie.runWorker(NOTICES);
  await nixie.runWorker(CONVERSATION);
}

async function writeAnswer(
  nixie: StoryNixie,
  question: z.infer<typeof openQuestion>,
  answer: Readonly<Record<string, JsonValue>>,
): Promise<void> {
  await nixie.act('kernel.answer', {
    questionID: question.id,
    seenDescriptionVersion: question.description.version,
    ...answer,
  });

  // nixie tells of answers given at the same time in the order of random IDs, and the first told
  // starts the turn, which gives its input other fields.
  nixie.advance(1);
}

async function writeInterrupted(nixie: StoryNixie): Promise<void> {
  const asked = Promise.withResolvers<void>();

  await nixie.act('conversation.post', { text: 'List every tomato there is.' });

  nixie.queueAnswers({
    text: 'Ailsa Craig, Alicante',
    gate: Promise.withResolvers<void>().promise,
    when: () => {
      asked.resolve();

      return true;
    },
  });

  const turn = nixie.runWorker(CONVERSATION);

  await asked.promise;

  await nixie.act('agent.interrupt', { threadID: 'conversation' });

  await turn;
}

// The step ends with a time to try the request again.
async function writeRetried(nixie: StoryNixie): Promise<void> {
  await nixie.act('conversation.post', { text: 'And the peppers?' });

  nixie.queueAnswers({ fail: { error: 'overloaded', detail: 'the shed is full' } });

  await nixie.runWorker(CONVERSATION);

  nixie.queueAnswers({ text: 'Sow the peppers in March.' });
  nixie.advance(HOUR_MS);

  await nixie.runWorker(CONVERSATION);
}

const TASKS = 'threads.tasks-1';
const DUE_TIMERS = 'timers.due-timers';

// The conversation starts a task that waits for one time, so what it may not do holds for the wait.
async function writeOneTime(nixie: StoryNixie): Promise<void> {
  await nixie.act('conversation.post', { text: 'Check the frost at 13:00.' });

  nixie.queueAnswers(
    {
      toolUses: [
        {
          name: 'tasks_create',
          input: {
            name: 'Check the frost',
            brief: 'Say if frost is near.',
            when: { on: 'time.at', match: { at: '2026-03-02T13:00:00Z' } },
          },
        },
      ],
    },
    { text: 'It is set.' },
    { text: 'No frost is near.' },
    { text: 'No frost today.' },
  );

  await nixie.runWorker(CONVERSATION);

  nixie.advance(4 * HOUR_MS);

  await nixie.runWorker(DUE_TIMERS);
  await nixie.runWorker(TASKS);
  await nixie.runWorker(CONVERSATION);
}

// The second task still works on its first time when the next one comes, so it doesn't hear that one.
async function writeRepeats(nixie: StoryNixie): Promise<void> {
  const ongoing = await writeWaitingTask(nixie, 'Count the slugs', {
    ongoing: true,
    actions: ['time_now'],
  });

  await nixie.act('tasks.stop', { taskID: ongoing });

  const working = await writeWaitingTask(nixie, 'Turn the compost', {});

  nixie.advance(24 * HOUR_MS);

  await nixie.runWorker(DUE_TIMERS);

  nixie.advance(24 * HOUR_MS);

  await nixie.runWorker(DUE_TIMERS);
  await nixie.act('tasks.stop', { taskID: working });

  // The next time of a wait for one time is read from what the wait asks for.
  await writeWaitingTask(nixie, 'Air the greenhouse', {
    when: { on: 'time.at', match: { at: STORY_START_MS + 240 * HOUR_MS } },
  });
}

const createdTask = z.object({ taskID: z.string() });

async function writeWaitingTask(
  nixie: StoryNixie,
  name: string,
  options: Readonly<Record<string, JsonValue>>,
): Promise<string> {
  const created = await nixie.act('tasks.create', {
    name,
    brief: 'Do it each morning.',
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'daily', at: ['08:00'] } } },
    },
    ...options,
  });

  return createdTask.parse(created).taskID;
}

const postedMessage = z.object({ messageID: z.string() });

async function writeForgotten(nixie: StoryNixie): Promise<void> {
  const taskID = await writeWaitingTask(nixie, 'Hide the birthday trowel', {});
  const posted = await nixie.act('conversation.post', { text: 'The trowel is a surprise.' });

  await nixie.act('tasks.forget', { taskID });
  await nixie.act('conversation.forget', { messageID: postedMessage.parse(posted).messageID });
}
