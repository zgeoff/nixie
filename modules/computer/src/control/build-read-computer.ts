import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { readAsk } from '../state/read-ask.ts';
import { readControl } from '../state/read-control.ts';
import type { ComputerScope } from '../types.ts';

const input = z.strictObject({});

const output = z.object({
  // the take-over that stands, or null
  hold: z.object({ sinceMs: z.number() }).nullable(),

  // the ask to take over that stands, or null
  ask: z
    .object({ reason: field.outsideText(), askedAtMs: z.number(), lapsesAtMs: z.number() })
    .nullable(),
});

// What a client shows beside the live view, and on the banner that asks the user to take over.
export function buildReadComputer(): Operation<
  ComputerScope,
  z.infer<typeof input>,
  z.infer<typeof output>
> {
  return {
    description: 'Says who holds the computer, and whether the assistant asks for a take-over.',
    input,
    output,
    impact: () => ({
      changesData: false,
      undoable: true,
      widensAccess: false,
      destinations: [],
    }),
    describe: () => ({ sentence: 'Read who holds the computer', fields: [] }),
    apply: async (tx) => {
      const control = await readControl(tx);

      const sinceMs = control?.held_since_ms ?? null;

      return done({
        hold: sinceMs === null ? null : { sinceMs },
        ask: await readAsk(tx),
      });
    },
  };
}
