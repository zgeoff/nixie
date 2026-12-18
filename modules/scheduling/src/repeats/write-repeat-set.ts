import type { WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { repeatEventKinds, repeatSubjectType } from '../constants.ts';
import { buildTimerReferences } from '../timers/build-timer-references.ts';
import { writeTimerCancel } from '../timers/write-timer-cancel.ts';
import type { NextTime, RepeatDraft, SchedulingScope } from '../types.ts';
import { readRepeat } from './read-repeat.ts';
import { writeRepeatArmed } from './write-repeat-armed.ts';
import type { ReadZone } from './write-repeat-armed.ts';

export async function writeRepeatSet(
  tx: WriteTx<SchedulingScope>,
  readZone: ReadZone,
  draft: RepeatDraft,
): Promise<NextTime> {
  if (draft.schedule.idleMinutes !== undefined) {
    throw new RangeError(
      'a repeat takes no idleMinutes: the feature that waits for quiet asks for it',
    );
  }

  const existing = await readRepeat(tx.db, draft.key);

  if (typeof existing?.timer_key === 'string') {
    await writeTimerCancel(tx, existing.timer_key);
  }

  await tx.append({
    kind: repeatEventKinds.set,
    subject: { type: repeatSubjectType, id: draft.key },
    references: buildTimerReferences(draft.copies),
    clear: { topic: draft.topic, afterMs: tx.nowMs },
    payload: { schedule: z.json().parse(draft.schedule), payload: draft.payload },
  });

  return writeRepeatArmed(tx, readZone, {
    repeat: {
      key: draft.key,
      topic: draft.topic,
      copies_type: draft.copies?.type ?? null,
      copies_id: draft.copies?.id ?? null,
    },
    schedule: draft.schedule,
    payload: draft.payload,
    afterMs: tx.nowMs,
    reason: 'set',
  });
}
