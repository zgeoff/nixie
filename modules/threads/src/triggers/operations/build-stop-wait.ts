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
  triggerID: field
    .id(WAIT_SUBJECT_TYPE)
    .describe('The trigger to end, as triggers_set or triggers_list gives it.'),
});

const output = z.strictObject({ stopped: z.literal(true) });
const refusal = z.strictObject({ kind: z.literal('unknown-wait'), sentence: z.string() });

const UNKNOWN = {
  kind: 'unknown-wait',
  sentence:
    'No trigger that you may stop has that ID. It may have ended. triggers_list shows those that stand.',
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
      'Ends a trigger, whoever set it, so it wakes no thread again. Use it once you no longer need to hear, such as after a code has come. What the trigger already delivered stays, and still wakes the thread.',
    toolName: 'triggers_stop',
    input,
    output,
    refusal,
    content: [],
    describeRefusal: (refused) => refused.sentence,
    check: async (request, tx) => {
      const row = await readListedWait(tx, request.triggerID);

      return row === null ? { kind: 'refused', refusal: UNKNOWN } : undefined;
    },
    impact: (request) => ({
      ...CHANGES_WAITS,
      uses: [{ type: WAIT_SUBJECT_TYPE, id: request.triggerID }],
    }),
    describe: async (request, tx) => {
      const row = await readListedWait(tx, request.triggerID);

      return {
        sentence: 'Stop waiting',
        fields: row === null ? [] : [{ label: 'Waits for', value: row.trigger_name }],
      };
    },
    apply: async (tx, request) => {
      const row = await readListedWait(tx, request.triggerID);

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
