import { readStoryQuestion } from './read-story-question.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeAskedSchedules } from './write-asked-schedules.ts';
import { writeStoryAnswer } from './write-story-answer.ts';

// The user pauses and resumes nixie and one thread, a worker fails and works again, and nixie is
// restored from a backup.
export const KERNEL_HOST_STORY: StoryPart = {
  feature: 'kernel',
  name: 'kernel-host',
  write: async (nixie) => {
    await writeAskedSchedules(nixie, [{ message: 'Lift the dahlias', hours: 100 }]);
    await writeSubjectHolds(nixie);
    await writeFailures(nixie);
    await writeRestored(nixie);
  },
  reads: [
    { operation: 'kernel.questions', input: {} },
    { operation: 'kernel.activity', input: { limit: 200 } },
    { operation: 'kernel.status', input: {} },
    { operation: 'conversation.list-schedules', input: {} },
  ],
};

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
    edits: [{ path: ['message'], value: 'Lift the dahlias and dry them' }],
  });

  await nixie.restoreBackup();
  await nixie.act('kernel.resume', {});
  await nixie.act('kernel.pause', { only: THREAD });
}
