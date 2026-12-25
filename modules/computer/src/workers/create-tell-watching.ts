import type { Worker } from '@heynixie/kernel';
import { isExpectedStill } from '../control/create-live-desk.ts';
import { tellThread, toSentenceStart } from '../control/tell-thread.ts';
import type { TellPlan } from '../control/tell-thread.ts';
import type { LiveDesk } from '../control/types.ts';
import type { ComputerScope } from '../types.ts';

export interface TellWatchingPlan extends TellPlan {
  readonly live: LiveDesk;
}

const ROUND_MS = 2000;

// Tells the assistant that the user watches, and that nobody does any more, because a live connection
// writes nothing itself.
export function createTellWatching(plan: TellWatchingPlan): Worker<ComputerScope> {
  return {
    name: 'tell-watching',
    everyMs: ROUND_MS,
    runsWhileHeld: true,
    work: async (context) => {
      const live = plan.live;
      const isWatched = live.watches.size > 0;

      if (isWatched === live.isToldWatched || (!isWatched && isReopening(live, context.atMs))) {
        return;
      }

      await context.write((tx) =>
        tellThread(plan, null, (threadID) =>
          plan.deliver(tx.wired, threadID, 'watched', {
            key: `watched/${tx.newID()}`,
            value: { ownerName: toSentenceStart(plan.ownerName), isWatched },
            copies: [],
            wake: true,
          }),
        ),
      );

      live.isToldWatched = isWatched;
    },
  };
}

const HANDED_BACK_FOR_MS = 2000;

// Whether a page is about to show the desktop: one that asked for the live view, as a page that loads
// again does, or any page a moment after a hand-back.
function isReopening(live: LiveDesk, nowMs: number): boolean {
  const isAskedFor =
    live.opening.size > 0 ||
    [...live.expected.values()].some((expected) => isExpectedStill(expected, nowMs));

  const isHandedBack =
    live.handedBackAtMs !== null && live.handedBackAtMs + HANDED_BACK_FOR_MS > nowMs;

  return isAskedFor || isHandedBack;
}
