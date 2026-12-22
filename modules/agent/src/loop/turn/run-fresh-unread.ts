import { pickUnread } from './pick-unread.ts';
import type { StepRun, ThreadStep } from './types.ts';

// Looks at what came for the transcript that opens once the turn ends, while the turn only waits.
// Returns whether a message there is due, which the turn must make room for. One with no words left
// only counts as read.
export async function runFreshUnread(run: StepRun, step: ThreadStep): Promise<boolean> {
  const unread = await step.readUnread();

  const plan = pickUnread(unread, {
    nowMs: run.ctx.atMs,
    wasUnread: step.wasUnread,
    isInterrupted: false,
    hasPendingWake: false,
  });

  if (plan.kind === 'take') {
    await run.ctx.write((tx) => step.take(tx.wired, plan.messages));
  }

  return plan.kind === 'open';
}
