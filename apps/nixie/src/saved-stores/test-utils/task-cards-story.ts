import { HOUR_MS } from './constants.ts';
import { readStoryQuestion } from './read-story-question.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryAnswer } from './write-story-answer.ts';
import { writeStoryTask } from './write-story-task.ts';

// A task whose card the user answers, and a task that starts another one.
export const TASK_CARDS_STORY: StoryPart = {
  feature: 'tasks',
  name: 'task-cards',
  write: async (nixie) => {
    await writeAgreed(nixie);
    await writeStarted(nixie);
  },
  reads: [
    { operation: 'tasks.list', input: { include: 'all' } },
    { operation: 'tasks.runs', input: {} },
  ],
};

const TASKS = 'threads.tasks-1';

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

// A task starts another one and reads its report. It is ongoing, because a one-off would end first, and
// the report would then reach nobody.
async function writeStarted(nixie: StoryNixie): Promise<void> {
  const taskID = await writeStoryTask(nixie, {
    name: 'Tend the orchard',
    brief: 'Have the apples counted.',
    actions: ['time_now', 'tasks_create'],
    ongoing: true,
  });

  await nixie.act('tasks.post', { to: taskID, text: 'Count the apples.' });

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
