import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { LISTENER_VALUES } from '../settings/build-recordings-settings.ts';
import type { Listener, RecordingsScope, RecordingsSettings } from '../types.ts';

const changeInput = LISTENER_VALUES.partial().strict();
const changeRefusal = z.object({ kind: z.literal('price-too-low'), least: z.number() });

type ChangeInput = z.output<typeof changeInput>;

type ChangeRefusal = z.infer<typeof changeRefusal>;

const LABELS = {
  model: 'Model',
  dollarsPerSecond: 'Dollars for a second',
  dollarsPerQuestion: 'Dollars for a question',
} as const;

// A question that waits to be sent keeps the model and the price it was asked with. One that waits on
// a card takes the new ones.
export function buildChange(
  listener: Listener,
  settings: RecordingsSettings,
): Operation<RecordingsScope, ChangeInput, null, ChangeRefusal> {
  const least = listener.defaults.dollarsPerQuestion;

  return {
    description: 'Changes the model that listens to recordings, or what it costs.',
    input: changeInput,
    output: z.null(),
    refusal: changeRefusal,
    describeRefusal: (refusal) =>
      `A question costs at least ${String(refusal.least)} dollars, or the allowance would count less than ${listener.name} bills.`,
    check: (input) =>
      input.dollarsPerQuestion !== undefined && input.dollarsPerQuestion < least
        ? refuse({ kind: 'price-too-low' as const, least })
        : undefined,
    impact: () => ({
      changesData: true,
      undoable: true,
      widensAccess: false,
      destinations: [],
    }),
    describe: (input) => ({
      sentence: 'Change how nixie listens to recordings',
      fields: (['model', 'dollarsPerSecond', 'dollarsPerQuestion'] as const).flatMap((key) =>
        input[key] === undefined ? [] : [{ label: LABELS[key], value: String(input[key]) }],
      ),
    }),
    apply: async (tx, input) => {
      await settings.change(tx, input);

      return done(null);
    },
  };
}
