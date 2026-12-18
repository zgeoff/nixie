import type { WriteTx } from '@heynixie/kernel';
import { repeatEventKinds, repeatSubjectType } from '../constants.ts';
import { buildTimerReferences } from '../timers/build-timer-references.ts';
import { readTimer } from '../timers/read-timer.ts';
import { writeTimerSet } from '../timers/write-timer-set.ts';
import type { PostponeResult, SchedulingScope } from '../types.ts';
import { readRepeatNext } from './read-repeat-next.ts';
import { readRepeat, readRepeatContent } from './read-repeat.ts';
import type { ReadZone } from './write-repeat-armed.ts';

export interface Postponement {
  readonly key: string;
  readonly untilMs: number;
}

export async function writeRepeatPostponed(
  tx: WriteTx<SchedulingScope>,
  readZone: ReadZone,
  postponement: Postponement,
): Promise<PostponeResult> {
  const repeat = await readRepeat(tx.db, postponement.key);

  const timer =
    typeof repeat?.timer_key === 'string' ? await readTimer(tx.db, repeat.timer_key) : undefined;

  if (repeat === undefined || timer?.state !== 'pending') {
    return { kind: 'not-pending' };
  }

  if (postponement.untilMs <= Math.max(timer.dueAtMs, tx.nowMs)) {
    return { kind: 'not-later' };
  }

  const times = await readRepeatNext(tx, readZone, { key: postponement.key, count: 2 });

  const [, followingMs] = times;

  if (followingMs !== undefined && postponement.untilMs >= followingMs) {
    return { kind: 'too-far' };
  }

  const content = await readRepeatContent(tx, repeat);

  await writeTimerSet(tx, {
    key: timer.key,
    topic: repeat.topic,
    dueAtMs: postponement.untilMs,
    payload: content.payload,
    ...(timer.copies === null ? {} : { copies: timer.copies }),
  });

  await tx.append({
    kind: repeatEventKinds.armed,
    subject: { type: repeatSubjectType, id: repeat.key },
    references: buildTimerReferences(timer.copies),
    clear: {
      afterMs: repeat.after_ms,
      slotMs: repeat.slot_ms,
      timerKey: repeat.timer_key,
      zone: repeat.zone,
      isPostponed: true,
      reason: 'postponed',
    },
  });

  return { kind: 'postponed' };
}
