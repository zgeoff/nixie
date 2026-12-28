import type { WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { repeatEventKinds, repeatSubjectType } from '../constants.ts';
import { formatLocalDate } from '../schedule/format-local-date.ts';
import { toFilledSchedule } from '../schedule/to-filled-schedule.ts';
import { buildTimerReferences } from '../timers/build-timer-references.ts';
import { writeTimerCancel } from '../timers/write-timer-cancel.ts';
import type { NextTime, RepeatDraft, TimersScope } from '../types.ts';
import { buildZoneParts } from '../zone/build-zone-parts.ts';
import { isSameSchedule } from './is-same-schedule.ts';
import { readRepeat, readRepeatContentIfWhole } from './read-repeat.ts';
import { readScheduleZone } from './read-schedule-zone.ts';
import { writeRepeatArmed } from './write-repeat-armed.ts';
import type { ReadZone } from './write-repeat-armed.ts';
import { writeRepeatKept } from './write-repeat-kept.ts';

export async function writeRepeatSet(
  tx: WriteTx<TimersScope>,
  readZone: ReadZone,
  draft: RepeatDraft,
): Promise<NextTime> {
  const existing = await readRepeat(tx.db, draft.key);

  const kept = existing === undefined ? null : await readRepeatContentIfWhole(tx, existing);

  if (existing !== undefined && kept !== null && isSameTiming(draft, kept.schedule)) {
    return writeRepeatKept(tx, { existing, kept, draft });
  }

  const zone = await readScheduleZone(tx, readZone, draft.schedule);

  const afterMs = Math.min(draft.afterMs ?? tx.nowMs, tx.nowMs);
  const schedule = toFilledSchedule(draft.schedule, formatLocalDate(buildZoneParts(afterMs, zone)));

  if (typeof existing?.timer_key === 'string') {
    await writeTimerCancel(tx, existing.timer_key);
  }

  await tx.append({
    kind: repeatEventKinds.set,
    subject: { type: repeatSubjectType, id: draft.key },
    references: buildTimerReferences(draft.subjects ?? []),
    clear: { topic: draft.topic, afterMs },
    payload: { schedule: z.json().parse(schedule), payload: draft.payload },
  });

  return writeRepeatArmed(tx, {
    repeat: { key: draft.key, topic: draft.topic },
    subjects: draft.subjects ?? [],
    schedule,
    zone,
    payload: draft.payload,
    afterMs,
    handledKey: null,
    reason: 'set',
  });
}

// Whether every field is the same. A start date that was left out matches the kept one,
// except for a repeat of every hour, which has none filled in.
function isSameTiming(draft: RepeatDraft, kept: RepeatDraft['schedule']): boolean {
  const asked = toFilledSchedule(draft.schedule, kept.repeat.starts ?? '');

  return isSameSchedule(asked, kept);
}
