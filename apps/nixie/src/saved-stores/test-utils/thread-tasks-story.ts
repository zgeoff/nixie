import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// The conversation starts a task that waits. Other tasks wait for a time that comes again and again,
// and one of them and a message are forgotten.
export const THREAD_TASKS_STORY: StoryPart = {
  feature: 'threads',
  name: 'thread-tasks',
  write: async (nixie) => {
    await writeOneTime(nixie);
    await writeRepeats(nixie);
    await writeForgotten(nixie);
  },
  reads: [
    { operation: 'threads.read', input: { threadID: 'conversation' } },

    // What a wait asks for shows only here.
    { operation: 'tasks.list', input: {} },
  ],

  // The most uses of each operation, by its name.
  dataKeys: ['clear.maxActions'],
};

const CONVERSATION = 'threads.conversation-1';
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
            report: 'wake',
            actions: [],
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
  const ongoing = await writeWaitingTask(nixie, 'Count the slugs', { ongoing: true });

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
    actions: [],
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
