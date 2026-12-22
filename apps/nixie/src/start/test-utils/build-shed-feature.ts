import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';

// A feature with one operation, shed.open, which changes nothing and says what the shed holds.
export function buildShedFeature() {
  const kit = defineFeature<object>()({ name: 'shed', subjects: {}, migrations: [] });

  const open = kit.operation({
    description: 'Opens the shed.',
    input: z.object({}),
    output: z.object({ holds: z.string() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Open the shed.', fields: [] }),
    apply: () => Promise.resolve(done({ holds: 'a rake' })),
  });

  return kit.feature({ operations: { 'shed.open': open } });
}
