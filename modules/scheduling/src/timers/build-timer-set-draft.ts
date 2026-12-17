import { schedulingEventKinds, timerSubjectType, topicPattern } from '../constants.ts';
import type { TimerDraft, TimerSetPayload } from '../types.ts';
import { buildTimerReferences } from './build-timer-references.ts';

// The event that arms a timer. An importer appends the same draft, so an imported timer and a live
// one are the same event.
export function buildTimerSetDraft(timer: TimerDraft) {
  if (!topicPattern.test(timer.topic)) {
    throw new RangeError(
      `name the topic as lowercase words of letters and digits joined by hyphens, starting with a letter: ${JSON.stringify(timer.topic)}`,
    );
  }

  if (!timer.key.startsWith(`${timer.topic}/`) || timer.key.length === timer.topic.length + 1) {
    throw new RangeError(
      `start the key with "${timer.topic}/" and add an ID after it: ${JSON.stringify(timer.key)}`,
    );
  }

  if (!Number.isSafeInteger(timer.dueAtMs)) {
    throw new RangeError(`set dueAtMs to whole milliseconds since 1970: ${timer.dueAtMs}`);
  }

  return {
    kind: schedulingEventKinds.set,
    subject: { type: timerSubjectType, id: timer.key } as const,
    references: buildTimerReferences(timer.copies),
    payload: {
      key: timer.key,
      topic: timer.topic,
      dueAtMs: timer.dueAtMs,
      payload: timer.payload,
    } satisfies TimerSetPayload,
  };
}
