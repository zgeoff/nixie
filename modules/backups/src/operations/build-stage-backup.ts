import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { ASKS_FOR_BACKUP, BACKUP_SET_SUBJECT_TYPE } from '../constants.ts';
import { readAskedSetID } from '../state/read-asked-set-id.ts';
import { readIsRestored } from '../state/read-is-restored.ts';
import { readSet } from '../state/read-set.ts';
import type { BackupsScope } from '../types.ts';

const stageInput = z.strictObject({});
const stageOutput = z.object({ kind: z.literal('asked') });

const stageRefusal = z.discriminatedUnion('code', [
  z.object({ code: z.literal('off') }),
  z.object({ code: z.literal('restore-waits') }),
  z.object({ code: z.literal('set-waits'), set: z.int() }),
]);

type StageRefusal = z.infer<typeof stageRefusal>;

// Asks for a set, which the worker makes, because no copy of the store can be made in a transaction.
export function buildStageBackup(
  isOn: boolean,
): Operation<BackupsScope, z.infer<typeof stageInput>, z.infer<typeof stageOutput>, StageRefusal> {
  return {
    description:
      'Asks for a backup now, ahead of the schedule. Returns at once, and backups_read tells how it ' +
      'went. Use it when you are asked to back up, or before a risky change. Backups already run on ' +
      'a schedule and after each forget. Refuses while an earlier backup still waits to be sent, ' +
      'while nixie waits to be resumed after a restore, and when backups are off.',
    toolName: 'backups_stage',
    input: stageInput,
    output: stageOutput,
    refusal: stageRefusal,
    check: async (_input, tx) => {
      const refusal = await readStageRefusal(tx, isOn);

      return refusal === null ? undefined : refuse(refusal);
    },
    impact: () => ASKS_FOR_BACKUP,
    describe: () => ({ sentence: 'Back up now', fields: [], approveLabel: 'Back up' }),
    apply: async (tx) => {
      const refusal = await readStageRefusal(tx, isOn);

      if (refusal !== null) {
        return refuse(refusal);
      }

      const askedSetID = await readAskedSetID(tx);

      // Two asks before the copy make one set.
      if (askedSetID === null) {
        await tx.append({
          kind: 'backups.asked',
          subject: tx.newSubject(BACKUP_SET_SUBJECT_TYPE),
          payload: {},
        });
      }

      return done({ kind: 'asked' } as const);
    },
  };
}

// Why an ask would make no set now, or null.
async function readStageRefusal(
  tx: ReadTx<BackupsScope>,
  isOn: boolean,
): Promise<StageRefusal | null> {
  if (!isOn) {
    return { code: 'off' };
  }

  const isRestored = await readIsRestored(tx);

  if (isRestored) {
    return { code: 'restore-waits' };
  }

  const waiting = await readSet(tx, { states: ['staged'], order: 'newest' });

  return waiting === null ? null : { code: 'set-waits', set: waiting.set };
}
