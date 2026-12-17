import type { Deliver } from '@heynixie/agent';
import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';

// A second stand-in sender, so a test can show that two senders may reuse one key.
export function buildDoorbell(deliver: Deliver) {
  const kit = defineFeature<object>()({ name: 'doorbell', subjects: {}, migrations: [] });

  const ring = kit.operation({
    description: 'Rings the doorbell.',
    input: z.object({ key: z.string() }),
    output: z.object({ kind: z.string() }),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Ring the doorbell', fields: [] }),
    apply: async (tx, input) => {
      const received = await deliver(tx.wired, {
        key: input.key,
        text: 'Parcel at the door',
        source: { type: 'doorbell.ring', id: input.key },
      });

      return done(received);
    },
  });

  return kit.feature({ operations: { 'doorbell.ring': ring } });
}
