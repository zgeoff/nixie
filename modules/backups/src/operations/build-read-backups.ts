import { done, field } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_BACKUPS } from '../constants.ts';
import { pickForgetInBackups } from '../reads/pick-forget-in-backups.ts';
import type { ForgetInBackups } from '../reads/pick-forget-in-backups.ts';
import { pickNotice } from '../reads/pick-notice.ts';
import type { BackupsMemory } from '../round/types.ts';
import { parseBackupEvent } from '../state/parse-backup-event.ts';
import { readIsRestored } from '../state/read-is-restored.ts';
import { readLastCheck } from '../state/read-last-check.ts';
import { readSet } from '../state/read-set.ts';
import type { BackupsScope, NumberedSet } from '../types.ts';

const readInput = z.strictObject({});
const waitingOutput = z.object({ set: z.int(), stagedAtMs: field.time() });

const checkOutput = z.object({
  outcome: z.enum(['opens', 'broken', 'no-answer']),
  atMs: field.time(),
});

const noticeOutput = z.object({ cause: z.enum(['failed', 'late']), sinceMs: field.time() });

const onOutput = z.object({
  state: z.literal('on'),

  // When storage last took a set, or null before the first.
  lastReceivedAtMs: field.time().nullable(),
  waiting: waitingOutput.nullable(),

  // Why the newest set that the job answered for failed, or null when it was published.
  failure: z.string().nullable(),
  lastCheck: checkOutput.nullable(),
  forget: z.enum(['pending', 'failed', 'complete', 'unknown']),

  // The line above every page, or null.
  notice: noticeOutput.nullable(),
});

const offOutput = z.object({ state: z.literal('off') });
const readOutput = z.discriminatedUnion('state', [offOutput, onOutput]);

interface ReadBackupsDeps {
  readonly memory: Pick<BackupsMemory, 'isLookGood'>;
  readonly everyMs: number;
}

// Reads the record and what the worker last saw, and never the folder, which can be slow or gone. Its
// deps are null with backups off.
export function buildReadBackups(
  deps: ReadBackupsDeps | null,
): Operation<BackupsScope, z.infer<typeof readInput>, z.infer<typeof readOutput>> {
  return {
    description:
      "Returns how the backups are: when one was last stored, whether one waits to be sent, why the newest failed, and how the last check of a stored backup went. Use it when {{ owner.name }} asks about the backups, or to see how one you asked for with backups_stage went. state is off when backups are turned off. forget says whether a backup in storage still holds the key of what was last forgotten: complete when none does, pending until the next backup, failed when that backup failed, and unknown when the backup folder can't be read. A backup that {{ owner.name }} made by hand before the forget may still hold it. notice is what {{ owner.name }} sees above every page while a backup has failed or is late, and null when all is well.",
    toolName: 'backups_read',
    input: readInput,
    output: readOutput,
    impact: () => READS_BACKUPS,
    describe: () => ({ sentence: 'Read how the backups are', fields: [] }),
    sources: () => [],
    apply: async (tx) => {
      if (deps === null) {
        return done({ state: 'off' } as const);
      }

      const published = await readSet(tx, { states: ['published'], order: 'newest' });
      const waiting = await readSet(tx, { states: ['staged'], order: 'newest' });
      const answered = await readSet(tx, { states: ['published', 'failed'], order: 'newest' });

      const firstWaiting = await readSet(tx, {
        states: ['staged'],
        order: 'oldest',
        above: answered?.set ?? 0,
      });

      // A restored store stages nothing until the resume, so nothing of it can be late.
      const isRestored = await readIsRestored(tx);
      const check = await readLastCheck(tx);
      const failure = await readFailure(tx, answered);
      const forget = await readForgetInBackups(tx, deps.memory);

      return done({
        state: 'on',
        lastReceivedAtMs: published?.receivedAtMs ?? null,
        waiting: waiting === null ? null : { set: waiting.set, stagedAtMs: waiting.stagedAtMs },
        failure,
        lastCheck: check === null ? null : { outcome: check.outcome, atMs: check.atMs },
        forget,
        notice: pickNotice({
          nowMs: tx.nowMs,
          everyMs: deps.everyMs,
          answered,
          firstWaiting: isRestored ? null : firstWaiting,
        }),
      } as const);
    },
  };
}

type Tx = ReadTx<BackupsScope>;

async function readFailure(tx: Tx, answered: NumberedSet | null): Promise<string | null> {
  if (answered?.state !== 'failed' || answered.receivedEventID === null) {
    return null;
  }

  const opened = await tx.readPayload(answered.receivedEventID);

  const received =
    opened.kind === 'present' ? parseBackupEvent('backups.received', opened.payload) : null;

  return received?.kind === 'backups.received' ? received.payload.failure : null;
}

async function readForgetInBackups(
  tx: Tx,
  memory: Pick<BackupsMemory, 'isLookGood'>,
): Promise<ForgetInBackups> {
  const minLogSeq = await tx.readLastForgetSeq();
  const published = await readSet(tx, { states: ['published'], order: 'newest', minLogSeq });

  return pickForgetInBackups({
    isLookGood: memory.isLookGood,
    hasForgotten: minLogSeq > 0,
    isPublished: published !== null,
    newest: await readSet(tx, { states: ['staged', 'failed'], order: 'newest', minLogSeq }),
  });
}
