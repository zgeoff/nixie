import type { ModelRequest } from '@heynixie/agent';
import { z } from 'zod';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryTask } from './write-story-task.ts';

// Tasks that ask each other, keep a message for their next start, come to the most uses of a tool, and
// are changed and put back.
export const TASK_WORK_STORY: StoryPart = {
  feature: 'tasks',
  name: 'task-work',
  write: async (nixie) => {
    await writeAsked(nixie);
    await writeKept(nixie);
    await writeUsedUp(nixie);
    await writeChanged(nixie);
  },
  reads: [
    { operation: 'tasks.list', input: { include: 'all' } },
    { operation: 'tasks.runs', input: {} },
    { operation: 'tasks.notices', input: {} },
  ],

  // The most uses of each tool, by its name.
  dataKeys: ['clear.definition.limits.uses', 'input.limits.uses'],
};

const TASKS = 'threads.tasks-1';

// One task asks another and gets its answer. A second question stands when the asked task is stopped.
async function writeAsked(nixie: StoryNixie): Promise<void> {
  const asked = await writeStoryTask(nixie, {
    name: 'Keep the seed list',
    brief: 'Know which seeds are left.',
    actions: [],
    ongoing: true,
  });

  const asker = await writeStoryTask(nixie, {
    name: 'Plan the beds',
    brief: 'Say what goes where.',
    actions: [],
    ongoing: true,
  });

  // One round of the worker can step both threads, so each answer names the task it is for.
  const ask = (text: string) => ({ name: 'tasks_message', input: { to: asked, text, asks: true } });

  nixie.queueAnswers(
    { toolUses: [ask('Which beans are left?')], when: makeTaskMatch('Plan the beds') },
    { text: 'I wait for the seed list.', when: makeTaskMatch('Plan the beds') },
    {
      toolUses: [{ name: 'tasks_message', input: { to: asker, text: 'Only broad beans.' } }],
      when: makeTaskMatch('Keep the seed list'),
    },
    { text: 'I told them.', when: makeTaskMatch('Keep the seed list') },
    { toolUses: [ask('How many are left?')], when: makeTaskMatch('Plan the beds') },
    { text: 'I wait for the count.', when: makeTaskMatch('Plan the beds') },
    {
      toolUses: [
        {
          name: 'tasks_message',
          input: { to: 'conversation', text: 'Is the tin in the shed?', asks: true },
        },
      ],
      when: makeTaskMatch('Keep the seed list'),
    },
    { text: 'I am still counting.', when: makeTaskMatch('Keep the seed list') },
    { text: 'Broad beans go in the long bed.', when: makeTaskMatch('Plan the beds') },
  );

  await nixie.act('tasks.post', { to: asker, text: 'Plan the long bed.' });
  await nixie.runWorker(TASKS);
  await nixie.runWorker(TASKS);
  await nixie.runWorker(TASKS);
  await nixie.runWorker(TASKS);

  // The asked task waits for an answer itself, so the second question stands, and goes with it.
  await nixie.act('tasks.stop', { taskID: asked });
  await nixie.runWorker(TASKS);
}

function makeTaskMatch(name: string): (request: ModelRequest) => boolean {
  return (request) => request.system.includes(name);
}

const DUE_TIMERS = 'timers.due-timers';

// A message comes between two starts of a task, and its next start reads it. The start after that comes
// while the task still works, so it waits.
async function writeKept(nixie: StoryNixie): Promise<void> {
  const taskID = await writeStoryTask(nixie, {
    name: 'Walk the rows',
    brief: 'Say what changed.',
    actions: [],
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'hourly' } } },
    },
  });

  await nixie.act('tasks.post', { to: taskID, text: 'Look at the peas too.' });

  nixie.advance(HOUR_MS);

  await nixie.runWorker(DUE_TIMERS);

  nixie.advance(HOUR_MS);

  await nixie.runWorker(DUE_TIMERS);
  await nixie.act('tasks.stop', { taskID });
}

// A task may read the clock once, and tries twice. It leaves a word that wakes nobody.
async function writeUsedUp(nixie: StoryNixie): Promise<void> {
  await writeStoryTask(nixie, {
    name: 'Time the sprinkler',
    brief: 'Say how long it ran.',
    limits: { uses: { time_now: 1 } },
  });

  nixie.queueAnswers(
    { toolUses: [{ name: 'time_now', input: {} }] },
    {
      toolUses: [
        { name: 'time_now', input: {} },
        {
          name: 'tasks_message',
          input: { to: 'conversation', text: 'The sprinkler is off.', wake: false },
        },
      ],
    },
    { text: 'I could read the clock only once.' },
  );

  await nixie.runWorker(TASKS);
}

const changedNotice = z.object({ changeID: z.string() });
const noticeList = z.object({ notices: z.tuple([changedNotice]).rest(z.unknown()) });

// The conversation changes a task on a trigger, and the user puts the task back.
async function writeChanged(nixie: StoryNixie): Promise<void> {
  const taskID = await writeStoryTask(nixie, {
    name: 'Air the greenhouse',
    brief: 'Open two vents.',
    actions: ['time_now'],
    ongoing: true,
    when: { on: 'time.at', match: { at: STORY_START_MS + 240 * HOUR_MS } },
  });

  await nixie.act('conversation.post', { text: 'Open three vents, and only this week.' });

  nixie.queueAnswers(
    {
      toolUses: [
        {
          name: 'tasks_change',
          input: {
            taskID,
            brief: 'Open three vents.',
            limits: { turns: 5, uses: { time_now: 2 } },
            when: null,
          },
        },
      ],
    },
    { text: 'It is changed.' },
  );

  await nixie.runWorker('threads.conversation-1');

  const listed = await nixie.act('tasks.notices', {});

  const [newest] = noticeList.parse(listed).notices;

  await nixie.act('tasks.undo', { changeID: newest.changeID });
}
