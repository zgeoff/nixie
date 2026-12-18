import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_MODELS } from '../constants.ts';
import { readConnection } from '../providers/read-connection.ts';
import { readChoice, readRoleModel } from '../roles/read-role-model.ts';
import type { RoleModelDeps } from '../roles/read-role-model.ts';
import { modelsSettings } from '../settings/models-settings.ts';
import { readSignIn, signInOutput } from '../sign-in/read-sign-in.ts';
import type { ModelRole, ModelsScope } from '../types.ts';

const providerOutput = z.object({
  id: z.string(),
  name: z.string(),

  // ended: the provider takes it no more, so whatever runs on it waits until the user connects it again.
  state: z.enum(['connected', 'not-connected', 'ended']),

  // How the user connects it. paste: asks says what to paste. none: there is nothing to do.
  connect: z.enum(['paste', 'code', 'none']),
  asks: z.string().nullable(),
  account: z.string().nullable(),
  signIn: signInOutput.nullable(),
});

const roleOutput = z.object({
  provider: z.string().nullable(),
  model: z.string().nullable(),
  effort: z.string().nullable(),

  // false: nobody chose for this role, so it runs on the conversation's or the deployment's.
  isChosen: z.boolean(),

  // Why nothing can go out for this role, in words for the user. null while it runs.
  waitsFor: z.string().nullable(),
});

const efforts = z.array(z.string());

const offeredOutput = z.object({
  id: z.string(),
  name: z.string(),
  contextWindow: z.int(),
  efforts,
  prices: z.object({ input: z.number(), output: z.number() }).nullable(),
});

const readModelsInput = z.strictObject({
  modelsOf: z.string().optional().describe("Also lists this provider's models."),
});

const readModelsOutput = z.object({
  providers: z.array(providerOutput),
  conversation: roleOutput,
  task: roleOutput,
  models: z.array(offeredOutput),

  // Stored choices that can't be read any more, so nixie ignores them.
  issues: z.array(z.string()),
});

// Everything the model settings page shows. It holds no key, and nothing that came from one.
export function buildReadModels<Profile>(
  deps: RoleModelDeps<Profile>,
): Operation<ModelsScope, z.infer<typeof readModelsInput>, z.infer<typeof readModelsOutput>> {
  return {
    description:
      'Reads the model providers and whether each is connected, and what the conversation and tasks run on.',
    input: readModelsInput,
    output: readModelsOutput,
    impact: () => READS_MODELS,
    describe: () => ({
      sentence: 'Read the model settings',
      fields: [],
      approvingChangesNothing: true,
    }),
    sources: () => [],
    apply: async (tx, input) => {
      const stored = await modelsSettings.read(tx);

      const readRole = async (role: ModelRole) => {
        const picked = await readChoice(tx, deps.first, role);
        const model = await readRoleModel(tx, deps, role);

        return {
          provider: picked.choice?.provider ?? null,
          model: picked.choice?.model ?? null,
          effort: picked.choice?.effort ?? null,
          isChosen: stored.values[role] !== null,
          waitsFor: model.kind === 'waiting' ? model.reason : null,
        };
      };

      const providers = [];

      for (const provider of deps.providers) {
        const connection = await readConnection(tx, deps.keyrings[provider.id]);

        providers.push({
          id: provider.id,
          name: provider.name,
          state: connection.state,
          connect: provider.connect.kind,
          asks: provider.connect.kind === 'paste' ? provider.connect.asks : null,
          account: connection.account,
          signIn: provider.connect.kind === 'code' ? await readSignIn(tx, provider.id) : null,
        });
      }

      const listed = deps.providers.find((provider) => provider.id === input.modelsOf);

      return done({
        providers,
        conversation: await readRole('conversation'),
        task: await readRole('task'),
        models: (listed?.models ?? []).map((model) => ({
          id: model.id,
          name: model.name,
          contextWindow: model.contextWindow,
          efforts: [...model.efforts],
          prices: model.prices,
        })),
        issues: stored.issues.map((issue) => issue.message),
      });
    },
  };
}
