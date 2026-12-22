import type { WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { repeatEventKinds, repeatSubjectType } from '../constants.ts';
import { buildTimerReferences } from '../timers/build-timer-references.ts';
import { writeTimerCancel } from '../timers/write-timer-cancel.ts';
import type { NextTime, RepeatDraft, TimersScope } from '../types.ts';
import { readRepeat } from './read-repeat.ts';
import { writeRepeatArmed } from './write-repeat-armed.ts';
import type { ReadZone } from './write-repeat-armed.ts';

export async function writeRepeatSet(
  tx: WriteTx<TimersScope>,
  readZone: ReadZone,
  draft: RepeatDraft,
): Promise<NextTime> {
  const existing = await readRepeat(tx.db, draft.key);

  const afterMs = Math.min(draft.afterMs ?? tx.nowMs, tx.nowMs);

  if (typeof existing?.timer_key === 'string') {
    await writeTimerCancel(tx, existing.timer_key);
  }

  await tx.append({
    kind: repeatEventKinds.set,
    subject: { type: repeatSubjectType, id: draft.key },
    references: buildTimerReferences(draft.copies),
    clear: { topic: draft.topic, afterMs },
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
    afterMs,
    handledKey: null,
    reason: 'set',
  });
}
