import type { ReadTx } from '@heynixie/kernel';
import { readTimer } from '../timers/read-timer.ts';
import type { PostponeRefusal, TimersScope } from '../types.ts';
import { readRepeatNext } from './read-repeat-next.ts';
import { readRepeat } from './read-repeat.ts';
import type { ReadZone } from './write-repeat-armed.ts';

export interface Postponement {
  readonly key: string;
  readonly untilMs: number;
}

// Why the next time of a repeat can't move to a later one now, or null. A time moved once may move
// again, back towards the time it was for too.
export async function readPostponeRefusal(
  tx: ReadTx<TimersScope>,
  readZone: ReadZone,
  postponement: Postponement,
): Promise<PostponeRefusal | null> {
  const repeat = await readRepeat(tx.db, postponement.key);

  const timer =
    typeof repeat?.timer_key === 'string' ? await readTimer(tx.db, repeat.timer_key) : undefined;

  const slotMs = repeat?.slot_ms ?? null;

  if (slotMs === null || timer?.state !== 'pending') {
    return { kind: 'not-pending' };
  }

  if (postponement.untilMs <= tx.nowMs) {
    return { kind: 'past' };
  }

  if (postponement.untilMs <= slotMs) {
    return { kind: 'not-later', nextAtMs: slotMs };
  }

  const times = await readRepeatNext(tx, readZone, { key: postponement.key, count: 2 });

  const [, followingAtMs] = times;

  return followingAtMs !== undefined && postponement.untilMs >= followingAtMs
    ? { kind: 'too-far', followingAtMs }
    : null;
}
