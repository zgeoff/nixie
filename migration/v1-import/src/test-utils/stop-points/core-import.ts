import { stageImport as stageImportUnwrapped } from '@heynixie/core/import';
import type { StageResult } from '@heynixie/core/import';
import { stopAt } from './stop-at.ts';

export * from '@heynixie/core/import';

// Core's stageImport, with stop points just before and just after the activate commit.
export function stageImport(plan: Parameters<typeof stageImportUnwrapped>[0]): StageResult {
  const staged = stageImportUnwrapped(plan);

  if (staged.kind !== 'staged') {
    return staged;
  }

  return {
    ...staged,
    activate: (summary) => {
      stopAt('staged');

      const activated = staged.activate(summary);

      stopAt('activated');

      return activated;
    },
  };
}
