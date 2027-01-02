import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { LISTENER_VALUES } from '../settings/build-recordings-settings.ts';
import type { Listener, RecordingsScope, RecordingsSettings } from '../types.ts';

const changeInput = LISTENER_VALUES.extend({
  dollarsPerSecond: LISTENER_VALUES.shape.dollarsPerSecond
    .nullable()
    .describe('What a second costs at most. Give null to restore the suggested price.'),
  dollarsPerQuestion: LISTENER_VALUES.shape.dollarsPerQuestion
    .nullable()
    .describe(
      'What each question costs beside the seconds. Give null to restore the suggested price.',
    ),
})
  .partial()
  .strict();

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
  const readTarget = async (tx: ReadTx<RecordingsScope>, input: ChangeInput) => {
    const saved = await settings.read(tx);

    const id = input.connectionID === undefined ? saved.values.connectionID : input.connectionID;
    const target = id === null ? null : await listener.describe(tx.wired, id);
    const previous = saved.values;
    const moved = id !== previous.connectionID;
    const defaults = target?.defaults ?? listener.defaults;
    let model = input.model ?? previous.model;

    if (moved && input.model === undefined) {
      const prior =
        previous.connectionID === null
          ? listener
          : await listener.describe(tx.wired, previous.connectionID);

      if (target === null || target.providerID !== prior.providerID) {
        model = defaults.model;
      }
    }

    const reset = moved || model !== previous.model;

    const price = (key: 'dollarsPerQuestion' | 'dollarsPerSecond') =>
      input[key] === undefined && !reset ? previous[key] : (input[key] ?? defaults[key]);

    const next = {
      connectionID: id,
      model,
      dollarsPerSecond: price('dollarsPerSecond'),
      dollarsPerQuestion: price('dollarsPerQuestion'),
    };

    return { previous, target, next };
  };

  return {
    description:
      'Chooses the account and model that listen to recordings and sets their prices. Use it when you want a different listener or price. Changing accounts or models clears any price overrides. When changing providers, omit the model to use the new provider’s suggestion. Give the account permission separately.',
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
      const read = await readTarget(tx, input);

      return {
        changesData: true,
        undoable: true,
        widensAccess: false,
        destinations: [],
        uses: read.target?.uses ?? [],
      };
    },
    describe: async (input, tx) => {
      const read = await readTarget(tx, input);

      const target = read.target;

      const fields = (['model', 'dollarsPerSecond', 'dollarsPerQuestion'] as const).flatMap((key) =>
        input[key] === undefined && read.previous[key] === read.next[key]
          ? []
          : [{ label: LABELS[key], value: String(read.next[key]) }],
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
        basis: JSON.stringify([read.previous, target?.basis, read.next]),
      };
    },
    apply: async (tx, input) => {
      const read = await readTarget(tx, input);

      await settings.change(tx, read.next);

      return done(null);
    },
  };
}
