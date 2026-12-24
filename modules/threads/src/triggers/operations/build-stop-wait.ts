import { done, field, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { WAIT_SUBJECT_TYPE } from '../../constants.ts';
import type { ThreadsScope } from '../../types.ts';
import { selectStandingWaits } from '../select-standing-waits.ts';
import type { TriggerDeps, WaitRow } from '../types.ts';
import { writeWaitStopped } from '../write-wait-stopped.ts';
import { CHANGES_WAITS } from './constants.ts';

const input = z.strictObject({
  wait: field.id(WAIT_SUBJECT_TYPE).describe('The waitID of the wait to end.'),
});

const output = z.strictObject({ stopped: z.literal(true) });
const refusal = z.strictObject({ kind: z.literal('unknown-wait'), sentence: z.string() });

const UNKNOWN = {
  kind: 'unknown-wait',
  sentence:
    'No wait that you may stop has that ID. It may have ended. threads_list_waits shows those that stand.',
} as const;

export type StopWaitOperation = Operation<
  ThreadsScope,
  z.infer<typeof input>,
  z.infer<typeof output>,
  z.infer<typeof refusal>
>;

// Ends a wait that threads.list-waits shows, whoever set it.
export function buildStopWait(deps: Pick<TriggerDeps, 'getKnown'>): StopWaitOperation {
  return {
    description:
      'Ends a wait, whoever set it, so nothing later wakes its thread for it, and returns stopped. ' +
      'Use it once you no longer wait for that, such as after a code has come. ' +
      'What the wait already delivered stays, and still wakes the thread. ' +
      'It never ends what a feature waits for itself, such as the times that start some work.',
    input,
    output,
    refusal,
    content: [],
    describeRefusal: (refused) => refused.sentence,
    check: async (request, tx) => {
      const row = await readListedWait(tx, request.wait);

      return row === null ? { kind: 'refused', refusal: UNKNOWN } : undefined;
    },
    impact: (request) => ({
      ...CHANGES_WAITS,
      uses: [{ type: WAIT_SUBJECT_TYPE, id: request.wait }],
    }),
    describe: async (request, tx) => {
      const row = await readListedWait(tx, request.wait);

      return {
        sentence: 'Stop waiting',
        fields: row === null ? [] : [{ label: 'Waits for', value: row.trigger_name }],
      };
    },
    apply: async (tx, request) => {
      const row = await readListedWait(tx, request.wait);

      if (row === null) {
        return refuse(UNKNOWN);
      }

      await writeWaitStopped(tx, deps, row);

      return done({ stopped: true } as const);
    },
  };
}

// The wait as the list shows it. A feature's own wait is the feature's to stop.
async function readListedWait(tx: ReadTx<ThreadsScope>, waitID: string): Promise<WaitRow | null> {
  const row = await selectStandingWaits(tx)
    .where('wait_id', '=', waitID)
    .where('owner', '!=', 'waiter')
    .executeTakeFirst();

  return row ?? null;
}
