import type { WorkerContext } from '@heynixie/kernel';
import type { ModelsDeps, ModelsScope } from '../types.ts';
import { readConnection } from './read-connection.ts';
import { renderPlansLine } from './render-plans-line.ts';
import type { PlanStanding } from './render-plans-line.ts';

export interface PlansWatch {
  readonly readPlans: (context: Pick<WorkerContext<ModelsScope>, 'read'>) => Promise<void>;

  // How each connected plan stood at the last look, or null before the first.
  readonly getLine: () => string | null;
}

// Remembers how the plans stand, because the health check has no way to read the store.
export function createPlansWatch<Profile>(deps: ModelsDeps<Profile>): PlansWatch {
  const seen: { line: string | null } = { line: null };

  return {
    readPlans: async (context) => {
      const plans = await context.read(async (tx) => {
        const connected: PlanStanding[] = [];

        for (const provider of deps.providers.filter((candidate) => candidate.isPlan === true)) {
          const connection = await readConnection(tx, provider, deps.credentials);

          if (connection.row?.is_connected === 1) {
            connected.push({ name: provider.name, state: connection.state });
          }
        }

        return connected;
      });

      seen.line = renderPlansLine(plans);
    },
    getLine: () => seen.line,
  };
}
