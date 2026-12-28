import type { Receipt } from '@heynixie/backup-set';
import { z } from 'zod';
import { HOUR_MS, STORY_MARK } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

const STAGE = 'backups.stage';
const storedFile = z.object({ file: z.string() });

// A backup you asked for that storage took, one missing after restore, one that failed and one that
// still waits. The check of the stored one opens it, then can't fetch it, then gets no answer.
export const BACKUPS_STORY: StoryPart = {
  feature: 'backups',
  write: async (nixie) => {
    const saved = await nixie.act('shed.save-file', { name: 'draft.txt' });

    await nixie.act('backups.stage', {});
    await nixie.runWorker(STAGE);

    await runAnswered(nixie, { format: 1, set: 1, outcome: 'published', publish: 1 });

    nixie.backupJob.answerFetch({ kind: 'pair', folder: '/fetched', fileNames: [] });

    await nixie.runWorker(STAGE);

    nixie.advance(HOUR_MS);

    await nixie.runWorker(STAGE);

    await nixie.act('kernel.forget', {
      subject: { type: 'files.file', id: storedFile.parse(saved).file },
    });

    await nixie.restoreBackup();
    await nixie.act('kernel.resume', {});
    await nixie.runWorker(STAGE);

    await runAnswered(nixie, {
      format: 1,
      set: 3,
      outcome: 'failed',
      failure: `${STORY_MARK} no room`,
    });

    await writeFailedChecks(nixie);

    // Whether the last look at the folder worked is in memory alone, and the check starts with none.
    await nixie.restart();
  },
  reads: [{ operation: 'backups.read', input: {} }],
};

async function runAnswered(nixie: StoryNixie, receipt: Receipt): Promise<void> {
  nixie.backupJob.answer(receipt);

  await nixie.runWorker(STAGE);
}

const DAY_MS = 24 * HOUR_MS;

// The next check comes 30 days after a good one, and a day after a failed one.
async function writeFailedChecks(nixie: StoryNixie): Promise<void> {
  nixie.advance(30 * DAY_MS);

  await nixie.runWorker(STAGE);

  nixie.backupJob.answerFetch({ kind: 'failed', failure: `${STORY_MARK} no such snapshot` });

  await nixie.runWorker(STAGE);

  nixie.advance(DAY_MS);

  await nixie.runWorker(STAGE);

  nixie.advance(DAY_MS + HOUR_MS);

  await nixie.runWorker(STAGE);
}
