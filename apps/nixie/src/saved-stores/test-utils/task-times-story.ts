import { HOUR_MS, STORY_START_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryTask } from './write-story-task.ts';

const CONVERSATION = 'threads.conversation-1';

// Tasks that miss the time they start at, wake again and end themselves.
export const TASK_TIMES_STORY: StoryPart = {
  feature: 'tasks',
  name: 'task-times',
  write: async (nixie) => {
    await writeMissed(nixie);
    await writeOnlyTimeMissed(nixie);
    await writeLeftWaiting(nixie);

    // The conversation reads what the tasks told it.
    nixie.queueAnswers({ text: 'I heard from every task.' });

    await nixie.runWorker(CONVERSATION);
  },
  reads: [
    { operation: 'tasks.list', input: { include: 'all' } },
    {
      operation: 'threads.read',
      input: { thread: 'conversation', order: 'oldest', include: ['assistant', 'others'] },
    },
  ],
};

const TASKS = 'threads.tasks-1';

// An ongoing task misses its only time while the user holds it. A new time puts that right, then a
// message does, and the task tells the conversation something and ends itself.
async function writeMissed(nixie: StoryNixie): Promise<void> {
  const shed = { name: 'Keep the shed', brief: 'Keep the shed tidy.', ongoing: true };

  const taskID = await writeStoryTask(nixie, {
    ...shed,
    actions: ['time_now', 'notebook'],
    when: { on: 'time.at', match: { at: STORY_START_MS + HOUR_MS } },
  });

  await writeMissedTime(nixie, taskID);

  await writeStoryTask(nixie, {
    ...shed,
    when: { on: 'time.at', match: { at: STORY_START_MS + 2 * HOUR_MS } },
  });

  await writeMissedTime(nixie, taskID);

  await nixie.act('tasks.message', { to: taskID, text: 'Start with the shelves.' });

  nixie.queueAnswers(
    {
      toolUses: [
        { name: 'tasks_message', input: { to: 'conversation', text: 'The shelves are damp.' } },
        { name: 'tasks_end', input: { reason: 'The shed is tidy.' } },
      ],
    },
    { text: 'Done.' },
  );

  await nixie.runWorker(TASKS);
}

const DUE_TIMERS = 'timers.due-timers';

async function writeMissedTime(nixie: StoryNixie, taskID: string): Promise<void> {
  const only = { type: 'tasks.task', id: taskID };

  await nixie.act('kernel.pause', { only });

  nixie.advance(HOUR_MS);

  await nixie.runWorker(DUE_TIMERS);
  await nixie.act('kernel.resume', { only });
}

// A task that starts once ends when that time comes while the user holds it.
async function writeOnlyTimeMissed(nixie: StoryNixie): Promise<void> {
  const taskID = await writeStoryTask(nixie, {
    name: 'Open the vents',
    brief: 'Open them at noon.',
    when: { on: 'time.at', match: { at: STORY_START_MS + 3 * HOUR_MS } },
  });

  await writeMissedTime(nixie, taskID);
}

// The list says that the task missed its time.
async function writeLeftWaiting(nixie: StoryNixie): Promise<void> {
  const taskID = await writeStoryTask(nixie, {
    name: 'Mind the frost',
    brief: 'Cover the beans before a frost.',
    ongoing: true,
    when: { on: 'time.at', match: { at: STORY_START_MS + 4 * HOUR_MS } },
  });

  await writeMissedTime(nixie, taskID);
}
