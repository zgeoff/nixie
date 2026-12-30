import { timerEventKinds, timerSubjectType } from '../constants.ts';
import type { TimerDraft, TimerSetPayload } from '../types.ts';
import { buildTimerReferences } from './build-timer-references.ts';

export function buildTimerSetDraft(timer: TimerDraft) {
  if (!Number.isSafeInteger(timer.dueAtMs)) {
    throw new RangeError(`set dueAtMs to whole milliseconds since 1970: ${timer.dueAtMs}`);
  }

  return {
    kind: timerEventKinds.set,
    subject: { type: timerSubjectType, id: timer.key } as const,
    references: buildTimerReferences(timer.subjects),
    payload: {
      key: timer.key,
      topic: timer.topic,
      dueAtMs: timer.dueAtMs,
      payload: timer.payload,
    } satisfies TimerSetPayload,
  };
}
