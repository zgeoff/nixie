import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { readLabel } from '../accounts/read-label.ts';
import { readChoices } from '../choices/read-choices.ts';
import { READS_MODELS } from '../constants.ts';
import { findKeyWarning } from '../providers/find-key-warning.ts';
import { readConnection } from '../providers/read-connection.ts';
import type { ModelsDeps, ModelsScope } from '../types.ts';
import { warningOutput } from './warning-output.ts';

const warningInput = z.strictObject({});

// Reads whether the key that the conversation runs on ends soon.
export function buildReadWarning<Profile>(
  deps: ModelsDeps<Profile>,
): Operation<ModelsScope, z.infer<typeof warningInput>, z.infer<typeof warningOutput>> {
  return {
    description: 'Reads whether the key of the model that the conversation runs on ends soon.',
    input: warningInput,
    output: warningOutput,
    impact: () => READS_MODELS,
    describe: () => ({ sentence: 'Read whether the key of the model ends soon', fields: [] }),
    sources: () => [],
    apply: async (tx) => {
      const read = await readChoices(tx, deps);

      const id = read.choices.conversation?.provider;
      const provider = deps.providers.find((candidate) => candidate.id === id);
      const connectionID = read.choices.conversation?.connectionID;

      if (provider === undefined || connectionID === undefined) {
        return done({ warning: null });
      }

      const connection = await readConnection(tx, connectionID, deps.credentials);

      const label = connection.row === null ? provider.name : await readLabel(tx, connection.row);

      return done({
        warning: findKeyWarning(
          {
            name: label === provider.name ? label : `${label} (${provider.name})`,
            state: connection.state,
            lastDay: connection.row?.last_day ?? null,
            warnDays: deps.warnDays,
          },
          tx.nowMs,
        ),
      });
    },
  };
}
