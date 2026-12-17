import { done, meaning } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_MODELS } from '../constants.ts';
import { modelsSettings } from '../settings/models-settings.ts';
import { readModelsState } from '../state/read-models-state.ts';
import type { EffectiveProfile, ModelsOptions, ModelsScope, RouteProfile } from '../types.ts';

const setEffectiveOutput = z.object({
  kind: z.literal('set'),
  from: z.enum(['stored', 'bootstrap', 'fallback']),
  profileID: z.string().nullable(),
  model: z.string(),
  contextWindow: z.int(),
  isPriced: z.boolean(),
  issue: z.string().nullable(),
});

const invalidEffectiveOutput = z.object({ kind: z.literal('invalid'), issue: z.string() });

const effectiveOutput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  invalidEffectiveOutput,
  setEffectiveOutput,
]);

const bindingOutput = z.object({ api: z.string(), baseURL: z.string(), credential: z.string() });
const pricesOutput = z.record(z.string(), z.json()).nullable();

const profileOutput = z.object({
  profileID: z.string(),
  model: z.string(),
  effort: z.string(),
  cacheLifetime: z.string().nullable(),
  maxTokens: z.int().nullable(),
  contextWindow: z.int(),
  prices: pricesOutput,
  issue: z.string().nullable(),
});

const rolesOutput = z.object({ conversation: z.string().nullable(), task: z.string().nullable() });
const issueOutput = z.object({ key: z.string(), message: z.string() });
const keysOutput = z.array(z.string());

const changeOutput = z.object({
  version: z.int(),
  atMs: meaning.time(),
  actorID: z.string(),
  keys: keysOutput,
});

const readModelsOutput = z.object({
  version: z.int(),
  binding: bindingOutput.nullable(),
  profiles: z.array(profileOutput),
  roles: rolesOutput,
  effective: z.object({ conversation: effectiveOutput, task: effectiveOutput }),
  issues: z.array(issueOutput),
  changes: z.array(changeOutput),
});

type ReadModelsOutput = z.infer<typeof readModelsOutput>;

// Everything the owner's model settings page shows. It holds no key and no key path: the binding
// names its route only.
export function buildReadModels<Profile extends RouteProfile, Prices>(
  options: ModelsOptions<Profile, Prices>,
): Operation<ModelsScope, Record<string, never>, ReadModelsOutput> {
  return {
    description: 'Reads the model profiles, the profile each role runs on, and their prices.',
    input: z.strictObject({}),
    output: readModelsOutput,
    impact: () => READS_MODELS,
    describe: () => ({
      sentence: 'Read the model settings',
      fields: [],
      approvingChangesNothing: true,
    }),
    sources: () => [],
    apply: async (tx) => {
      const state = await readModelsState(tx, options);
      const changes = await modelsSettings.audit(tx);

      const route = options.bootstrap?.profile ?? null;

      return done({
        version: state.version,
        binding:
          route === null
            ? null
            : { api: route.api, baseURL: route.baseURL, credential: route.credential.kind },
        profiles: Object.entries(state.values.profiles).map(([profileID, stored]) => {
          const read = state.profiles.get(profileID);

          return {
            profileID,
            model: stored.model,
            effort: stored.effort,
            cacheLifetime: stored.cacheLifetime,
            maxTokens: stored.maxTokens,
            contextWindow: stored.contextWindow,
            prices: stored.prices,
            issue: read?.kind === 'invalid' ? read.issue : null,
          };
        }),
        roles: {
          conversation: state.values.roles.conversation,
          task: state.values.roles.task,
        },
        effective: {
          conversation: toEffectiveSummary(state.effective('conversation')),
          task: toEffectiveSummary(state.effective('task')),
        },
        issues: [...state.issues],
        changes: changes.map((line) => ({
          version: line.version,
          atMs: line.atMs,
          actorID: line.actorID,
          keys: [...line.keys],
        })),
      });
    },
  };
}

function toEffectiveSummary<Profile extends RouteProfile, Prices>(
  effective: EffectiveProfile<Profile, Prices>,
): z.infer<typeof effectiveOutput> {
  if (effective.kind !== 'set') {
    return effective;
  }

  return {
    kind: 'set',
    from: effective.from,
    profileID: effective.profileID,
    model: effective.profile.model,
    contextWindow: effective.contextWindow,
    isPriced: effective.prices !== null,
    issue: effective.issue,
  };
}
