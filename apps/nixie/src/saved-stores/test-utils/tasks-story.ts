import { STORY_MARK } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryTask } from './write-story-task.ts';

const CONVERSATION = 'threads.conversation-1';

// A read's input is sent as it is, so the texts hold the story's mark themselves.
const SEEDLINGS = {
  name: `${STORY_MARK} Water the seedlings`,
  brief: `${STORY_MARK} Water them when I say so.`,
  ongoing: true,
  actions: [],
  when: { on: 'time.at', match: { at: Date.parse('2030-03-02T13:00:00Z') } },
};

// Tasks that report, fail, wait, and are stopped and forgotten.
export const TASKS_STORY: StoryPart = {
  feature: 'tasks',
  write: async (nixie) => {
    await writeReported(nixie);
    await writePriced(nixie);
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
    { operation: 'tasks.read-wake-limit', input: {} },
    {
      operation: 'threads.read',
      input: { threadID: 'conversation', include: ['assistant', 'others'] },
    },

    // A create with the name, brief and time of an open task returns that task, so it reads them.
    { operation: 'tasks.create', input: SEEDLINGS },
  ],
};

const TASKS = 'threads.tasks-1';

// The user sets how often in a row tasks may wake each other, and a run takes two requests.
async function writeReported(nixie: StoryNixie): Promise<void> {
  await nixie.act('tasks.set-wake-limit', { times: 12 });

  await writeStoryTask(nixie, {
    name: 'Compare the seed trays',
    brief: 'Say which tray drains best.',
    context: { persona: false, memory: false },
  });

  nixie.queueAnswers(
    { toolUses: [{ name: 'time_now', input: {} }] },
    { text: 'The deep tray drains best.' },
  );

  await nixie.runWorker(TASKS);
}

const USAGE = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 100, outputTokens: 20 };

// The model of the first run has a price. The answer of the next one doesn't say what it used, so
// nixie can't price it.
async function writePriced(nixie: StoryNixie): Promise<void> {
  await nixie.act('models.choose', { task: { provider: 'shed', model: 'orchard-small' } });

  // A choice holds from the moment after it was made.
  nixie.advance(1);

  await writeStoryTask(nixie, {
    name: 'Price the compost',
    brief: 'Find the cheapest compost.',
  });

  nixie.queueAnswers({ text: 'The shed sells the cheapest.', usage: USAGE });

  await nixie.runWorker(TASKS);

  await writeStoryTask(nixie, { name: 'Price the grit', brief: 'Find the cheapest grit.' });

  nixie.queueAnswers({ text: 'The quarry sells the cheapest.' });

  await nixie.runWorker(TASKS);
}

async function writeFailed(nixie: StoryNixie): Promise<void> {
  await writeStoryTask(nixie, { name: 'Label the pots', brief: 'Print a label for each pot.' });

  nixie.queueAnswers({ fail: { error: 'invalid_request', detail: 'the printer is out' } });

  await nixie.runWorker(TASKS);
}

// The user stops a task before its first turn, and forgets one that has reported.
async function writeForgotten(nixie: StoryNixie): Promise<void> {
  const stopped = await writeStoryTask(nixie, { name: 'Sweep the path', brief: 'Sweep it.' });

  await nixie.act('tasks.stop', { taskID: stopped });

  const forgotten = await writeStoryTask(nixie, {
    name: 'Wrap the birthday trowel',
    brief: 'Pick a paper.',
  });

  nixie.queueAnswers({ text: 'Green paper it is.' });

  await nixie.runWorker(TASKS);
  await nixie.act('tasks.forget', { taskID: forgotten });
}

// The list says when the task starts next.
async function writeLeftWaiting(nixie: StoryNixie): Promise<void> {
  await writeStoryTask(nixie, SEEDLINGS);
}
