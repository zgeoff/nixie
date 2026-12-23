import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { THREAD_SUBJECT_TYPE, WAIT_SUBJECT_TYPE } from '../../constants.ts';
import type { ThreadsScope } from '../../types.ts';
import { readCanWake } from '../read-can-wake.ts';
import { readWaitMatch } from '../read-wait-match.ts';
import { selectStandingWaits } from '../select-standing-waits.ts';
import type { TriggerDeps } from '../types.ts';

const MINUTE_MS = 60_000;
const input = z.strictObject({});

const listedWait = z.strictObject({
  waitID: field.id(WAIT_SUBJECT_TYPE),
  threadID: field.id(THREAD_SUBJECT_TYPE),
  on: z.string(),
  match: z.json(),
  windowMinutes: z.number(),
  until: field.time().nullable(),
  setAtMs: field.time(),
  lastWakeAtMs: field.time().nullable(),
  canFire: z.boolean(),
  broken: z.enum(['match', 'source-gone', 'refused', 'missed']).nullable(),
});

const output = z.array(listedWait);

export type ListWaitsOperation = Operation<
  ThreadsScope,
  z.infer<typeof input>,
  z.infer<typeof output>
>;

const DESCRIPTION = [
  'Lists every wait that a thread set, and every one that a feature set for a thread, such as for the reply to a mail.',
  'Each has its waitID, the threadID it wakes, what it waits for in on and match, windowMinutes, when it ends, when it was set and when it last woke its thread.',
  'canFire is false while nothing can fire it, and broken then says why.',
  'Use it before you set a wait that may already stand, or to find one to end with threads_stop_wait.',
  "What a feature waits for itself, such as the times that start some work, isn't here.",
].join(' ');

// Shows the waits of every thread, whoever set them.
export function buildListWaits(
  deps: Pick<TriggerDeps, 'getKnown' | 'operationsFor'>,
): ListWaitsOperation {
  return {
    description: DESCRIPTION,
    input,
    output,
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'List the waits', fields: [] }),
    apply: async (tx) => {
      const rows = await selectStandingWaits(tx).where('owner', '!=', 'waiter').execute();

      const listed: unknown[] = [];

      for (const row of rows) {
        const match = await readWaitMatch(tx, row);

        if (match === undefined || row.thread_id === null) {
          continue;
        }

        const canFire = await readCanWake(tx, deps, row);

        listed.push({
          waitID: row.wait_id,
          threadID: row.thread_id,
          on: row.trigger_name,
          match,
          windowMinutes: row.window_ms / MINUTE_MS,
          until: row.until_ms,
          setAtMs: row.since_ms,
          lastWakeAtMs: row.last_wake_at_ms,
          canFire,
          broken: row.broken,
        });
      }

      return done(output.parse(listed));
    },
  };
}
