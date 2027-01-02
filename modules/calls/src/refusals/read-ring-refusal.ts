import type { ReadTx } from '@heynixie/kernel';
import { readRunningCall } from '../state/read-running-call.ts';
import type { CallParts, CallsScope } from '../types.ts';
import { pickRingRefusal } from './pick-ring-refusal.ts';
import { readStartRefusal } from './read-start-refusal.ts';

type RingRefusal =
  | NonNullable<ReturnType<typeof pickRingRefusal>>
  | NonNullable<Awaited<ReturnType<typeof readStartRefusal>>>;

// The first reason that nixie may not ring now, or null. Whether the thread that asks can take the
// call is a question of its own.
export async function readRingRefusal(
  tx: ReadTx<CallsScope>,
  parts: Pick<CallParts, 'options' | 'settings'>,
): Promise<RingRefusal | null> {
  const settings = await parts.settings.read(tx);
  const running = await readRunningCall(tx);

  const refusal = pickRingRefusal({
    isDoNotDisturbOn: settings.values.doNotDisturb,
    isCallRunning: running !== null,
    browsers: await parts.options.countRingable(tx.wired),
  });

  return refusal ?? readStartRefusal(tx, parts);
}
