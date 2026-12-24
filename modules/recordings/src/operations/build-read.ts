import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { readConnection } from '../listener/read-connection.ts';
import type { Listener, RecordingsScope, RecordingsSettings } from '../types.ts';

const readInput = z.strictObject({});

const readOutput = z.object({
  isConnected: z.boolean().describe('Whether nixie has a key to listen with.'),
  listener: z.string(),
  origin: z.string().describe('Where a recording goes when a question is asked about it.'),
  model: z.string(),
  dollarsPerSecond: z.number(),
  dollarsPerQuestion: z.number(),
  leastDollarsPerQuestion: z.number(),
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
      const connection = await readConnection(tx);
      const kept = await settings.read(tx);

      return done({
        isConnected: connection !== null,
        listener: listener.name,
        origin: listener.origin,
        ...kept.values,
        leastDollarsPerQuestion: listener.defaults.dollarsPerQuestion,
      });
    },
  };
}
