import { HOUR_MS, STORY_MARK } from './constants.ts';
import { readStoryQuestion } from './read-story-question.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryAnswer } from './write-story-answer.ts';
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

// Tasks that reach each limit, report, fail, and are stopped and forgotten.
export const TASKS_STORY: StoryPart = {
  feature: 'tasks',
  write: async (nixie) => {
    await writeRaised(nixie);
    await writePriced(nixie);
    await writeFailed(nixie);
    await writeForgotten(nixie);
    await writeAgreed(nixie);
    await writeStarted(nixie);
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
      input: { threadID: 'conversation', include: ['assistant', 'others'] },
    },

    // A create with the name, brief and time of an open task returns that task, so it reads them.
    { operation: 'tasks.create', input: SEEDLINGS },
  ],
};

const TASKS = 'threads.tasks-1';

// A run stops at its limit of turns, and goes on once the user raises it.
async function writeRaised(nixie: StoryNixie): Promise<void> {
  await nixie.act('tasks.set-limits', { default: { turns: 20 } });
  await nixie.act('tasks.set-limits', { max: { turns: 40, dollars: 5 } });

  const taskID = await writeStoryTask(nixie, {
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

const USAGE = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 100, outputTokens: 20 };

// A run with a limit in dollars waits until its model has a price, and then spends it. The next one
// stops because its answer doesn't say what it used, so nixie can't price it.
async function writePriced(nixie: StoryNixie): Promise<void> {
  await writeStoryTask(nixie, {
    name: 'Price the compost',
    brief: 'Find the cheapest compost.',
    limits: { dollars: 0.0001 },
  });

  await nixie.act('models.choose', { task: { provider: 'shed', model: 'orchard-small' } });

  // A choice holds from the moment after it was made.
  nixie.advance(1);

  await nixie.runWorker('tasks.prices');

  nixie.queueAnswers({ text: 'The shed sells the cheapest.', usage: USAGE });

  await nixie.runWorker(TASKS);

  await writeStoryTask(nixie, {
    name: 'Price the grit',
    brief: 'Find the cheapest grit.',
    limits: { dollars: 2 },
  });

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

// A start comes before the user answers the task's card, and works on the brief that a change gave it
// since. A change that gives the task more opens another card, until the next change takes that away.
async function writeAgreed(nixie: StoryNixie): Promise<void> {
  await nixie.act('rules.change', {
    kind: 'write',
    body: { name: 'pressing', ruling: 'ask', effects: ['notebook.forget', 'notebook.retire'] },
  });

  const taskID = await writeStoryTask(nixie, {
    name: 'Press the petals',
    brief: 'Forget the notes on pressed petals.',
    actions: ['notebook_forget'],
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'daily', at: ['08:00'] } } },
    },
  });

  nixie.advance(24 * HOUR_MS);

  await nixie.runWorker('timers.due-timers');
  await nixie.act('tasks.change', { taskID, brief: 'Forget the notes on dried petals.' });
  await nixie.runWorker('rules.grant-offers');

  const card = await readStoryQuestion(nixie, 'Press the petals');

  await writeStoryAnswer(nixie, card, { choice: 'approve' });

  nixie.queueAnswers({ text: 'No petals today.' });

  await nixie.runWorker(TASKS);
  await nixie.act('tasks.change', { taskID, actions: ['notebook_forget', 'notebook_retire'] });
  await nixie.act('tasks.change', { taskID, actions: [] });
  await nixie.act('tasks.stop', { taskID });
}

// A task starts another one and reads its report.
async function writeStarted(nixie: StoryNixie): Promise<void> {
  await writeStoryTask(nixie, {
    name: 'Tend the orchard',
    brief: 'Have the apples counted.',
    actions: ['time_now', 'tasks_create'],
  });

  nixie.queueAnswers(
    { toolUses: [{ name: 'tool_search', input: { query: 'create a task' } }] },
    {
      toolUses: [
        { name: 'tasks_create', input: { name: 'Count the apples', brief: 'Count them.' } },
      ],
    },
    { text: 'It counts.' },
    { text: 'There are nine.' },
    { text: 'The orchard has nine apples.' },
  );

  // The orchard asks for the count, the count comes, and the orchard reads it.
  await nixie.runWorker(TASKS);
  await nixie.runWorker(TASKS);
  await nixie.runWorker(TASKS);
}

// The list says that the run is at its limit.
async function writeLeftWaiting(nixie: StoryNixie): Promise<void> {
  await writeStoryTask(nixie, SEEDLINGS);

  await writeStoryTask(nixie, {
    name: 'Count the slugs',
    brief: 'Count them all.',
    limits: { turns: 1 },
  });

  nixie.queueAnswers({ toolUses: [{ name: 'time_now', input: {} }] });

  await nixie.runWorker(TASKS);
}
