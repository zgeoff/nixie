import type { WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { repeatEventKinds, repeatSubjectType } from '../constants.ts';
import { buildTimerReferences } from '../timers/build-timer-references.ts';
import { formatCopies } from '../timers/format-copies.ts';
import { readTimer } from '../timers/read-timer.ts';
import { writeTimerSet } from '../timers/write-timer-set.ts';
import type { NextTime, RepeatDraft, TimersScope } from '../types.ts';
import type { RepeatContent } from './parse-repeat-content.ts';
import type { RepeatRow } from './read-repeat.ts';

export interface KeptRepeat {
  readonly existing: RepeatRow;
  readonly kept: RepeatContent;
  readonly draft: RepeatDraft;
}

// The same schedule set again: its start date, its skip, a time the user moved and the next time
// stand, and the payload and the copies become the new ones.
export async function writeRepeatKept(
  tx: WriteTx<TimersScope>,
  again: KeptRepeat,
): Promise<NextTime> {
  const existing = again.existing;
  const kept = again.kept;
  const draft = again.draft;

  const timer =
    existing.timer_key === null ? undefined : await readTimer(tx.db, existing.timer_key);

  const next = { nextAtMs: timer?.state === 'pending' ? timer.dueAtMs : null };
  const copies = draft.copies ?? [];
  const isSameCopies = formatCopies(buildTimerReferences(copies)) === existing.copies;

  if (isSameCopies && JSON.stringify(kept.payload) === JSON.stringify(draft.payload)) {
    return next;
  }

  const subject = { type: repeatSubjectType, id: draft.key } as const;

  await tx.append({
    kind: repeatEventKinds.set,
    subject,
    references: buildTimerReferences(copies),
    clear: { topic: draft.topic, afterMs: existing.after_ms },
    payload: { schedule: z.json().parse(kept.schedule), payload: draft.payload },
  });

  if (!isSameCopies && timer?.state === 'pending') {
    await writeTimerSet(tx, {
      key: timer.key,
      topic: draft.topic,
      dueAtMs: timer.dueAtMs,
      payload: draft.payload,
      copies: draft.copies ?? [],
    });
  }

  await tx.append({
    kind: repeatEventKinds.armed,
    subject,
    references: buildTimerReferences(copies),
    clear: {
      afterMs: existing.after_ms,
      handledKey: existing.handled_key,
      slotMs: existing.slot_ms,
      timerKey: existing.timer_key,
      zone: existing.zone,
      isPostponed: existing.is_postponed === 1,
      reason: 'set-again',
    },
  });

  return next;
}
