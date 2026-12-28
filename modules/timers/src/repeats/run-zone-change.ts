import type { WorkerContext, WriteTx } from '@heynixie/kernel';
import { pickRetryAtMs } from '../delivery/pick-retry-at-ms.ts';
import { parseSubjects } from '../timers/parse-subjects.ts';
import { writeTimerCancel } from '../timers/write-timer-cancel.ts';
import type { TimersScope } from '../types.ts';
import { readRepeat, readRepeatContent } from './read-repeat.ts';
import { writeRepeatArmed } from './write-repeat-armed.ts';
import type { ReadZone } from './write-repeat-armed.ts';

export interface ZoneTry {
  readonly attempts: number;
  readonly retryAtMs: number;
}

// Arms each repeat in the user's zone again once that zone changes, so 09:00 stays 09:00 where they
// are now. Each moves in a write of its own, and tries keeps those that failed until their next try.
// It never throws, so what is due still comes. Returns when to look again, or null.
export async function runZoneChange(
  context: WorkerContext<TimersScope>,
  readZone: ReadZone,
  tries: Map<string, ZoneTry>,
): Promise<number | null> {
  const change = await readChange(context, readZone);

  if (change === null) {
    return null;
  }

  for (const key of tries.keys()) {
    if (!change.keys.includes(key)) {
      tries.delete(key);
    }
  }

  for (const key of change.keys) {
    if (context.closing.aborted) {
      break;
    }

    const failed = tries.get(key);

    if (failed !== undefined && failed.retryAtMs > change.nowMs) {
      continue;
    }

    try {
      await context.write((tx) => writeMovedZone(tx, key, change.zone));

      tries.delete(key);
    } catch (error) {
      const attempts = (failed?.attempts ?? 0) + 1;

      tries.set(key, { attempts, retryAtMs: pickRetryAtMs(attempts, change.nowMs) });
      context.log('timers.zone_change_failed', { key, attempts, error: String(error) }, 'error');
    }
  }

  const retries = [...tries.values()].map((failed) => failed.retryAtMs);

  return retries.length === 0 ? null : Math.min(...retries);
}

interface ZoneChange {
  readonly zone: string;
  readonly nowMs: number;

  // The repeats armed in another zone.
  readonly keys: readonly string[];
}

// null when no repeat follows the user's zone, or when that zone can't be read.
async function readChange(
  context: WorkerContext<TimersScope>,
  readZone: ReadZone,
): Promise<ZoneChange | null> {
  try {
    return await context.read(async (tx) => {
      const following = await tx.db
        .selectFrom('timers_repeats')
        .select(['key', 'zone'])
        .where('zone', 'is not', null)
        .where('is_postponed', '=', 0)
        .orderBy('key')
        .execute();

      if (following.length === 0) {
        return null;
      }

      const zone = await readZone(tx.wired);

      return {
        zone,
        nowMs: tx.nowMs,
        keys: following.filter((row) => row.zone !== zone).map((row) => row.key),
      };
    });
  } catch (error) {
    context.log('timers.zone_read_failed', { error: String(error) }, 'error');

    return null;
  }
}

async function writeMovedZone(tx: WriteTx<TimersScope>, key: string, zone: string): Promise<void> {
  const repeat = await readRepeat(tx.db, key);

  // It may have changed since the worker looked.
  if (repeat === undefined || repeat.zone === null || repeat.is_postponed === 1) {
    return;
  }

  if (repeat.timer_key !== null) {
    await writeTimerCancel(tx, repeat.timer_key);
  }

  await writeRepeatArmed(tx, {
    repeat,
    subjects: parseSubjects(repeat.subjects),
    ...(await readRepeatContent(tx, repeat)),
    zone,

    // A skip counts from a time still ahead, and another zone may bring one before it.
    afterMs: Math.min(repeat.after_ms, tx.nowMs),
    handledKey: repeat.handled_key,
    reason: 'moved-zone',
  });
}
