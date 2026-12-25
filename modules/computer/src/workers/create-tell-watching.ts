import type { Worker } from '@heynixie/kernel';
import { tellThread, toSentenceStart } from '../control/tell-thread.ts';
import type { TellPlan } from '../control/tell-thread.ts';
import type { LiveDesk } from '../control/types.ts';
import type { ComputerScope } from '../types.ts';

export interface TellWatchingPlan extends TellPlan {
  readonly live: LiveDesk;
}

const ROUND_MS = 2000;

// Tells the assistant that nobody watches any more, because a live connection writes nothing itself.
export function createTellWatching(plan: TellWatchingPlan): Worker<ComputerScope> {
  return {
    name: 'tell-watching',
    everyMs: ROUND_MS,
    runsWhileHeld: true,
    work: async (context) => {
      const live = plan.live;

      if (!live.isToldWatched || !isLeft(live, context.atMs)) {
        return;
      }

      await context.write((tx) =>
        tellThread(plan, null, (threadID) =>
          plan.deliver(tx.wired, threadID, 'watched', {
            key: `unwatched/${tx.newID()}`,
            value: { ownerName: toSentenceStart(plan.ownerName), isWatched: false },
            copies: [],
            wake: true,
          }),
        ),
      );

      live.isToldWatched = false;
    },
  };
}

// How long a page has to open its connection once its operation ran.
const EXPECTED_FOR_MS = 60_000;

// A page opens its live view again after a hand-back.
const HANDED_BACK_FOR_MS = 2000;

function isLeft(live: LiveDesk, nowMs: number): boolean {
  const isExpected = [...live.expected.values()].some(
    (expected) => expected.atMs + EXPECTED_FOR_MS > nowMs,
  );

  const isHandedBack =
    live.handedBackAtMs !== null && live.handedBackAtMs + HANDED_BACK_FOR_MS > nowMs;

  return live.watches.size === 0 && !isExpected && !isHandedBack;
}
