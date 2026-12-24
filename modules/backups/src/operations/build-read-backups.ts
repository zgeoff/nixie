import { done, field } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_BACKUPS } from '../constants.ts';
import { pickForgetInBackups } from '../reads/pick-forget-in-backups.ts';
import type { ForgetInBackups } from '../reads/pick-forget-in-backups.ts';
import { readNotice } from '../reads/read-notice.ts';
import { parseBackupEvent } from '../state/parse-backup-event.ts';
import { readCopyTakenAtMs } from '../state/read-copy-taken-at-ms.ts';
import { readIsRestored } from '../state/read-is-restored.ts';
import { readLastCheck } from '../state/read-last-check.ts';
import { readSet } from '../state/read-set.ts';
import type { BackupsScope, NoticeOptions, NumberedSet } from '../types.ts';

const readInput = z.strictObject({});
const waitingOutput = z.object({ set: z.int(), stagedAtMs: field.time() });

const checkOutput = z.object({
  outcome: z.enum(['opens', 'broken', 'no-answer']),
  atMs: field.time(),
});

const noticeOutput = z.object({
  cause: z.enum(['failed', 'late', 'check']),
  sinceMs: field.time(),
});

const onOutput = z.object({
  state: z.literal('on'),

  // When storage last took a set, or null before the first one, and before the first one after a
  // restore. A copy is taken before it is sent, so a restored nixie can't know what storage has.
  lastReceivedAtMs: field.time().nullable(),
  waiting: waitingOutput.nullable(),

  // Why the newest set that the job answered for failed, or null when it was published, or when it
  // failed before the copy that nixie was restored from.
  failure: z.string().nullable(),

  // Null before the first check, and before the first one after a restore.
  lastCheck: checkOutput.nullable(),
  forget: z.enum(['pending', 'failed', 'complete', 'unknown']),

  // When the copy that nixie was last restored from was taken, or null when it never was. A
  // store put back after a failed upgrade is no restored copy.
  restoredCopyTakenAtMs: field.time().nullable(),

  // Whether a restore holds every copy back until the user resumes nixie.
  waitsForResume: z.boolean(),

  // The one thing wrong with the backups, or null: the newest ones failed, storage received none in
  // time, or the newest one didn't open.
  notice: noticeOutput.nullable(),
});

const offOutput = z.object({ state: z.literal('off') });
const readOutput = z.discriminatedUnion('state', [offOutput, onOutput]);

// What the worker last saw, and what makes a backup late.
export interface SeenBackups {
  readonly readIsLookGood: () => boolean;
  readonly readNoticeOptions: () => NoticeOptions;
}

// Reads the record and what the worker last saw, and never the folder, which can be slow or gone.
// Null stands for backups that are off.
export function buildReadBackups(
  seen: SeenBackups | null,
): Operation<BackupsScope, z.infer<typeof readInput>, z.infer<typeof readOutput>> {
  return {
    description:
      "Returns how the backups are: when one was last stored, whether one waits to be sent, why the newest failed, and how the last check of a stored backup went. Use it when {{ owner.name }} asks about the backups, or to see how one you asked for with backups_stage went. state is off when backups are turned off. forget says whether what was last forgotten is gone from every backup: complete when it is, pending until the next backup, failed when that backup failed, and unknown when the backup folder can't be read. restoredCopyTakenAtMs is when the backup that nixie was last restored from was taken, and null if nixie was never restored. After a restore, lastReceivedAtMs is null until storage receives a new backup, and lastCheck is null until nixie checks one. waitsForResume is true when nothing is backed up until {{ owner.name }} resumes nixie after a restore. notice is null while all is well, and otherwise says since when the newest backups failed, none was stored in time (late), or a stored one didn't open (check).",
    toolName: 'backups_read',
    input: readInput,
    output: readOutput,
    impact: () => READS_BACKUPS,
    describe: () => ({ sentence: 'Read how the backups are', fields: [] }),
    sources: () => [],
    apply: async (tx) => {
      if (seen === null) {
        return done({ state: 'off' } as const);
      }

      const copyTakenAtMs = await readCopyTakenAtMs(tx);

      const published = await readSet(tx, {
        states: ['published'],
        order: 'newest',
        receivedAfterMs: copyTakenAtMs,
      });

      const waiting = await readSet(tx, { states: ['staged'], order: 'newest' });

      const answered = await readSet(tx, {
        states: ['published', 'failed'],
        order: 'newest',
        receivedAfterMs: copyTakenAtMs,
      });

      const lastCheck = await readLastCheck(tx);

      const check = lastCheck !== null && lastCheck.atMs > copyTakenAtMs ? lastCheck : null;

      const failure = await readFailure(tx, answered);
      const forget = await readForgetInBackups(tx, seen.readIsLookGood(), copyTakenAtMs);
      const picked = await readNotice(tx, seen.readNoticeOptions());

      const notice = picked.notice;

      return done({
        state: 'on',
        lastReceivedAtMs: published?.receivedAtMs ?? null,
        waiting: waiting === null ? null : { set: waiting.set, stagedAtMs: waiting.stagedAtMs },
        failure,
        lastCheck: check === null ? null : { outcome: check.outcome, atMs: check.atMs },
        forget,
        restoredCopyTakenAtMs: copyTakenAtMs === 0 ? null : copyTakenAtMs,
        waitsForResume: await readIsRestored(tx),
        notice: notice === null ? null : { cause: notice.cause, sinceMs: notice.sinceMs },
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
  isLookGood: boolean,
  copyTakenAtMs: number,
): Promise<ForgetInBackups> {
  const minLogSeq = await tx.readLastForgetSeq();
  const newest = await readSet(tx, { states: ['staged', 'failed'], order: 'newest', minLogSeq });

  // A failure from before a restore says nothing of what storage received since.
  const answeredAtMs = newest?.receivedAtMs ?? null;
  const isOld = answeredAtMs !== null && answeredAtMs <= copyTakenAtMs;

  const published = await readSet(tx, { states: ['published'], order: 'newest', minLogSeq });

  return pickForgetInBackups({
    isLookGood,
    hasForgotten: minLogSeq > 0,
    isPublished: published !== null,
    newest: isOld ? null : newest,
  });
}
