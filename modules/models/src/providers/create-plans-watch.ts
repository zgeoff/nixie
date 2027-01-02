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

        const accounts = await tx.db
          .selectFrom('models_connections')
          .selectAll()
          .where('retired', '=', 0)
          .execute();

        for (const account of accounts) {
          const provider = deps.providers.find(
            (candidate) => candidate.id === account.provider && candidate.isPlan === true,
          );

          if (provider === undefined) {
            continue;
          }

          const connection = await readConnection(tx, account.connection_id, deps.credentials);

          if (account.ref !== null) {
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
