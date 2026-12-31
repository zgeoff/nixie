import { HOUR_MS, STORY_START_MS } from './constants.ts';
import { readStoryQuestion } from './read-story-question.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeAskedSchedules } from './write-asked-schedules.ts';
import { writeStoryAnswer } from './write-story-answer.ts';
import { writeStorySource } from './write-story-source.ts';

// The user reads, edits, puts off, answers and forgets what the conversation asks for, some of it while
// nixie is paused.
export const KERNEL_STORY: StoryPart = {
  feature: 'kernel',
  write: async (nixie) => {
    await writeQuestions(nixie);
    await writeEdited(nixie);
    await writeClosed(nixie);
    await writeHeldAnswers(nixie);
    await writeForgotten(nixie);
  },
  reads: [
    { operation: 'kernel.questions', input: {} },
    { operation: 'kernel.activity', input: { limit: 200 } },
    { operation: 'kernel.activity', input: { query: 'compost' } },
    { operation: 'kernel.actors', input: {} },
    { operation: 'conversation.list-schedules', input: {} },
  ],
};

const SCHEDULES = [
  { message: 'Turn the compost', hours: 30 },
  { message: 'Prune the roses', hours: 60 },
  { message: 'Shut the greenhouse', hours: 2 },
  { message: 'Order more twine', hours: 70 },
  { message: 'Stake the beans', hours: 80 },
  { message: 'Hide the birthday trowel', hours: 90 },
];

// What the conversation asks to remember sets no deadline of its own, so its question expires when the
// user's rules say.
async function writeQuestions(nixie: StoryNixie): Promise<void> {
  const source = await writeStorySource(nixie);

  await writeAskedSchedules(nixie, SCHEDULES, [
    {
      name: 'memory_remember',
      input: {
        subject: 'owner',
        text: 'The compost heap is behind the shed.',
        gist: 'where the compost heap is',
        topic: 'Garden',
        sourceIDs: [source],
      },
    },
  ]);
}

const DUE = 'kernel.due';

async function writeEdited(nixie: StoryNixie): Promise<void> {
  const question = await readStoryQuestion(nixie, 'Turn the compost');

  await nixie.act('kernel.mark-seen', { questionID: question.id });

  await writeStoryAnswer(nixie, question, {
    choice: 'approve',
    edits: [{ path: ['message'], value: 'Turn the compost and water it' }],
  });

  nixie.addRead({ operation: 'kernel.result', input: { actionID: question.actionID } });

  await nixie.runWorker(DUE);
}

const CONVERSATION = 'threads.conversation-1';

// One question that the user puts off and then rejects, one that nobody answers in time, and one that
// the conversation takes back.
async function writeClosed(nixie: StoryNixie): Promise<void> {
  const putOff = await readStoryQuestion(nixie, 'Prune the roses');

  await writeStoryAnswer(nixie, putOff, {
    choice: 'later',
    laterUntilMs: STORY_START_MS + HOUR_MS,
    note: 'After breakfast.',
  });

  await nixie.runWorker(DUE);

  await writeStoryAnswer(nixie, putOff, { choice: 'reject', note: 'It is too cold.' });

  nixie.advance(3 * HOUR_MS);

  await nixie.runWorker(DUE);

  const takenBack = await readStoryQuestion(nixie, 'Order more twine');

  await nixie.act('conversation.post', { text: 'I have enough twine.' });

  nixie.queueAnswers(
    { toolUses: [{ name: 'proposals_withdraw', input: { proposalID: takenBack.shortID } }] },
    { text: 'I took it back.' },
  );

  await nixie.runWorker(CONVERSATION);
}

// An approval given while nixie is paused, which runs once it is resumed.
async function writeHeldAnswers(nixie: StoryNixie): Promise<void> {
  const question = await readStoryQuestion(nixie, 'Stake the beans');

  await nixie.act('kernel.pause', {});

  await writeStoryAnswer(nixie, question, { choice: 'approve' });

  nixie.advance(HOUR_MS);

  await nixie.act('kernel.resume', {});
  await nixie.runWorker(DUE);
}

async function writeForgotten(nixie: StoryNixie): Promise<void> {
  const question = await readStoryQuestion(nixie, 'Hide the birthday trowel');

  await nixie.act('kernel.forget', {
    subject: { type: 'kernel.action', id: question.actionID },
  });
}
