import type { WiredReadPort } from '@heynixie/kernel';
import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';

// A reader of the conversation's last-message time, as a feature that waits for a quiet owner would be.
export function buildPorch(readLastMessageAtMs: WiredReadPort<[actorID: string], number | null>) {
  const kit = defineFeature<object>()({ name: 'porch', subjects: {}, migrations: [] });

  const lastHeard = kit.operation({
    description: 'Reads when the actor last spoke.',
    input: z.object({ actorID: z.string() }),
    output: z.int().nullable(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Read when the actor last spoke', fields: [] }),
    apply: async (tx, input) => {
      const lastAtMs = await readLastMessageAtMs(tx.wired, input.actorID);

      return done(lastAtMs);
    },
  });

  return kit.feature({ operations: { 'porch.last-heard': lastHeard } });
}
