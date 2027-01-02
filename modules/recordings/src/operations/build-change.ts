import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { LISTENER_VALUES } from '../settings/build-recordings-settings.ts';
import type { Listener, RecordingsScope, RecordingsSettings } from '../types.ts';

const changeInput = LISTENER_VALUES.partial().strict();

type ChangeInput = z.output<typeof changeInput>;

const LABELS = {
  connectionID: 'Account',
  model: 'Model',
  dollarsPerSecond: 'Dollars for a second',
  dollarsPerQuestion: 'Dollars for a question',
} as const;

// A question that waits to be sent keeps the model and the price it was asked with. An approval card tracks the current choice.
export function buildChange(
  settings: RecordingsSettings,
  defaults: Listener['defaults'],
): Operation<RecordingsScope, ChangeInput, null> {
  return {
    description: 'Changes the model that listens to recordings, or what it costs.',
    input: changeInput,
    output: z.null(),
    impact: () => ({
      changesData: true,
      undoable: true,
      widensAccess: false,
      destinations: [],
    }),
    describe: (input) => ({
      sentence: 'Change how nixie listens to recordings',
      fields: (
        ['connectionID', 'model', 'dollarsPerSecond', 'dollarsPerQuestion'] as const
      ).flatMap((key) =>
        input[key] === undefined ? [] : [{ label: LABELS[key], value: String(input[key]) }],
      ),
    }),
    apply: async (tx, input) => {
      const before = await settings.read(tx);

      const changed =
        (input.connectionID !== undefined && input.connectionID !== before.values.connectionID) ||
        (input.model !== undefined && input.model !== before.values.model);

      const reset = changed
        ? {
            dollarsPerSecond: defaults.dollarsPerSecond,
            dollarsPerQuestion: defaults.dollarsPerQuestion,
          }
        : {};

      await settings.change(tx, { ...reset, ...input });

      return done(null);
    },
  };
}
