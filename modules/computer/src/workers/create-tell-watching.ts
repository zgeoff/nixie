import type { Worker, WriteTx } from '@heynixie/kernel';
import type { ReadActionThread } from '@heynixie/threads';
import { isExpectedStill } from '../control/create-live-desk.ts';
import { readTakenThread } from '../control/read-taken-thread.ts';
import { tellThread, toSentenceStart } from '../control/tell-thread.ts';
import type { TellPlan } from '../control/tell-thread.ts';
import type { LiveDesk } from '../control/types.ts';
import { readControl } from '../state/read-control.ts';
import type { ComputerScope } from '../types.ts';

export interface TellWatchingPlan extends TellPlan {
  readonly live: LiveDesk;
  readonly readActionThread: ReadActionThread;
}

const ROUND_MS = 2000;

// Tells a thread that the user watches, and that nobody does any more, because a live connection
// writes nothing itself. The end goes to the thread that heard of the start.
export function createTellWatching(plan: TellWatchingPlan): Worker<ComputerScope> {
  return {
    name: 'tell-watching',
    everyMs: ROUND_MS,
    runsWhileHeld: true,
    work: async (context) => {
      const live = plan.live;
      const isWatched = live.watches.size > 0;
      const told = live.toldWatched;

      if (isWatched === (told !== null) || (!isWatched && isReopening(live, context.atMs))) {
        return;
      }

      const threadID = await context.write(async (tx) => {
        const heard = told === null ? await readWatchedThread(tx, plan) : told.threadID;

        await tellThread(heard, (id) =>
          plan.deliver(tx.wired, id, 'watched', {
            key: `watched/${tx.newID()}`,
            value: { ownerName: toSentenceStart(plan.ownerName), isWatched },

            wake: true,
          }),
        );

        return heard;
      });

      live.toldWatched = isWatched ? { threadID } : null;
    },
  };
}

const HANDED_BACK_FOR_MS = 2000;

// Whether a page is about to show the desktop: one that asked for the live view, as a page that loads
// again does, or any page a moment after a hand-back.
function isReopening(live: LiveDesk, nowMs: number): boolean {
  const isAskedFor =
    live.opening.size > 0 ||
    [...live.expected.values()].some(
      (expected) => !expected.preview && isExpectedStill(expected, nowMs),
    );

  const isHandedBack =
    live.handedBackAtMs !== null && live.handedBackAtMs + HANDED_BACK_FOR_MS > nowMs;

  return isAskedFor || isHandedBack;
}

async function readWatchedThread(
  tx: WriteTx<ComputerScope>,
  plan: TellWatchingPlan,
): Promise<string | null> {
  const control = await readControl(tx);

  // A thread that first used the computer since the user began to watch gets no late message.
  const usedSeq = Math.min(...[...plan.live.watches.values()].map((watch) => watch.usedSeq));

  return readTakenThread(tx, plan.readActionThread, control, usedSeq);
}
