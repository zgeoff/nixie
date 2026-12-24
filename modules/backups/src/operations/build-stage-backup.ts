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

const REFUSALS: Readonly<Record<StageRefusal['code'], string>> = {
  off: 'Backups are turned off, so nixie made none.',
  'restore-waits':
    'nixie was restored from a backup and has not been resumed yet, so it made no backup.',
  'set-waits':
    'An earlier backup still waits to be sent, so nixie started no new one. See how it goes with backups_read.',
};

// Asks for a set, which the worker makes, because no copy of the store can be made in a transaction.
export function buildStageBackup(
  isOn: boolean,
): Operation<BackupsScope, z.infer<typeof stageInput>, z.infer<typeof stageOutput>, StageRefusal> {
  return {
    description:
      'Asks for a backup now, and returns before it is made. Use it when {{ owner.name }} asks for a backup, or before a risky change. To see how it went, use backups_read. Backups already run on a schedule and after each forget, so you rarely need it. It refuses when backups are off, while an earlier one waits to be sent, and while nixie waits to be resumed after a restore.',
    toolName: 'backups_stage',
    input: stageInput,
    output: stageOutput,
    refusal: stageRefusal,
    describeRefusal: (refusal) => REFUSALS[refusal.code],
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
