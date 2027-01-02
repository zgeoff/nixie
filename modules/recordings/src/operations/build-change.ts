import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { LISTENER_VALUES } from '../settings/build-recordings-settings.ts';
import type { Listener, RecordingsScope, RecordingsSettings } from '../types.ts';

const changeInput = LISTENER_VALUES.partial().strict();
const refusal = z.object({ kind: z.literal('unsupported') });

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
  listener: Listener,
): Operation<RecordingsScope, ChangeInput, null, z.infer<typeof refusal>> {
  return {
    description:
      'Chooses the account and model that listen to recordings and sets their prices. Use it when you want a different listener or price. Changing accounts or models clears any price overrides. Give the account permission separately.',
    input: changeInput,
    output: z.null(),
    refusal,
    describeRefusal: () => 'Choose an account that supports recordings.',
    check: async (input, tx) => {
      if (input.connectionID === undefined || input.connectionID === null) {
        return;
      }

      const target = await listener.describe(tx.wired, input.connectionID);

      return target.origin === null ? refuse({ kind: 'unsupported' } as const) : undefined;
    },
    impact: async (input, tx) => {
      const target = input.connectionID
        ? await listener.describe(tx.wired, input.connectionID)
        : null;

      return {
        changesData: true,
        undoable: true,
        widensAccess: false,
        destinations: [],
        uses: target?.uses ?? [],
      };
    },
    describe: async (input, tx) => {
      const saved = await settings.read(tx);

      const id = input.connectionID === undefined ? saved.values.connectionID : input.connectionID;
      const target = id === null ? null : await listener.describe(tx.wired, id);

      const fields = (['model', 'dollarsPerSecond', 'dollarsPerQuestion'] as const).flatMap((key) =>
        input[key] === undefined ? [] : [{ label: LABELS[key], value: String(input[key]) }],
      );

      return {
        sentence: 'Change how nixie listens to recordings',
        fields: [
          {
            label: LABELS.connectionID,
            value: target === null ? 'None' : `${target.label} (${target.provider})`,
          },
          { label: 'Destination', value: target?.origin ?? 'Unavailable' },
          ...fields,
        ],
        basis: JSON.stringify([saved.values, target?.basis]),
      };
    },
    apply: async (tx, input) => {
      const before = await settings.read(tx);

      const changed =
        (input.connectionID !== undefined && input.connectionID !== before.values.connectionID) ||
        (input.model !== undefined && input.model !== before.values.model);

      const id = input.connectionID === undefined ? before.values.connectionID : input.connectionID;
      const selected = id === null ? null : await listener.describe(tx.wired, id);
      const defaults = selected?.defaults ?? listener.defaults;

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
