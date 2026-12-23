import { z } from 'zod';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

const CONVERSATION = 'threads.conversation-1';

const SEEDLINGS = {
  name: 'Water the seedlings',
  brief: 'Water them when I say so.',
  ongoing: true,
  actions: [],
};

// Tasks that reach each limit, miss their time, wake again, end themselves, fail and are forgotten.
export const TASKS_STORY: StoryPart = {
  feature: 'tasks',
  write: async (nixie) => {
    await writeRaised(nixie);
    await writeUnpriced(nixie);
    await writeMissed(nixie);
    await writeOnlyTimeMissed(nixie);
    await writeFailed(nixie);
    await writeForgotten(nixie);
    await writeLeftWaiting(nixie);

    // The conversation reads what the tasks told it.
    nixie.queueAnswers({ text: 'I heard from every task.' });

    await nixie.runWorker(CONVERSATION);
    await nixie.runWorker('tasks.cleanup');
  },
  reads: [
    { operation: 'tasks.list', input: { include: 'all' } },
    { operation: 'tasks.limits', input: {} },
    {
      operation: 'threads.read',
      input: { thread: 'conversation', order: 'oldest', include: ['assistant', 'others'] },
    },

    // A create with the name and brief of an open task returns that task, so it reads both.
    { operation: 'tasks.create', input: SEEDLINGS },
  ],
};

const TASKS = 'threads.tasks-1';

// A run stops at its limit of turns, and goes on once the user raises it.
async function writeRaised(nixie: StoryNixie): Promise<void> {
  await nixie.act('tasks.set-limits', { default: { turns: 20 } });
  await nixie.act('tasks.set-limits', { max: { turns: 40, dollars: 5 } });

  const taskID = await writeTask(nixie, {
    name: 'Compare the seed trays',
    brief: 'Say which tray drains best.',
    limits: { turns: 1 },
    context: { persona: false, memory: false },
  });

  nixie.queueAnswers({ toolUses: [{ name: 'time_now', input: {} }] });

  await nixie.runWorker(TASKS);
  await nixie.act('tasks.raise-limits', { taskID, turns: 5 });

  nixie.queueAnswers({ text: 'The deep tray drains best.' });

  await nixie.runWorker(TASKS);
}

const createdTask = z.object({ taskID: z.string() });

async function writeTask(
  nixie: StoryNixie,
  input: Parameters<StoryNixie['act']>[1],
): Promise<string> {
  const created = await nixie.act('tasks.create', input);

  return createdTask.parse(created).taskID;
}

const USAGE = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 100, outputTokens: 20 };

// A run with a limit in dollars waits until its model has a price.
async function writeUnpriced(nixie: StoryNixie): Promise<void> {
  await writeTask(nixie, {
    name: 'Price the compost',
    brief: 'Find the cheapest compost.',
    limits: { dollars: 2 },
  });

  await nixie.act('models.set-profile', {
    profileID: 'greenhouse',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: { input: 1, cache_write: 2, cache_write_1h: 3, cached_input: 0.5, output: 4 },
  });

  await nixie.act('models.set-roles', { task: 'greenhouse' });
  await nixie.runWorker('tasks.prices');

  nixie.queueAnswers({ text: 'The shed sells the cheapest.', usage: USAGE });

  await nixie.runWorker(TASKS);
}

// An ongoing task misses its only time while the user holds it. A new time puts that right, then a
// message does, and the task tells the conversation something and ends itself.
async function writeMissed(nixie: StoryNixie): Promise<void> {
  const shed = { name: 'Keep the shed', brief: 'Keep the shed tidy.', ongoing: true };

  const taskID = await writeTask(nixie, {
    ...shed,
    actions: ['time_now', 'notebook'],
    when: { on: 'time.at', match: { at: STORY_START_MS + HOUR_MS } },
  });

  await writeMissedTime(nixie, taskID);

  await writeTask(nixie, {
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
  const taskID = await writeTask(nixie, {
    name: 'Open the vents',
    brief: 'Open them at noon.',
    when: { on: 'time.at', match: { at: STORY_START_MS + 3 * HOUR_MS } },
  });

  await writeMissedTime(nixie, taskID);
}

async function writeFailed(nixie: StoryNixie): Promise<void> {
  await writeTask(nixie, { name: 'Label the pots', brief: 'Print a label for each pot.' });

  nixie.queueAnswers({ fail: { error: 'invalid_request', detail: 'the printer is out' } });

  await nixie.runWorker(TASKS);
}

// The user stops a task before its first turn, and forgets one that has reported.
async function writeForgotten(nixie: StoryNixie): Promise<void> {
  const stopped = await writeTask(nixie, { name: 'Sweep the path', brief: 'Sweep it.' });

  await nixie.act('tasks.stop', { taskID: stopped });

  const forgotten = await writeTask(nixie, {
    name: 'Wrap the birthday trowel',
    brief: 'Pick a paper.',
  });

  nixie.queueAnswers({ text: 'Green paper it is.' });

  await nixie.runWorker(TASKS);
  await nixie.act('tasks.forget', { taskID: forgotten });
}

// What the list says of a run at its limit and of a missed time is read back from these.
async function writeLeftWaiting(nixie: StoryNixie): Promise<void> {
  await writeTask(nixie, SEEDLINGS);

  await writeTask(nixie, {
    name: 'Count the slugs',
    brief: 'Count them all.',
    limits: { turns: 1 },
  });

  nixie.queueAnswers({ toolUses: [{ name: 'time_now', input: {} }] });

  await nixie.runWorker(TASKS);

  const taskID = await writeTask(nixie, {
    name: 'Mind the frost',
    brief: 'Cover the beans before a frost.',
    ongoing: true,
    when: { on: 'time.at', match: { at: STORY_START_MS + 4 * HOUR_MS } },
  });

  await writeMissedTime(nixie, taskID);
}
