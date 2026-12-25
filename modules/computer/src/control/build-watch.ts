import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import type { DesktopPlan } from '../session/open-desktop.ts';
import { readDesktopFacts } from '../session/read-desktop-facts.ts';
import type { ComputerScope } from '../types.ts';
import { controlRefusal } from './control-refusal.ts';
import type { ControlRefusal } from './control-refusal.ts';
import { tellThread, toSentenceStart } from './tell-thread.ts';
import type { TellPlan } from './tell-thread.ts';
import type { LiveDesk } from './types.ts';

export interface WatchPlan extends TellPlan {
  readonly live: LiveDesk;
  readonly desktop: Pick<DesktopPlan, 'run' | 'sandboxes'>;
}

const input = z.strictObject({});

// The action opens the desktop for the connection, which hears its own ID.
export const watchOutput = z.object({ connectionID: z.string(), actionID: z.string() });

const NO_COMPUTER: ControlRefusal = {
  kind: 'no-computer',
  message: 'This nixie has no computer to watch.',
};

// How long a page has to open its connection.
const EXPECTED_FOR_MS = 60_000;

export function buildWatch(
  plan: WatchPlan,
): Operation<ComputerScope, z.infer<typeof input>, z.infer<typeof watchOutput>, ControlRefusal> {
  return {
    description: 'Shows the screen of the computer live. It opens over a live connection.',
    input,
    output: watchOutput,
    refusal: controlRefusal,
    describeRefusal: (refusal) => refusal.message,
    effects: ['computer.watch'],
    impact: () => ({
      changesData: true,
      undoable: true,
      widensAccess: false,
      destinations: [],
      contacts: 'any',
      effects: ['computer.watch'],
    }),
    describe: () => ({ sentence: "Watch the computer's screen", fields: [] }),
    apply: async (tx) => {
      const live = plan.live;

      if (plan.desktop.sandboxes === null) {
        return refuse(NO_COMPUTER);
      }

      const connectionID = tx.newID();

      const facts = await readDesktopFacts(tx, plan.desktop.run);

      if (!live.isToldWatched) {
        await tellThread(plan, null, (threadID) =>
          plan.deliver(tx.wired, threadID, 'watched', {
            key: `watched/${connectionID}`,
            value: { ownerName: toSentenceStart(plan.ownerName), isWatched: true },
            copies: [],
            wake: false,
          }),
        );
      }

      tx.afterCommit(() => {
        for (const [id, expected] of live.expected) {
          if (expected.atMs + EXPECTED_FOR_MS < tx.nowMs) {
            live.expected.delete(id);
          }
        }

        live.expected.set(connectionID, { atMs: tx.nowMs, facts });

        live.isToldWatched = true;
      });

      return done({ connectionID, actionID: tx.action.id });
    },
  };
}
