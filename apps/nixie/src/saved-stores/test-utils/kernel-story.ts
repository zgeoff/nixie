import type { JsonValue } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// The user reads, edits, puts off and answers what the conversation asks for, some of it while nixie
// is paused. A worker fails and works again, and nixie is restored from a backup.
export const KERNEL_STORY: StoryPart = {
  feature: 'kernel',
  write: async (nixie) => {
    await writeRule(nixie);
    await writeQuestions(nixie);
    await writeEdited(nixie);
    await writeClosed(nixie);
    await writeHeldAnswers(nixie);
    await writeSubjectHolds(nixie);
    await writeForgotten(nixie);
    await writeFailures(nixie);
    await writeRestored(nixie);
  },
  reads: [
    { operation: 'kernel.questions', input: {} },
    { operation: 'kernel.activity', input: { limit: 200 } },
    { operation: 'kernel.activity', input: { query: 'compost' } },
    { operation: 'kernel.status', input: {} },
    { operation: 'kernel.actors', input: {} },
    { operation: 'reminders.list', input: { include: 'all' } },
  ],
};

// Every reminder the assistant sets, and all it remembers, then asks first.
async function writeRule(nixie: StoryNixie): Promise<void> {
  await nixie.act('rules.change', {
    kind: 'write',
    body: { name: 'ask-first', ruling: 'ask', effects: ['reminders.set', 'memory.remember'] },
  });
}

// Hours until each reminder is due, which is also how long its question waits.
const REMINDERS = [
  { text: 'Turn the compost', hours: 30 },
  { text: 'Prune the roses', hours: 60 },
  { text: 'Shut the greenhouse', hours: 2 },
  { text: 'Order more twine', hours: 70 },
  { text: 'Stake the beans', hours: 80 },
  { text: 'Hide the birthday trowel', hours: 90 },
  { text: 'Lift the dahlias', hours: 100 },
];

const CONVERSATION = 'threads.conversation-1';

// The conversation asks for everything in one turn, because a turn takes most of the time that a part
// has. What it asks to remember has no time to answer it by.
async function writeQuestions(nixie: StoryNixie): Promise<void> {
  await nixie.act('conversation.post', { text: 'Do all that is on my list.' });

  nixie.queueAnswers(
    {
      toolUses: [
        ...REMINDERS.map((reminder) => ({
          name: 'reminders_set',
          input: {
            text: reminder.text,
            dueAtMs: new Date(STORY_START_MS + reminder.hours * HOUR_MS).toISOString(),
          },
        })),
        {
          name: 'memory_remember',
          input: { subject: 'owner', text: 'The compost heap is behind the shed.' },
        },
      ],
    },
    { text: 'I asked you.' },
  );

  await nixie.runWorker(CONVERSATION);
}

const DUE = 'kernel.due';

async function writeEdited(nixie: StoryNixie): Promise<void> {
  const question = await readQuestion(nixie, 'Turn the compost');

  await nixie.act('kernel.mark-seen', { questionID: question.id });

  await writeAnswer(nixie, question, {
    choice: 'approve',
    edits: [{ path: ['text'], value: 'Turn the compost and water it' }],
  });

  await nixie.runWorker(DUE);
}

const openQuestion = z.object({
  id: z.string(),
  actionID: z.string(),
  shortID: z.string(),
  description: z.object({ version: z.string(), value: z.json() }),
});

type OpenQuestion = z.infer<typeof openQuestion>;

// The open question whose words hold the text.
async function readQuestion(nixie: StoryNixie, text: string): Promise<OpenQuestion> {
  const listed = await nixie.act('kernel.questions', { state: 'open' });

  const question = z
    .array(openQuestion)
    .parse(listed)
    .find((open) => JSON.stringify(open.description.value).includes(text));

  invariant(question, () => `no open question says: ${text}`);

  return question;
}

function writeAnswer(
  nixie: StoryNixie,
  question: OpenQuestion,
  answer: Readonly<Record<string, JsonValue>>,
): Promise<JsonValue> {
  return nixie.act('kernel.answer', {
    questionID: question.id,
    seenDescriptionVersion: question.description.version,
    ...answer,
  });
}

// One question that the user puts off and then rejects, one that nobody answers in time, and one that
// the conversation takes back.
async function writeClosed(nixie: StoryNixie): Promise<void> {
  const putOff = await readQuestion(nixie, 'Prune the roses');

  await writeAnswer(nixie, putOff, {
    choice: 'later',
    laterUntilMs: STORY_START_MS + HOUR_MS,
    note: 'After breakfast.',
  });

  await nixie.runWorker(DUE);

  await writeAnswer(nixie, putOff, { choice: 'reject', note: 'It is too cold.' });

  nixie.advance(3 * HOUR_MS);

  await nixie.runWorker(DUE);

  const takenBack = await readQuestion(nixie, 'Order more twine');

  await nixie.act('conversation.post', { text: 'I have enough twine.' });

  nixie.queueAnswers(
    { toolUses: [{ name: 'proposal_withdraw', input: { proposalID: takenBack.shortID } }] },
    { text: 'I took it back.' },
  );

  await nixie.runWorker(CONVERSATION);
}

// An approval given while nixie is paused, which runs once it is resumed.
async function writeHeldAnswers(nixie: StoryNixie): Promise<void> {
  const question = await readQuestion(nixie, 'Stake the beans');

  await nixie.act('kernel.pause', {});

  await writeAnswer(nixie, question, { choice: 'approve' });

  nixie.advance(HOUR_MS);

  await nixie.act('kernel.resume', {});
  await nixie.runWorker(DUE);
}

const THREAD = { type: 'threads.thread', id: 'conversation' };

async function writeSubjectHolds(nixie: StoryNixie): Promise<void> {
  await nixie.act('kernel.pause', { only: THREAD });
  await nixie.act('kernel.pause', {});
  await nixie.act('kernel.resume', { only: THREAD });
  await nixie.act('kernel.resume', {});
}

async function writeForgotten(nixie: StoryNixie): Promise<void> {
  const question = await readQuestion(nixie, 'Hide the birthday trowel');

  await nixie.act('kernel.forget', {
    subject: { type: 'kernel.action', id: question.actionID },
  });
}

const TIMERS = 'timers.due-timers';

async function writeFailures(nixie: StoryNixie): Promise<void> {
  await nixie.failWorker(TIMERS, 'the potting shed is locked');
  await nixie.failWorker(TIMERS, 'the potting shed is locked');
  await nixie.runWorker(TIMERS);
}

// The restore drops an approval that nixie still held, so its question waits for the user again. Then
// the user leaves the conversation paused.
async function writeRestored(nixie: StoryNixie): Promise<void> {
  const question = await readQuestion(nixie, 'Lift the dahlias');

  await nixie.act('kernel.pause', {});

  await writeAnswer(nixie, question, {
    choice: 'approve',
    edits: [{ path: ['text'], value: 'Lift the dahlias and dry them' }],
  });

  await nixie.restoreBackup();
  await nixie.act('kernel.resume', {});
  await nixie.act('kernel.pause', { only: THREAD });
}
