import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { listenerProblem } from '../ask/ask-refusal.ts';
import type { Listener, RecordingsScope, RecordingsSettings } from '../types.ts';

const readInput = z.strictObject({});

const readOutput = z.object({
  connectionID: z.string().nullable(),
  isConnected: z.boolean().describe('Whether the chosen account may listen now.'),
  unavailable: listenerProblem.optional(),
  provider: z
    .string()
    .nullable()
    .describe('The provider of the saved listener, including a disconnected choice.'),
  listener: z.string(),
  origin: z.string().describe('Where a recording goes when a question is asked about it.'),
  model: z.string(),
  dollarsPerSecond: z.number(),
  dollarsPerQuestion: z.number(),
});

export function buildRead(
  listener: Listener,
  settings: RecordingsSettings,
): Operation<RecordingsScope, z.output<typeof readInput>, z.output<typeof readOutput>> {
  return {
    description:
      'Tells whether nixie can listen to recordings, with which model, and at what price.',
    input: readInput,
    output: readOutput,
    impact: () => ({
      changesData: false,
      undoable: true,
      widensAccess: false,
      destinations: [],
    }),
    describe: () => ({ sentence: 'Read how nixie listens to recordings', fields: [] }),
    apply: async (tx) => {
      const kept = await settings.read(tx);
      const connection = await listener.resolve(tx.wired, kept.values);

      const chosen =
        kept.values.connectionID === null
          ? null
          : await listener.describe(tx.wired, kept.values.connectionID);

      return done({
        isConnected: connection !== null && 'ask' in connection,
        ...(connection !== null && 'message' in connection ? { unavailable: connection } : {}),
        provider: chosen === null ? listener.providerID : chosen.providerID,
        listener: chosen?.label ?? listener.name,
        origin: chosen?.origin ?? listener.origin,
        ...kept.values,
      });
    },
  };
}
