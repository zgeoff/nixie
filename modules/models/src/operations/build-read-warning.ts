import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { readChoices } from '../choices/read-choices.ts';
import { READS_MODELS } from '../constants.ts';
import { findKeyWarning } from '../providers/find-key-warning.ts';
import { readConnection } from '../providers/read-connection.ts';
import type { ModelsDeps, ModelsScope } from '../types.ts';

const warningInput = z.strictObject({});

export const warningOutput = z.object({
  warning: z.string().nullable().describe('What to tell the user of the key, or null.'),
});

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

      if (provider === undefined) {
        return done({ warning: null });
      }

      const connection = await readConnection(tx, provider, deps.credentials);

      return done({
        warning: findKeyWarning(
          {
            name: provider.name,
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
