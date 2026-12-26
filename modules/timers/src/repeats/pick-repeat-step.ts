import { pickDueFire } from '../schedule/pick-due-fire.ts';
import type { PassReason } from '../schedule/pick-due-fire.ts';
import type { NextFire, RepeatSchedule } from '../schedule/types.ts';
import type { RepeatRow } from './read-repeat.ts';

export interface DueRepeatFacts {
  readonly repeat: RepeatRow;
  readonly schedule: RepeatSchedule;

  // The armed timer's time, which the user may have moved.
  readonly dueAtMs: number;

  // The IANA zone: the caller has resolved owner.
  readonly zone: string;
  readonly nowMs: number;
}

// none: the zone moved under the timer, so its time is no longer one of the schedule's. pass: the
// time that came due goes by, for the reason it names.
export type RepeatStep =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'fire' | 'pass';
      readonly dueAtMs: number;
      readonly missed: number;
      readonly reason: PassReason | null;

      // The newest slot this step handles.
      readonly handled: NextFire;
    };

// Decides what the newest time that came due does. The times before it were missed. One that comes
// late passes when it is more than half its interval late, when its schedule catches nothing up, or
// when it is outside its hours by now.
export function pickRepeatStep(facts: DueRepeatFacts): RepeatStep {
  const repeat = facts.repeat;
  const moved = pickMovedSlot(repeat);

  const newest = pickDueFire({
    key: repeat.key,
    timing: { schedule: facts.schedule },
    afterMs: moved?.scheduledFor ?? pickCountedFromMs(repeat),
    handledKey: moved?.dedupeKey ?? repeat.handled_key,
    zone: facts.zone,
    nowMs: facts.nowMs,
  });

  // A time the user moved comes however late and whatever the zone, until a later one comes in its
  // place.
  if (moved !== null && (newest.kind !== 'fire' || newest.slot.scheduledFor <= facts.dueAtMs)) {
    return {
      kind: 'fire',
      dueAtMs: facts.dueAtMs,
      missed: newest.kind === 'none' ? 0 : newest.missedCount + 1,
      reason: null,
      handled: newest.kind === 'none' ? moved : newest.slot,
    };
  }

  if (newest.kind === 'none') {
    return newest;
  }

  return {
    kind: newest.kind === 'fire' ? 'fire' : 'pass',
    dueAtMs: newest.slot.scheduledFor,
    missed: newest.missedCount + (moved === null ? 0 : 1),
    reason: newest.kind === 'skip' ? newest.reason : null,
    handled: newest.slot,
  };
}

// The slot of a time the user moved, or null when the armed time is the schedule's own.
function pickMovedSlot(repeat: RepeatRow): NextFire | null {
  return repeat.is_postponed === 1 && repeat.slot_ms !== null && repeat.timer_key !== null
    ? { scheduledFor: repeat.slot_ms, dedupeKey: repeat.timer_key }
    : null;
}

// Arming passed over each time before the armed one, such as a local date that fired in another zone,
// so none of them was missed.
function pickCountedFromMs(repeat: RepeatRow): number {
  return repeat.slot_ms === null ? repeat.after_ms : repeat.slot_ms - 1;
}
