import type { ReadTx } from '@heynixie/kernel';
import { HOUR_MS } from '../constants.ts';
import { readRunningCall } from '../state/read-running-call.ts';
import type { CallParts, CallsScope } from '../types.ts';
import { pickRingRefusal } from './pick-ring-refusal.ts';
import { readStartRefusal } from './read-start-refusal.ts';

type RingRefusal =
  | NonNullable<ReturnType<typeof pickRingRefusal>>
  | NonNullable<Awaited<ReturnType<typeof readStartRefusal>>>;

// The first reason that nixie may not ring now, or null.
export async function readRingRefusal(
  tx: ReadTx<CallsScope>,
  parts: Pick<CallParts, 'options' | 'settings'>,
): Promise<RingRefusal | null> {
  const settings = await parts.settings.read(tx);

  const values = settings.values;

  const quietEndMs = await parts.options.readQuietEndMs(tx.wired);
  const running = await readRunningCall(tx);

  const rings = await tx.db
    .selectFrom('calls_calls')
    .select((select) => select.fn.countAll<number>().as('count'))
    .where('started_by', '=', 'nixie')
    .where('opened_at_ms', '>', tx.nowMs - HOUR_MS)
    .executeTakeFirstOrThrow();

  const refusal = pickRingRefusal({
    isDoNotDisturbOn: values.doNotDisturb,
    isQuiet: quietEndMs !== null && !values.ringsInQuietHours,
    isCallRunning: running !== null,
    browsers: await parts.options.countRingable(tx.wired),
    recentRings: rings.count,
    ringsPerHour: values.ringsPerHour,
  });

  return refusal === null ? readStartRefusal(tx, parts) : refusal;
}
