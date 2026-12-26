import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';
import type { SandboxUse } from '../attach-key.ts';

// A feature with these kinds of sandbox, and one operation that may contact any site. Its kinds with
// public network open for that operation's action.
export function buildVisitFeature(uses: Readonly<Record<string, SandboxUse>>) {
  const kit = defineFeature<object>()({ name: 'kinds', subjects: {}, migrations: [], uses });

  const visit = kit.operation({
    description: 'Visits any site.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: false,
      widensAccess: false,
      destinations: [],
      contacts: 'any',
    }),
    describe: () => ({ sentence: 'Visit any site.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  return kit.feature({ operations: { 'kinds.visit': visit } });
}
