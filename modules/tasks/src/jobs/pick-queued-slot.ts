import { pickDueFire } from '../schedule/pick-due-fire.ts';
import type { DueFire } from '../schedule/pick-due-fire.ts';
import { pickNextFire } from '../schedule/pick-next-fire.ts';
import type { Trigger } from '../schedule/types.ts';

export interface QueuedSlotFacts {
  readonly jobID: string;
  readonly trigger: Trigger;
  readonly zone: string;
  readonly slotMs: number;
  readonly nowMs: number;
  readonly lastMessageAtMs: number | null;
}

export type QueuedSlot = DueFire | { readonly kind: 'not-a-slot' };

// A slot queued while a run worked is judged again once that run ends, by the schedule and zone in
// force then: it fires only while it is still one of the job's slots, as a due timer would.
export function pickQueuedSlot(facts: QueuedSlotFacts): QueuedSlot {
  const slot = pickNextFire(facts.jobID, facts.trigger, facts.slotMs - 1, facts.zone);

  if (slot === null || slot.scheduledFor !== facts.slotMs) {
    return { kind: 'not-a-slot' };
  }

  const decision = pickDueFire({
    jobID: facts.jobID,
    trigger: facts.trigger,
    zone: facts.zone,
    afterMs: facts.slotMs - 1,
    nowMs: facts.nowMs,
    lastMessageAtMs: facts.lastMessageAtMs,
  });

  return decision.kind === 'none' ? { kind: 'not-a-slot' } : decision;
}
