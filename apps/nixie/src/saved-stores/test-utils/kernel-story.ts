import type { ScriptedToolUse } from '@heynixie/agent/test-utils';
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

const DUE = 'kernel.due';

async function writeEdited(nixie: StoryNixie): Promise<void> {
  const question = await writeAsked(nixie, 'Turn the compost', 30);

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
  description: z.object({ version: z.string() }),
});

type OpenQuestion = z.infer<typeof openQuestion>;

// The conversation asks to set the reminder, due in the hours given, and its question waits.
function writeAsked(nixie: StoryNixie, text: string, hours: number): Promise<OpenQuestion> {
  const dueAtMs = new Date(STORY_START_MS + hours * HOUR_MS).toISOString();

  return writeAskedUse(nixie, { name: 'reminders_set', input: { text, dueAtMs } });
}

const CONVERSATION = 'threads.conversation-1';

async function writeAskedUse(nixie: StoryNixie, toolUse: ScriptedToolUse): Promise<OpenQuestion> {
  // Questions asked at one moment list in no fixed order, and the newest is the one read below.
  nixie.advance(1);

  await nixie.act('conversation.post', { text: 'Do the next thing on my list.' });

  nixie.queueAnswers({ toolUses: [toolUse] }, { text: 'I asked you.' });

  await nixie.runWorker(CONVERSATION);

  const listed = await nixie.act('kernel.questions', { state: 'open' });

  const question = z.array(openQuestion).parse(listed).at(-1);

  invariant(question, 'the conversation asked first');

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
  const putOff = await writeAsked(nixie, 'Prune the roses', 60);

  await writeAnswer(nixie, putOff, {
    choice: 'later',
    laterUntilMs: STORY_START_MS + HOUR_MS,
    note: 'After breakfast.',
  });

  await nixie.runWorker(DUE);

  await writeAnswer(nixie, putOff, { choice: 'reject', note: 'It is too cold.' });
  await writeAsked(nixie, 'Shut the greenhouse', 2);

  nixie.advance(3 * HOUR_MS);

  await nixie.runWorker(DUE);

  const takenBack = await writeAsked(nixie, 'Order more twine', 70);

  await nixie.act('conversation.post', { text: 'I have enough twine.' });

  nixie.queueAnswers(
    { toolUses: [{ name: 'proposal_withdraw', input: { proposalID: takenBack.shortID } }] },
    { text: 'I took it back.' },
  );

  await nixie.runWorker(CONVERSATION);
}

// An approval given while nixie is paused, which runs once it is resumed.
async function writeHeldAnswers(nixie: StoryNixie): Promise<void> {
  const question = await writeAsked(nixie, 'Stake the beans', 80);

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
  // Remembering sets no deadline of its own, as a reminder does.
  await writeAskedUse(nixie, {
    name: 'memory_remember',
    input: { subject: 'owner', text: 'The compost heap is behind the shed.' },
  });

  const question = await writeAsked(nixie, 'Hide the birthday trowel', 90);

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
  const question = await writeAsked(nixie, 'Lift the dahlias', 100);

  await nixie.act('kernel.pause', {});

  await writeAnswer(nixie, question, {
    choice: 'approve',
    edits: [{ path: ['text'], value: 'Lift the dahlias and dry them' }],
  });

  await nixie.restoreBackup();
  await nixie.act('kernel.resume', {});
  await nixie.act('kernel.pause', { only: THREAD });
}
