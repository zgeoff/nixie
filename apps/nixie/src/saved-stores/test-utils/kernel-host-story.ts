import invariant from 'tiny-invariant';
import { z } from 'zod';
import { readStoryQuestion } from './read-story-question.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeAskedReminders } from './write-asked-reminders.ts';
import { writeStoryAnswer } from './write-story-answer.ts';

// The user opens a private note, pauses and resumes nixie and one thread, a worker fails and works again, and nixie is
// restored from a backup.
export const KERNEL_HOST_STORY: StoryPart = {
  feature: 'kernel',
  name: 'kernel-host',
  write: async (nixie) => {
    await writeAskedReminders(nixie, [{ text: 'Lift the dahlias', hours: 100 }]);
    await writeOpened(nixie);
    await writeSubjectHolds(nixie);
    await writeFailures(nixie);
    await writeRestored(nixie);
  },
  reads: [
    { operation: 'kernel.questions', input: {} },
    { operation: 'kernel.activity', input: { limit: 200 } },
    { operation: 'kernel.status', input: {} },
    { operation: 'reminders.list', input: { include: 'all' } },
  ],
};

const listedAction = z.object({ id: z.string(), operation: z.string() });
const listedActions = z.object({ records: z.array(listedAction) });

// The user opens the private words of a note.
async function writeOpened(nixie: StoryNixie): Promise<void> {
  await nixie.actAs('assistant', 'notebook.write', {
    title: 'Birthday',
    body: 'Wrap the trowel in the shed.',
    isPrivate: true,
  });

  const answer = await nixie.act('kernel.activity', { limit: 200 });

  const listed = listedActions.parse(answer);
  const written = listed.records.find((record) => record.operation === 'notebook.write');

  invariant(written !== undefined, 'the assistant wrote a private note');

  await nixie.act('kernel.result', { actionID: written.id, showPrivate: true });
}

const THREAD = { type: 'threads.thread', id: 'conversation' };

async function writeSubjectHolds(nixie: StoryNixie): Promise<void> {
  await nixie.act('kernel.pause', { only: THREAD });
  await nixie.act('kernel.pause', {});
  await nixie.act('kernel.resume', { only: THREAD });
  await nixie.act('kernel.resume', {});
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
  const question = await readStoryQuestion(nixie, 'Lift the dahlias');

  await nixie.act('kernel.pause', {});

  await writeStoryAnswer(nixie, question, {
    choice: 'approve',
    edits: [{ path: ['text'], value: 'Lift the dahlias and dry them' }],
  });

  await nixie.restoreBackup();
  await nixie.act('kernel.resume', {});
  await nixie.act('kernel.pause', { only: THREAD });
}
