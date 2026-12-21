// The part of the kernel's cause state that says how far the hold on the cause reaches.
interface HeldScope {
  readonly scope: 'all' | 'cause';
}

// Whether a hold keeps a thread from its next step, from the hold that the kernel reads on the
// thread's cause. A runner that runs while held goes on through a hold on all of nixie alone, and
// the kernel reads a hold on a subject of the cause ahead of one on all of nixie.
export function isCauseHeld(held: HeldScope | null, runsWhileHeld: boolean): boolean {
  if (held === null) {
    return false;
  }

  return !runsWhileHeld || held.scope === 'cause';
}
