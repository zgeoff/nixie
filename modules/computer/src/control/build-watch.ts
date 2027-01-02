import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import type { DesktopPlan } from '../session/open-desktop.ts';
import { readDesktopFacts } from '../session/read-desktop-facts.ts';
import { readLastUse } from '../state/read-last-use.ts';
import type { ComputerScope } from '../types.ts';
import { controlRefusal } from './control-refusal.ts';
import type { ControlRefusal } from './control-refusal.ts';
import { isExpectedStill } from './create-live-desk.ts';
import type { ExpectedWatch, LiveDesk } from './types.ts';

export interface WatchPlan {
  readonly live: Pick<LiveDesk, 'expected'>;
  readonly desktop: Pick<DesktopPlan, 'run' | 'sandboxes'>;
}

const input = z.strictObject({
  preview: z.literal(true).exactOptional(),
});

// The action opens the desktop for the connection, which hears its own ID.
export const watchOutput = z.object({ connectionID: z.string(), actionID: z.string() });

const NO_COMPUTER: ControlRefusal = {
  kind: 'no-computer',
  message: 'This nixie has no computer to watch.',
};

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
    describe: (request) => ({
      sentence: request.preview ? 'Preview the active desktop' : "Watch the computer's screen",
      fields: [],
    }),
    apply: async (tx, request) => {
      const live = plan.live;

      if (plan.desktop.sandboxes === null) {
        return refuse(NO_COMPUTER);
      }

      const connectionID = tx.newID();

      const opening: ExpectedWatch = request.preview
        ? { atMs: tx.nowMs, preview: true }
        : {
            atMs: tx.nowMs,
            preview: false,
            facts: await readDesktopFacts(tx, plan.desktop.run),
            usedSeq: (await readLastUse(tx))?.seq ?? 0,
          };

      tx.afterCommit(() => {
        for (const [id, expected] of live.expected) {
          if (!isExpectedStill(expected, tx.nowMs)) {
            live.expected.delete(id);
          }
        }

        live.expected.set(connectionID, opening);
      });

      return done({ connectionID, actionID: tx.action.id });
    },
  };
}
